package api

import (
	"math"
	"slices"

	"mas/server/internal/game"
	"mas/server/internal/store"
)

// Очки и ход турнира — те же, что в игре (packages/tournament: score.ts, progress.ts;
// packages/bout: match.ts). Совпадение проверяют образцы contract/tournaments.json.

const (
	finalStage = 3
	maxLosses  = 2 // одно поражение переигрывается, второе — вылет
)

// firstStage — круг, с которого начинается сетка; финал всегда третий.
var firstStage = map[int]int{8: 1, 4: 2, 2: 3}

// levelMult — удвоенный множитель уровня: на среднем он полуторный, а очки целые.
var levelMult = map[string]int{"easy": 2, "normal": 3, "hard": 4}

// recount выводит итоги турнира из схваток и переписывает ими присланные.
// false — такого турнира по правилам сетки быть не могло.
func recount(t *store.Tournament) bool {
	stage, ok := firstStage[t.Size]
	if !ok {
		return false
	}
	losses, score := 0, 0
	beaten := []string{}
	for i := range t.Matches {
		m := &t.Matches[i]
		if stage > finalStage || losses == maxLosses || m.Stage != stage {
			return false
		}
		if m.Opponent == t.Fighter || slices.Contains(beaten, m.Opponent) {
			return false
		}
		// Проигранный поединок переигрывают с тем же соперником.
		if i > 0 && !t.Matches[i-1].Won && t.Matches[i-1].Opponent != m.Opponent {
			return false
		}
		if m.Wins, m.Losses, ok = countBouts(m.Bouts); !ok {
			return false
		}
		m.Won = m.Wins > m.Losses
		m.Score = matchScore(*m, t.Level)
		score += m.Score
		if m.Won {
			beaten = append(beaten, m.Opponent)
			stage++
		} else {
			losses++
		}
	}
	t.Champion, t.ReplayUsed = stage > finalStage, losses > 0
	if !t.Champion && losses < maxLosses {
		return false
	}
	if t.Champion {
		bonus := 150 * levelMult[t.Level]
		if t.ReplayUsed {
			bonus /= 2
		}
		score += bonus
	}
	t.Score = score
	return true
}

// countBouts считает победы сторон. Поединок идёт до двух побед, а после трёх схваток — до
// первого перевеса; false — кончился раньше последней схватки или не кончился вовсе.
func countBouts(bouts []store.Bout) (wins, losses int, ok bool) {
	for i, b := range bouts {
		if ok {
			return 0, 0, false
		}
		if b.Winner != nil && *b.Winner == 0 {
			wins++
		} else if b.Winner != nil {
			losses++
		}
		ok = max(wins, losses) == 2 || i >= 2 && wins != losses
	}
	return
}

func matchScore(m store.Match, level string) int {
	if !m.Won {
		return 0
	}
	points := 100
	if m.Losses == 0 {
		points += 50
	}
	for _, b := range m.Bouts {
		// По предупреждениям время — это отсчёт, а не бой: скорости оно не показывает.
		if b.Winner != nil && *b.Winner == 0 && b.Reason != "warnings" {
			points += max(0, 60-int(math.Ceil(b.Seconds)))
		}
	}
	return points * levelMult[level] / 2
}

// validOrigin проверяет seed и состав. У записей прежних сборок их нет.
func validOrigin(t store.Tournament) bool {
	if t.Seed != nil && !within(*t.Seed, math.MaxUint32) {
		return false
	}
	if t.Roster == nil {
		return true
	}
	size := 8
	if n := len(t.Roster); n <= 2 {
		size = 2
	} else if n <= 4 {
		size = 4
	}
	if size != t.Size || len(t.Roster) > 8 || !slices.Contains(t.Roster, t.Fighter) {
		return false
	}
	for i, f := range t.Roster {
		if game.Fighters[f] != t.Division || slices.Contains(t.Roster[:i], f) {
			return false
		}
	}
	return !slices.ContainsFunc(t.Matches, func(m store.Match) bool { return !slices.Contains(t.Roster, m.Opponent) })
}
