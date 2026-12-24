package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"sync"
	"time"
)

// Event is pushed to browsers over Server-Sent Events.
type Event struct {
	Type string    `json:"type"`
	Data any       `json:"data"`
	At   time.Time `json:"at"`
}

// Hub fans out events to connected SSE clients, per user.
type Hub struct {
	mu   sync.Mutex
	subs map[string]map[chan []byte]struct{}
}

func NewHub() *Hub { return &Hub{subs: map[string]map[chan []byte]struct{}{}} }

func (h *Hub) Subscribe(userID string) chan []byte {
	h.mu.Lock()
	defer h.mu.Unlock()
	ch := make(chan []byte, 32)
	if h.subs[userID] == nil {
		h.subs[userID] = map[chan []byte]struct{}{}
	}
	h.subs[userID][ch] = struct{}{}
	return ch
}

func (h *Hub) Unsubscribe(userID string, ch chan []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if m := h.subs[userID]; m != nil {
		delete(m, ch)
		close(ch)
		if len(m) == 0 {
			delete(h.subs, userID)
		}
	}
}

func (h *Hub) Publish(userID string, ev Event) {
	if userID == "" {
		return
	}
	data, err := json.Marshal(ev)
	if err != nil {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.subs[userID] {
		select {
		case ch <- data:
		default: // slow consumer: drop rather than block the engine
		}
	}
}

// notify persists a notification and pushes it live. Call while holding the
// DB write lock (inside Mutate).
func (a *App) notify(st *State, userID, typ, title, body, escrowID string) *Notification {
	if userID == "" {
		return nil
	}
	n := &Notification{
		ID: newID("ntf"), UserID: userID, Type: typ, Title: title,
		Body: body, EscrowID: escrowID, CreatedAt: now(),
	}
	st.Notifications[n.ID] = n
	a.hub.Publish(userID, Event{Type: "notification", Data: n, At: now()})
	return n
}

func (a *App) handleEvents(w http.ResponseWriter, r *http.Request) {
	token := r.URL.Query().Get("token")
	if token == "" {
		token = bearerToken(r)
	}
	claims, err := verifyJWT(a.cfg.JWTSecret, token)
	if err != nil {
		writeError(w, 401, "unauthorized", "Sign in to open the event stream.")
		return
	}
	userID, _ := claims["sub"].(string)
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeError(w, 500, "internal", "Streaming unsupported.")
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(200)
	fmt.Fprint(w, ": connected to XCROW events\n\n")
	flusher.Flush()

	ch := a.hub.Subscribe(userID)
	defer a.hub.Unsubscribe(userID, ch)

	ping := time.NewTicker(20 * time.Second)
	defer ping.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case msg, ok := <-ch:
			if !ok {
				return
			}
			fmt.Fprintf(w, "data: %s\n\n", msg)
			flusher.Flush()
		case <-ping.C:
			fmt.Fprint(w, ": ping\n\n")
			flusher.Flush()
		}
	}
}

func (a *App) handleListNotifications(w http.ResponseWriter, r *http.Request) {
	u := userFrom(r.Context())
	var list []*Notification
	var unread int
	_ = a.db.Read(func(st *State) error {
		for _, n := range st.Notifications {
			if n.UserID == u.ID {
				cp := *n
				list = append(list, &cp)
				if !n.Read {
					unread++
				}
			}
		}
		return nil
	})
	sort.Slice(list, func(i, j int) bool { return list[i].CreatedAt.After(list[j].CreatedAt) })
	if len(list) > 50 {
		list = list[:50]
	}
	writeJSON(w, 200, map[string]any{"notifications": list, "unread": unread})
}

func (a *App) handleReadNotifications(w http.ResponseWriter, r *http.Request) {
	u := userFrom(r.Context())
	_ = a.db.Mutate(func(st *State) error {
		for _, n := range st.Notifications {
			if n.UserID == u.ID {
				n.Read = true
			}
		}
		return nil
	})
	writeJSON(w, 200, map[string]any{"ok": true})
}

func bearerToken(r *http.Request) string {
	h := r.Header.Get("Authorization")
	if len(h) > 7 && h[:7] == "Bearer " {
		return h[7:]
	}
	return ""
}
