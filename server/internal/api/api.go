// Пакет api — HTTP: таблицы, аккаунт, перенос прогресса, вход и создание комнат.
package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"runtime/debug"
	"slices"
	"strings"
	"sync"
	"time"

	"golang.org/x/time/rate"

	"mas/server/internal/game"
	"mas/server/internal/rooms"
	"mas/server/internal/store"
)

const (
	maxBody       = 64 << 10
	sessionCookie = "mas_session"
	sessionTTL    = 90 * 24 * time.Hour
)

type Config struct {
	PublicURL  *url.URL // адрес сайта: по нему проверяется Origin и строится redirect_uri
	Origins    []string // дополнительные, например Vite при разработке
	TrustProxy bool     // брать адрес клиента из X-Forwarded-For
	Echo       bool
	Google     Provider
	Yandex     Provider
	Telegram   Provider
	DevAuth    bool
	StatsToken string // ключ отчёта о событиях; пусто — отчёта нет
}

type Server struct {
	cfg   Config
	store *store.Store
	hub   *rooms.Hub
	auth  authenticators

	mu      sync.Mutex
	limits  map[string]*rate.Limiter
	cleared time.Time
}

func New(cfg Config, st *store.Store, hub *rooms.Hub) *Server {
	return &Server{cfg: cfg, store: st, hub: hub, auth: newAuthenticators(cfg), limits: map[string]*rate.Limiter{}}
}

func (s *Server) origin() string { return s.cfg.PublicURL.Scheme + "://" + s.cfg.PublicURL.Host }

// Secure нельзя только на localhost по HTTP: иначе браузер не сохранит cookie.
func (s *Server) secureCookie() bool { return s.cfg.PublicURL.Scheme == "https" }

// Routes добавляет обработчики API и WebSocket.
func (s *Server) Routes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/config", s.config)
	mux.HandleFunc("GET /api/leaderboard", s.leaderboard)
	mux.HandleFunc("GET /api/me", s.me)
	mux.HandleFunc("PATCH /api/me", s.rename)
	mux.HandleFunc("DELETE /api/me", s.deleteMe)
	mux.HandleFunc("POST /api/sync", s.sync)
	mux.HandleFunc("GET /api/tournaments", s.limited("history", 60, s.history))
	mux.HandleFunc("POST /api/logout", s.logout)
	mux.HandleFunc("POST /api/rooms", s.limited("rooms", 10, s.createRoom))
	mux.HandleFunc("GET /api/rooms", s.limited("list", 60, s.listRooms))
	// Свой лимит: за одним мобильным адресом много игроков.
	mux.HandleFunc("POST "+eventsPath, s.limited("events", 300, s.count))
	if s.cfg.StatsToken != "" {
		mux.HandleFunc("GET /api/stats", s.limited("stats", 30, s.stats))
	}
	s.authRoutes(mux)
	mux.HandleFunc("GET /ws/room", s.limited("ws", 60, s.hub.ServeHTTP))
	if s.cfg.Echo {
		echo := rooms.Echo(s.originHosts(), 50, 10*time.Minute)
		mux.HandleFunc("GET /ws/echo", s.limited("ws", 60, echo.ServeHTTP))
	}
	mux.HandleFunc("/api/", func(w http.ResponseWriter, _ *http.Request) { fail(w, http.StatusNotFound, "not_found") })
}

func (s *Server) originHosts() []string {
	hosts := []string{s.cfg.PublicURL.Host}
	for _, o := range s.cfg.Origins {
		if u, err := url.Parse(o); err == nil {
			hosts = append(hosts, u.Host)
		}
	}
	return hosts
}

// Wrap — общее для всех ответов: паника, предел тела и защита от CSRF.
func (s *Server) Wrap(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			// Свой перехват: стандартный пишет в лог адрес клиента.
			if p := recover(); p != nil {
				log.Printf("паника в %s %s: %v\n%s", r.Method, r.URL.Path, p, debug.Stack())
				fail(w, http.StatusInternalServerError, "internal")
			}
		}()
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			h.Set("Cache-Control", "no-store")
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			// SameSite=Lax не защищает от соседних поддоменов, поэтому сверяем Origin.
			if o := r.Header.Get("Origin"); o != s.origin() && !slices.Contains(s.cfg.Origins, o) {
				fail(w, http.StatusForbidden, "origin")
				return
			}
			// События не расходуют общий лимит, иначе счётчик мешал бы переносу прогресса.
			counted := r.Method == http.MethodPost && r.URL.Path == eventsPath
			if !counted && !s.allow("write", clientIP(r, s.cfg.TrustProxy), 60) {
				fail(w, http.StatusTooManyRequests, "rate")
				return
			}
			r.Body = http.MaxBytesReader(w, r.Body, maxBody)
		}
		next.ServeHTTP(w, r)
	})
}

// allow — не больше perMinute обращений с адреса. Адреса живут только в памяти.
func (s *Server) allow(kind, ip string, perMinute int) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if time.Since(s.cleared) > 10*time.Minute {
		clear(s.limits)
		s.cleared = time.Now()
	}
	key := kind + " " + ip
	l := s.limits[key]
	if l == nil {
		l = rate.NewLimiter(rate.Limit(float64(perMinute)/60), perMinute)
		s.limits[key] = l
	}
	return l.Allow()
}

func (s *Server) limited(kind string, perMinute int, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.allow(kind, clientIP(r, s.cfg.TrustProxy), perMinute) {
			fail(w, http.StatusTooManyRequests, "rate")
			return
		}
		next(w, r)
	}
}

// clientIP — ключ для лимитов. У IPv6 это сеть /64: внутри неё адреса ничего не стоят.
func clientIP(r *http.Request, trustProxy bool) string {
	raw := rawIP(r, trustProxy)
	ip, err := netip.ParseAddr(raw)
	if err != nil {
		return raw
	}
	ip = ip.Unmap().WithZone("")
	if ip.Is6() {
		if p, err := ip.Prefix(64); err == nil {
			return p.String()
		}
	}
	return ip.String()
}

func rawIP(r *http.Request, trustProxy bool) string {
	if trustProxy {
		// Последний адрес дописал наш прокси, остальное клиент мог подделать.
		if f := r.Header.Values("X-Forwarded-For"); len(f) > 0 {
			parts := strings.Split(f[len(f)-1], ",")
			return strings.TrimSpace(parts[len(parts)-1])
		}
	}
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	return host
}

func reply(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, status int, code string) {
	reply(w, status, map[string]string{"error": code})
}

func internal(w http.ResponseWriter, r *http.Request, err error) {
	log.Printf("%s %s: %v", r.Method, r.URL.Path, err)
	fail(w, http.StatusInternalServerError, "internal")
}

// decode читает один JSON-объект из тела; сам отвечает об ошибке.
func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	dec := json.NewDecoder(r.Body)
	err := dec.Decode(v)
	if err == nil {
		// Лишнее после объекта — тоже ошибка.
		if _, err = dec.Token(); err == io.EOF {
			return true
		}
	}
	var big *http.MaxBytesError
	if errors.As(err, &big) {
		fail(w, http.StatusRequestEntityTooLarge, "too_large")
	} else {
		fail(w, http.StatusBadRequest, "bad_request")
	}
	return false
}

// user — вошедший пользователь; иначе отвечает 401.
func (s *Server) user(w http.ResponseWriter, r *http.Request) (store.User, bool) {
	c, err := r.Cookie(sessionCookie)
	if err != nil {
		fail(w, http.StatusUnauthorized, "unauthorized")
		return store.User{}, false
	}
	u, err := s.store.SessionUser(r.Context(), c.Value)
	if errors.Is(err, store.ErrNotFound) {
		fail(w, http.StatusUnauthorized, "unauthorized")
		return u, false
	}
	if err != nil {
		internal(w, r, err)
		return u, false
	}
	return u, true
}

func (s *Server) cookie(name, value, path string, maxAge int) *http.Cookie {
	return &http.Cookie{
		Name: name, Value: value, Path: path, MaxAge: maxAge,
		HttpOnly: true, Secure: s.secureCookie(), SameSite: http.SameSiteLaxMode,
	}
}

func (s *Server) startSession(ctx context.Context, w http.ResponseWriter, userID string) error {
	token, err := s.store.NewSession(ctx, userID, sessionTTL)
	if err != nil {
		return err
	}
	http.SetCookie(w, s.cookie(sessionCookie, token, "/", int(sessionTTL.Seconds())))
	return nil
}

func (s *Server) config(w http.ResponseWriter, _ *http.Request) {
	out := struct {
		Providers      []string `json:"providers"`
		GoogleClientID string   `json:"googleClientId,omitempty"`
	}{Providers: []string{}}
	if s.cfg.Google.Enabled {
		out.Providers = append(out.Providers, "google")
		out.GoogleClientID = s.cfg.Google.ClientID
	}
	if s.cfg.Yandex.Enabled {
		out.Providers = append(out.Providers, "yandex")
	}
	if s.cfg.Telegram.Enabled {
		out.Providers = append(out.Providers, "telegram")
	}
	if s.cfg.DevAuth {
		out.Providers = append(out.Providers, "dev")
	}
	reply(w, http.StatusOK, out)
}

func (s *Server) leaderboard(w http.ResponseWriter, r *http.Request) {
	board, division := r.URL.Query().Get("board"), r.URL.Query().Get("division")
	if (board != "best" && board != "winners") || !game.Division(division) {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	rows, err := s.store.Leaderboard(r.Context(), board, division)
	if err != nil {
		internal(w, r, err)
		return
	}
	reply(w, http.StatusOK, map[string]any{"rows": rows})
}

func (s *Server) me(w http.ResponseWriter, r *http.Request) {
	if u, ok := s.user(w, r); ok {
		reply(w, http.StatusOK, u)
	}
}

func (s *Server) rename(w http.ResponseWriter, r *http.Request) {
	u, ok := s.user(w, r)
	if !ok {
		return
	}
	var q struct {
		Nickname string `json:"nickname"`
	}
	if !decode(w, r, &q) {
		return
	}
	name, ok := game.CleanName(q.Nickname)
	if !ok {
		fail(w, http.StatusBadRequest, "nickname")
		return
	}
	if err := s.store.SetNickname(r.Context(), u.ID, name); err != nil {
		internal(w, r, err)
		return
	}
	u.Nickname = name
	reply(w, http.StatusOK, u)
}

func (s *Server) deleteMe(w http.ResponseWriter, r *http.Request) {
	u, ok := s.user(w, r)
	if !ok {
		return
	}
	if err := s.store.DeleteUser(r.Context(), u.ID); err != nil {
		internal(w, r, err)
		return
	}
	http.SetCookie(w, s.cookie(sessionCookie, "", "/", -1))
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(sessionCookie); err == nil {
		if err := s.store.DeleteSession(r.Context(), c.Value); err != nil {
			internal(w, r, err)
			return
		}
	}
	http.SetCookie(w, s.cookie(sessionCookie, "", "/", -1))
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) createRoom(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Public bool `json:"public"`
	}
	// Без тела комната закрытая.
	if r.ContentLength != 0 && !decode(w, r, &q) {
		return
	}
	code, err := s.hub.Create(clientIP(r, s.cfg.TrustProxy), q.Public)
	if err != nil {
		fail(w, http.StatusServiceUnavailable, "busy")
		return
	}
	reply(w, http.StatusCreated, map[string]string{"room": code})
}

func (s *Server) listRooms(w http.ResponseWriter, r *http.Request) {
	reply(w, http.StatusOK, map[string]any{"rooms": s.hub.List(r.URL.Query().Get("version"))})
}
