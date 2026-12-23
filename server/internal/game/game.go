// Пакет game — общие с клиентом списки: по ним сервер проверяет присланное.
package game

// Fighters — id бойцов и их сетка.
var Fighters = map[string]string{
	"ayaal": "men", "dyuluur": "men", "aisen": "men", "keskil": "men", "timir": "men", "sandal": "men",
	"tuyaara": "women", "sardaana": "women",
}

func Division(d string) bool { return d == "men" || d == "women" }

func Level(l string) bool { return l == "easy" || l == "normal" || l == "hard" }

func Fighter(id string) bool { return Fighters[id] != "" }
