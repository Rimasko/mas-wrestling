package main

import (
	"context"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"mas/server/internal/rooms"
)

func TestSummarize(t *testing.T) {
	var rtts []time.Duration
	for i := 100; i >= 1; i-- {
		rtts = append(rtts, time.Duration(i)*time.Millisecond)
	}
	t0 := time.Now()
	r := summarize(101, rtts, []time.Time{t0, t0.Add(30 * time.Millisecond), t0.Add(530 * time.Millisecond)}, 250*time.Millisecond)
	if r.median != 51*time.Millisecond || r.p95 != 95*time.Millisecond || r.worst5 != 98*time.Millisecond ||
		r.gaps != 1 || r.longestSilence != 500*time.Millisecond {
		t.Fatalf("%+v", r)
	}
	if r := summarize(3, nil, nil, time.Second); r.got != 0 || r.median != 0 {
		t.Fatalf("%+v", r)
	}
}

func TestProbe(t *testing.T) {
	srv := httptest.NewServer(rooms.Echo(nil, 1, time.Minute))
	defer srv.Close()
	r, err := probe(context.Background(), "ws"+strings.TrimPrefix(srv.URL, "http"), 30, time.Second, 250*time.Millisecond)
	if err != nil || r.sent < 20 || r.got != r.sent {
		t.Fatalf("%+v %v", r, err)
	}
}
