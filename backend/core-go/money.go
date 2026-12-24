package main

import (
	"errors"
	"fmt"
	"math/big"
	"strings"
)

// parseAmount converts a human decimal string (e.g. "1250.50") into minor
// units ("125050" for 2 decimals). It enforces the currency's precision.
func parseAmount(s string, decimals int) (*big.Int, error) {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil, errors.New("amount is required")
	}
	for _, c := range s {
		if (c < '0' || c > '9') && c != '.' {
			return nil, errors.New("amount may only contain digits and a decimal point")
		}
	}
	if strings.Count(s, ".") > 1 {
		return nil, errors.New("invalid amount")
	}
	parts := strings.SplitN(s, ".", 2)
	whole := parts[0]
	if whole == "" {
		whole = "0"
	}
	frac := ""
	if len(parts) == 2 {
		frac = parts[1]
	}
	if len(frac) > decimals {
		extra := frac[decimals:]
		if strings.Trim(extra, "0") != "" {
			return nil, fmt.Errorf("maximum %d decimal places for this currency", decimals)
		}
		frac = frac[:decimals]
	}
	frac += strings.Repeat("0", decimals-len(frac))
	v, ok := new(big.Int).SetString(whole+frac, 10)
	if !ok {
		return nil, errors.New("invalid amount")
	}
	if v.Sign() <= 0 {
		return nil, errors.New("amount must be greater than zero")
	}
	return v, nil
}

func formatMinor(v *big.Int, decimals int) string {
	if v == nil {
		return "0"
	}
	s := v.String()
	neg := false
	if strings.HasPrefix(s, "-") {
		neg = true
		s = s[1:]
	}
	if decimals > 0 {
		if len(s) <= decimals {
			s = strings.Repeat("0", decimals-len(s)+1) + s
		}
		s = s[:len(s)-decimals] + "." + s[len(s)-decimals:]
	}
	if neg {
		return "-" + s
	}
	return s
}

// usdValue converts a human amount to an approximate USD value for risk
// scoring and display. Never used for ledger math.
func usdValue(amount string, usdPerUnit float64) float64 {
	f, ok := new(big.Float).SetString(amount)
	if !ok {
		return 0
	}
	out, _ := f.Float64()
	return out * usdPerUnit
}
