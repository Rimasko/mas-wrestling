package api

import (
	"encoding/json"
	"os"
	"slices"
	"testing"
)

// readContract читает образец, который пишут тесты игры. Нет файла — ошибка, а не пропуск.
func readContract(t *testing.T, name string, to any) {
	t.Helper()
	raw, err := os.ReadFile("../../../contract/" + name)
	if err == nil {
		err = json.Unmarshal(raw, to)
	}
	if err != nil {
		t.Fatal(err)
	}
}

// Образец — из apps/web/test/contract.test.ts. Незнакомое событие отклоняет всю пачку.
func TestContractEvents(t *testing.T) {
	var want []string
	readContract(t, "events.json", &want)
	if !slices.Equal(events, want) {
		t.Fatalf("на сервере %v, в игре %v", events, want)
	}
}
