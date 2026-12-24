package main

import (
	"errors"
	"net/http"
	"strings"
)

func (a *App) handleCurrencies(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, map[string]any{
		"base":       "USD",
		"currencies": sortedCurrencies(a.currencies),
		"note":       "Indicative demo rates, not live market data.",
	})
}

func (a *App) handleWallet(w http.ResponseWriter, r *http.Request) {
	u := userFrom(r.Context())
	wallet, err := a.ledger.Wallet(u.ID)
	if err != nil {
		writeError(w, 502, "ledger_error", err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"wallet": wallet, "currencies": sortedCurrencies(a.currencies)})
}

func (a *App) handleDeposit(w http.ResponseWriter, r *http.Request) {
	u := userFrom(r.Context())
	var req struct {
		Currency string `json:"currency"`
		Amount   string `json:"amount"`
		Method   string `json:"method"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, 400, "bad_request", err.Error())
		return
	}
	code := strings.ToUpper(strings.TrimSpace(req.Currency))
	cur, ok := a.currencies[code]
	if !ok {
		writeError(w, 422, "unknown_currency", "That currency is not supported.")
		return
	}
	minor, err := parseAmount(req.Amount, cur.Decimals)
	if err != nil {
		writeError(w, 422, "invalid_amount", err.Error())
		return
	}
	if usdValue(formatMinor(minor, cur.Decimals), cur.USDPerUnit) > 10_000_000 {
		writeError(w, 422, "amount_too_large", "Demo deposits are capped at $10M equivalent.")
		return
	}
	method := req.Method
	switch method {
	case "card", "bank", "crypto":
	default:
		method = "card"
	}
	wallet, err := a.ledger.Deposit(u.ID, code, formatMinor(minor, cur.Decimals), method)
	if err != nil {
		writeError(w, 502, "ledger_error", err.Error())
		return
	}
	a.hub.Publish(u.ID, Event{Type: "wallet.updated", Data: map[string]string{"currency": code}, At: now()})
	writeJSON(w, 200, map[string]any{"wallet": wallet, "message": "Deposit settled"})
}

func (a *App) handleWithdraw(w http.ResponseWriter, r *http.Request) {
	u := userFrom(r.Context())
	var req struct {
		Currency    string `json:"currency"`
		Amount      string `json:"amount"`
		Destination string `json:"destination"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, 400, "bad_request", err.Error())
		return
	}
	code := strings.ToUpper(strings.TrimSpace(req.Currency))
	cur, ok := a.currencies[code]
	if !ok {
		writeError(w, 422, "unknown_currency", "That currency is not supported.")
		return
	}
	minor, err := parseAmount(req.Amount, cur.Decimals)
	if err != nil {
		writeError(w, 422, "invalid_amount", err.Error())
		return
	}
	dest := strings.TrimSpace(req.Destination)
	if dest == "" {
		writeError(w, 422, "invalid_destination", "Enter a destination address or account.")
		return
	}
	wallet, err := a.ledger.Withdraw(u.ID, code, formatMinor(minor, cur.Decimals), dest)
	if err != nil {
		var se *ServiceError
		if errors.As(err, &se) && se.Code == "insufficient_funds" {
			writeError(w, 402, "insufficient_funds", "Available balance is too low for this withdrawal.")
			return
		}
		writeError(w, 502, "ledger_error", err.Error())
		return
	}
	a.hub.Publish(u.ID, Event{Type: "wallet.updated", Data: map[string]string{"currency": code}, At: now()})
	writeJSON(w, 200, map[string]any{"wallet": wallet, "message": "Withdrawal submitted"})
}

func (a *App) handleTransactions(w http.ResponseWriter, r *http.Request) {
	u := userFrom(r.Context())
	txns, err := a.ledger.Transactions(u.ID)
	if err != nil {
		writeError(w, 502, "ledger_error", err.Error())
		return
	}
	if txns == nil {
		txns = []LedgerTxn{}
	}
	writeJSON(w, 200, map[string]any{"transactions": txns})
}
