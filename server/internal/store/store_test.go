package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"testing"
	"time"
)

// Все проверки запросов идут на обоих движках: так переход остаётся дешёвым.
func each(t *testing.T, f func(t *testing.T, driver string, s *Store)) {
	for _, d := range Drivers {
		t.Run(d, func(t *testing.T) {
			s, err := Open(context.Background(), d, filepath.Join(t.TempDir(), "mas.db"))
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { s.Close() })
			f(t, d, s)
		})
	}
}

func user(t *testing.T, s *Store, subject string) string {
	t.Helper()
	id, err := s.Login(context.Background(), "dev", subject, true)
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func cup(id string, score int, finishedAt int64) Tournament {
	w := 0
	return Tournament{
		ID: id, Division: "men", Size: 8, Level: "normal", Fighter: "ayaal", Champion: true, Score: score, FinishedAt: finishedAt,
		Matches: []Match{{ID: id + "-m1", Stage: 1, Opponent: "aisen", Won: true, Wins: 2, Score: score,
			Bouts: []Bout{{Winner: &w, Reason: "pulled", Seconds: 17}}}},
	}
}

func sync(t *testing.T, s *Store, uid string, unlocked []string, cur *Current, ts ...Tournament) SyncResult {
	t.Helper()
	r, err := s.Sync(context.Background(), uid, unlocked, cur, ts)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func board(t *testing.T, s *Store, name string) []Row {
	t.Helper()
	r, err := s.Leaderboard(context.Background(), name, "men")
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func count(t *testing.T, s *Store, table string) (n int) {
	t.Helper()
	if err := s.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return
}

func TestLoginAndSessions(t *testing.T) {
	each(t, func(t *testing.T, _ string, s *Store) {
		ctx := context.Background()
		if _, err := s.Login(ctx, "google", "1", false); !errors.Is(err, ErrConsent) {
			t.Fatalf("без согласия: %v", err)
		}
		a, _ := s.Login(ctx, "google", "1", true)
		b, err := s.Login(ctx, "google", "1", false)
		if err != nil || a != b {
			t.Fatalf("повторный вход: %v %s %s", err, a, b)
		}
		token, err := s.NewSession(ctx, a, time.Hour)
		if err != nil {
			t.Fatal(err)
		}
		u, err := s.SessionUser(ctx, token)
		if err != nil || u.ID != a || !slices.Equal(u.Providers, []string{"google"}) {
			t.Fatalf("%+v %v", u, err)
		}
		var stored string
		s.db.QueryRow("SELECT token_hash FROM sessions").Scan(&stored)
		if stored == token {
			t.Fatal("в базе лежит сам токен")
		}
		old, _ := s.NewSession(ctx, a, -time.Hour)
		if _, err := s.SessionUser(ctx, old); !errors.Is(err, ErrNotFound) {
			t.Fatalf("просроченная сессия: %v", err)
		}
		if err := s.DeleteExpiredSessions(ctx); err != nil || count(t, s, "sessions") != 1 {
			t.Fatal("чистка сессий", err)
		}
		s.DeleteSession(ctx, token)
		if _, err := s.SessionUser(ctx, token); !errors.Is(err, ErrNotFound) {
			t.Fatalf("после выхода: %v", err)
		}
	})
}

func TestForeignKeys(t *testing.T) {
	each(t, func(t *testing.T, _ string, s *Store) {
		if _, err := s.db.Exec(`INSERT INTO sessions VALUES ('h', 'нет такого', 1)`); err == nil {
			t.Fatal("внешние ключи не проверяются")
		}
	})
}

func TestSyncMerge(t *testing.T) {
	each(t, func(t *testing.T, _ string, s *Store) {
		a, b := user(t, s, "a"), user(t, s, "b")
		cur := func(id string, at int64) *Current {
			return &Current{ID: id, UpdatedAt: at, Raw: json.RawMessage(fmt.Sprintf(`{"id":%q,"updatedAt":%d,"extra":1}`, id, at))}
		}
		r := sync(t, s, a, []string{"ayaal", "tuyaara"}, cur("c1", 10), cup("t1", 100, 5))
		if !slices.Equal(r.Accepted, []string{"t1"}) || len(r.Skipped) != 0 {
			t.Fatalf("%+v", r)
		}
		// Повтор ничего не удваивает, старый current не перетирает новый.
		r = sync(t, s, a, []string{"aisen", "ayaal"}, cur("c0", 9), cup("t1", 999, 5))
		if !slices.Equal(r.Accepted, []string{"t1"}) || count(t, s, "tournaments") != 1 || count(t, s, "matches") != 1 {
			t.Fatalf("%+v", r)
		}
		if !slices.Equal(r.Unlocked, []string{"ayaal", "tuyaara", "aisen"}) {
			t.Fatal(r.Unlocked)
		}
		if string(r.Current) != string(cur("c1", 10).Raw) {
			t.Fatal(string(r.Current))
		}
		if r = sync(t, s, a, nil, cur("c2", 11)); string(r.Current) != string(cur("c2", 11).Raw) {
			t.Fatal(string(r.Current))
		}
		// Пустая отправка возвращает сохранённое.
		if r = sync(t, s, a, nil, nil); r.Current == nil || len(r.Unlocked) != 3 {
			t.Fatalf("%+v", r)
		}
		// Законченный турнир перестаёт быть текущим.
		if r = sync(t, s, a, nil, nil, cup("c2", 50, 20)); r.Current != nil {
			t.Fatal(string(r.Current))
		}
		if r = sync(t, s, a, nil, cur("c2", 99)); r.Current != nil {
			t.Fatal("воскрес: " + string(r.Current))
		}
		// Брошенный турнир не возвращается, когда после него доигран другой.
		sync(t, s, a, nil, cur("old", 30))
		if r = sync(t, s, a, nil, nil, cup("next", 50, 40)); r.Current != nil {
			t.Fatal("вернулся: " + string(r.Current))
		}
		// Чужой id пропускается и не меняет владельца.
		r = sync(t, s, b, nil, nil, cup("t1", 5000, 1))
		if !slices.Equal(r.Skipped, []string{"t1"}) || len(r.Accepted) != 0 {
			t.Fatalf("%+v", r)
		}
		// Совпавший id поединка не валит отправку.
		dup := cup("t9", 1, 1)
		dup.Matches[0].ID = "t1-m1"
		sync(t, s, b, nil, nil, dup)
	})
}

// Пересчитать турнир когда-нибудь можно, только если сохранить всё, из чего он вышел.
func TestTournamentOriginIsStored(t *testing.T) {
	each(t, func(t *testing.T, _ string, s *Store) {
		a := user(t, s, "a")
		seed := int64(1<<32 - 1)
		full := cup("t1", 100, 5)
		full.Seed, full.Roster = &seed, []string{"ayaal", "aisen"}
		full.Matches[0].Bouts[0].Warnings, full.Matches[0].Bouts[0].Rules = [2]int{1, 0}, 3
		sync(t, s, a, nil, nil, full, cup("t2", 100, 6))

		var gotSeed sql.NullInt64
		var roster, bouts sql.NullString
		if err := s.db.QueryRow(`SELECT t.seed, t.roster, m.bouts FROM tournaments t JOIN matches m ON m.tournament_id = t.id WHERE t.id = 't1'`).Scan(&gotSeed, &roster, &bouts); err != nil {
			t.Fatal(err)
		}
		if gotSeed.Int64 != seed || roster.String != `["ayaal","aisen"]` || bouts.String != `[{"winner":0,"reason":"pulled","seconds":17,"warnings":[1,0],"rules":3}]` {
			t.Fatal(gotSeed, roster, bouts)
		}
		if err := s.db.QueryRow(`SELECT seed, roster FROM tournaments WHERE id = 't2'`).Scan(&gotSeed, &roster); err != nil || gotSeed.Valid || roster.Valid {
			t.Fatal(gotSeed, roster, err)
		}
	})
}

func TestLeaderboard(t *testing.T) {
	each(t, func(t *testing.T, _ string, s *Store) {
		ctx := context.Background()
		a, b := user(t, s, "a"), user(t, s, "b")
		s.SetNickname(ctx, a, "Эрэл")
		s.SetNickname(ctx, b, "Кюн")
		low := cup("a1", 100, 1)
		best := cup("a2", 900, 2)
		best.Fighter, best.Level = "dyuluur", "hard"
		same := cup("a3", 900, 3)
		small := cup("a4", 5000, 4)
		small.Size = 2
		lost := cup("b1", 400, 5)
		lost.Champion = false
		sync(t, s, a, nil, nil, low, best, same, small)
		sync(t, s, b, nil, nil, lost)

		got := board(t, s, "best")
		want := []Row{{1, "Эрэл", "dyuluur", "hard", 900, 2}, {2, "Кюн", "ayaal", "normal", 400, 5}}
		if !slices.Equal(got, want) {
			t.Fatalf("%+v", got)
		}
		w := board(t, s, "winners")
		if len(w) != 3 || w[0].FinishedAt != 3 || w[2].FinishedAt != 1 {
			t.Fatalf("%+v", w)
		}
		if r, _ := s.Leaderboard(ctx, "best", "women"); len(r) != 0 || r == nil {
			t.Fatalf("%#v", r)
		}
		for i := range 25 {
			sync(t, s, user(t, s, fmt.Sprint("u", i)), nil, nil, cup(fmt.Sprint("x", i), i, int64(100+i)))
		}
		if len(board(t, s, "best")) != 20 || len(board(t, s, "winners")) != 20 {
			t.Fatal("предел 20")
		}
	})
}

// Раньше запрос рос квадратично: 2000 турниров на Turso занимали полсекунды.
func TestLeaderboardStaysFast(t *testing.T) {
	each(t, func(t *testing.T, driver string, s *Store) {
		if driver != "turso" {
			t.Skip("медленным запрос был только на Turso")
		}
		for u := range 40 {
			var many []Tournament
			for i := range 50 {
				many = append(many, cup(fmt.Sprintf("u%d-%d", u, i), i, int64(i)))
			}
			sync(t, s, user(t, s, fmt.Sprint("u", u)), nil, nil, many...)
		}
		// Лучший из трёх: занятый компьютер не должен ронять тест.
		best := time.Hour
		for range 3 {
			began := time.Now()
			if got := board(t, s, "best"); len(got) != 20 || got[0].Score != 49 {
				t.Fatalf("%+v", got)
			}
			best = min(best, time.Since(began))
		}
		if best > 200*time.Millisecond {
			t.Fatalf("таблица строилась %v", best)
		}
		t.Log(best)
	})
}

// Страницы обязаны отдать всё ровно по разу, даже когда турниры закончены в одну миллисекунду.
func TestHistory(t *testing.T) {
	each(t, func(t *testing.T, _ string, s *Store) {
		ctx := context.Background()
		a, b := user(t, s, "a"), user(t, s, "b")
		seed := int64(7)
		var mine []Tournament
		for i := range 120 {
			c := cup(fmt.Sprintf("a%03d", i), i, int64(i/7))
			if i%2 == 0 { // остальные — как от прежней сборки
				c.Seed, c.Roster = &seed, []string{"ayaal", "aisen"}
				c.Matches[0].Bouts[0].Warnings, c.Matches[0].Bouts[0].Rules = [2]int{0, 1}, 1
			}
			second := c.Matches[0]
			second.ID, second.Stage = c.ID+"-m2", 2
			c.Matches = append(c.Matches, second)
			mine = append(mine, c)
		}
		if r := sync(t, s, a, nil, nil, mine...); r.Total != 120 {
			t.Fatal(r.Total)
		}
		if r := sync(t, s, b, nil, nil, cup("b1", 1, 3)); r.Total != 1 {
			t.Fatal(r.Total)
		}
		var got []Tournament
		var after Cursor
		for _, size := range []int{50, 50, 20, 0} {
			page, err := s.History(ctx, a, after, 50)
			if err != nil || len(page) != size || page == nil {
				t.Fatal(len(page), err)
			}
			got = append(got, page...)
			if size > 0 {
				after = Cursor{page[size-1].FinishedAt, page[size-1].ID}
			}
		}
		if !reflect.DeepEqual(got, mine) {
			t.Fatalf("%+v", got[:2])
		}
	})
}

func TestHistoryStaysFast(t *testing.T) {
	each(t, func(t *testing.T, _ string, s *Store) {
		a := user(t, s, "a")
		var many []Tournament
		for i := range MaxTournaments {
			many = append(many, cup(fmt.Sprintf("t%04d", i), i, int64(i)))
		}
		sync(t, s, a, nil, nil, many...)
		best := time.Hour
		for range 3 {
			began := time.Now()
			if page, err := s.History(context.Background(), a, Cursor{1000, ""}, 50); err != nil || len(page) != 50 {
				t.Fatal(len(page), err)
			}
			best = min(best, time.Since(began))
		}
		if best > 200*time.Millisecond {
			t.Fatalf("страница строилась %v", best)
		}
		t.Log(best)
	})
}

func TestDeleteUser(t *testing.T) {
	each(t, func(t *testing.T, _ string, s *Store) {
		a, b := user(t, s, "a"), user(t, s, "b")
		s.NewSession(context.Background(), a, time.Hour)
		sync(t, s, a, []string{"ayaal"}, nil, cup("t1", 1, 1))
		sync(t, s, b, nil, nil, cup("t2", 1, 1))
		if err := s.DeleteUser(context.Background(), a); err != nil {
			t.Fatal(err)
		}
		for table, n := range map[string]int{"users": 1, "identities": 1, "sessions": 0, "tournaments": 1, "matches": 1, "progress": 1} {
			if got := count(t, s, table); got != n {
				t.Errorf("%s: %d, ждали %d", table, got, n)
			}
		}
	})
}

// Копия делается при работающей базе, восстанавливается простым копированием
// файла и читается обоими движками.
func TestBackupRestore(t *testing.T) {
	each(t, func(t *testing.T, _ string, s *Store) {
		ctx := context.Background()
		a := user(t, s, "a")
		sync(t, s, a, []string{"ayaal"}, nil, cup("t1", 777, 1))
		dir := filepath.Join(t.TempDir(), "копии базы")
		day := time.Date(2026, 12, 23, 12, 0, 0, 0, time.UTC)
		path, err := s.Backup(ctx, dir, day, 2)
		if err != nil {
			t.Fatal(err)
		}
		sync(t, s, a, nil, nil, cup("t2", 1, 2)) // после копии

		for _, engine := range Drivers {
			restored := filepath.Join(t.TempDir(), "mas.db")
			copyFile(t, path, restored)
			r, err := Open(ctx, engine, restored)
			if err != nil {
				t.Fatal(engine, err)
			}
			rows := board(t, r, "best")
			if count(t, r, "tournaments") != 1 || len(rows) != 1 || rows[0].Score != 777 {
				t.Fatal(engine, rows)
			}
			var check string
			if err := r.db.QueryRow("PRAGMA integrity_check").Scan(&check); err != nil || check != "ok" {
				t.Fatal(engine, check, err)
			}
			r.Close()
		}

		if _, err := s.Backup(ctx, "a'b", day, 2); err == nil {
			t.Fatal("кавычка в пути должна отклоняться")
		}
		if again, err := s.Backup(ctx, dir, day, 2); err != nil || again != path {
			t.Fatal(again, err)
		}
		for i := 1; i <= 3; i++ {
			if _, err := s.Backup(ctx, dir, day.AddDate(0, 0, i), 2); err != nil {
				t.Fatal(err)
			}
		}
		left, _ := os.ReadDir(dir)
		names := []string{}
		for _, e := range left {
			if filepath.Ext(e.Name()) == ".db" {
				names = append(names, e.Name())
			}
		}
		if !slices.Equal(names, []string{"mas-20261225.db", "mas-20261226.db"}) {
			t.Fatal(names)
		}
	})
}

func copyFile(t *testing.T, from, to string) {
	t.Helper()
	in, err := os.Open(from)
	if err != nil {
		t.Fatal(err)
	}
	defer in.Close()
	out, err := os.Create(to)
	if err != nil {
		t.Fatal(err)
	}
	defer out.Close()
	if _, err := io.Copy(out, in); err != nil {
		t.Fatal(err)
	}
}

func TestUnknownDriver(t *testing.T) {
	if _, err := Open(context.Background(), "pg", filepath.Join(t.TempDir(), "x")); err == nil {
		t.Fatal("ждали ошибку")
	}
}

func TestCounters(t *testing.T) {
	each(t, func(t *testing.T, _ string, s *Store) {
		ctx := context.Background()
		for range 2 {
			if err := s.Count(ctx, "2026-10-24", "2026-12-24", "reel", []string{"open", "loaded"}); err != nil {
				t.Fatal(err)
			}
		}
		if err := s.Count(ctx, "2026-10-24", "2026-12-01", "", []string{"open"}); err != nil {
			t.Fatal(err)
		}
		got, err := s.Counters(ctx, "2026-12-20")
		want := []CounterRow{{"2026-12-24", "reel", "loaded", 2}, {"2026-12-24", "reel", "open", 2}}
		if err != nil || !slices.Equal(got, want) {
			t.Fatal(got, err)
		}
	})
}

func TestCounterTagsAreBounded(t *testing.T) {
	each(t, func(t *testing.T, _ string, s *Store) {
		ctx := context.Background()
		for i := range MaxTags + 2 {
			if err := s.Count(ctx, "2026-10-24", "2026-12-24", fmt.Sprintf("t%d", i), []string{"open"}); err != nil {
				t.Fatal(err)
			}
		}
		rows, _ := s.Counters(ctx, "2026-12-24")
		tags := map[string]int{}
		for _, r := range rows {
			tags[r.Tag] += r.N
		}
		if len(tags) != MaxTags+1 || tags["other"] != 2 {
			t.Fatal(len(tags), tags["other"])
		}
		// Знакомая метка и пустая проходят и после заполнения.
		s.Count(ctx, "2026-10-24", "2026-12-24", "t0", []string{"loaded"})
		s.Count(ctx, "2026-10-24", "2026-12-24", "", []string{"open"})
		rows, _ = s.Counters(ctx, "2026-12-24")
		if !slices.Contains(rows, CounterRow{"2026-12-24", "t0", "loaded", 1}) || !slices.Contains(rows, CounterRow{"2026-12-24", "", "open", 1}) {
			t.Fatal(rows)
		}
	})
}

func TestCounterTagsOfOldCohortsDoNotBlock(t *testing.T) {
	each(t, func(t *testing.T, _ string, s *Store) {
		ctx := context.Background()
		for i := range MaxTags {
			if err := s.Count(ctx, "2026-01-01", "2026-01-01", fmt.Sprintf("t%d", i), []string{"open"}); err != nil {
				t.Fatal(err)
			}
		}
		// Старая метка тоже проходит заново: знакомые ищутся только среди действующих когорт.
		for _, tag := range []string{"fresh", "t0"} {
			if err := s.Count(ctx, "2026-10-24", "2026-12-24", tag, []string{"open"}); err != nil {
				t.Fatal(err)
			}
		}
		rows, err := s.Counters(ctx, "2026-10-24")
		want := []CounterRow{{"2026-12-24", "fresh", "open", 1}, {"2026-12-24", "t0", "open", 1}}
		if err != nil || !slices.Equal(rows, want) {
			t.Fatal(rows, err)
		}
	})
}
