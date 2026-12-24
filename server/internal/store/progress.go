package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"time"
)

// MaxTournaments — сколько турниров храним на аккаунт, чтобы один игрок не забил диск.
const MaxTournaments = 2000

type Bout struct {
	Winner   *int    `json:"winner"` // null — ничья
	Reason   string  `json:"reason"`
	Seconds  float64 `json:"seconds"`
	Warnings [2]int  `json:"warnings"`
	Rules    int     `json:"rules,omitempty"` // номер правил боя; 0 — запись старше номеров
}

type Match struct {
	ID       string `json:"id"`
	Stage    int    `json:"stage"`
	Opponent string `json:"opponent"`
	Won      bool   `json:"won"`
	Wins     int    `json:"wins"`
	Losses   int    `json:"losses"`
	Score    int    `json:"score"`
	Bouts    []Bout `json:"bouts"`
}

type Tournament struct {
	ID         string  `json:"id"`
	Division   string  `json:"division"`
	Size       int     `json:"size"`
	Level      string  `json:"level"`
	Fighter    string  `json:"fighter"`
	Champion   bool    `json:"champion"`
	ReplayUsed bool    `json:"replayUsed"`
	Score      int     `json:"score"`
	FinishedAt int64   `json:"finishedAt"`
	Matches    []Match `json:"matches"`
	// По ним выводится сетка; у записей прежних сборок их нет.
	Seed   *int64   `json:"seed,omitempty"`
	Roster []string `json:"roster,omitempty"`
}

// Current — незаконченный турнир. Храним присланный JSON целиком, чтобы новые
// поля клиента не терялись; серверу нужны только id и время правки.
type Current struct {
	ID        string
	UpdatedAt int64
	Raw       json.RawMessage
}

type SyncResult struct {
	Accepted []string        `json:"accepted"` // теперь лежат в этом аккаунте
	Skipped  []string        `json:"skipped"`  // чужие или сверх предела
	Unlocked []string        `json:"unlocked"`
	Current  json.RawMessage `json:"current"`
	Total    int             `json:"total"` // сколько турниров в аккаунте: по нему клиент видит, что у него не все
}

// Sync объединяет присланное с сохранённым. Повторный вызов ничего не удваивает.
func (s *Store) Sync(ctx context.Context, userID string, unlocked []string, cur *Current, tournaments []Tournament) (SyncResult, error) {
	res := SyncResult{Accepted: []string{}, Skipped: []string{}, Unlocked: []string{}}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return res, err
	}
	defer tx.Rollback()

	var count int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM tournaments WHERE user_id = ?`, userID).Scan(&count); err != nil {
		return res, err
	}
	for _, t := range tournaments {
		var owner string
		err := tx.QueryRowContext(ctx, `SELECT user_id FROM tournaments WHERE id = ?`, t.ID).Scan(&owner)
		switch {
		case err == nil && owner == userID:
			res.Accepted = append(res.Accepted, t.ID)
		case err == nil:
			res.Skipped = append(res.Skipped, t.ID)
		case !errors.Is(err, sql.ErrNoRows):
			return res, err
		case count >= MaxTournaments:
			res.Skipped = append(res.Skipped, t.ID)
		default:
			if err := insertTournament(ctx, tx, userID, t); err != nil {
				return res, err
			}
			count++
			res.Accepted = append(res.Accepted, t.ID)
		}
	}

	var oldUnlocked string
	var oldCurrent sql.NullString
	var updatedAt int64
	err = tx.QueryRowContext(ctx, `SELECT unlocked, current, updated_at FROM progress WHERE user_id = ?`, userID).
		Scan(&oldUnlocked, &oldCurrent, &updatedAt)
	exists := err == nil
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return res, err
	}
	if exists {
		if err := json.Unmarshal([]byte(oldUnlocked), &res.Unlocked); err != nil {
			return res, err
		}
	}
	for _, f := range unlocked {
		if !slices.Contains(res.Unlocked, f) {
			res.Unlocked = append(res.Unlocked, f)
		}
	}
	if oldCurrent.Valid {
		res.Current = json.RawMessage(oldCurrent.String)
	}
	if cur != nil && (!oldCurrent.Valid || cur.UpdatedAt > updatedAt) {
		res.Current, updatedAt = cur.Raw, cur.UpdatedAt
	} else if cur == nil && oldCurrent.Valid {
		// Игрок бросил сохранённый турнир и доиграл другой: старый не возвращаем.
		var later int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM tournaments WHERE user_id = ? AND finished_at > ?`, userID, updatedAt).Scan(&later); err != nil {
			return res, err
		}
		if later > 0 {
			res.Current = nil
		}
	}
	// Уже законченный турнир не должен воскресать незаконченным со второго устройства.
	if res.Current != nil {
		var head struct {
			ID string `json:"id"`
		}
		if err := json.Unmarshal(res.Current, &head); err != nil {
			return res, err
		}
		var n int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM tournaments WHERE id = ? AND user_id = ?`, head.ID, userID).Scan(&n); err != nil {
			return res, err
		}
		if n > 0 {
			res.Current = nil
		}
	}

	res.Total = count
	list, err := json.Marshal(res.Unlocked)
	if err != nil {
		return res, err
	}
	var current any
	if res.Current != nil {
		current = string(res.Current)
	} else {
		updatedAt = time.Now().Unix()
	}
	q := `INSERT INTO progress (unlocked, current, updated_at, user_id) VALUES (?, ?, ?, ?)`
	if exists {
		q = `UPDATE progress SET unlocked = ?, current = ?, updated_at = ? WHERE user_id = ?`
	}
	if _, err := tx.ExecContext(ctx, q, string(list), current, updatedAt, userID); err != nil {
		return res, err
	}
	return res, tx.Commit()
}

func insertTournament(ctx context.Context, tx *sql.Tx, userID string, t Tournament) error {
	var seed, roster any
	if t.Seed != nil {
		seed = *t.Seed
	}
	if t.Roster != nil {
		raw, err := json.Marshal(t.Roster)
		if err != nil {
			return err
		}
		roster = string(raw)
	}
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO tournaments (id, user_id, division, size, level, fighter, champion, replay_used, score, finished_at, seed, roster) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		t.ID, userID, t.Division, t.Size, t.Level, t.Fighter, flag(t.Champion), flag(t.ReplayUsed), t.Score, t.FinishedAt, seed, roster); err != nil {
		return err
	}
	for _, m := range t.Matches {
		bouts, err := json.Marshal(m.Bouts)
		if err != nil {
			return err
		}
		// Совпавший id поединка не должен валить всю отправку.
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO matches (id, tournament_id, stage, opponent, won, wins, losses, score, bouts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
			m.ID, t.ID, m.Stage, m.Opponent, flag(m.Won), m.Wins, m.Losses, m.Score, string(bouts)); err != nil {
			return err
		}
	}
	return nil
}

func flag(b bool) int {
	if b {
		return 1
	}
	return 0
}

type Row struct {
	Place      int    `json:"place"`
	Nickname   string `json:"nickname"`
	Fighter    string `json:"fighter"`
	Level      string `json:"level"`
	Score      int    `json:"score"`
	FinishedAt int64  `json:"finishedAt"`
}

// Лучший турнир каждого игрока. Оконная функция, а не NOT EXISTS: на нём Turso
// обходил всю сетку на каждую строку и надолго занимал единственное соединение.
const bestQuery = `
SELECT u.nickname, t.fighter, t.level, t.score, t.finished_at
FROM (
  SELECT id, user_id, fighter, level, score, finished_at,
    ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY score DESC, finished_at, id) AS n
  FROM tournaments WHERE division = ? AND size >= 4
) t JOIN users u ON u.id = t.user_id
WHERE t.n = 1
ORDER BY t.score DESC, t.finished_at, t.id LIMIT 20`

const winnersQuery = `
SELECT u.nickname, t.fighter, t.level, t.score, t.finished_at
FROM tournaments t JOIN users u ON u.id = t.user_id
WHERE t.division = ? AND t.champion = 1 AND t.size >= 4
ORDER BY t.finished_at DESC, t.id LIMIT 20`

// Leaderboard: board — "best" или "winners".
func (s *Store) Leaderboard(ctx context.Context, board, division string) ([]Row, error) {
	q := bestQuery
	if board == "winners" {
		q = winnersQuery
	}
	rows, err := s.db.QueryContext(ctx, q, division)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Row{}
	for rows.Next() {
		r := Row{Place: len(out) + 1}
		if err := rows.Scan(&r.Nickname, &r.Fighter, &r.Level, &r.Score, &r.FinishedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}
