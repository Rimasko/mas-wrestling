package store

import (
	"context"
	"database/sql"
	"embed"
	"fmt"
	"io/fs"
	"log"
	"path"
	"strconv"
	"strings"
	"time"
)

// Миграции только добавляют: новая колонка допускает NULL или имеет DEFAULT. Тогда
// прежний сервер работает с новой базой, и откат не требует трогать данные.
// Изданный файл не правим: на рабочей базе он уже выполнен и второй раз не пойдёт.
//
//go:embed migrations/*.sql
var migrations embed.FS

// migrate выполняет миграции новее базы, каждую в своей транзакции. Первая состоит из
// CREATE TABLE IF NOT EXISTS, поэтому подходит и базе, созданной до появления версий.
func migrate(ctx context.Context, db *sql.DB, files fs.FS) error {
	if _, err := db.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)`); err != nil {
		return fmt.Errorf("версия базы: %w", err)
	}
	var have int
	if err := db.QueryRowContext(ctx, `SELECT COALESCE(MAX(version), 0) FROM schema_version`).Scan(&have); err != nil {
		return fmt.Errorf("версия базы: %w", err)
	}
	names, err := fs.Glob(files, "migrations/*.sql") // по алфавиту, то есть по номеру
	if err != nil {
		return err
	}
	last := 0
	for _, name := range names {
		prefix, _, _ := strings.Cut(path.Base(name), "_")
		if last, err = strconv.Atoi(prefix); err != nil {
			return fmt.Errorf("миграция %s: имя должно начинаться с номера", name)
		}
		if last <= have {
			continue
		}
		if err := apply(ctx, db, files, name, last); err != nil {
			return fmt.Errorf("миграция %s: %w", name, err)
		}
	}
	if have > last {
		log.Printf("база версии %d новее сервера (%d): работаем, миграции только добавляют", have, last)
	}
	return nil
}

func apply(ctx context.Context, db *sql.DB, files fs.FS, name string, version int) error {
	raw, err := fs.ReadFile(files, name)
	if err != nil {
		return err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, q := range strings.Split(string(raw), ";") {
		if strings.TrimSpace(q) == "" {
			continue
		}
		if _, err := tx.ExecContext(ctx, q); err != nil {
			return err
		}
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO schema_version (version, applied_at) VALUES (?, ?)`, version, time.Now().Unix()); err != nil {
		return err
	}
	return tx.Commit()
}
