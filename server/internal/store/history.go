package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
)

// Cursor — последний отданный турнир; пустой — с начала.
type Cursor struct {
	FinishedAt int64
	ID         string
}

// History — законченные турниры игрока после after, старые первыми. Порядок по времени и id:
// в одну миллисекунду могли закончиться два турнира с разных устройств.
func (s *Store) History(ctx context.Context, userID string, after Cursor, limit int) ([]Tournament, error) {
	out, err := s.tournaments(ctx, userID, after, limit)
	if err != nil || len(out) == 0 {
		return out, err
	}
	at := map[string]int{}
	ids := []any{}
	for i, t := range out {
		at[t.ID] = i
		ids = append(ids, t.ID)
	}
	rows, err := s.db.QueryContext(ctx, `SELECT tournament_id, id, stage, opponent, won, wins, losses, score, bouts FROM matches
		WHERE tournament_id IN (?`+strings.Repeat(", ?", len(ids)-1)+`) ORDER BY id`, ids...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var owner, bouts string
		var m Match
		if err := rows.Scan(&owner, &m.ID, &m.Stage, &m.Opponent, &m.Won, &m.Wins, &m.Losses, &m.Score, &bouts); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(bouts), &m.Bouts); err != nil {
			return nil, err
		}
		t := &out[at[owner]]
		t.Matches = append(t.Matches, m)
	}
	return out, rows.Err()
}

// tournaments — без поединков. Отдельно, потому что соединение с базой одно: пока эти строки
// не дочитаны, запрос поединков ждал бы вечно.
func (s *Store) tournaments(ctx context.Context, userID string, after Cursor, limit int) ([]Tournament, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id, division, size, level, fighter, champion, replay_used, score, finished_at, seed, roster
		FROM tournaments WHERE user_id = ? AND (finished_at > ? OR (finished_at = ? AND id > ?))
		ORDER BY finished_at, id LIMIT ?`, userID, after.FinishedAt, after.FinishedAt, after.ID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Tournament{}
	for rows.Next() {
		t := Tournament{Matches: []Match{}}
		var seed sql.NullInt64
		var roster sql.NullString
		if err := rows.Scan(&t.ID, &t.Division, &t.Size, &t.Level, &t.Fighter, &t.Champion, &t.ReplayUsed, &t.Score, &t.FinishedAt, &seed, &roster); err != nil {
			return nil, err
		}
		if seed.Valid {
			t.Seed = &seed.Int64
		}
		if roster.Valid {
			if err := json.Unmarshal([]byte(roster.String), &t.Roster); err != nil {
				return nil, err
			}
		}
		out = append(out, t)
	}
	return out, rows.Err()
}
