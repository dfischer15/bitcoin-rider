// Bitcoin Rider — price data: fetch + cache, period slicing, stats
// Sources (both keyless + CORS-enabled):
//   CoinGecko market_chart days=365 → daily closes for 3M/6M/1Y
//   Kraken OHLC interval=10080      → weekly closes since 2013 for ALL
(function () {
  const CACHE_KEY = 'br_btc_prices_v2';
  const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

  async function fetchAll() {
    const cached = readCache();
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) return cached.data;
    try {
      const [daily, weekly] = await Promise.all([fetchDaily(), fetchWeekly()]);
      const data = { daily, weekly };
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify({ fetchedAt: Date.now(), data }));
      } catch (e) { /* quota — fine, just skip caching */ }
      return data;
    } catch (err) {
      if (cached) return cached.data; // stale beats nothing
      throw err;
    }
  }

  async function fetchDaily() {
    const url = 'https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=usd&days=365';
    const res = await fetch(url);
    if (!res.ok) throw new Error('CoinGecko HTTP ' + res.status);
    const json = await res.json();
    const prices = json.prices; // [[ms, price], ...]
    if (!Array.isArray(prices) || prices.length < 100) throw new Error('CoinGecko: bad payload');
    return prices;
  }

  async function fetchWeekly() {
    const url = 'https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=10080';
    const res = await fetch(url);
    if (!res.ok) throw new Error('Kraken HTTP ' + res.status);
    const json = await res.json();
    if (json.error && json.error.length) throw new Error('Kraken: ' + json.error[0]);
    const key = Object.keys(json.result).find(k => k !== 'last');
    const rows = json.result[key]; // [time, open, high, low, close, ...]
    if (!Array.isArray(rows) || rows.length < 100) throw new Error('Kraken: bad payload');
    return rows.map(r => [r[0] * 1000, parseFloat(r[4])]);
  }

  function readCache() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  // data: {daily, weekly} → [[ms, price], ...] for the period
  function seriesForPeriod(data, periodKey) {
    const cfg = BR.PERIODS[periodKey];
    let pts = cfg.days === 'max' ? data.weekly.slice() : data.daily.slice(-cfg.days);
    if (cfg.maxPoints && pts.length > cfg.maxPoints) {
      const stride = Math.ceil(pts.length / cfg.maxPoints);
      const sampled = [];
      for (let i = 0; i < pts.length; i += stride) sampled.push(pts[i]);
      const last = pts[pts.length - 1];
      if (sampled[sampled.length - 1][0] !== last[0]) sampled.push(last);
      pts = sampled;
    }
    return pts;
  }

  function movingAverage(pts, window) {
    if (window <= 1) return pts;
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      let sum = 0, n = 0;
      for (let j = Math.max(0, i - window + 1); j <= i; j++) { sum += pts[j][1]; n++; }
      out.push([pts[i][0], sum / n]);
    }
    return out;
  }

  // Annualized volatility (%) from log returns; scales by sampling interval.
  function volatilityPct(pts, periodsPerYear) {
    periodsPerYear = periodsPerYear || 365;
    const rets = [];
    for (let i = 1; i < pts.length; i++) rets.push(Math.log(pts[i][1] / pts[i - 1][1]));
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const variance = rets.reduce((a, b) => a + (b - mean) * (b - mean), 0) / rets.length;
    return Math.sqrt(variance) * Math.sqrt(periodsPerYear) * 100;
  }

  function difficulty(volPct) {
    if (volPct < 30) return { label: 'Easy', cls: 'easy' };
    if (volPct < 50) return { label: 'Medium', cls: 'medium' };
    if (volPct < 80) return { label: 'Hard', cls: 'hard' };
    return { label: 'Insane', cls: 'insane' };
  }

  function changePct(pts) {
    return (pts[pts.length - 1][1] / pts[0][1] - 1) * 100;
  }

  function fmtUSD(v) {
    if (v >= 1000) return '$' + Math.round(v).toLocaleString('en-US');
    if (v >= 1) return '$' + v.toFixed(2);
    return '$' + v.toFixed(4);
  }

  function fmtMonth(ts) {
    return new Date(ts).toISOString().slice(0, 7);
  }

  BR.data = { fetchAll, seriesForPeriod, movingAverage, volatilityPct, difficulty, changePct, fmtUSD, fmtMonth };
})();
