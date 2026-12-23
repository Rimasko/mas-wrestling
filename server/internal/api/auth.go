package api

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"golang.org/x/oauth2"

	"mas/server/internal/store"
)

// Provider — настройка одного способа входа. По умолчанию выключен: юридический
// вопрос о том, какие кнопки разрешены, не решён.
type Provider struct {
	Enabled      bool
	ClientID     string
	ClientSecret string
	// Адреса провайдера; пустые — настоящие. Подменяются в тестах.
	Issuer, AuthURL, TokenURL, JWKSURL, InfoURL string
}

func (p Provider) or(issuer, auth, token, jwks, info string) Provider {
	for _, f := range []struct {
		v   *string
		def string
	}{{&p.Issuer, issuer}, {&p.AuthURL, auth}, {&p.TokenURL, token}, {&p.JWKSURL, jwks}, {&p.InfoURL, info}} {
		if *f.v == "" {
			*f.v = f.def
		}
	}
	return p
}

type authenticators struct {
	http             *http.Client
	google, telegram *oidc.IDTokenVerifier
	yandexCfg        *oauth2.Config
	telegramCfg      *oauth2.Config
	yandexInfo       string
	telegramIssuer   string
}

func newAuthenticators(cfg Config) authenticators {
	a := authenticators{http: &http.Client{Timeout: 10 * time.Second}}
	keys := &http.Client{Timeout: a.http.Timeout, Transport: knownKeys{http.DefaultTransport}}
	ctx := oidc.ClientContext(context.Background(), keys)
	// Ключи скачиваются при первой проверке: запуск не зависит от чужой сети.
	verifier := func(p Provider) *oidc.IDTokenVerifier {
		return oidc.NewVerifier(p.Issuer, oidc.NewRemoteKeySet(ctx, p.JWKSURL), &oidc.Config{
			ClientID:             p.ClientID,
			SupportedSigningAlgs: []string{oidc.RS256, oidc.ES256, oidc.EdDSA},
		})
	}
	oauth := func(name string, p Provider, scopes ...string) *oauth2.Config {
		return &oauth2.Config{
			ClientID: p.ClientID, ClientSecret: p.ClientSecret, Scopes: scopes,
			Endpoint:    oauth2.Endpoint{AuthURL: p.AuthURL, TokenURL: p.TokenURL, AuthStyle: oauth2.AuthStyleInHeader},
			RedirectURL: cfg.PublicURL.Scheme + "://" + cfg.PublicURL.Host + "/api/auth/" + name + "/callback",
		}
	}
	if cfg.Google.Enabled {
		a.google = verifier(cfg.Google.or("https://accounts.google.com", "", "", "https://www.googleapis.com/oauth2/v3/certs", ""))
	}
	if cfg.Yandex.Enabled {
		p := cfg.Yandex.or("", "https://oauth.yandex.ru/authorize", "https://oauth.yandex.ru/token", "", "https://login.yandex.ru/info?format=json")
		a.yandexCfg, a.yandexInfo = oauth("yandex", p), p.InfoURL
	}
	if cfg.Telegram.Enabled {
		p := cfg.Telegram.or("https://oauth.telegram.org", "https://oauth.telegram.org/auth", "https://oauth.telegram.org/token",
			"https://oauth.telegram.org/.well-known/jwks.json", "")
		a.telegram, a.telegramCfg, a.telegramIssuer = verifier(p), oauth("telegram", p, "openid"), p.Issuer
	}
	return a
}

// Выключенный способ входа не имеет даже адреса.
func (s *Server) authRoutes(mux *http.ServeMux) {
	if s.cfg.Google.Enabled {
		mux.HandleFunc("POST /api/auth/google", s.limited("auth", 20, s.googleLogin))
	}
	if s.cfg.Yandex.Enabled {
		s.redirectRoutes(mux, "yandex", s.auth.yandexCfg, s.yandexSubject)
	}
	if s.cfg.Telegram.Enabled {
		s.redirectRoutes(mux, "telegram", s.auth.telegramCfg, s.telegramSubject)
	}
	if s.cfg.DevAuth {
		mux.HandleFunc("POST /api/auth/dev", s.devLogin)
	}
}

// login заводит сессию для проверенного пользователя провайдера.
func (s *Server) login(w http.ResponseWriter, r *http.Request, provider, subject string, consent bool) error {
	id, err := s.store.Login(r.Context(), provider, subject, consent)
	if err != nil {
		return err
	}
	return s.startSession(r.Context(), w, id)
}

func (s *Server) finishJSON(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, store.ErrConsent):
		fail(w, http.StatusForbidden, "consent")
	case err != nil:
		internal(w, r, err)
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}

func (s *Server) googleLogin(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Credential string `json:"credential"`
		Consent    bool   `json:"consent"`
	}
	if !decode(w, r, &q) {
		return
	}
	// Подпись, iss, aud и exp проверяет библиотека. CSRF закрыт проверкой Origin.
	token, err := s.auth.google.Verify(r.Context(), q.Credential)
	if err != nil || token.Subject == "" {
		fail(w, http.StatusUnauthorized, "token")
		return
	}
	s.finishJSON(w, r, s.login(w, r, "google", token.Subject, q.Consent))
}

const flowCookie = "mas_oauth"

func random() string {
	b := make([]byte, 24)
	rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

type subjectFunc func(ctx context.Context, token *oauth2.Token) (string, error)

// redirectRoutes — вход с переходом: state и PKCE лежат в cookie того же браузера.
func (s *Server) redirectRoutes(mux *http.ServeMux, name string, cfg *oauth2.Config, subject subjectFunc) {
	path := "/api/auth/" + name
	mux.HandleFunc("GET "+path+"/start", s.limited("auth", 20, func(w http.ResponseWriter, r *http.Request) {
		// Согласие едет в адресе, поэтому чужая ссылка не должна начинать вход за игрока.
		if r.Header.Get("Sec-Fetch-Site") == "cross-site" {
			fail(w, http.StatusForbidden, "origin")
			return
		}
		state, verifier, consent := random(), oauth2.GenerateVerifier(), "0"
		if r.URL.Query().Get("consent") == "1" {
			consent = "1"
		}
		http.SetCookie(w, s.cookie(flowCookie, strings.Join([]string{name, state, verifier, consent}, "."), "/api/auth", 600))
		http.Redirect(w, r, cfg.AuthCodeURL(state, oauth2.S256ChallengeOption(verifier)), http.StatusFound)
	}))
	mux.HandleFunc("GET "+path+"/callback", s.limited("auth", 20, func(w http.ResponseWriter, r *http.Request) {
		back := func(result string) { http.Redirect(w, r, "/?login="+result, http.StatusFound) }
		c, err := r.Cookie(flowCookie)
		if err != nil {
			back("error")
			return
		}
		// Одна попытка на один переход.
		http.SetCookie(w, s.cookie(flowCookie, "", "/api/auth", -1))
		parts := strings.Split(c.Value, ".")
		q := r.URL.Query()
		if len(parts) != 4 || parts[0] != name || q.Get("code") == "" ||
			subtle.ConstantTimeCompare([]byte(parts[1]), []byte(q.Get("state"))) != 1 {
			back("error")
			return
		}
		ctx := context.WithValue(r.Context(), oauth2.HTTPClient, s.auth.http)
		token, err := cfg.Exchange(ctx, q.Get("code"), oauth2.VerifierOption(parts[2]))
		if err != nil {
			// Сам текст ошибки не пишем: в нём ответ провайдера, возможно с токенами.
			log.Printf("вход %s: не удался обмен кода", name)
			back("error")
			return
		}
		sub, err := subject(ctx, token)
		if err != nil {
			log.Printf("вход %s: ответ провайдера не прошёл проверку", name)
			back("error")
			return
		}
		switch err := s.login(w, r, name, sub, parts[3] == "1"); {
		case errors.Is(err, store.ErrConsent):
			back("consent")
		case err != nil:
			log.Printf("вход %s: %v", name, err)
			back("error")
		default:
			back("ok")
		}
	}))
}

var errToken = errors.New("токен не принят")

func (s *Server) telegramSubject(ctx context.Context, token *oauth2.Token) (string, error) {
	raw, _ := token.Extra("id_token").(string)
	id, err := s.auth.telegram.Verify(ctx, raw)
	if err != nil || id.Subject == "" {
		// Причину знает только библиотека; данных игрока в её тексте нет, но он бывает длинным.
		reason := []rune(fmt.Sprint(err))
		log.Printf("вход telegram: %s; %s", tokenShape(raw, s.auth.telegramIssuer), string(reason[:min(len(reason), 200)]))
		return "", errToken
	}
	return id.Subject, nil
}

func (s *Server) yandexSubject(ctx context.Context, token *oauth2.Token) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.auth.yandexInfo, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "OAuth "+token.AccessToken)
	res, err := s.auth.http.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	var info struct {
		ID       string `json:"id"`
		ClientID string `json:"client_id"`
	}
	// client_id — аналог aud: токен, выданный другому приложению, не подходит.
	if res.StatusCode != http.StatusOK || json.NewDecoder(res.Body).Decode(&info) != nil ||
		info.ID == "" || info.ClientID != s.cfg.Yandex.ClientID {
		return "", errToken
	}
	return info.ID, nil
}

// IsLoopback — слушает ли сервер только эту машину.
func IsLoopback(hostport string) bool {
	host, _, err := net.SplitHostPort(hostport)
	if err != nil {
		host = hostport
	}
	host = strings.Trim(host, "[]")
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

// devLogin — заглушка для разработки: пускает под любым именем без провайдера.
func (s *Server) devLogin(w http.ResponseWriter, r *http.Request) {
	// За прокси на той же машине адрес тоже локальный, поэтому смотрим и Host.
	if !IsLoopback(r.RemoteAddr) || !IsLoopback(r.Host) || r.Header.Get("X-Forwarded-For") != "" {
		fail(w, http.StatusForbidden, "local_only")
		return
	}
	var q struct {
		Subject string `json:"subject"`
		Consent bool   `json:"consent"`
	}
	if !decode(w, r, &q) {
		return
	}
	if !idPattern.MatchString(q.Subject) {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	s.finishJSON(w, r, s.login(w, r, "dev", q.Subject, q.Consent))
}
