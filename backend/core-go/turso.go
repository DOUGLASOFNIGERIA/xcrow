package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"
)

// TursoStore persists the core state in Turso (libSQL HTTP API) using an
// optimistic compare-and-swap on a versioned row. Local file mode stays
// available when TURSO_DATABASE_URL is unset.
type TursoStore struct {
	mu         sync.Mutex
	url        string
	token      string
	key        string
	version    int
	st         *State
	httpClient *http.Client
}

type tursoValue struct {
	Type  string `json:"type"`
	Value any    `json:"value"`
}

type tursoStmt struct {
	SQL  string       `json:"sql"`
	Args []tursoValue `json:"args"`
}

type tursoRequest struct {
	Type string    `json:"type"`
	Stmt tursoStmt `json:"stmt"`
}

type tursoResponse struct {
	Results []struct {
		Type     string `json:"type"`
		Response struct {
			Result struct {
				Cols []struct {
					Name string `json:"name"`
				} `json:"cols"`
				Rows              [][]tursoValue `json:"rows"`
				AffectedRowCount  int            `json:"affected_row_count"`
			} `json:"result"`
		} `json:"response"`
		Error *struct {
			Message string `json:"message"`
		} `json:"error"`
	} `json:"results"`
}

func tursoText(v any) string {

	s, _ := v.(string)
	return s
}

func tursoInt(v any) int {
	switch n := v.(type) {
	case float64:
		return int(n)
	case string:
		var i int
		_, _ = fmt.Sscanf(n, "%d", &i)
		return i
	default:
		return 0
	}
}

func tursoPipeline(url, token string, stmts ...tursoStmt) (*tursoResponse, error) {
	if !strings.HasPrefix(url, "libsql://") && !strings.HasPrefix(url, "https://") && !strings.HasPrefix(url, "http://") {
		return nil, fmt.Errorf("unsupported TURSO_DATABASE_URL scheme")
	}
	endpoint := strings.Replace(url, "libsql://", "https://", 1)
	endpoint = strings.TrimRight(endpoint, "/") + "/v2/pipeline"

	reqs := make([]tursoRequest, 0, len(stmts))
	for _, s := range stmts {
		if s.Args == nil {
			s.Args = []tursoValue{}
		}
		reqs = append(reqs, tursoRequest{Type: "execute", Stmt: s})
	}
	body, err := json.Marshal(map[string]any{"requests": reqs})
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequest(http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{Timeout: 15 * time.Second}
	var res *http.Response
	for attempt := 0; attempt < 5; attempt++ {
		if req.GetBody != nil {
			if bodyReader, berr := req.GetBody(); berr == nil {
				req.Body = bodyReader
			}
		}
		res, err = client.Do(req)
		if err == nil {
			break
		}
		time.Sleep(time.Duration(150*(attempt+1)) * time.Millisecond)
	}
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, 8<<20))
	if err != nil {
		return nil, err
	}
	if res.StatusCode >= 400 {
		return nil, fmt.Errorf("turso HTTP %d: %s", res.StatusCode, strings.TrimSpace(string(raw)))
	}
	var out tursoResponse
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	for _, r := range out.Results {
		if r.Error != nil {
			return nil, errors.New(r.Error.Message)
		}
	}
	return &out, nil
}

func OpenTursoDB(url, token, key string) (*TursoStore, error) {
	if url == "" || token == "" {
		return nil, errors.New("TURSO_DATABASE_URL and TURSO_AUTH_TOKEN are required")
	}
	if _, err := tursoPipeline(url, token, tursoStmt{
		SQL: "CREATE TABLE IF NOT EXISTS xcrow_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0)",
	}); err != nil {
		return nil, err
	}
	s := &TursoStore{url: url, token: token, key: key, st: newState()}
	res, err := tursoPipeline(url, token, tursoStmt{
		SQL:  "SELECT value, version FROM xcrow_state WHERE key = ?",
		Args: []tursoValue{{Type: "text", Value: key}},
	})
	if err != nil {
		return nil, err
	}
	if len(res.Results) > 0 && len(res.Results[0].Response.Result.Rows) > 0 {
		row := res.Results[0].Response.Result.Rows[0]
		s.version = tursoInt(row[1].Value)
		if err := json.Unmarshal([]byte(tursoText(row[0].Value)), s.st); err != nil {
			return nil, err
		}
		normalizeState(s.st)
	} else {
		if err := s.cas([]byte("{}")); err != nil {
			return nil, err
		}
	}
	return s, nil
}

func normalizeState(st *State) {
	if st.Users == nil {
		st.Users = map[string]*User{}
	}
	if st.Escrows == nil {
		st.Escrows = map[string]*Escrow{}
	}
	if st.Messages == nil {
		st.Messages = []*Message{}
	}
	if st.Notifications == nil {
		st.Notifications = map[string]*Notification{}
	}
	if st.RefreshTokens == nil {
		st.RefreshTokens = map[string]*RefreshToken{}
	}
	if st.Challenges == nil {
		st.Challenges = map[string]*LoginChallenge{}
	}
}

func cloneState(st *State) (*State, error) {
	data, err := json.Marshal(st)
	if err != nil {
		return nil, err
	}
	var out State
	if err := json.Unmarshal(data, &out); err != nil {
		return nil, err
	}
	normalizeState(&out)
	return &out, nil
}

// cas writes state only if the row version still matches s.version.
func (s *TursoStore) cas(data []byte) error {
	res, err := tursoPipeline(s.url, s.token, tursoStmt{
		SQL: `INSERT INTO xcrow_state (key, value, version) VALUES (?, ?, 1)
		      ON CONFLICT(key) DO UPDATE SET value = excluded.value, version = xcrow_state.version + 1
		      WHERE xcrow_state.version = ?`,
		Args: []tursoValue{
			{Type: "text", Value: s.key},
			{Type: "text", Value: string(data)},
			{Type: "integer", Value: fmt.Sprint(s.version)},
		},
	})
	if err != nil {
		return err
	}
	if len(res.Results) == 0 || res.Results[0].Response.Result.AffectedRowCount != 1 {
		return errors.New("turso version conflict")
	}
	s.version++
	return nil
}

func (s *TursoStore) reload() error {
	res, err := tursoPipeline(s.url, s.token, tursoStmt{
		SQL:  "SELECT value, version FROM xcrow_state WHERE key = ?",
		Args: []tursoValue{{Type: "text", Value: s.key}},
	})
	if err != nil {
		return err
	}
	if len(res.Results) == 0 || len(res.Results[0].Response.Result.Rows) == 0 {
		return errors.New("turso state row missing")
	}
	row := res.Results[0].Response.Result.Rows[0]
	st := newState()
	if err := json.Unmarshal([]byte(tursoText(row[0].Value)), st); err != nil {
		return err
	}
	normalizeState(st)
	s.st = st
	s.version = tursoInt(row[1].Value)
	return nil
}

func (s *TursoStore) Read(fn func(*State) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return fn(s.st)
}

func (s *TursoStore) Mutate(fn func(*State) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for attempt := 0; attempt < 5; attempt++ {
		next, err := cloneState(s.st)
		if err != nil {
			return err
		}
		if err := fn(next); err != nil {
			return err
		}
		data, err := json.Marshal(next)
		if err != nil {
			return err
		}
		if err := s.cas(data); err == nil {
			s.st = next
			return nil
		} else if strings.Contains(err.Error(), "conflict") {
			if err := s.reload(); err != nil {
				return err
			}
			continue
		} else {
			return err
		}
	}
	return errors.New("too many Turso conflicts")
}

