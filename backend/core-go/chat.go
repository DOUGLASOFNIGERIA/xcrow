package main

import (
	"errors"
	"net/http"
	"strings"
)

func (a *App) handleSendMessage(w http.ResponseWriter, r *http.Request) {
	u := userFrom(r.Context())
	id := r.PathValue("id")
	var req struct {
		Body string `json:"body"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, 400, "bad_request", err.Error())
		return
	}
	body := strings.TrimSpace(req.Body)
	if body == "" {
		writeError(w, 422, "empty_message", "Write a message first.")
		return
	}
	if len(body) > 4000 {
		writeError(w, 422, "message_too_long", "Keep messages under 4000 characters.")
		return
	}
	var out *Message
	err := a.db.Mutate(func(st *State) error {
		e := st.Escrows[id]
		if e == nil {
			return errNotFound
		}
		if u.Role != "admin" && e.BuyerID != u.ID && e.SellerID != u.ID {
			return errors.New("You are not a participant in this escrow.")
		}
		m := &Message{
			ID: newID("msg"), EscrowID: id, SenderID: u.ID,
			SenderName: u.Name, Body: body, CreatedAt: now(),
		}
		st.Messages = append(st.Messages, m)
		other := e.BuyerID
		if u.ID == e.BuyerID {
			other = e.SellerID
		}
		preview := body
		if len(preview) > 80 {
			preview = preview[:80] + "…"
		}
		a.notify(st, other, "chat", "New message from "+u.Name, preview, id)
		a.hub.Publish(other, Event{Type: "chat.message", Data: m, At: now()})
		a.hub.Publish(u.ID, Event{Type: "chat.message", Data: m, At: now()})
		cp := *m
		out = &cp
		return nil
	})
	if err != nil {
		writeError(w, 403, "forbidden", err.Error())
		return
	}
	writeJSON(w, 201, out)
}
