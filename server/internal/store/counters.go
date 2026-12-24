package store

import (
	"context"
	"database/sql"
	"errors"
)

// MaxTags — сколько разных меток храним: чужие запросы не должны раздувать базу.
const MaxTags = 200

// otherTag собирает всё сверх предела и сам в предел не входит.
const otherTag = "other"

type CounterRow struct {
	Cohort, Tag, Event string
	N                  int
}

// Count прибавляет по единице каждому событию. Одна транзакция, чтобы оборванный
// запрос не посчитал половину: клиент пришлёт всё заново. since — самая старая когорта,
// которую ещё принимают: по ней и считается предел меток.
func (s *Store) Count(ctx context.Context, since, cohort, tag string, events []string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	if tag, err = boundTag(ctx, tx, since, tag); err != nil {
		return err
	}
	for _, e := range events {
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO counters (cohort, tag, event, n) VALUES (?, ?, ?, 1) ON CONFLICT (cohort, tag, event) DO UPDATE SET n = n + 1`,
			cohort, tag, e); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// boundTag оставляет пустую и знакомую метку, а новую принимает, пока есть место.
// Смотрит только на когорты не старше since: иначе кто угодно, заняв все места один раз,
// навсегда оставил бы новые ссылки без метки.
func boundTag(ctx context.Context, tx *sql.Tx, since, tag string) (string, error) {
	if tag == "" || tag == otherTag {
		return tag, nil
	}
	var known int
	err := tx.QueryRowContext(ctx, `SELECT 1 FROM counters WHERE cohort >= ? AND tag = ? LIMIT 1`, since, tag).Scan(&known)
	if err == nil {
		return tag, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	var n int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(DISTINCT tag) FROM counters WHERE cohort >= ? AND tag <> '' AND tag <> ?`, since, otherTag).Scan(&n); err != nil {
		return "", err
	}
	if n >= MaxTags {
		return otherTag, nil
	}
	return tag, nil
}

// Counters возвращает суммы когорт не старше since, свежие первыми.
func (s *Store) Counters(ctx context.Context, since string) ([]CounterRow, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT cohort, tag, event, n FROM counters WHERE cohort >= ? ORDER BY cohort DESC, tag, event`, since)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []CounterRow{}
	for rows.Next() {
		var r CounterRow
		if err := rows.Scan(&r.Cohort, &r.Tag, &r.Event, &r.N); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}
