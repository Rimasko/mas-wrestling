package api

import (
	"crypto/subtle"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

const (
	eventsPath = "/api/events"
	// На день больше срока в 60 дней и день вперёд: часы телефона и его пояс не совпадают с UTC.
	maxCohortAge   = 61
	maxCohortAhead = 1
	statsDays      = 60
	maxStatsDays   = 36500
)

// Порядок здесь — порядок столбцов отчёта.
var events = []string{"open", "loaded", "bout1_start", "bout1_end", "match1_end", "bout2_start", "return1", "return7", "share", "challenge_open", "desync", "crash"}

var tagPattern = regexp.MustCompile(`^[a-z0-9-]{1,32}$`)

// Хранилище доверяет входу, поэтому вся проверка здесь.
func (s *Server) count(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Cohort string   `json:"cohort"`
		Tag    string   `json:"tag"`
		Events []string `json:"events"`
	}
	if !decode(w, r, &q) {
		return
	}
	if !validCohort(q.Cohort) || q.Tag != "" && !tagPattern.MatchString(q.Tag) || !validEvents(q.Events) {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	if err := s.store.Count(r.Context(), daysAgo(maxCohortAge), q.Cohort, q.Tag, q.Events); err != nil {
		internal(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// daysAgo — дата по UTC в том виде, в каком лежат когорты: такие строки сравниваются как даты.
func daysAgo(n int) string { return time.Now().UTC().AddDate(0, 0, -n).Format(time.DateOnly) }

func validCohort(c string) bool {
	_, err := time.Parse(time.DateOnly, c)
	return err == nil && c >= daysAgo(maxCohortAge) && c <= daysAgo(-maxCohortAhead)
}

func validEvents(list []string) bool {
	if len(list) == 0 || len(list) > len(events) {
		return false
	}
	for i, e := range list {
		if !slices.Contains(events, e) || slices.Contains(list[:i], e) {
			return false
		}
	}
	return true
}

func (s *Server) stats(w http.ResponseWriter, r *http.Request) {
	// Сравнение за постоянное время: по задержке ответа ключ не подобрать.
	if subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+s.cfg.StatsToken)) != 1 {
		fail(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	days := statsDays
	if v := r.URL.Query().Get("days"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > maxStatsDays {
			fail(w, http.StatusBadRequest, "bad_request")
			return
		}
		days = n
	}
	rows, err := s.store.Counters(r.Context(), daysAgo(days))
	if err != nil {
		internal(w, r, err)
		return
	}
	var out strings.Builder
	out.WriteString("cohort\ttag\t" + strings.Join(events, "\t") + "\n")
	// Строки одной пары «когорта, метка» идут подряд.
	for i := 0; i < len(rows); {
		cohort, tag := rows[i].Cohort, rows[i].Tag
		n := make([]int, len(events))
		for ; i < len(rows) && rows[i].Cohort == cohort && rows[i].Tag == tag; i++ {
			if c := slices.Index(events, rows[i].Event); c >= 0 {
				n[c] = rows[i].N
			}
		}
		if tag == "" {
			tag = "-"
		}
		out.WriteString(cohort + "\t" + tag)
		for _, v := range n {
			out.WriteString("\t" + strconv.Itoa(v))
		}
		out.WriteString("\n")
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Write([]byte(out.String()))
}
