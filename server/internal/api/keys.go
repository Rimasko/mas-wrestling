package api

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"

	"github.com/go-jose/go-jose/v4"
)

// knownKeys убирает из списка ключей провайдера те, которых не знает go-jose. Один незнакомый ключ
// (у Telegram это secp256k1) иначе делает негодным весь список, и не проходит ни один вход.
// Проверку подписи это не ослабляет: токен, подписанный убранным ключом, не примется.
type knownKeys struct{ next http.RoundTripper }

func (k knownKeys) RoundTrip(r *http.Request) (*http.Response, error) {
	res, err := k.next.RoundTrip(r)
	if err != nil || res.StatusCode != http.StatusOK {
		return res, err
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	var all struct {
		Keys []json.RawMessage `json:"keys"`
	}
	if json.Unmarshal(body, &all) == nil {
		known := []json.RawMessage{}
		for _, raw := range all.Keys {
			var key jose.JSONWebKey
			if key.UnmarshalJSON(raw) == nil {
				known = append(known, raw)
			}
		}
		if body, err = json.Marshal(map[string]any{"keys": known}); err != nil {
			return nil, err
		}
	}
	res.Body, res.ContentLength = io.NopCloser(bytes.NewReader(body)), int64(len(body))
	res.Header.Del("Content-Length")
	return res, nil
}

// tokenShape описывает токен для журнала: без самого токена, номера игрока и имени.
func tokenShape(raw, issuer string) string {
	parts := strings.Split(raw, ".")
	if len(parts) != 3 {
		return fmt.Sprintf("не JWT, частей %d", len(parts))
	}
	read := func(part string) map[string]any {
		var m map[string]any
		if b, err := base64.RawURLEncoding.DecodeString(part); err == nil {
			json.Unmarshal(b, &m)
		}
		return m
	}
	head, claims := read(parts[0]), read(parts[1])
	alg, _ := head["alg"].(string)
	if len(alg) > 10 {
		alg = "?"
	}
	return fmt.Sprintf("alg=%q aud=%T iss верный=%t sub есть=%t", alg, claims["aud"], claims["iss"] == issuer, claims["sub"] != nil)
}
