# XCROW

A fully animated, multi-currency escrow platform demo — from registration to the last interaction. Built with **Go, PHP, Ruby on Rails and C++** on the backend, and **React + Vite + Framer Motion** on the frontend.

> **Demo only.** No real money moves, no live market prices, no real KYC. Verification codes and 2FA codes are returned by the API as `devCode` for easy exploration.

---

## Quick start (Windows)

Everything is already installed and compiled on this machine. To start the whole stack:

```powershell
.\scripts\start-all.ps1
```

Open **http://localhost:5173**.

To wipe all demo accounts, balances, escrows and audit logs and start clean:

```powershell
.\scripts\reset-demo.ps1
```

To stop the services:

```powershell
.\scripts\stop-all.ps1
```

### Administrator access

Register with **`admin@xcrow.dev`** (any 10+ character password with a letter and a number). The Go core automatically grants the `admin` role to that email and marks the account KYC-verified. The **Admin** console appears in the sidebar for dispute arbitration and audit logs.

---

## Architecture

| Service | Stack | Port | Responsibility |
| --- | --- | --- | --- |
| Frontend | React 19, Vite, React Router, Framer Motion, Lucide | `5173` | Animated registration, dashboard, escrow wizard, detail/chat, wallet, settings, admin console |
| Core API | **Go** | `8081` | Auth (bcrypt, JWT rotate/reuse detection, 2FA, KYC), escrow state machine, SSE realtime, API gateway |
| Ledger | **PHP 8.4** (bcmath, `flock`) | `8082` | Exact-decimal multi-currency balances, isolated escrow holds, release/refund, append-only `journal.jsonl` |
| Admin / arbitration | **Ruby on Rails 8** + SQLite | `8083` | Dispute queue, release/refund arbitration, immutable `audit_logs` |
| Fee & risk engine | **C++17** (MinGW static build, Winsock2 HTTP) | `8084` | Stateless `/quote`: fee in basis points, risk score/band, risk flags |

All services share `shared/currencies.json` and an internal service key (`XCROW_INTERNAL_KEY`) for service-to-service calls. The Go core proxies `/api/admin/*` to Rails **only** for users with `role == "admin"`, forwarding `X-Internal-Key` and `X-Admin-Email`.

### Persistence

- Go: atomic JSON snapshot at `backend/core-go/data/core.json`
- PHP: `backend/ledger-php/data/{balances,holds,idem}.json` + append-only `journal.jsonl`, guarded by `flock`
- Rails: `backend/admin-rails/storage/development.sqlite3` (`audit_logs`)
- C++: stateless

### Currencies (22)

- **Fiat (12):** USD, EUR, GBP, JPY, NGN, KES, ZAR, INR, CAD, AUD, AED, GHS
- **Crypto (8):** BTC, ETH, SOL, XRP, DOGE, LTC, ADA, TRX
- **Stablecoins (2):** USDT, USDC

Indicative demo USD rates power the USD-estimate displays; exact decimal arithmetic (including 18-decimal ETH and 8-decimal BTC) is enforced by the PHP ledger and validated by the Go core.

---

## User journey

1. **Landing** — animated hero, live currency ticker, feature showcase.
2. **Register** — 3-step animated wizard (account → 6-digit email verification → confetti success). Demo code is shown in an autofill hint.
3. **Login** — optional 2FA challenge with 6-digit `CodeInput`.
4. **Dashboard** — animated stat cards, live escrow feed, quick actions, notification bell.
5. **Wallet** — deposit (card/bank/crypto demo rails), withdraw, per-currency balance cards with USD estimate and held badges, transaction ledger.
6. **Create escrow** — 4-step animated wizard (details → counterparty → amount & 22-currency picker → review), C++ risk gauge and fee quote, one-click funding.
7. **Escrow detail** — status timeline, live chat over SSE, deliver / release / dispute actions depending on role, dispute note.
8. **Settings** — profile + avatar color, simulated KYC scan that completes asynchronously, 2FA toggle, password change, session info.
9. **Admin console** — platform metrics, dispute queue, release/refund arbitration, immutable audit trail.

Realtime updates use SSE at `/api/events?token=...` (`escrow.updated`, `chat.message`, `notification`, `wallet.updated`).

---

## Tests

With all services running:

```powershell
node scripts/test-ledger.mjs   # PHP ledger exact-decimal + holds + journal
node scripts/test-core.mjs     # Go auth, escrows, 22 currencies, risk quote, release/dispute
node scripts/test-admin.mjs    # Rails arbitration (refund + release) + audit + RBAC
node scripts/test-sse.mjs      # SSE live notification + chat events
node scripts/test-ui.mjs       # Headless Edge: full animated browser journey, 37 checks
```

`scripts/test-ui.mjs` uses Edge headless via CDP; set `EDGE` at the top of that file if Edge is installed elsewhere.

---

## Configuration

| Env var | Default | Purpose |
| --- | --- | --- |
| `XCROW_INTERNAL_KEY` | `xcrow-dev-internal-key` | Shared secret for Go ↔ PHP ↔ Rails ↔ C++ |
| `XCROW_JWT_SECRET` | `xcrow-dev-jwt-secret-change-in-production` | JWT signing key |
| `XCROW_ADMIN_EMAIL` | `admin@xcrow.dev` | Email granted the admin role on registration |
| `XCROW_ALLOWED_ORIGIN` | `http://localhost:5173` | CORS origin |
| `XCROW_CORE_DATA` | `data` (relative to `backend/core-go`) | Go state directory |
| `XCROW_LEDGER_DATA` | `backend/ledger-php/data` | PHP ledger state directory |

Change `XCROW_JWT_SECRET` and `XCROW_INTERNAL_KEY` before exposing this to any untrusted network. This demo has no production hardening (no rate limiting, no real payment/KYC provider, demo secrets in code).

---

## Manual build commands

```powershell
# Go
cd backend\core-go; go build -o xcrow-core.exe .; go vet ./...

# C++ (MinGW g++)
g++ -std=c++17 -O2 -static -static-libgcc -static-libstdc++ -o backend\risk-engine-cpp\xcrow-risk.exe backend\risk-engine-cpp\main.cpp -lws2_32

# Rails
cd backend\admin-rails; ruby bin\rails db:prepare; ruby bin\rails server -p 8083 -b 127.0.0.1

# PHP
php -S 127.0.0.1:8082 public/index.php    # from backend\ledger-php

# Frontend
cd frontend; npm install; npm run dev     # or npm run build for frontend\dist
```
