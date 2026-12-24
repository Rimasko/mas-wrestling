package store

import (
	"context"
	"database/sql"
	"io/fs"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"testing/fstest"
)

func execAll(t *testing.T, db *sql.DB, sqls ...string) {
	t.Helper()
	for _, q := range sqls {
		if strings.TrimSpace(q) == "" {
			continue
		}
		if _, err := db.Exec(q); err != nil {
			t.Fatal(q, err)
		}
	}
}

func initSQL(t *testing.T) string {
	t.Helper()
	raw, err := fs.ReadFile(migrations, "migrations/0001_init.sql")
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

// legacy — база, какой она была до миграций: таблицы и данные есть, номера версии нет.
func legacy(t *testing.T, driver string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "mas.db")
	db, err := sql.Open(driver, path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	execAll(t, db, strings.Split(initSQL(t), ";")...)
	execAll(t, db,
		`INSERT INTO users VALUES ('u1', 'Эрэл', 1, 1)`,
		`INSERT INTO tournaments (id, user_id, division, size, level, fighter, champion, replay_used, score, finished_at)
			VALUES ('t1', 'u1', 'men', 8, 'normal', 'ayaal', 1, 0, 1404, 5)`)
	return path
}

func rawBase(t *testing.T, driver string) *sql.DB {
	t.Helper()
	db, err := sql.Open(driver, filepath.Join(t.TempDir(), "mas.db"))
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	t.Cleanup(func() { db.Close() })
	return db
}

// Рабочая база создана до миграций: таблицы есть, номера нет.
func TestOpenLegacyBase(t *testing.T) {
	for _, d := range Drivers {
		t.Run(d, func(t *testing.T) {
			path := legacy(t, d)
			for range 2 { // второй запуск ничего не повторяет
				s, err := Open(context.Background(), d, path)
				if err != nil {
					t.Fatal(err)
				}
				if count(t, s, "tournaments") != 1 || count(t, s, "users") != 1 {
					t.Fatal("данные пропали")
				}
				files, _ := fs.Glob(migrations, "migrations/*.sql")
				if count(t, s, "schema_version") != len(files) {
					t.Fatal("записаны не все миграции")
				}
				if rows := board(t, s, "best"); len(rows) != 1 || rows[0].Score != 1404 {
					t.Fatal(rows)
				}
				s.Close()
			}
		})
	}
}

// Оборванная миграция не должна оставлять базу наполовину изменённой.
func TestMigrationIsAtomic(t *testing.T) {
	for _, d := range Drivers {
		t.Run(d, func(t *testing.T) {
			ctx, db := context.Background(), rawBase(t, d)
			files := fstest.MapFS{
				"migrations/0001_init.sql":  {Data: []byte(initSQL(t))},
				"migrations/0002_extra.sql": {Data: []byte("CREATE TABLE extra (x INTEGER); INSERT INTO nowhere VALUES (1);")},
			}
			if err := migrate(ctx, db, files); err == nil || !strings.Contains(err.Error(), "0002_extra.sql") {
				t.Fatal("ждали ошибку с именем файла:", err)
			}
			var n int
			if db.QueryRow("SELECT COUNT(*) FROM extra").Scan(&n) == nil {
				t.Fatal("таблица из неудачной миграции осталась")
			}
			if err := db.QueryRow("SELECT MAX(version) FROM schema_version").Scan(&n); err != nil || n != 1 {
				t.Fatal(n, err)
			}
			files["migrations/0002_extra.sql"].Data = []byte("CREATE TABLE extra (x INTEGER);")
			if err := migrate(ctx, db, files); err != nil {
				t.Fatal(err)
			}
			if err := db.QueryRow("SELECT COUNT(*) FROM extra").Scan(&n); err != nil {
				t.Fatal(err)
			}
		})
	}
}

// Откат: прежний сервер запускается на базе, которую уже изменил новый, и пишет в неё.
func TestNewerBaseStillOpens(t *testing.T) {
	for _, d := range Drivers {
		t.Run(d, func(t *testing.T) {
			ctx, path := context.Background(), legacy(t, d)
			s, err := Open(ctx, d, path)
			if err != nil {
				t.Fatal(err)
			}
			execAll(t, s.db, `ALTER TABLE tournaments ADD COLUMN later TEXT`, `INSERT INTO schema_version VALUES (9000, 1)`)
			s.Close()
			if s, err = Open(ctx, d, path); err != nil {
				t.Fatal(err)
			}
			defer s.Close()
			if r := sync(t, s, "u1", nil, nil, cup("t2", 100, 6)); len(r.Accepted) != 1 || count(t, s, "tournaments") != 2 {
				t.Fatalf("%+v", r)
			}
		})
	}
}

func TestMigrationNames(t *testing.T) {
	files, err := fs.ReadDir(migrations, "migrations")
	if err != nil || len(files) == 0 {
		t.Fatal(files, err)
	}
	for i, f := range files {
		if !regexp.MustCompile(`^\d{4}_[a-z0-9_]+\.sql$`).MatchString(f.Name()) {
			t.Error("имя не по образцу:", f.Name())
		}
		if n, _ := strconv.Atoi(f.Name()[:4]); n != i+1 {
			t.Error("номера идут не подряд:", f.Name())
		}
	}
}
