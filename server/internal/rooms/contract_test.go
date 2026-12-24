package rooms

import (
	"encoding/json"
	"os"
	"slices"
	"testing"
)

// Образец — из packages/net/test/contract.test.ts. За незнакомое сообщение сервер рвёт связь.
func TestContract(t *testing.T) {
	raw, err := os.ReadFile("../../../contract/messages.json")
	if err != nil {
		t.Fatal(err)
	}
	var want []string
	if err := json.Unmarshal(raw, &want); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(slices.Sorted(slices.Values(relayed)), slices.Sorted(slices.Values(want))) {
		t.Fatalf("сервер пересылает %v, игра шлёт %v", relayed, want)
	}
}
