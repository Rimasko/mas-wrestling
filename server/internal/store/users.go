package store

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"time"
)

var (
	ErrNotFound = errors.New("не найдено")
	ErrConsent  = errors.New("нужно согласие на хранение данных")
)

type User struct {
	ID        string   `json:"id"`
	Nickname  string   `json:"nickname"`
	Providers []string `json:"providers"`
}

func randomHex(n int) string {
	b := make([]byte, n)
	rand.Read(b) // с Go 1.24 не возвращает ошибок
	return hex.EncodeToString(b)
}

// Login находит пользователя по способу входа или заводит нового. Новая запись
// появляется только с согласием; имя придуманное, настоящее не берём.
func (s *Store) Login(ctx context.Context, provider, subject string, consent bool) (string, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()

	var id string
	err = tx.QueryRowContext(ctx, `SELECT user_id FROM identities WHERE provider = ? AND subject = ?`, provider, subject).Scan(&id)
	if err == nil {
		return id, tx.Commit()
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	if !consent {
		return "", ErrConsent
	}
	var n [2]byte
	rand.Read(n[:])
	id = randomHex(16)
	now := time.Now().Unix()
	nickname := fmt.Sprintf("Игрок %04d", binary.BigEndian.Uint16(n[:])%10000)
	if _, err := tx.ExecContext(ctx, `INSERT INTO users (id, nickname, consent_at, created_at) VALUES (?, ?, ?, ?)`, id, nickname, now, now); err != nil {
		return "", err
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO identities (provider, subject, user_id) VALUES (?, ?, ?)`, provider, subject, id); err != nil {
		return "", err
	}
	return id, tx.Commit()
}

// В базе только хэш: украденная копия базы не даёт войти.
func hashToken(token string) string {
	h := sha256.Sum256([]byte(token))
	return hex.EncodeToString(h[:])
}

func (s *Store) NewSession(ctx context.Context, userID string, ttl time.Duration) (string, error) {
	token := randomHex(32)
	_, err := s.db.ExecContext(ctx, `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)`,
		hashToken(token), userID, time.Now().Add(ttl).Unix())
	return token, err
}

func (s *Store) SessionUser(ctx context.Context, token string) (User, error) {
	var u User
	err := s.db.QueryRowContext(ctx,
		`SELECT u.id, u.nickname FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?`,
		hashToken(token), time.Now().Unix()).Scan(&u.ID, &u.Nickname)
	if errors.Is(err, sql.ErrNoRows) {
		return u, ErrNotFound
	}
	if err != nil {
		return u, err
	}
	rows, err := s.db.QueryContext(ctx, `SELECT provider FROM identities WHERE user_id = ? ORDER BY provider`, u.ID)
	if err != nil {
		return u, err
	}
	defer rows.Close()
	u.Providers = []string{}
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err != nil {
			return u, err
		}
		u.Providers = append(u.Providers, p)
	}
	return u, rows.Err()
}

func (s *Store) DeleteSession(ctx context.Context, token string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash = ?`, hashToken(token))
	return err
}

func (s *Store) DeleteExpiredSessions(ctx context.Context) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM sessions WHERE expires_at <= ?`, time.Now().Unix())
	return err
}

func (s *Store) SetNickname(ctx context.Context, userID, nickname string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE users SET nickname = ? WHERE id = ?`, nickname, userID)
	return err
}

// DeleteUser убирает всё своё каскадом по внешним ключам.
func (s *Store) DeleteUser(ctx context.Context, userID string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM users WHERE id = ?`, userID)
	return err
}
