package main

import (
	"bytes"
	"io"
	"net/http"
	"strings"
)

// handleAdminProxy forwards /api/admin/* to the Rails admin service after
// verifying the caller is an XCROW administrator.
func (a *App) handleAdminProxy(w http.ResponseWriter, r *http.Request) {
	u := userFrom(r.Context())
	if u.Role != "admin" {
		writeError(w, 403, "forbidden", "Admin access required.")
		return
	}
	rel := strings.TrimPrefix(r.URL.Path, "/api/admin")
	target := a.cfg.AdminURL + "/admin" + rel
	if r.URL.RawQuery != "" {
		target += "?" + r.URL.RawQuery
	}
	body, _ := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	req, err := http.NewRequestWithContext(r.Context(), r.Method, target, bytes.NewReader(body))
	if err != nil {
		writeError(w, 500, "internal", "Could not build admin request.")
		return
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Internal-Key", a.cfg.InternalKey)
	req.Header.Set("X-Admin-Email", u.Email)
	resp, err := a.http.Do(req)
	if err != nil {
		writeError(w, 502, "admin_unavailable", "The admin service is unavailable. Is Rails running?")
		return
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(resp.StatusCode)
	_, _ = w.Write(raw)
}

func (a *App) handleHealth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, map[string]any{"service": "xcrow-core", "status": "ok", "time": now()})
}
