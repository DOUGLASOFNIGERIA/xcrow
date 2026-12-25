// Synchronous currency seed so hard refreshes render full metadata before /api/currencies resolves.
// Mirrors shared/currencies.json and backend/core-go/currencies.go demoRates.
import catalog from '../../shared/currencies.json';

const demoRates = {
  USD: 1, EUR: 1.08, GBP: 1.27, JPY: 0.0067, NGN: 0.00065,
  KES: 0.0077, ZAR: 0.055, INR: 0.012, CAD: 0.73, AUD: 0.66,
  AED: 0.2723, GHS: 0.067,
  BTC: 95000, ETH: 3300, SOL: 180, XRP: 2.2, DOGE: 0.32,
  LTC: 105, ADA: 0.9, TRX: 0.25, USDT: 1, USDC: 1,
};

export const DEFAULT_CURRENCIES = catalog.map((c) => ({
  ...c,
  usdPerUnit: demoRates[c.code] ?? 0,
}));
