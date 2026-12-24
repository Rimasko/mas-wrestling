package api

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"mas/server/internal/store"
)

const historyPage = 50

// history отдаёт законченные турниры страницами: все сразу могли бы занять мегабайты.
func (s *Server) history(w http.ResponseWriter, r *http.Request) {
	u, ok := s.user(w, r)
	if !ok {
		return
	}
	after, ok := parseCursor(r.URL.Query().Get("after"))
	if !ok {
		fail(w, http.StatusBadRequest, "bad_request")
		return
	}
	// На один больше: так видно, есть ли следующая страница.
	list, err := s.store.History(r.Context(), u.ID, after, historyPage+1)
	if err != nil {
		internal(w, r, err)
		return
	}
	var next *string
	if len(list) > historyPage {
		list = list[:historyPage]
		last := list[historyPage-1]
		c := fmt.Sprintf("%d.%s", last.FinishedAt, last.ID)
		next = &c
	}
	reply(w, http.StatusOK, map[string]any{"tournaments": list, "next": next})
}

func parseCursor(v string) (store.Cursor, bool) {
	if v == "" {
		return store.Cursor{}, true
	}
	at, id, _ := strings.Cut(v, ".")
	n, err := strconv.ParseInt(at, 10, 64)
	return store.Cursor{FinishedAt: n, ID: id}, err == nil && n >= 0 && idPattern.MatchString(id)
}
