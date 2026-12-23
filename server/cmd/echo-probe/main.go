// echo-probe — опыт 2 из docs/plans/4-online.md: шлёт 30 сообщений в секунду на
// эхо-сервер и печатает обычную задержку, худшие 5% и провалы.
//
//	go run ./cmd/echo-probe -url wss://example.com/ws/echo -for 5m
package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"slices"
	"strconv"
	"time"

	"github.com/coder/websocket"
)

type result struct {
	sent, got           int
	median, p95, worst5 time.Duration // worst5 — среднее по худшим 5%
	max, longestSilence time.Duration
	gaps                int
}

// summarize: arrivals — моменты приёма ответов, по порядку.
func summarize(sent int, rtts []time.Duration, arrivals []time.Time, gap time.Duration) result {
	r := result{sent: sent, got: len(rtts)}
	for i := 1; i < len(arrivals); i++ {
		d := arrivals[i].Sub(arrivals[i-1])
		r.longestSilence = max(r.longestSilence, d)
		if d >= gap {
			r.gaps++
		}
	}
	if len(rtts) == 0 {
		return r
	}
	s := slices.Sorted(slices.Values(rtts))
	n := len(s)
	r.median, r.p95, r.max = s[n/2], s[(n-1)*95/100], s[n-1]
	tail := s[n-max(n/20, 1):]
	var sum time.Duration
	for _, d := range tail {
		sum += d
	}
	r.worst5 = sum / time.Duration(len(tail))
	return r
}

func probe(ctx context.Context, url string, hz int, length, gap time.Duration) (result, error) {
	ws, _, err := websocket.Dial(ctx, url, nil)
	if err != nil {
		return result{}, err
	}
	defer ws.CloseNow()

	start := time.Now()
	var rtts []time.Duration
	var arrivals []time.Time
	read := make(chan struct{})
	readCtx, stopRead := context.WithCancel(ctx)
	defer stopRead()
	go func() {
		defer close(read)
		for {
			_, raw, err := ws.Read(readCtx)
			if err != nil {
				return
			}
			// В сообщении время отправки от начала опыта: часы нужны только свои.
			sentAt, err := strconv.ParseInt(string(raw), 10, 64)
			if err != nil {
				continue
			}
			now := time.Now()
			rtts = append(rtts, now.Sub(start)-time.Duration(sentAt))
			arrivals = append(arrivals, now)
		}
	}()

	tick := time.NewTicker(time.Second / time.Duration(hz))
	defer tick.Stop()
	end := time.After(length)
	sent := 0
loop:
	for {
		select {
		case <-end:
			break loop
		case <-ctx.Done():
			break loop
		case <-read:
			log.Print("соединение оборвалось раньше времени")
			break loop
		case <-tick.C:
			msg := strconv.FormatInt(int64(time.Since(start)), 10)
			if err := ws.Write(ctx, websocket.MessageText, []byte(msg)); err != nil {
				log.Printf("отправка: %v", err)
				break loop
			}
			sent++
		}
	}
	time.Sleep(2 * time.Second) // дождаться опоздавших
	stopRead()
	<-read
	return summarize(sent, rtts, arrivals, gap), nil
}

func main() {
	url := flag.String("url", "ws://127.0.0.1:8787/ws/echo", "адрес эхо-сервера")
	hz := flag.Int("rate", 30, "сообщений в секунду")
	length := flag.Duration("for", 5*time.Minute, "сколько слать (сервер держит соединение до 10 минут)")
	gap := flag.Duration("gap", 250*time.Millisecond, "пауза между ответами, которая считается провалом")
	flag.Parse()
	if *hz < 1 || *hz > 100 {
		log.Fatal("-rate от 1 до 100")
	}
	r, err := probe(context.Background(), *url, *hz, *length, *gap)
	if err != nil {
		log.Fatal(err)
	}
	ms := func(d time.Duration) string { return fmt.Sprintf("%.1f мс", float64(d)/float64(time.Millisecond)) }
	fmt.Printf("отправлено %d, вернулось %d, потеряно %d\n", r.sent, r.got, r.sent-r.got)
	fmt.Printf("обычная задержка (медиана) %s, 95%% укладываются в %s\n", ms(r.median), ms(r.p95))
	fmt.Printf("худшие 5%% в среднем %s, максимум %s\n", ms(r.worst5), ms(r.max))
	fmt.Printf("провалы от %s: %d, самая длинная тишина %s\n", ms(*gap), r.gaps, ms(r.longestSilence))
}
