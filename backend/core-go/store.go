package main

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"
)

// State is everything the core service persists. It is small enough to keep
// in memory and snapshot atomically to disk on every mutation.
type State struct {
	Users         map[string]*User          `json:"users"`
	Escrows       map[string]*Escrow        `json:"escrows"`
	Messages      []*Message               `json:"messages"`
	Notifications map[string]*Notification `json:"notifications"`
	RefreshTokens map[string]*RefreshToken `json:"refreshTokens"`
	Challenges    map[string]*LoginChallenge `json:"challenges"`
}

func newState() *State {
	return &State{
		Users:         map[string]*User{},
		Escrows:       map[string]*Escrow{},
		Messages:      []*Message{},
		Notifications: map[string]*Notification{},
		RefreshTokens: map[string]*RefreshToken{},
		Challenges:    map[string]*LoginChallenge{},
	}
}

// DB guards State with a RWMutex and persists it as an atomically replaced
// JSON snapshot.
type DB struct {
	mu   sync.RWMutex
	path string
	st   *State
}

// StateStore is implemented by both the local snapshot DB and TursoStore.
type StateStore interface {
	Read(fn func(*State) error) error
	Mutate(fn func(*State) error) error
}

// OpenDB selects Turso when TURSO_DATABASE_URL / TURSO_AUTH_TOKEN are set.
func OpenDB(path string) (StateStore, error) {
	if url, tok := os.Getenv("TURSO_DATABASE_URL"), os.Getenv("TURSO_AUTH_TOKEN"); url != "" && tok != "" {
		return OpenTursoDB(url, tok, "core")
	}
	return OpenFileDB(path)
}

func OpenFileDB(path string) (*DB, error) {
	db := &DB{path: path, st: newState()}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, err
	}
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return db, db.saveLocked()
	}
	if err != nil {
		return nil, err
	}
	if len(data) > 0 {
		if err := json.Unmarshal(data, db.st); err != nil {
			return nil, err
		}
		normalizeState(db.st)
	}
	return db, nil
}

// Read runs fn under the shared lock. Do not retain pointers after returning.
func (db *DB) Read(fn func(*State) error) error {
	db.mu.RLock()
	defer db.mu.RUnlock()
	return fn(db.st)
}

// Mutate runs fn under the exclusive lock and persists the state if fn
// succeeds.
func (db *DB) Mutate(fn func(*State) error) error {
	db.mu.Lock()
	defer db.mu.Unlock()
	if err := fn(db.st); err != nil {
		return err
	}
	return db.saveLocked()
}

func (db *DB) saveLocked() error {
	data, err := json.MarshalIndent(db.st, "", "  ")
	if err != nil {
		return err
	}
	tmp := db.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, db.path)
}
