// Пакет rooms — ретранслятор комнат по WebSocket. Правил боя сервер не знает:
// сводит двоих, раздаёт общий seed и пересылает сообщения. Комнаты живут только в памяти.
package rooms

import (
	"cmp"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base32"
	"encoding/binary"
	"errors"
	"slices"
	"strings"
	"sync"
	"time"

	"mas/server/internal/game"
)

type Options struct {
	MaxRooms  int
	PerAddr   int           // живых комнат с одного адреса
	UnusedTTL time.Duration // сколько ждём первого игрока
	TTL       time.Duration // предельная жизнь комнаты
	IdleTTL   time.Duration // сколько ждём в пустой комнате
	Reconnect time.Duration // сколько держим место после обрыва
	PingEvery time.Duration // как часто проверяем связь
	Rate      int           // сообщений в секунду от одного игрока
	Origins   []string      // разрешённые хосты Origin сверх собственного
}

func Defaults() Options {
	return Options{
		MaxRooms: 200, PerAddr: 10, UnusedTTL: time.Minute, TTL: time.Hour, IdleTTL: 10 * time.Minute, Reconnect: 10 * time.Second,
		PingEvery: 3 * time.Second, Rate: 120,
	}
}

type Hub struct {
	opts  Options
	mu    sync.Mutex
	rooms map[string]*room
	done  chan struct{}
	once  sync.Once
}

type room struct {
	code    string
	addr    string // кто создал: только для предела на адрес
	used    bool   // хоть кто-то вошёл
	public  bool   // видна в списке, пока ждёт соперника
	created time.Time
	empty   time.Time // с какого момента никого нет на связи
	version string
	players [2]*player
	started bool
	seed    uint32
}

type player struct {
	secret  string
	fighter string
	name    string      // может быть пустым: имя не проверяется и не обязательно
	client  *client     // nil — не на связи
	timer   *time.Timer // ждём возврата
}

var errFull = errors.New("слишком много комнат")

func NewHub(opts Options) *Hub {
	h := &Hub{opts: opts, rooms: map[string]*room{}, done: make(chan struct{})}
	go h.sweep(min(opts.TTL, opts.IdleTTL, opts.UnusedTTL, time.Minute) / 2)
	return h
}

// token — 80 бит из crypto/rand: перебрать коды комнат нельзя.
func token() string {
	b := make([]byte, 10)
	rand.Read(b)
	return strings.ToLower(base32.StdEncoding.EncodeToString(b))
}

// Create заводит пустую комнату и возвращает её код. Открытая попадает в List.
func (h *Hub) Create(addr string, public bool) (string, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if len(h.rooms) >= h.opts.MaxRooms {
		return "", errFull
	}
	mine := 0
	for _, r := range h.rooms {
		if r.addr == addr {
			mine++
		}
	}
	if mine >= h.opts.PerAddr {
		return "", errFull
	}
	code := token()
	now := time.Now()
	h.rooms[code] = &room{code: code, addr: addr, public: public, created: now, empty: now}
	return code, nil
}

// Open — открытая комната, где один игрок на связи ждёт соперника.
type Open struct {
	Room    string `json:"room"`
	Fighter string `json:"fighter"`
	Name    string `json:"name"`
	Waiting int    `json:"waiting"` // секунд с создания
}

const maxList = 50

// List — открытые комнаты той же версии игры, дольше ждущие первыми.
func (h *Hub) List(version string) []Open {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := []Open{}
	for _, r := range h.rooms {
		if !r.public || r.started || r.version != version {
			continue
		}
		for _, p := range r.players {
			if p != nil && p.client != nil {
				out = append(out, Open{Room: r.code, Fighter: p.fighter, Name: p.name, Waiting: int(time.Since(r.created).Seconds())})
				break
			}
		}
	}
	slices.SortFunc(out, func(a, b Open) int { return cmp.Or(b.Waiting-a.Waiting, strings.Compare(a.Room, b.Room)) })
	return out[:min(len(out), maxList)]
}

// Close рвёт все соединения: для остановки сервера.
func (h *Hub) Close() {
	h.once.Do(func() { close(h.done) })
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, r := range h.rooms {
		h.drop(r, "expired")
	}
}

func (h *Hub) sweep(every time.Duration) {
	t := time.NewTicker(every)
	defer t.Stop()
	for {
		select {
		case <-h.done:
			return
		case now := <-t.C:
			h.mu.Lock()
			for _, r := range h.rooms {
				ttl := h.opts.IdleTTL
				if !r.used {
					ttl = min(ttl, h.opts.UnusedTTL)
				}
				idle := !r.empty.IsZero() && now.Sub(r.empty) > ttl
				if idle || now.Sub(r.created) > h.opts.TTL {
					h.drop(r, "expired")
				}
			}
			h.mu.Unlock()
		}
	}
}

// drop убирает комнату; оставшимся на связи отправляет причину. Под h.mu.
func (h *Hub) drop(r *room, code string) {
	delete(h.rooms, r.code)
	for _, p := range r.players {
		if p == nil {
			continue
		}
		if p.timer != nil {
			p.timer.Stop()
		}
		if p.client != nil {
			p.client.send(message{T: "error", Code: code})
			p.client.close()
		}
	}
}

type joinRequest struct {
	T       string `json:"t"`
	Room    string `json:"room"`
	Version string `json:"version"`
	Fighter string `json:"fighter"`
	Secret  string `json:"secret"`
	Name    string `json:"name"`
}

// message — всё, что сервер говорит от себя.
type message struct {
	T        string   `json:"t"`
	Side     *int     `json:"side,omitempty"`
	Secret   string   `json:"secret,omitempty"`
	Seed     *uint32  `json:"seed,omitempty"`
	Fighters []string `json:"fighters,omitempty"`
	Names    []string `json:"names,omitempty"`
	Online   *bool    `json:"online,omitempty"`
	Code     string   `json:"code,omitempty"`
}

func peerMessage(online bool) message { return message{T: "peer", Online: &online} }

// join сажает клиента в комнату. Непустой code — отказ.
func (h *Hub) join(c *client, q joinRequest) (r *room, side int, code string) {
	if q.T != "join" || q.Version == "" || len(q.Version) > 64 || !game.Fighter(q.Fighter) {
		return nil, 0, "bad_request"
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	r = h.rooms[q.Room]
	if r == nil {
		return nil, 0, "not_found"
	}
	side = -1
	back := false
	for i, p := range r.players {
		if p != nil && q.Secret != "" && subtle.ConstantTimeCompare([]byte(p.secret), []byte(q.Secret)) == 1 {
			side, back = i, true
		}
	}
	// Разные сборки разведут бои, поэтому версия сверяется и при возвращении.
	if r.version != "" && r.version != q.Version && (back || r.players != [2]*player{}) {
		return nil, 0, "version"
	}
	if !back {
		for i := 1; i >= 0; i-- {
			if r.players[i] == nil {
				side = i
			}
		}
		if side < 0 {
			return nil, 0, "full"
		}
		if other := r.players[1-side]; other != nil && game.Fighters[other.fighter] != game.Fighters[q.Fighter] {
			return nil, 0, "fighter"
		}
		name, ok := game.CleanName(q.Name)
		if !ok {
			name = ""
		}
		r.players[side] = &player{secret: token(), fighter: q.Fighter, name: name}
		r.version = q.Version
	}
	p, other := r.players[side], r.players[1-side]
	if p.timer != nil {
		p.timer.Stop()
		p.timer = nil
	}
	// Сеть сменилась, а старое соединение ещё не признано мёртвым.
	if p.client != nil {
		p.client.close()
	}
	p.client = c
	r.empty, r.used = time.Time{}, true

	joined := message{T: "joined", Side: &side, Secret: p.secret}
	if back && r.started {
		// Перезагрузившему страницу нужно всё, что было в start.
		joined.Seed, joined.Fighters, joined.Names = &r.seed, r.fighters(), r.names()
	}
	c.send(joined)
	switch {
	case back && r.started:
		c.send(peerMessage(other.client != nil))
		if other.client != nil {
			other.client.send(peerMessage(true))
		}
	case !r.started && other != nil && other.client != nil:
		r.started = true
		var b [4]byte
		rand.Read(b[:])
		r.seed = binary.BigEndian.Uint32(b[:])
		for i, pl := range r.players {
			s := i
			pl.client.send(message{T: "start", Side: &s, Seed: &r.seed, Fighters: r.fighters(), Names: r.names()})
		}
	}
	return r, side, ""
}

func (r *room) fighters() []string { return []string{r.players[0].fighter, r.players[1].fighter} }

func (r *room) names() []string { return []string{r.players[0].name, r.players[1].name} }

// relay пересылает сообщение другому игроку как есть.
func (h *Hub) relay(r *room, side int, raw []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if p := r.players[1-side]; p != nil && p.client != nil {
		p.client.sendRaw(raw)
	}
}

// leave отмечает обрыв и начинает отсчёт на возвращение.
func (h *Hub) leave(r *room, side int, c *client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	p := r.players[side]
	if h.rooms[r.code] != r || p == nil || p.client != c {
		return // место уже занято новым соединением или комнаты нет
	}
	p.client = nil
	if other := r.players[1-side]; other != nil && other.client != nil {
		other.client.send(peerMessage(false))
	} else {
		r.empty = time.Now()
	}
	var timer *time.Timer
	timer = time.AfterFunc(h.opts.Reconnect, func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		if h.rooms[r.code] != r || p.timer != timer {
			return
		}
		if r.started {
			h.drop(r, "peer_gone")
			return
		}
		r.players[side] = nil // до старта ссылка остаётся рабочей
	})
	p.timer = timer
}
