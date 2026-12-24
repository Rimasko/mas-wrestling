// Пакет store — база. Только database/sql и общий для SQLite и Turso SQL:
// переход между движками должен сводиться к смене настройки.
package store

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite"
	_ "turso.tech/database/tursogo"
)

// Drivers — допустимые значения настройки и они же имена драйверов database/sql.
var Drivers = []string{"turso", "sqlite"}

type Store struct{ db *sql.DB }

// connector выполняет PRAGMA на каждом новом соединении: foreign_keys действует
// только на соединение, а пул вправе открыть его заново в любой момент.
type connector struct {
	drv driver.Driver
	dsn string
}

func (c connector) Driver() driver.Driver { return c.drv }

func (c connector) Connect(ctx context.Context) (driver.Conn, error) {
	conn, err := c.drv.Open(c.dsn)
	if err != nil {
		return nil, err
	}
	ex, ok := conn.(driver.ExecerContext)
	if !ok {
		conn.Close()
		return nil, errors.New("драйвер не умеет ExecContext")
	}
	for _, q := range []string{"PRAGMA foreign_keys = ON", "PRAGMA busy_timeout = 5000"} {
		if _, err := ex.ExecContext(ctx, q, nil); err != nil {
			conn.Close()
			return nil, fmt.Errorf("%s: %w", q, err)
		}
	}
	return conn, nil
}

// Open открывает файл базы выбранным драйвером и доводит его таблицы до нынешней версии.
func Open(ctx context.Context, driverName, path string) (*Store, error) {
	if driverName != "turso" && driverName != "sqlite" {
		return nil, fmt.Errorf("неизвестный драйвер базы %q: нужен turso или sqlite", driverName)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, err
	}
	probe, err := sql.Open(driverName, path)
	if err != nil {
		return nil, err
	}
	drv := probe.Driver()
	probe.Close()

	db := sql.OpenDB(connector{drv: drv, dsn: path})
	// Одно соединение: нагрузка мала, зато записи не спорят за блокировку.
	db.SetMaxOpenConns(1)
	if err := migrate(ctx, db, migrations); err != nil {
		db.Close()
		return nil, err
	}
	return &Store{db: db}, nil
}

func (s *Store) Close() error { return s.db.Close() }
