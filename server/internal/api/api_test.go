package api

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/go-jose/go-jose/v4"

	"mas/server/internal/rooms"
	"mas/server/internal/store"
)

type site struct {
	t      *testing.T
	url    string
	srv    *Server
	client *http.Client
}

func newSite(t *testing.T, change func(*Config)) *site {
	t.Helper()
	st, err := store.Open(context.Background(), "sqlite", filepath.Join(t.TempDir(), "mas.db"))
	if err != nil {
		t.Fatal(err)
	}
	hub := rooms.NewHub(rooms.Defaults())
	mux := http.NewServeMux()
	var handler http.Handler
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { handler.ServeHTTP(w, r) }))
	public, _ := url.Parse(ts.URL)
	cfg := Config{PublicURL: public, DevAuth: true}
	if change != nil {
		change(&cfg)
	}
	srv := New(cfg, st, hub)
	srv.Routes(mux)
	handler = srv.Wrap(mux)
	t.Cleanup(func() { ts.Close(); hub.Close(); st.Close() })
	jar, _ := cookiejar.New(nil)
	return &site{t: t, url: ts.URL, srv: srv, client: &http.Client{
		Jar:           jar,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

// do шлёт запрос как браузер с этого же сайта.
func (s *site) do(method, path, body string, header ...string) (int, map[string]any, *http.Response) {
	s.t.Helper()
	req, _ := http.NewRequest(method, s.url+path, strings.NewReader(body))
	req.Header.Set("Origin", s.url)
	for i := 0; i+1 < len(header); i += 2 {
		req.Header.Set(header[i], header[i+1])
	}
	res, err := s.client.Do(req)
	if err != nil {
		s.t.Fatal(err)
	}
	defer res.Body.Close()
	out := map[string]any{}
	raw, _ := io.ReadAll(res.Body)
	json.Unmarshal(raw, &out)
	return res.StatusCode, out, res
}

func (s *site) want(status int, method, path, body string, header ...string) map[string]any {
	s.t.Helper()
	got, out, _ := s.do(method, path, body, header...)
	if got != status {
		s.t.Fatalf("%s %s: %d %v, ждали %d", method, path, got, out, status)
	}
	return out
}

// dryCup — турнир из образца contract/tournaments.json: 1479 очков.
func dryCup(t *testing.T) string {
	t.Helper()
	raw, err := json.Marshal(samples(t)["dry-cup"])
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func TestAccountAndSync(t *testing.T) {
	s := newSite(t, nil)
	s.want(401, "GET", "/api/me", "")
	s.want(401, "POST", "/api/sync", `{}`)
	s.want(403, "POST", "/api/auth/dev", `{"subject":"a"}`) // без согласия
	_, _, res := s.do("POST", "/api/auth/dev", `{"subject":"a","consent":true}`)
	c := res.Cookies()[0]
	if res.StatusCode != 204 || !c.HttpOnly || c.SameSite != http.SameSiteLaxMode || c.Secure || c.Name != sessionCookie {
		t.Fatalf("%d %+v", res.StatusCode, c)
	}
	me := s.want(200, "GET", "/api/me", "")
	if me["id"] == "" || !strings.HasPrefix(me["nickname"].(string), "Игрок ") {
		t.Fatal(me)
	}

	for _, bad := range []string{`"я"`, `"   "`, `"` + strings.Repeat("я", 21) + `"`, `"a\u0007b"`, `"a\u202eb"`, `5`} {
		s.want(400, "PATCH", "/api/me", `{"nickname":`+bad+`}`)
	}
	if got := s.want(200, "PATCH", "/api/me", `{"nickname":"  Эрэл <b> "}`); got["nickname"] != "Эрэл <b>" {
		t.Fatal(got)
	}

	body := `{"unlocked":["ayaal","никто"],"current":{"id":"c1","division":"men","level":"easy","fighter":"ayaal","seed":1,"stage":0,"matches":[],"updatedAt":5},
	"tournaments":[` + dryCup(t) + `,{"id":"bad","division":"men","size":8,"level":"normal","fighter":"tuyaara","score":1},{"id":"big","score":"много"}]}`
	for range 2 {
		got := s.want(200, "POST", "/api/sync", body)
		raw, _ := json.Marshal(got)
		want := `{"accepted":["dry-cup"],"current":{"division":"men","fighter":"ayaal","id":"c1","level":"easy","matches":[],"seed":1,"stage":0,"updatedAt":5},"skipped":["bad","big"],"total":1,"unlocked":["ayaal"]}`
		if string(raw) != want {
			t.Fatal(string(raw))
		}
	}
	rows := s.want(200, "GET", "/api/leaderboard?board=best&division=men", "")["rows"].([]any)
	if len(rows) != 1 || rows[0].(map[string]any)["score"] != 1479.0 || rows[0].(map[string]any)["nickname"] != "Эрэл <b>" {
		t.Fatal(rows)
	}
	s.want(400, "GET", "/api/leaderboard?board=all&division=men", "")
	s.want(400, "GET", "/api/leaderboard?board=best", "")

	for _, bad := range []string{`[]`, `{"unlocked":"ayaal"}`, `{"current":{"id":"x"}}`, `{"tournaments":5}`, `{}{}`, `не json`} {
		s.want(400, "POST", "/api/sync", bad)
	}
	s.want(413, "POST", "/api/sync", `{"unlocked":["`+strings.Repeat("a", maxBody)+`"]}`)

	s.want(204, "POST", "/api/logout", "")
	s.want(401, "GET", "/api/me", "")
	s.want(204, "POST", "/api/auth/dev", `{"subject":"a"}`) // знакомому согласие не нужно
	s.want(204, "DELETE", "/api/me", "")
	s.want(401, "GET", "/api/me", "")
	if rows := s.want(200, "GET", "/api/leaderboard?board=best&division=men", "")["rows"].([]any); len(rows) != 0 {
		t.Fatal(rows)
	}
}

func TestHistoryPages(t *testing.T) {
	s := newSite(t, nil)
	s.want(401, "GET", "/api/tournaments", "")
	s.want(204, "POST", "/api/auth/dev", `{"subject":"a","consent":true}`)
	if got := s.want(200, "GET", "/api/tournaments", ""); len(got["tournaments"].([]any)) != 0 || got["next"] != nil {
		t.Fatal(got)
	}
	var list []store.Tournament
	for i := range historyPage + 1 {
		c := clone(t, samples(t)["champion-duel"])
		c.ID, c.FinishedAt = fmt.Sprintf("t%03d", i), int64(1000+i)
		for m := range c.Matches {
			c.Matches[m].ID = fmt.Sprintf("%s:%d", c.ID, m+1)
		}
		list = append(list, c)
	}
	raw, _ := json.Marshal(map[string]any{"tournaments": list})
	s.want(200, "POST", "/api/sync", string(raw))

	first := s.want(200, "GET", "/api/tournaments", "")
	if len(first["tournaments"].([]any)) != historyPage || first["next"] != "1049.t049" {
		t.Fatal(len(first["tournaments"].([]any)), first["next"])
	}
	second := s.want(200, "GET", "/api/tournaments?after=1049.t049", "")
	if len(second["tournaments"].([]any)) != 1 || second["next"] != nil {
		t.Fatal(second)
	}
	// Запись возвращается такой, какой её прислала игра.
	back, _ := json.Marshal(second["tournaments"].([]any)[0])
	var got store.Tournament
	if json.Unmarshal(back, &got); !reflect.DeepEqual(got, list[historyPage]) {
		t.Fatalf("%+v", got)
	}
	for _, bad := range []string{"x", "5", "-1.t1", "5.", "5.а", "99999999999999999999.t1", "1.5.t1"} {
		s.want(400, "GET", "/api/tournaments?after="+url.QueryEscape(bad), "")
	}
}

func TestCSRFAndDevGuard(t *testing.T) {
	s := newSite(t, nil)
	for _, origin := range []string{"", "http://evil.example", "null"} {
		s.want(403, "POST", "/api/auth/dev", `{"subject":"a","consent":true}`, "Origin", origin)
		s.want(403, "POST", "/api/rooms", "", "Origin", origin)
		s.want(403, "DELETE", "/api/me", "", "Origin", origin)
	}
	s.want(403, "POST", "/api/auth/dev", `{"subject":"a","consent":true}`, "X-Forwarded-For", "203.0.113.5")
	room := s.want(201, "POST", "/api/rooms", "")["room"].(string)
	if len(room) != 16 {
		t.Fatal(room)
	}
}

func TestImpossibleResults(t *testing.T) {
	s := newSite(t, nil)
	s.want(204, "POST", "/api/auth/dev", `{"subject":"a","consent":true}`)
	cup := samples(t)["dry-cup"]
	late := clone(t, cup)
	late.FinishedAt = time.Now().Add(48 * time.Hour).UnixMilli()
	short := clone(t, cup)
	short.Matches = short.Matches[:2]
	for _, bad := range []store.Tournament{late, short} {
		raw, _ := json.Marshal(bad)
		got := s.want(200, "POST", "/api/sync", `{"tournaments":[`+string(raw)+`]}`)
		if len(got["accepted"].([]any)) != 0 || len(got["skipped"].([]any)) != 1 {
			t.Fatal(got)
		}
	}
	// Завышенные очки не мешают: сервер считает сам.
	greedy := clone(t, cup)
	greedy.Score = 9240
	raw, _ := json.Marshal(greedy)
	s.want(200, "POST", "/api/sync", `{"tournaments":[`+string(raw)+`]}`)
	rows := s.want(200, "GET", "/api/leaderboard?board=best&division=men", "")["rows"].([]any)
	if len(rows) != 1 || rows[0].(map[string]any)["score"] != float64(cup.Score) {
		t.Fatal(rows)
	}
}

func TestClientIP(t *testing.T) {
	for raw, want := range map[string]string{
		"[2001:db8:1:2:3:4:5:6]:80": "2001:db8:1:2::/64", "[::ffff:1.2.3.4]:80": "1.2.3.4", "1.2.3.4:80": "1.2.3.4",
	} {
		if got := clientIP(&http.Request{RemoteAddr: raw}, false); got != want {
			t.Fatal(raw, got)
		}
	}
}

func TestRoomLimit(t *testing.T) {
	s := newSite(t, nil)
	s.want(400, "POST", "/api/rooms", `{"public":"да"}`)
	if got := s.want(200, "GET", "/api/rooms?version=v1", ""); len(got["rooms"].([]any)) != 0 {
		t.Fatal(got)
	}
	for range 9 {
		s.want(201, "POST", "/api/rooms", `{"public":true}`)
	}
	s.want(429, "POST", "/api/rooms", "")
}

func TestProvidersOffByDefault(t *testing.T) {
	s := newSite(t, func(c *Config) { c.DevAuth = false })
	got := s.want(200, "GET", "/api/config", "")
	if raw, _ := json.Marshal(got); string(raw) != `{"providers":[]}` {
		t.Fatal(string(raw))
	}
	s.want(404, "POST", "/api/auth/google", `{}`)
	s.want(404, "GET", "/api/auth/yandex/start", "")
	s.want(404, "GET", "/api/auth/telegram/callback", "")
	s.want(404, "POST", "/api/auth/dev", `{}`)
}

// fake — поддельный провайдер: выдаёт ключи, токены и сведения о пользователе.
type fake struct {
	*httptest.Server
	key       *rsa.PrivateKey
	challenge string
	idToken   string
	info      string
}

func newFake(t *testing.T) *fake {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	f := &fake{key: key}
	mux := http.NewServeMux()
	mux.HandleFunc("/jwks", func(w http.ResponseWriter, _ *http.Request) {
		// Ключ secp256k1 есть в списке настоящего Telegram, а go-jose его не знает.
		unknown := map[string]string{"kty": "EC", "crv": "secp256k1", "alg": "ES256K", "kid": "new", "use": "sig",
			"x": "eb5mfvncu6xVoGKVzocLBwKb_NstzijZWfKBWxb4F5g", "y": "SDradyajxGVdpPv8DhEIqP0XtEimhVQZnEfQj_sQ1Lg"}
		reply(w, 200, map[string]any{"keys": []any{unknown,
			jose.JSONWebKey{Key: &key.PublicKey, KeyID: "k", Algorithm: "RS256", Use: "sig"}}})
	})
	mux.HandleFunc("/token", func(w http.ResponseWriter, r *http.Request) {
		sum := sha256.Sum256([]byte(r.PostFormValue("code_verifier")))
		id, secret, ok := r.BasicAuth()
		if !ok || id != "me" || secret != "secret" || r.PostFormValue("code") != "good" || base64.RawURLEncoding.EncodeToString(sum[:]) != f.challenge {
			fail(w, 400, "invalid_grant")
			return
		}
		reply(w, 200, map[string]any{"access_token": "at", "token_type": "bearer", "id_token": f.idToken})
	})
	mux.HandleFunc("/info", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "OAuth at" {
			fail(w, 401, "no")
			return
		}
		io.WriteString(w, f.info)
	})
	f.Server = httptest.NewServer(mux)
	t.Cleanup(f.Close)
	return f
}

func (f *fake) provider() Provider {
	return Provider{Enabled: true, ClientID: "me", ClientSecret: "secret", Issuer: f.URL,
		AuthURL: f.URL + "/auth", TokenURL: f.URL + "/token", JWKSURL: f.URL + "/jwks", InfoURL: f.URL + "/info"}
}

func (f *fake) sign(t *testing.T, key *rsa.PrivateKey, change func(map[string]any)) string {
	t.Helper()
	signer, err := jose.NewSigner(jose.SigningKey{Algorithm: jose.RS256, Key: jose.JSONWebKey{Key: key, KeyID: "k"}}, nil)
	if err != nil {
		t.Fatal(err)
	}
	claims := map[string]any{"iss": f.URL, "aud": "me", "sub": "42", "exp": time.Now().Add(time.Hour).Unix(), "iat": time.Now().Unix()}
	if change != nil {
		change(claims)
	}
	raw, _ := json.Marshal(claims)
	signed, err := signer.Sign(raw)
	if err != nil {
		t.Fatal(err)
	}
	out, _ := signed.CompactSerialize()
	return out
}

func badTokens(t *testing.T, f *fake) map[string]string {
	other, _ := rsa.GenerateKey(rand.Reader, 2048)
	return map[string]string{
		"чужая подпись": f.sign(t, other, nil),
		"чужой aud":     f.sign(t, f.key, func(c map[string]any) { c["aud"] = "other" }),
		"чужой iss":     f.sign(t, f.key, func(c map[string]any) { c["iss"] = "https://evil.example" }),
		"просрочен":     f.sign(t, f.key, func(c map[string]any) { c["exp"] = time.Now().Add(-time.Hour).Unix() }),
		"без подписи":   "eyJhbGciOiJub25lIn0.e30.",
		"мусор":         "abc",
	}
}

func TestGoogle(t *testing.T) {
	f := newFake(t)
	s := newSite(t, func(c *Config) { c.Google = f.provider(); c.DevAuth = false })
	if got := s.want(200, "GET", "/api/config", ""); got["googleClientId"] != "me" {
		t.Fatal(got)
	}
	login := func(token string, consent bool) string {
		raw, _ := json.Marshal(map[string]any{"credential": token, "consent": consent})
		return string(raw)
	}
	for name, token := range badTokens(t, f) {
		if got, _, _ := s.do("POST", "/api/auth/google", login(token, true)); got != 401 {
			t.Error(name, got)
		}
	}
	good := f.sign(t, f.key, nil)
	s.want(403, "POST", "/api/auth/google", login(good, false))
	s.want(204, "POST", "/api/auth/google", login(good, true))
	s.want(200, "GET", "/api/me", "")
}

// start проходит первую половину входа и возвращает state.
func (s *site) start(f *fake, name, query string) string {
	s.t.Helper()
	// Переходов в тесте больше, чем разрешено одному адресу в минуту.
	s.srv.mu.Lock()
	clear(s.srv.limits)
	s.srv.mu.Unlock()
	status, _, res := s.do("GET", "/api/auth/"+name+"/start"+query, "")
	to, err := res.Location()
	if status != 302 || err != nil {
		s.t.Fatal(status, err)
	}
	q := to.Query()
	if !strings.HasPrefix(to.String(), f.URL+"/auth?") || q.Get("code_challenge_method") != "S256" || q.Get("state") == "" ||
		q.Get("redirect_uri") != s.url+"/api/auth/"+name+"/callback" {
		s.t.Fatal(to)
	}
	f.challenge = q.Get("code_challenge")
	return q.Get("state")
}

func (s *site) callback(name, code, state string) string {
	s.t.Helper()
	_, _, res := s.do("GET", "/api/auth/"+name+"/callback?code="+code+"&state="+url.QueryEscape(state), "")
	return res.Header.Get("Location")
}

func TestRedirectLogin(t *testing.T) {
	for _, name := range []string{"yandex", "telegram"} {
		t.Run(name, func(t *testing.T) {
			f := newFake(t)
			s := newSite(t, func(c *Config) {
				if name == "yandex" {
					c.Yandex = f.provider()
				} else {
					c.Telegram = f.provider()
				}
			})
			f.idToken = f.sign(t, f.key, nil)
			f.info = `{"id":"42","client_id":"me","default_email":"x@example.com"}`

			check := func(want, got string) {
				t.Helper()
				if got != "/?login="+want {
					t.Fatal(got, want)
				}
				if want != "ok" {
					s.want(401, "GET", "/api/me", "")
				}
			}
			check("error", s.callback(name, "good", "x")) // без начала входа
			s.start(f, name, "?consent=1")
			check("error", s.callback(name, "good", "чужой"))
			state := s.start(f, name, "?consent=1")
			check("error", s.callback(name, "bad", state))
			state = s.start(f, name, "?consent=1")
			f.challenge = "другой" // PKCE не сошёлся
			check("error", s.callback(name, "good", state))
			check("consent", s.callback(name, "good", s.start(f, name, "")))

			if name == "telegram" {
				good := f.idToken
				for what, token := range badTokens(t, f) {
					f.idToken = token
					if got := s.callback(name, "good", s.start(f, name, "?consent=1")); got != "/?login=error" {
						t.Fatal(what, got)
					}
				}
				f.idToken = good
			} else {
				good := f.info
				f.info = `{"id":"42","client_id":"чужое приложение"}`
				check("error", s.callback(name, "good", s.start(f, name, "?consent=1")))
				f.info = good
			}

			state = s.start(f, name, "?consent=1")
			check("ok", s.callback(name, "good", state))
			if got := s.want(200, "GET", "/api/me", ""); got["providers"].([]any)[0] != name {
				t.Fatal(got)
			}
			// Повторно тот же state не принимается.
			if got := s.callback(name, "good", state); got != "/?login=error" {
				t.Fatal(got)
			}
		})
	}
}

func TestSecureCookieOnHTTPS(t *testing.T) {
	public, _ := url.Parse("https://mas.example")
	s := New(Config{PublicURL: public}, nil, nil)
	if c := s.cookie("a", "b", "/", 1); !c.Secure || !c.HttpOnly {
		t.Fatal(c)
	}
}

func TestIsLoopback(t *testing.T) {
	for addr, want := range map[string]bool{
		"127.0.0.1:8787": true, "[::1]:80": true, "localhost:1": true, "localhost": true,
		"0.0.0.0:8787": false, ":8787": false, "192.168.1.2:80": false, "localhost.evil.example:80": false,
	} {
		if IsLoopback(addr) != want {
			t.Error(addr)
		}
	}
}

func TestTokenShapeHidesPlayer(t *testing.T) {
	f := newFake(t)
	raw := f.sign(t, f.key, func(c map[string]any) { c["aud"], c["sub"], c["name"] = 777001, "player-sub", "Имя" })
	got := tokenShape(raw, f.URL)
	for _, secret := range []string{"777001", "player-sub", "Имя", raw} {
		if strings.Contains(got, secret) {
			t.Fatal(got)
		}
	}
	if !strings.Contains(got, `alg="RS256" aud=float64 iss верный=true sub есть=true`) {
		t.Fatal(got)
	}
	if got := tokenShape("", f.URL); !strings.Contains(got, "не JWT") {
		t.Fatal(got)
	}
}

func TestEventsAndStats(t *testing.T) {
	s := newSite(t, func(c *Config) { c.StatsToken = "secret-secret-secret" })
	day := func(shift int) string { return time.Now().UTC().AddDate(0, 0, shift).Format(time.DateOnly) }
	body := func(cohort, tag, events string) string {
		return fmt.Sprintf(`{"cohort":%q,"tag":%q,"events":[%s]}`, cohort, tag, events)
	}
	s.want(204, "POST", "/api/events", body(day(0), "reel", `"open","loaded"`))
	s.want(204, "POST", "/api/events", body(day(-60), "", `"return7"`))
	for _, bad := range []string{
		body(day(0), "", ``), body(day(0), "", `"win"`), body(day(0), "", `"open","open"`),
		body(day(0), "Рилс", `"open"`), body(day(0), strings.Repeat("a", 33), `"open"`),
		body(day(3), "", `"open"`), body(day(-90), "", `"open"`), body("вчера", "", `"open"`),
	} {
		s.want(400, "POST", "/api/events", bad)
	}
	s.want(403, "POST", "/api/events", body(day(0), "", `"open"`), "Origin", "https://evil.example")

	s.want(401, "GET", "/api/stats", "")
	s.want(401, "GET", "/api/stats", "", "Authorization", "Bearer wrong")
	req, _ := http.NewRequest("GET", s.url+"/api/stats?days=1", nil)
	req.Header.Set("Authorization", "Bearer secret-secret-secret")
	res, err := s.client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	want := "cohort\ttag\topen\tloaded\tbout1_start\tbout1_end\tmatch1_end\tbout2_start\treturn1\treturn7\tshare\tchallenge_open\tdesync\tcrash\n" +
		day(0) + "\treel\t1\t1\t0\t0\t0\t0\t0\t0\t0\t0\t0\t0\n"
	if res.StatusCode != 200 || string(raw) != want {
		t.Fatalf("%d %q", res.StatusCode, raw)
	}
	// Все события разом: предел на запрос растёт вместе со списком.
	s.want(204, "POST", "/api/events", body(day(0), "",
		`"open","loaded","bout1_start","bout1_end","match1_end","bout2_start","return1","return7","share","challenge_open","desync","crash"`))
}

// Обработчик — единственная проверка перед базой, поэтому края окна и пределы — отдельно.
func TestEventsBoundsAndStatsDays(t *testing.T) {
	s := newSite(t, func(c *Config) { c.StatsToken = "secret-secret-secret" })
	day := func(shift int) string { return time.Now().UTC().AddDate(0, 0, shift).Format(time.DateOnly) }
	body := func(cohort, tag string) string {
		return fmt.Sprintf(`{"cohort":%q,"tag":%q,"events":["open"]}`, cohort, tag)
	}
	s.want(204, "POST", "/api/events", body(day(1), strings.Repeat("a", 32)))
	s.want(204, "POST", "/api/events", body(day(-61), ""))
	s.want(400, "POST", "/api/events", body(day(2), ""))
	s.want(400, "POST", "/api/events", body(day(-62), ""))

	auth := []string{"Authorization", "Bearer secret-secret-secret"}
	_, _, res := s.do("GET", "/api/stats", "", auth...)
	if res.StatusCode != 200 || res.Header.Get("Content-Type") != "text/plain; charset=utf-8" {
		t.Fatal(res.StatusCode, res.Header)
	}
	// По умолчанию 60 дней: когорта из позавчерашнего окна приёма в 61 день уже не видна.
	get := func(query string) string {
		req, _ := http.NewRequest("GET", s.url+"/api/stats"+query, nil)
		req.Header.Set(auth[0], auth[1])
		res, err := s.client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		raw, _ := io.ReadAll(res.Body)
		return string(raw)
	}
	if got := get(""); strings.Contains(got, day(-61)) || !strings.Contains(got, day(1)) {
		t.Fatalf("%q", got)
	}
	if got := get("?days=61"); !strings.Contains(got, day(-61)+"\t-\t1\t0") {
		t.Fatalf("%q", got)
	}
	for _, bad := range []string{"0", "-1", "неделя", "100000000"} {
		s.want(400, "GET", "/api/stats?days="+url.QueryEscape(bad), "", auth...)
	}
}

func TestStatsClosedWithoutToken(t *testing.T) {
	newSite(t, nil).want(404, "GET", "/api/stats", "")
}

func TestEventsDoNotSpendWriteLimit(t *testing.T) {
	s := newSite(t, nil)
	body := fmt.Sprintf(`{"cohort":%q,"tag":"","events":["open"]}`, time.Now().UTC().Format(time.DateOnly))
	for range 100 {
		s.want(204, "POST", "/api/events", body)
	}
	s.want(401, "POST", "/api/sync", `{}`) // не 429
}
