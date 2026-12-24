// Пакет game — общие с клиентом списки: по ним сервер проверяет присланное.
// С игрой их сверяет contract_test.go.
package game

import "slices"

// Fighters — id бойцов и их сетка.
var Fighters = map[string]string{
	"ayaal": "men", "dyuluur": "men", "aisen": "men", "keskil": "men", "ivan": "men", "sandal": "men",
	"tuyaara": "women", "sardaana": "women",
}

func Division(d string) bool { return d == "men" || d == "women" }

// Levels — уровни сложности.
var Levels = []string{"easy", "normal", "hard"}

func Level(l string) bool { return slices.Contains(Levels, l) }

// Reasons — чем кончается схватка.
var Reasons = []string{"pulled", "torn", "fell", "warnings", "time"}

func Reason(r string) bool { return slices.Contains(Reasons, r) }

func Fighter(id string) bool { return Fighters[id] != "" }
