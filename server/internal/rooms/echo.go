package rooms

import (
	"context"
	"net/http"
	"time"

	"github.com/coder/websocket"
	"golang.org/x/time/rate"
)

// Echo — сервер для опыта 2: возвращает каждое сообщение как есть. Открыт всем,
// поэтому ограничены размер, частота, длительность и число соединений.
func Echo(origins []string, maxConns int, maxLife time.Duration) http.Handler {
	slots := make(chan struct{}, maxConns)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case slots <- struct{}{}:
			defer func() { <-slots }()
		default:
			http.Error(w, "занято", http.StatusServiceUnavailable)
			return
		}
		ws, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: origins})
		if err != nil {
			return
		}
		defer ws.CloseNow()
		ws.SetReadLimit(maxMessage)
		ctx, cancel := context.WithTimeout(context.Background(), maxLife)
		defer cancel()
		limit := rate.NewLimiter(120, 240)
		for {
			kind, raw, err := ws.Read(ctx)
			if err != nil || !limit.Allow() {
				return
			}
			wc, stop := context.WithTimeout(ctx, writeTimeout)
			err = ws.Write(wc, kind, raw)
			stop()
			if err != nil {
				return
			}
		}
	})
}
