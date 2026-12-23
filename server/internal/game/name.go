package game

import (
	"strings"
	"unicode"
	"unicode/utf8"
)

// CleanName — имя игрока без пробелов по краям; false, если оно не годится.
// Только видимые знаки: управляющие и невидимые ломают таблицу и список комнат.
func CleanName(name string) (string, bool) {
	name = strings.TrimSpace(name)
	n := utf8.RuneCountInString(name)
	bad := strings.ContainsFunc(name, func(r rune) bool { return r == utf8.RuneError || !unicode.IsPrint(r) })
	return name, n >= 2 && n <= 20 && !bad
}
