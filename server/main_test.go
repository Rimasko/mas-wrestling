package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestConfig(t *testing.T) {
	load := func(env map[string]string) (config, error) {
		return loadConfig(func(k string) string { return env[k] })
	}
	c, err := load(nil)
	if err != nil || c.addr != "127.0.0.1:8787" || c.driver != "turso" ||
		c.api.Google.Enabled || c.api.Yandex.Enabled || c.api.Telegram.Enabled || c.api.DevAuth || c.api.Echo {
		t.Fatalf("по умолчанию всё выключено: %+v %v", c, err)
	}
	// Одного ключа мало: вход включается только отдельной настройкой.
	if c, _ := load(map[string]string{"MAS_GOOGLE_CLIENT_ID": "x"}); c.api.Google.Enabled {
		t.Fatal("google включился сам")
	}
	for name, env := range map[string]map[string]string{
		"dev наружу":             {"MAS_AUTH_DEV": "1", "MAS_ADDR": "0.0.0.0:8787"},
		"dev с пустым хостом":    {"MAS_AUTH_DEV": "1", "MAS_ADDR": ":8787"},
		"dev за доменом":         {"MAS_AUTH_DEV": "1", "MAS_PUBLIC_URL": "https://mas.example"},
		"вход без ключа":         {"MAS_AUTH_GOOGLE": "1"},
		"вход без секрета":       {"MAS_AUTH_YANDEX": "1", "MAS_YANDEX_CLIENT_ID": "x"},
		"вход по открытому http": {"MAS_AUTH_GOOGLE": "1", "MAS_GOOGLE_CLIENT_ID": "x", "MAS_PUBLIC_URL": "http://mas.example"},
		"кривой адрес":           {"MAS_PUBLIC_URL": "mas.example"},
		"короткий ключ отчёта":   {"MAS_STATS_TOKEN": "123"},
	} {
		if _, err := load(env); err == nil {
			t.Error("должно отклоняться:", name)
		}
	}
	if _, err := load(map[string]string{"MAS_AUTH_DEV": "1"}); err != nil {
		t.Fatal(err)
	}
}

func TestStatic(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "index.html"), []byte("игра"), 0o600)
	os.Mkdir(filepath.Join(dir, "assets"), 0o700)
	os.WriteFile(filepath.Join(dir, "assets", "a.js"), []byte("js"), 0o600)
	h := static(dir)
	for path, want := range map[string]string{"/": "игра", "/room": "игра", "/assets": "игра", "/assets/a.js": "js"} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
		if w.Body.String() != want {
			t.Error(path, w.Code, w.Body.String())
		}
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/no.js", nil))
	if w.Code != 404 {
		t.Error(w.Code)
	}
}
