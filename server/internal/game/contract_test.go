package game

import (
	"encoding/json"
	"os"
	"reflect"
	"slices"
	"testing"
)

// Образец пишут тесты игры (packages/tournament/test/contract.test.ts). Разошлось — правь списки здесь.
func TestContract(t *testing.T) {
	raw, err := os.ReadFile("../../../contract/game.json")
	if err != nil {
		t.Fatal(err)
	}
	var want struct {
		Fighters map[string]string
		Levels   []string
		Reasons  []string
	}
	if err := json.Unmarshal(raw, &want); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(Fighters, want.Fighters) {
		t.Errorf("бойцы: на сервере %v, в игре %v", Fighters, want.Fighters)
	}
	if !slices.Equal(slices.Sorted(slices.Values(Levels)), slices.Sorted(slices.Values(want.Levels))) {
		t.Errorf("уровни: на сервере %v, в игре %v", Levels, want.Levels)
	}
	if !slices.Equal(slices.Sorted(slices.Values(Reasons)), slices.Sorted(slices.Values(want.Reasons))) {
		t.Errorf("причины конца: на сервере %v, в игре %v", Reasons, want.Reasons)
	}
}
