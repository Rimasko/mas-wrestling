package api

import (
	"encoding/json"
	"reflect"
	"slices"
	"testing"

	"mas/server/internal/store"
)

// Турниры, доигранные самой игрой: packages/tournament/test/contract.test.ts.
func samples(t *testing.T) map[string]store.Tournament {
	t.Helper()
	var list []store.Tournament
	readContract(t, "tournaments.json", &list)
	out := map[string]store.Tournament{}
	for _, s := range list {
		out[s.ID] = s
	}
	return out
}

func clone(t *testing.T, from store.Tournament) (to store.Tournament) {
	t.Helper()
	raw, err := json.Marshal(from)
	if err == nil {
		err = json.Unmarshal(raw, &to)
	}
	if err != nil {
		t.Fatal(err)
	}
	return
}

// Итоги выводятся из схваток, присланным сервер не верит.
func TestRecountMatchesClient(t *testing.T) {
	for id, want := range samples(t) {
		got := clone(t, want)
		if !validTournament(got) {
			t.Errorf("%s: честный турнир не прошёл проверку формы", id)
		}
		got.Score, got.Champion, got.ReplayUsed = 9999, !got.Champion, !got.ReplayUsed
		for i := range got.Matches {
			m := &got.Matches[i]
			m.Score, m.Won, m.Wins, m.Losses = 9999, !m.Won, 7, 7
		}
		if !recount(&got) || !reflect.DeepEqual(got, want) {
			t.Errorf("%s:\nсервер %+v\nигра   %+v", id, got, want)
		}
	}
}

func TestRecountRejects(t *testing.T) {
	all := samples(t)
	cup, replayed, out := all["dry-cup"], all["replayed-cup"], all["knocked-out"]
	last := func(t *store.Tournament) *store.Match { return &t.Matches[len(t.Matches)-1] }
	for name, c := range map[string]struct {
		from   store.Tournament
		change func(*store.Tournament)
	}{
		"16 поединков без схваток": {cup, func(t *store.Tournament) {
			m := t.Matches[0]
			m.Bouts = nil
			t.Matches = slices.Repeat([]store.Match{m}, 16)
		}},
		"кубок без поединков":      {cup, func(t *store.Tournament) { t.Matches = nil }},
		"поединок после кубка":     {cup, func(t *store.Tournament) { t.Matches = append(t.Matches, *last(t)) }},
		"турнир не закончен":       {cup, func(t *store.Tournament) { t.Matches = t.Matches[:2] }},
		"третий проигранный":       {out, func(t *store.Tournament) { t.Matches = append(t.Matches, *last(t)) }},
		"поединок не закончен":     {cup, func(t *store.Tournament) { last(t).Bouts = last(t).Bouts[:1] }},
		"схватка после двух побед": {cup, func(t *store.Tournament) { last(t).Bouts = append(last(t).Bouts, last(t).Bouts[0]) }},
		"стадия не по порядку":     {cup, func(t *store.Tournament) { t.Matches[1].Stage = 3 }},
		"сетка не того размера":    {cup, func(t *store.Tournament) { t.Size = 4 }},
		"бой с самим собой":        {cup, func(t *store.Tournament) { last(t).Opponent = t.Fighter }},
		"соперник повторился":      {cup, func(t *store.Tournament) { last(t).Opponent = t.Matches[0].Opponent }},
		"переигровка с другим":     {replayed, func(t *store.Tournament) { t.Matches[0].Opponent = "ivan" }},
	} {
		got := clone(t, c.from)
		c.change(&got)
		if recount(&got) {
			t.Errorf("%s: принят, очков %d", name, got.Score)
		}
	}
}

// Происхождение турнира необязательно, но если прислано — должно быть похоже на правду.
func TestTournamentOrigin(t *testing.T) {
	cup := samples(t)["dry-cup"]
	big, minus := int64(1<<32), int64(-1)
	for name, c := range map[string]struct {
		ok     bool
		change func(*store.Tournament)
	}{
		"прежняя сборка":     {true, func(t *store.Tournament) { t.Seed, t.Roster = nil, nil }},
		"seed велик":         {false, func(t *store.Tournament) { t.Seed = &big }},
		"seed отрицательный": {false, func(t *store.Tournament) { t.Seed = &minus }},
		"боец повторён":      {false, func(t *store.Tournament) { t.Roster[1] = t.Roster[0] }},
		"боец другой сетки":  {false, func(t *store.Tournament) { t.Roster[1] = "tuyaara" }},
		"игрока нет":         {false, func(t *store.Tournament) { t.Roster = t.Roster[1:] }},
		"состав мал":         {false, func(t *store.Tournament) { t.Roster = t.Roster[:4] }},
		"соперника нет в составе": {false, func(t *store.Tournament) {
			t.Roster = slices.DeleteFunc(t.Roster, func(f string) bool { return f == t.Matches[0].Opponent })
		}},
		"предупреждений три": {false, func(t *store.Tournament) { t.Matches[0].Bouts[0].Warnings[1] = 3 }},
		"незнакомая причина": {false, func(t *store.Tournament) { t.Matches[0].Bouts[0].Reason = "slept" }},
		"номер правил дикий": {false, func(t *store.Tournament) { t.Matches[0].Bouts[0].Rules = 10000 }},
		"пять поединков":     {false, func(t *store.Tournament) { t.Matches = slices.Repeat(t.Matches[:1], 5) }},
	} {
		got := clone(t, cup)
		c.change(&got)
		if validTournament(got) != c.ok {
			t.Errorf("%s: ждали %v", name, c.ok)
		}
	}
}
