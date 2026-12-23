package rooms

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func start(t *testing.T, change func(*Options)) (*Hub, string) {
	t.Helper()
	o := Defaults()
	o.Reconnect = 150 * time.Millisecond
	if change != nil {
		change(&o)
	}
	h := NewHub(o)
	srv := httptest.NewServer(h)
	t.Cleanup(func() { h.Close(); srv.Close() })
	return h, "ws" + strings.TrimPrefix(srv.URL, "http")
}

type peer struct {
	t  *testing.T
	ws *websocket.Conn
}

func dial(t *testing.T, url string) *peer {
	t.Helper()
	ws, _, err := websocket.Dial(context.Background(), url, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ws.CloseNow() })
	return &peer{t, ws}
}

func (p *peer) send(s string) {
	p.t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if err := p.ws.Write(ctx, websocket.MessageText, []byte(s)); err != nil {
		p.t.Fatal(err)
	}
}

func (p *peer) recv() string {
	p.t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_, raw, err := p.ws.Read(ctx)
	if err != nil {
		p.t.Fatal(err)
	}
	return string(raw)
}

func (p *peer) msg() message {
	p.t.Helper()
	var m message
	if err := json.Unmarshal([]byte(p.recv()), &m); err != nil {
		p.t.Fatal(err)
	}
	return m
}

func (p *peer) join(room, version, fighter, secret string) message {
	p.t.Helper()
	raw, _ := json.Marshal(joinRequest{T: "join", Room: room, Version: version, Fighter: fighter, Secret: secret, Name: " Эрэл "})
	p.send(string(raw))
	return p.msg()
}

func pair(t *testing.T, h *Hub, url string) (string, *peer, *peer, message) {
	t.Helper()
	room, err := h.Create("a", false)
	if err != nil {
		t.Fatal(err)
	}
	a, b := dial(t, url), dial(t, url)
	ja := a.join(room, "v1", "ayaal", "")
	jb := b.join(room, "v1", "dyuluur", "")
	if ja.T != "joined" || *ja.Side != 0 || jb.T != "joined" || *jb.Side != 1 || ja.Secret == "" || ja.Secret == jb.Secret {
		t.Fatalf("%+v %+v", ja, jb)
	}
	sa, sb := a.msg(), b.msg()
	if sa.T != "start" || sb.T != "start" || *sa.Side != 0 || *sb.Side != 1 || *sa.Seed != *sb.Seed ||
		strings.Join(sa.Fighters, ",") != "ayaal,dyuluur" || strings.Join(sb.Fighters, ",") != "ayaal,dyuluur" ||
		strings.Join(sb.Names, ",") != "Эрэл,Эрэл" {
		t.Fatalf("%+v %+v", sa, sb)
	}
	return room, a, b, jb
}

func TestPairAndRelay(t *testing.T) {
	h, url := start(t, nil)
	_, a, b, _ := pair(t, h, url)
	for _, m := range []string{`{"t":"in","tick":2,"bits":5}`, `{"t":"hash","tick":60,"value":"x"}`, `{"t":"ping","id":1}`, `{"t":"next"}`, `{"t":"ready"}`} {
		a.send(m)
		if got := b.recv(); got != m {
			t.Fatal(got)
		}
	}
	b.send(`{"t":"pong","id":1}`)
	if got := a.recv(); got != `{"t":"pong","id":1}` {
		t.Fatal(got)
	}
}

func TestRefusals(t *testing.T) {
	h, url := start(t, nil)
	room, _, _, _ := pair(t, h, url)
	if m := dial(t, url).join(room, "v1", "ayaal", ""); m.Code != "full" {
		t.Fatalf("%+v", m)
	}
	if m := dial(t, url).join("нет", "v1", "ayaal", ""); m.Code != "not_found" {
		t.Fatalf("%+v", m)
	}
	other, _ := h.Create("a", false)
	dial(t, url).join(other, "v1", "ayaal", "")
	if m := dial(t, url).join(other, "v2", "ayaal", ""); m.Code != "version" {
		t.Fatalf("%+v", m)
	}
	if m := dial(t, url).join(other, "v1", "tuyaara", ""); m.Code != "fighter" {
		t.Fatalf("%+v", m)
	}
	if m := dial(t, url).join(other, "v1", "никто", ""); m.Code != "bad_request" {
		t.Fatalf("%+v", m)
	}
}

func TestReconnect(t *testing.T) {
	h, url := start(t, nil)
	room, a, b, jb := pair(t, h, url)
	b.ws.CloseNow()
	if m := a.msg(); m.T != "peer" || *m.Online {
		t.Fatalf("%+v", m)
	}
	// Без секрета место занято.
	if m := dial(t, url).join(room, "v1", "ayaal", ""); m.Code != "full" {
		t.Fatalf("%+v", m)
	}
	b2 := dial(t, url)
	m := b2.join(room, "v1", "dyuluur", jb.Secret)
	if m.T != "joined" || *m.Side != 1 || m.Seed == nil || len(m.Fighters) != 2 {
		t.Fatalf("%+v", m)
	}
	if m := b2.msg(); m.T != "peer" || !*m.Online {
		t.Fatalf("%+v", m)
	}
	if m := a.msg(); m.T != "peer" || !*m.Online {
		t.Fatalf("%+v", m)
	}
	time.Sleep(300 * time.Millisecond) // старый отсчёт не должен сработать
	b2.send(`{"t":"ready"}`)
	if a.recv() != `{"t":"ready"}` {
		t.Fatal("комната пропала")
	}
	// Не вернулся вовремя — комната закрывается.
	b2.ws.CloseNow()
	a.msg()
	if m := a.msg(); m.Code != "peer_gone" {
		t.Fatalf("%+v", m)
	}
	if m := dial(t, url).join(room, "v1", "ayaal", ""); m.Code != "not_found" {
		t.Fatalf("%+v", m)
	}
}

func TestLeaveBeforeStartFreesSlot(t *testing.T) {
	h, url := start(t, nil)
	room, _ := h.Create("a", false)
	a := dial(t, url)
	a.join(room, "v1", "ayaal", "")
	a.ws.CloseNow()
	time.Sleep(400 * time.Millisecond)
	if m := dial(t, url).join(room, "v2", "tuyaara", ""); m.T != "joined" || *m.Side != 0 {
		t.Fatalf("%+v", m)
	}
}

func TestLimits(t *testing.T) {
	h, url := start(t, func(o *Options) { o.MaxRooms = 2; o.Rate = 5 })
	_, a, b, _ := pair(t, h, url)
	h.Create("a", false)
	if _, err := h.Create("a", false); err == nil {
		t.Fatal("предел комнат")
	}
	for range 30 {
		if a.ws.Write(context.Background(), websocket.MessageText, []byte(`{"t":"ping"}`)) != nil {
			break
		}
	}
	for {
		if m := a.msg(); m.Code == "rate" {
			break
		}
	}
	big := `{"t":"in","x":"` + strings.Repeat("a", 2000) + `"}`
	b.ws.Write(context.Background(), websocket.MessageText, []byte(big))
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	for {
		if _, _, err := b.ws.Read(ctx); err != nil {
			if websocket.CloseStatus(err) != websocket.StatusMessageTooBig {
				t.Fatal(err)
			}
			return
		}
	}
}

func TestUnknownType(t *testing.T) {
	h, url := start(t, nil)
	_, a, _, _ := pair(t, h, url)
	a.send(`{"t":"start"}`) // подделать служебное нельзя
	if m := a.msg(); m.Code != "bad_request" {
		t.Fatalf("%+v", m)
	}
	_, a, _, _ = pair(t, h, url)
	a.send(`{"t":"error","code":"full","T":"ping"}`)
	if m := a.msg(); m.Code != "bad_request" {
		t.Fatalf("%+v", m)
	}
}

func TestRoomsPerAddress(t *testing.T) {
	h, url := start(t, func(o *Options) { o.PerAddr = 1; o.UnusedTTL = 200 * time.Millisecond })
	unused, _ := h.Create("a", false)
	if _, err := h.Create("a", false); err == nil {
		t.Fatal("предел на адрес")
	}
	used, err := h.Create("b", false)
	if err != nil {
		t.Fatal(err)
	}
	host := dial(t, url)
	host.join(used, "v1", "ayaal", "")
	host.ws.CloseNow()
	time.Sleep(500 * time.Millisecond)
	// Пустая комната уходит быстро, а та, где уже были, ждёт возвращения.
	if m := dial(t, url).join(unused, "v1", "ayaal", ""); m.Code != "not_found" {
		t.Fatalf("%+v", m)
	}
	if m := dial(t, url).join(used, "v1", "ayaal", ""); m.T != "joined" {
		t.Fatalf("%+v", m)
	}
}

func TestList(t *testing.T) {
	h, url := start(t, nil)
	open, _ := h.Create("a", true)
	closed, _ := h.Create("a", false)
	if l := h.List("v1"); len(l) != 0 {
		t.Fatal("пустая комната в списке", l)
	}
	host := dial(t, url)
	host.join(open, "v1", "ayaal", "")
	dial(t, url).join(closed, "v1", "ayaal", "")
	if l := h.List("v1"); len(l) != 1 || l[0].Room != open || l[0].Fighter != "ayaal" || l[0].Name != "Эрэл" {
		t.Fatalf("%+v", l)
	}
	if l := h.List("v2"); len(l) != 0 {
		t.Fatal("чужая версия", l)
	}
	dial(t, url).join(open, "v1", "ayaal", "")
	if l := h.List("v1"); len(l) != 0 {
		t.Fatal("занятая комната в списке", l)
	}
	left, _ := h.Create("a", true)
	gone := dial(t, url)
	gone.join(left, "v1", "ayaal", "")
	gone.ws.CloseNow()
	for i := 0; len(h.List("v1")) != 0; i++ {
		if i > 100 {
			t.Fatal("брошенная комната в списке")
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func TestExpiry(t *testing.T) {
	h, url := start(t, func(o *Options) { o.TTL = 200 * time.Millisecond; o.IdleTTL = 200 * time.Millisecond })
	_, a, _, _ := pair(t, h, url)
	if m := a.msg(); m.Code != "expired" {
		t.Fatalf("%+v", m)
	}
	room, _ := h.Create("a", false)
	time.Sleep(500 * time.Millisecond)
	if m := dial(t, url).join(room, "v1", "ayaal", ""); m.Code != "not_found" {
		t.Fatalf("%+v", m)
	}
}

func TestEcho(t *testing.T) {
	srv := httptest.NewServer(Echo(nil, 1, time.Minute))
	defer srv.Close()
	url := "ws" + strings.TrimPrefix(srv.URL, "http")
	a := dial(t, url)
	a.send("привет")
	if a.recv() != "привет" {
		t.Fatal("нет эха")
	}
	if _, res, err := websocket.Dial(context.Background(), url, nil); err == nil || res.StatusCode != http.StatusServiceUnavailable {
		t.Fatal("предел соединений")
	}
	// Чужой сайт не должен открывать соединение из браузера.
	_, _, err := websocket.Dial(context.Background(), url, &websocket.DialOptions{HTTPHeader: http.Header{"Origin": {"http://evil.example"}}})
	if err == nil {
		t.Fatal("чужой Origin")
	}
}
