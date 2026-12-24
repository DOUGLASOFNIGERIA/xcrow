package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type Config struct {
	Port         string
	DataDir      string
	SharedDir    string
	JWTSecret    []byte
	InternalKey  string
	LedgerURL    string
	RiskURL      string
	AdminURL     string
	AdminEmail   string
	AllowedOrigin string
	StaticDir    string
}

type App struct {
	cfg        Config
	db         StateStore
	hub        *Hub
	ledger     *LedgerClient
	risk       *RiskClient
	currencies map[string]Currency
	limiter    *Limiter
	http       *http.Client
}

func env(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func loadConfig() Config {
	return Config{
		Port:          env("XCROW_CORE_PORT", "8081"),
		DataDir:       env("XCROW_CORE_DATA", "data"),
		SharedDir:     env("XCROW_SHARED_DIR", filepath.Join("..", "..", "shared")),
		JWTSecret:     []byte(env("XCROW_JWT_SECRET", "xcrow-dev-jwt-secret-change-in-production")),
		InternalKey:   env("XCROW_INTERNAL_KEY", "xcrow-dev-internal-key"),
		LedgerURL:     env("XCROW_LEDGER_URL", "http://127.0.0.1:8082"),
		RiskURL:       env("XCROW_RISK_URL", "http://127.0.0.1:8084"),
		AdminURL:      env("XCROW_ADMIN_URL", "http://127.0.0.1:8083"),
		AdminEmail:    strings.ToLower(env("XCROW_ADMIN_EMAIL", "admin@xcrow.dev")),
		AllowedOrigin: env("XCROW_ALLOWED_ORIGIN", "http://localhost:5173"),
		StaticDir:     env("XCROW_STATIC_DIR", ""),
	}
}

func main() {
	cfg := loadConfig()
	db, err := OpenDB(filepath.Join(cfg.DataDir, "core.json"))
	if err != nil {
		log.Fatalf("open core database: %v", err)
	}
	currencies, err := loadCurrencies(cfg.SharedDir)
	if err != nil {
		log.Fatalf("load currency registry from %s: %v", cfg.SharedDir, err)
	}
	app := &App{
		cfg:        cfg,
		db:         db,
		hub:        NewHub(),
		ledger:     NewLedgerClient(cfg.LedgerURL, cfg.InternalKey),
		risk:       NewRiskClient(cfg.RiskURL, cfg.InternalKey),
		currencies: currencies,
		limiter:    NewLimiter(),
		http:       &http.Client{Timeout: 10 * time.Second},
	}

	mux := http.NewServeMux()

	// Public
	mux.HandleFunc("GET /api/health", app.handleHealth)
	mux.HandleFunc("GET /api/currencies", app.handleCurrencies)

	// Auth
	mux.HandleFunc("POST /api/auth/register", app.handleRegister)
	mux.HandleFunc("POST /api/auth/verify-email", app.handleVerifyEmail)
	mux.HandleFunc("POST /api/auth/login", app.handleLogin)
	mux.HandleFunc("POST /api/auth/2fa", app.handleVerify2FA)
	mux.HandleFunc("POST /api/auth/refresh", app.handleRefresh)
	mux.HandleFunc("POST /api/auth/logout", app.handleLogout)

	// Profile
	mux.HandleFunc("GET /api/me", app.requireAuth(app.handleMe))
	mux.HandleFunc("PATCH /api/me", app.requireAuth(app.handleUpdateMe))
	mux.HandleFunc("POST /api/me/password", app.requireAuth(app.handleChangePassword))
	mux.HandleFunc("POST /api/me/2fa", app.requireAuth(app.handleToggle2FA))
	mux.HandleFunc("POST /api/me/kyc", app.requireAuth(app.handleSubmitKYC))

	// Wallet
	mux.HandleFunc("GET /api/wallet", app.requireAuth(app.handleWallet))
	mux.HandleFunc("POST /api/wallet/deposit", app.requireAuth(app.handleDeposit))
	mux.HandleFunc("POST /api/wallet/withdraw", app.requireAuth(app.handleWithdraw))
	mux.HandleFunc("GET /api/wallet/transactions", app.requireAuth(app.handleTransactions))

	// Escrows
	mux.HandleFunc("POST /api/escrows", app.requireAuth(app.handleCreateEscrow))
	mux.HandleFunc("GET /api/escrows", app.requireAuth(app.handleListEscrows))
	mux.HandleFunc("GET /api/escrows/{id}", app.requireAuth(app.handleGetEscrow))
	mux.HandleFunc("POST /api/escrows/{id}/fund", app.requireAuth(app.handleFundEscrow))
	mux.HandleFunc("POST /api/escrows/{id}/deliver", app.requireAuth(app.handleDeliverEscrow))
	mux.HandleFunc("POST /api/escrows/{id}/release", app.requireAuth(app.handleReleaseEscrow))
	mux.HandleFunc("POST /api/escrows/{id}/dispute", app.requireAuth(app.handleDisputeEscrow))
	mux.HandleFunc("POST /api/escrows/{id}/cancel", app.requireAuth(app.handleCancelEscrow))
	mux.HandleFunc("POST /api/escrows/{id}/messages", app.requireAuth(app.handleSendMessage))

	// Realtime + notifications
	mux.HandleFunc("GET /api/events", app.handleEvents)
	mux.HandleFunc("GET /api/notifications", app.requireAuth(app.handleListNotifications))
	mux.HandleFunc("POST /api/notifications/read-all", app.requireAuth(app.handleReadNotifications))

	// Admin console (proxied to Rails)
	mux.HandleFunc("/api/admin/", app.requireAuth(app.handleAdminProxy))

	// Internal service-to-service API
	mux.HandleFunc("GET /internal/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]any{"service": "xcrow-core-internal", "status": "ok"})
	})
	mux.HandleFunc("GET /internal/escrows", app.requireInternal(app.handleInternalEscrows))
	mux.HandleFunc("POST /internal/escrows/{id}/resolve", app.requireInternal(app.handleInternalResolve))
	mux.HandleFunc("GET /internal/stats", app.requireInternal(app.handleInternalStats))
	mux.HandleFunc("GET /internal/users", app.requireInternal(app.handleInternalUsers))

	handler := http.Handler(mux)
	if cfg.StaticDir != "" {
		handler = app.withStatic(handler, cfg.StaticDir)
	}
	handler = app.withCORS(app.withSecurityHeaders(logRequests(handler)))
	bind := env("XCROW_BIND", "127.0.0.1")
	server := &http.Server{
		Addr:              bind + ":" + cfg.Port,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}
	log.Printf("XCROW core listening on http://%s:%s", bind, cfg.Port)
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
}

// requireAuth validates the bearer JWT and attaches the user to the context.
func (a *App) requireAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		token := bearerToken(r)
		if token == "" {
			writeError(w, 401, "unauthorized", "Sign in to continue.")
			return
		}
		claims, err := verifyJWT(a.cfg.JWTSecret, token)
		if err != nil {
			writeError(w, 401, "unauthorized", "Your session expired. Sign in again.")
			return
		}
		sub, _ := claims["sub"].(string)
		var u *User
		_ = a.db.Read(func(st *State) error {
			if cur := st.Users[sub]; cur != nil {
				cp := *cur
				u = &cp
			}
			return nil
		})
		if u == nil {
			writeError(w, 401, "unauthorized", "Account not found.")
			return
		}
		next(w, r.WithContext(context.WithValue(r.Context(), userKey, u)))
	}
}

func (a *App) requireInternal(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Internal-Key") != a.cfg.InternalKey {
			writeError(w, 401, "unauthorized", "Invalid service key.")
			return
		}
		next(w, r)
	}
}

// withStatic serves the built React SPA for any non-API path.
func (a *App) withStatic(next http.Handler, dir string) http.Handler {
	fs := http.FileServer(http.Dir(dir))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") || strings.HasPrefix(r.URL.Path, "/internal/") {
			next.ServeHTTP(w, r)
			return
		}
		clean := filepath.Clean("/" + r.URL.Path)
		candidate := filepath.Join(dir, clean)
		if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
			fs.ServeHTTP(w, r)
			return
		}
		index := filepath.Join(dir, "index.html")
		if _, err := os.Stat(index); err == nil {
			http.ServeFile(w, r, index)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (a *App) withCORS(next http.Handler) http.Handler {
	allowed := map[string]bool{
		a.cfg.AllowedOrigin:             true,
		"http://127.0.0.1:5173":         true,
		"http://localhost:5173":         true,
	}
	if pub := os.Getenv("XCROW_PUBLIC_URL"); pub != "" {
		allowed[strings.TrimRight(pub, "/")] = true
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if allowed[origin] {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Max-Age", "600")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (a *App) withSecurityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
		next.ServeHTTP(w, r)
	})
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (s *statusWriter) WriteHeader(code int) {
	s.status = code
	s.ResponseWriter.WriteHeader(code)
}

func (s *statusWriter) Flush() {
	if f, ok := s.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

func logRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		sw := &statusWriter{ResponseWriter: w, status: 200}
		next.ServeHTTP(sw, r)
		ms := time.Since(start).Milliseconds()
		if !strings.HasPrefix(r.URL.Path, "/api/events") {
			log.Printf("%-6s %-40s %3d  %dms", r.Method, r.URL.Path, sw.status, ms)
		}
	})
}
