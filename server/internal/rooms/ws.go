package rooms

import (
	"context"
	"encoding/json"
	"net/http"
	"slices"
	"sync"
	"time"

	"github.com/coder/websocket"
	"golang.org/x/time/rate"
)

const (
	maxMessage   = 1024
	queueSize    = 256 // около четырёх секунд отставания получателя
	writeTimeout = 5 * time.Second
	joinTimeout  = 10 * time.Second
)

// relayed — сообщения игроков друг другу. Остальное шлёт только сервер.
var relayed = []string{"in", "hash", "ping", "pong", "next", "ready"}

// client — очередь на отправку одного соединения. Пишет только своя горутина,
// чтобы медленный получатель не тормозил комнату.
type client struct {
	out  chan []byte
	done chan struct{}
	once sync.Once
}

func (c *client) close() { c.once.Do(func() { close(c.done) }) }

func (c *client) sendRaw(raw []byte) {
	select {
	case c.out <- raw:
	default:
		c.close() // не успевает читать — пусть переподключится
	}
}

func (c *client) send(m message) {
	raw, err := json.Marshal(m)
	if err == nil {
		c.sendRaw(raw)
	}
}

func (c *client) write(ws *websocket.Conn, raw []byte) error {
	ctx, cancel := context.WithTimeout(context.Background(), writeTimeout)
	defer cancel()
	return ws.Write(ctx, websocket.MessageText, raw)
}

func (c *client) writeLoop(ws *websocket.Conn) {
	for {
		select {
		case raw := <-c.out:
			if c.write(ws, raw) != nil {
				ws.CloseNow()
				return
			}
		case <-c.done:
			// Дослать причину отказа и только потом закрыть.
			for len(c.out) > 0 {
				if c.write(ws, <-c.out) != nil {
					break
				}
			}
			ws.Close(websocket.StatusNormalClosure, "")
			return
		}
	}
}

// ServeHTTP — одно соединение игрока. Первым он шлёт join.
func (h *Hub) ServeHTTP(w http.ResponseWriter, req *http.Request) {
	ws, err := websocket.Accept(w, req, &websocket.AcceptOptions{OriginPatterns: h.opts.Origins})
	if err != nil {
		return
	}
	ws.SetReadLimit(maxMessage)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	c := &client{out: make(chan []byte, queueSize), done: make(chan struct{})}
	written := make(chan struct{})
	go func() { c.writeLoop(ws); close(written) }()
	defer func() {
		c.close()
		<-written
		ws.CloseNow()
	}()

	first, stop := context.WithTimeout(ctx, joinTimeout)
	_, raw, err := ws.Read(first)
	stop()
	if err != nil {
		return
	}
	var q joinRequest
	if json.Unmarshal(raw, &q) != nil {
		c.send(message{T: "error", Code: "bad_request"})
		return
	}
	r, side, code := h.join(c, q)
	if code != "" {
		c.send(message{T: "error", Code: code})
		return
	}
	defer h.leave(r, side, c)

	// Молча пропавшую связь ловит только проверка: чтение само не вернётся.
	go func() {
		t := time.NewTicker(h.opts.PingEvery)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				pc, stop := context.WithTimeout(ctx, writeTimeout)
				err := ws.Ping(pc)
				stop()
				if err != nil {
					ws.CloseNow()
					return
				}
			}
		}
	}()

	limit := rate.NewLimiter(rate.Limit(h.opts.Rate), 2*h.opts.Rate)
	for {
		kind, raw, err := ws.Read(ctx)
		if err != nil {
			return
		}
		if !limit.Allow() {
			c.send(message{T: "error", Code: "rate"})
			return
		}
		// Не структура: она сравнила бы ключи без регистра и пропустила бы {"t":"error","T":"ping"}.
		var head map[string]json.RawMessage
		if kind != websocket.MessageText || json.Unmarshal(raw, &head) != nil {
			c.send(message{T: "error", Code: "bad_request"})
			return
		}
		var kindOf string
		json.Unmarshal(head["t"], &kindOf)
		if !slices.Contains(relayed, kindOf) {
			c.send(message{T: "error", Code: "bad_request"})
			return
		}
		h.relay(r, side, raw)
	}
}
