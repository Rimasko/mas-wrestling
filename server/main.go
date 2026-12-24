// Сервер MAS: таблицы, аккаунты, комнаты и раздача собранной игры. Настройки — в README.
package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"mas/server/internal/api"
	"mas/server/internal/rooms"
	"mas/server/internal/store"
)

const keepBackups = 7

type config struct {
	addr, driver, db, backups, static string
	api                               api.Config
}

func loadConfig(env func(string) string) (config, error) {
	get := func(name, def string) string {
		if v := env(name); v != "" {
			return v
		}
		return def
	}
	on := func(name string) bool { return env(name) == "1" }
	c := config{
		addr:    get("MAS_ADDR", "127.0.0.1:8787"),
		driver:  get("MAS_DB_DRIVER", "turso"),
		db:      get("MAS_DB", "data/mas.db"),
		backups: get("MAS_BACKUP_DIR", "data/backups"),
		static:  env("MAS_STATIC"),
	}
	public, err := url.Parse(strings.TrimSuffix(get("MAS_PUBLIC_URL", "http://localhost:8787"), "/"))
	if err != nil || (public.Scheme != "http" && public.Scheme != "https") || public.Host == "" || public.Path != "" {
		return c, errors.New("MAS_PUBLIC_URL: нужен адрес вида https://example.com")
	}
	c.api = api.Config{
		PublicURL:  public,
		TrustProxy: on("MAS_TRUST_PROXY"),
		Echo:       on("MAS_ECHO"),
		DevAuth:    on("MAS_AUTH_DEV"),
		StatsToken: env("MAS_STATS_TOKEN"),
	}
	if t := c.api.StatsToken; t != "" && len(t) < 16 {
		return c, errors.New("MAS_STATS_TOKEN: нужно не меньше 16 знаков")
	}
	for _, o := range strings.Split(env("MAS_ALLOWED_ORIGINS"), ",") {
		if o = strings.TrimSpace(o); o != "" {
			c.api.Origins = append(c.api.Origins, o)
		}
	}
	anyAuth := false
	for _, p := range []struct {
		name   string
		secret bool
		to     *api.Provider
	}{{"GOOGLE", false, &c.api.Google}, {"YANDEX", true, &c.api.Yandex}, {"TELEGRAM", true, &c.api.Telegram}} {
		if !on("MAS_AUTH_" + p.name) {
			continue
		}
		*p.to = api.Provider{Enabled: true, ClientID: env("MAS_" + p.name + "_CLIENT_ID"), ClientSecret: env("MAS_" + p.name + "_CLIENT_SECRET")}
		if p.to.ClientID == "" || p.secret && p.to.ClientSecret == "" {
			return c, fmt.Errorf("вход %s включён, но не заданы MAS_%s_CLIENT_ID/SECRET", p.name, p.name)
		}
		anyAuth = true
	}
	if anyAuth && public.Scheme != "https" && !api.IsLoopback(public.Host) {
		return c, errors.New("со входом нужен https: иначе сессия идёт по сети открытой")
	}
	if c.api.DevAuth && (!api.IsLoopback(c.addr) || !api.IsLoopback(public.Host)) {
		return c, errors.New("MAS_AUTH_DEV работает только когда сервер слушает localhost")
	}
	return c, nil
}

// static раздаёт сборку игры; неизвестный путь без расширения — это index.html.
func static(dir string) http.Handler {
	root := http.Dir(dir)
	files := http.FileServer(root)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := path.Clean("/" + r.URL.Path)
		f, err := root.Open(name)
		if err == nil {
			info, statErr := f.Stat()
			f.Close()
			// Списки каталогов не показываем.
			if statErr == nil && info.IsDir() && name != "/" {
				err = os.ErrNotExist
			}
		}
		if err != nil {
			if path.Ext(name) != "" {
				http.NotFound(w, r)
				return
			}
			http.ServeFile(w, r, filepath.Join(dir, "index.html"))
			return
		}
		files.ServeHTTP(w, r)
	})
}

func maintain(ctx context.Context, st *store.Store, dir string) {
	t := time.NewTicker(time.Hour)
	defer t.Stop()
	for {
		if err := st.DeleteExpiredSessions(ctx); err != nil {
			log.Printf("чистка сессий: %v", err)
		}
		if dir != "off" {
			if _, err := st.Backup(ctx, dir, time.Now(), keepBackups); err != nil {
				log.Printf("копия базы: %v", err)
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

func run() error {
	cfg, err := loadConfig(os.Getenv)
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	st, err := store.Open(ctx, cfg.driver, cfg.db)
	if err != nil {
		return fmt.Errorf("база: %w", err)
	}
	defer st.Close()

	opts := rooms.Defaults()
	for _, o := range append([]string{cfg.api.PublicURL.String()}, cfg.api.Origins...) {
		if u, err := url.Parse(o); err == nil {
			opts.Origins = append(opts.Origins, u.Host)
		}
	}
	hub := rooms.NewHub(opts)
	defer hub.Close()

	s := api.New(cfg.api, st, hub)
	mux := http.NewServeMux()
	s.Routes(mux)
	if cfg.static != "" {
		mux.Handle("/", static(cfg.static))
	}
	srv := &http.Server{
		Addr: cfg.addr, Handler: s.Wrap(mux),
		ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 20 * time.Second,
		WriteTimeout: 30 * time.Second, IdleTimeout: time.Minute,
		// Встроенные сообщения net/http содержат адреса клиентов.
		ErrorLog: log.New(io.Discard, "", 0),
	}

	done := make(chan struct{})
	go func() { maintain(ctx, st, cfg.backups); close(done) }()
	stopped := make(chan struct{})
	go func() {
		defer close(stopped)
		<-ctx.Done()
		hub.Close()
		c, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		srv.Shutdown(c)
	}()

	log.Printf("слушаю %s, сайт %s, база %s", cfg.addr, cfg.api.PublicURL, cfg.driver)
	err = srv.ListenAndServe()
	stop()
	<-stopped // ListenAndServe возвращается сразу, а начатые запросы ещё идут
	<-done    // копия не должна оборваться закрытием базы
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
