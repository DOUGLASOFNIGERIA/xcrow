package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"time"
)

// ServiceError carries an error returned by a downstream microservice.
type ServiceError struct {
	Status  int
	Code    string
	Message string
}

func (e *ServiceError) Error() string { return e.Message }

// ---------- PHP ledger client ----------

type WalletBalance struct {
	Available string `json:"available"`
	Held      string `json:"held"`
}

type Wallet struct {
	UserID   string                   `json:"userId"`
	Balances map[string]WalletBalance `json:"balances"`
}

type Hold struct {
	HoldID   string `json:"holdId"`
	EscrowID string `json:"escrowId"`
	UserID   string `json:"userId"`
	Currency string `json:"currency"`
	Amount   string `json:"amount"`
	Status   string `json:"status"`
}

type ReleaseResult struct {
	HoldID        string `json:"holdId"`
	Status        string `json:"status"`
	Fee           string `json:"fee"`
	Net           string `json:"net"`
	BeneficiaryID string `json:"beneficiaryId"`
}

type LedgerTxn struct {
	ID           string    `json:"id"`
	Type         string    `json:"type"`
	Currency     string    `json:"currency"`
	Amount       string    `json:"amount"`
	Direction    string    `json:"direction"`
	Counterparty string    `json:"counterparty,omitempty"`
	EscrowID     string    `json:"escrowId,omitempty"`
	Reference    string    `json:"reference,omitempty"`
	Description  string    `json:"description"`
	CreatedAt    time.Time `json:"createdAt"`
}

type LedgerClient struct {
	base string
	key  string
	hc   *http.Client
}

func NewLedgerClient(base, key string) *LedgerClient {
	return &LedgerClient{base: base, key: key, hc: &http.Client{Timeout: 8 * time.Second}}
}

func (l *LedgerClient) do(method, path, idem string, body, out any) error {
	var rd io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return err
		}
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, l.base+path, rd)
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Internal-Key", l.key)
	if idem != "" {
		req.Header.Set("Idempotency-Key", idem)
	}
	resp, err := l.hc.Do(req)
	if err != nil {
		return &ServiceError{Status: 502, Code: "ledger_unreachable", Message: "The ledger service is unreachable."}
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 400 {
		var e struct {
			Error string `json:"error"`
			Code  string `json:"code"`
		}
		_ = json.Unmarshal(raw, &e)
		msg := e.Error
		if msg == "" {
			msg = fmt.Sprintf("Ledger error (%d)", resp.StatusCode)
		}
		return &ServiceError{Status: resp.StatusCode, Code: e.Code, Message: msg}
	}
	if out != nil {
		return json.Unmarshal(raw, out)
	}
	return nil
}

func (l *LedgerClient) InitWallet(userID string) (*Wallet, error) {
	var w Wallet
	err := l.do(http.MethodPost, "/internal/wallets", "", map[string]string{"userId": userID}, &w)
	return &w, err
}

func (l *LedgerClient) Wallet(userID string) (*Wallet, error) {
	var w Wallet
	err := l.do(http.MethodGet, "/internal/wallets/"+userID, "", nil, &w)
	return &w, err
}

func (l *LedgerClient) Hold(idem, escrowID, userID, currency, amount string) (*Hold, error) {
	var h Hold
	err := l.do(http.MethodPost, "/internal/holds", idem, map[string]string{
		"escrowId": escrowID, "userId": userID, "currency": currency, "amount": amount,
	}, &h)
	return &h, err
}

func (l *LedgerClient) Release(idem, holdID, beneficiaryID string, feeBps int) (*ReleaseResult, error) {
	var res ReleaseResult
	err := l.do(http.MethodPost, "/internal/holds/"+holdID+"/release", idem, map[string]any{
		"beneficiaryId": beneficiaryID, "feeBps": feeBps,
	}, &res)
	return &res, err
}

func (l *LedgerClient) Refund(idem, holdID string) (*ReleaseResult, error) {
	var res ReleaseResult
	err := l.do(http.MethodPost, "/internal/holds/"+holdID+"/refund", idem, map[string]any{}, &res)
	return &res, err
}

func (l *LedgerClient) Transactions(userID string) ([]LedgerTxn, error) {
	var out struct {
		Transactions []LedgerTxn `json:"transactions"`
	}
	err := l.do(http.MethodGet, "/internal/transactions/"+userID, "", nil, &out)
	return out.Transactions, err
}

func (l *LedgerClient) Deposit(userID, currency, amount, method string) (*Wallet, error) {
	var w Wallet
	err := l.do(http.MethodPost, "/internal/deposits", "dep-"+randomHex(10), map[string]string{
		"userId": userID, "currency": currency, "amount": amount, "method": method,
	}, &w)
	return &w, err
}

func (l *LedgerClient) Withdraw(userID, currency, amount, destination string) (*Wallet, error) {
	var w Wallet
	err := l.do(http.MethodPost, "/internal/withdrawals", "wd-"+randomHex(10), map[string]string{
		"userId": userID, "currency": currency, "amount": amount, "destination": destination,
	}, &w)
	return &w, err
}

// ---------- C++ risk engine client ----------

type RiskRequest struct {
	Amount                 string  `json:"amount"`
	Currency               string  `json:"currency"`
	Kind                   string  `json:"kind"`
	USDValue               float64 `json:"usdValue"`
	UserAgeDays            int     `json:"userAgeDays"`
	PriorEscrows           int     `json:"priorEscrows"`
	CounterpartyRegistered bool    `json:"counterpartyRegistered"`
	DeadlineHours          int     `json:"deadlineHours"`
}

type RiskQuote struct {
	FeeBps    int      `json:"feeBps"`
	RiskScore int      `json:"riskScore"`
	RiskBand  string   `json:"riskBand"`
	Flags     []string `json:"flags"`
	Engine    string   `json:"engine"`
}

type RiskClient struct {
	base string
	key  string
	hc   *http.Client
}

func NewRiskClient(base, key string) *RiskClient {
	return &RiskClient{base: base, key: key, hc: &http.Client{Timeout: 3 * time.Second}}
}

func (r *RiskClient) Quote(in RiskRequest) (*RiskQuote, error) {
	b, err := json.Marshal(in)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequest(http.MethodPost, r.base+"/quote", bytes.NewReader(b))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Internal-Key", r.key)
	resp, err := r.hc.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode != 200 {
		return nil, errors.New("risk engine error: " + string(raw))
	}
	var q RiskQuote
	if err := json.Unmarshal(raw, &q); err != nil {
		return nil, err
	}
	return &q, nil
}

// localQuote keeps escrow creation working if the C++ engine is down.
func localQuote(in RiskRequest) *RiskQuote {
	score := 20
	if in.UserAgeDays < 7 {
		score += 18
	}
	if in.PriorEscrows == 0 {
		score += 10
	}
	if !in.CounterpartyRegistered {
		score += 8
	}
	if in.USDValue > 10000 {
		score += 15
	}
	if in.USDValue > 100000 {
		score += 10
	}
	if score > 100 {
		score = 100
	}
	fee := 120
	if score >= 40 {
		fee += 30
	}
	return &RiskQuote{FeeBps: fee, RiskScore: score, RiskBand: "moderate",
		Flags: []string{"local-fallback"}, Engine: "go-fallback"}
}

// quoteFee asks the C++ engine and degrades gracefully.
func (a *App) quoteFee(in RiskRequest) *FeeQuote {
	q, err := a.risk.Quote(in)
	if err != nil {
		log.Printf("risk engine unavailable, using local quote: %v", err)
		q = localQuote(in)
	}
	return &FeeQuote{
		FeeBps: q.FeeBps, RiskScore: q.RiskScore, RiskBand: q.RiskBand,
		Flags: q.Flags, Engine: q.Engine, QuotedAt: now(),
	}
}
