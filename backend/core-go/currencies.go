package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
)

// Currency mirrors shared/currencies.json plus a demo USD rate.
type Currency struct {
	Code       string  `json:"code"`
	Name       string  `json:"name"`
	Symbol     string  `json:"symbol"`
	Kind       string  `json:"kind"` // fiat | crypto | stablecoin
	Decimals   int     `json:"decimals"`
	Color      string  `json:"color"`
	Network    string  `json:"network,omitempty"`
	Region     string  `json:"region,omitempty"`
	USDPerUnit float64 `json:"usdPerUnit"`
}

// Demo indicative rates (USD per unit). Not live market data.
var demoRates = map[string]float64{
	"USD": 1, "EUR": 1.08, "GBP": 1.27, "JPY": 0.0067, "NGN": 0.00065,
	"KES": 0.0077, "ZAR": 0.055, "INR": 0.012, "CAD": 0.73, "AUD": 0.66,
	"AED": 0.2723, "GHS": 0.067,
	"BTC": 95000, "ETH": 3300, "SOL": 180, "XRP": 2.2, "DOGE": 0.32,
	"LTC": 105, "ADA": 0.9, "TRX": 0.25, "USDT": 1, "USDC": 1,
}

func loadCurrencies(sharedDir string) (map[string]Currency, error) {
	data, err := os.ReadFile(filepath.Join(sharedDir, "currencies.json"))
	if err != nil {
		return nil, err
	}
	var list []Currency
	if err := json.Unmarshal(data, &list); err != nil {
		return nil, err
	}
	out := map[string]Currency{}
	for _, c := range list {
		if rate, ok := demoRates[c.Code]; ok {
			c.USDPerUnit = rate
		}
		out[c.Code] = c
	}
	return out, nil
}

func sortedCurrencies(m map[string]Currency) []Currency {
	out := make([]Currency, 0, len(m))
	for _, c := range m {
		out = append(out, c)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Kind == out[j].Kind {
			return out[i].Code < out[j].Code
		}
		rank := func(k string) int {
			switch k {
			case "fiat":
				return 0
			case "stablecoin":
				return 1
			default:
				return 2
			}
		}
		return rank(out[i].Kind) < rank(out[j].Kind)
	})
	return out
}
