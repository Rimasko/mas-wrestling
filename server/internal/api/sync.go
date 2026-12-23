package api

import (
	"encoding/json"
	"net/http"
	"regexp"
	"slices"

	"mas/server/internal/game"
	"mas/server/internal/store"
)

// Результат принимается как есть: проверяются только типы и разумные границы.
const (
	maxBatch   = 100
	maxMatches = 16
	maxBouts   = 20
	maxTime    = 1e13 // хватает и секундам, и миллисекундам
)

var (
	idPattern     = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
	reasonPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{0,32}$`)
	// Клиент нумерует поединки внутри турнира как «<id турнира>:<номер>».
	matchPattern = regexp.MustCompile(`^[A-Za-z0-9_:-]{1,72}$`)
)

func within[T int | int64 | float64](v, hi T) bool { return v >= 0 && v <= hi }

func validTournament(t store.Tournament) bool {
	if !idPattern.MatchString(t.ID) || !game.Division(t.Division) || !game.Level(t.Level) ||
		game.Fighters[t.Fighter] != t.Division || t.Size < 2 || t.Size > 8 ||
		!within(t.Score, 10000) || !within(t.FinishedAt, maxTime) || len(t.Matches) > maxMatches {
		return false
	}
	for _, m := range t.Matches {
		if !matchPattern.MatchString(m.ID) || game.Fighters[m.Opponent] != t.Division || !within(m.Stage, 8) ||
			!within(m.Wins, maxBouts) || !within(m.Losses, maxBouts) || !within(m.Score, 2000) || len(m.Bouts) > maxBouts {
			return false
		}
		for _, b := range m.Bouts {
			if b.Winner != nil && !within(*b.Winner, 1) || !reasonPattern.MatchString(b.Reason) || !within(b.Seconds, 3600) {
				return false
			}
		}
	}
	return true
}

func parseCurrent(raw json.RawMessage) (*store.Current, bool) {
	if len(raw) == 0 || string(raw) == "null" {
		return nil, true
	}
	var c struct {
		ID         string            `json:"id"`
		Division   string            `json:"division"`
		Level      string            `json:"level"`
		Fighter    string            `json:"fighter"`
		Seed       float64           `json:"seed"`
		Stage      int               `json:"stage"`
		ReplayUsed bool              `json:"replayUsed"`
		Matches    []json.RawMessage `json:"matches"`
		UpdatedAt  int64             `json:"updatedAt"`
	}
	if json.Unmarshal(raw, &c) != nil || !idPattern.MatchString(c.ID) || !game.Level(c.Level) || !game.Division(c.Division) ||
		game.Fighters[c.Fighter] != c.Division || !within(c.Stage, 8) || !within(c.UpdatedAt, maxTime) || len(c.Matches) > maxMatches {
		return nil, false
	}
	return &store.Current{ID: c.ID, UpdatedAt: c.UpdatedAt, Raw: raw}, true
}

func (s *Server) sync(w http.ResponseWriter, r *http.Request) {
	u, ok := s.user(w, r)
	if !ok {
		return
	}
	var q struct {
		Unlocked    []string          `json:"unlocked"`
		Current     json.RawMessage   `json:"current"`
		Tournaments []json.RawMessage `json:"tournaments"`
	}
	if !decode(w, r, &q) {
		return
	}
	cur, ok := parseCurrent(q.Current)
	if !ok || len(q.Tournaments) > maxBatch || len(q.Unlocked) > 64 {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	unlocked := slices.DeleteFunc(q.Unlocked, func(f string) bool { return !game.Fighter(f) })

	// Одна испорченная запись не должна запирать перенос остальных.
	valid, invalid := []store.Tournament{}, []string{}
	for _, raw := range q.Tournaments {
		var t store.Tournament
		if json.Unmarshal(raw, &t) == nil && validTournament(t) {
			valid = append(valid, t)
		} else if idPattern.MatchString(t.ID) {
			invalid = append(invalid, t.ID)
		}
	}
	res, err := s.store.Sync(r.Context(), u.ID, unlocked, cur, valid)
	if err != nil {
		internal(w, r, err)
		return
	}
	res.Skipped = append(res.Skipped, invalid...)
	reply(w, http.StatusOK, res)
}
