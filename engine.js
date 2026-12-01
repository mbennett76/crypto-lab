// Shared logic for the $14 Crypto Lab app (browser) and the phone notifier (GitHub Action).
// No dependencies. Prices are in CAD from CoinGecko's free public API.

export const COINS = [
  { id: 'bitcoin', sym: 'BTC', name: 'Bitcoin' },
  { id: 'ethereum', sym: 'ETH', name: 'Ethereum' },
  { id: 'solana', sym: 'SOL', name: 'Solana' },
  { id: 'ripple', sym: 'XRP', name: 'XRP' },
  { id: 'dogecoin', sym: 'DOGE', name: 'Dogecoin' },
  { id: 'cardano', sym: 'ADA', name: 'Cardano' },
  { id: 'chainlink', sym: 'LINK', name: 'Chainlink' },
  { id: 'avalanche-2', sym: 'AVAX', name: 'Avalanche' },
];
export const symOf = id => (COINS.find(c => c.id === id) || { sym: id }).sym;

// Wealthsimple (non-Active-Trader): 0.5% fee + a spread that is often ~1%. Editable in the app.
export const DEFAULT_FEE_PCT = 1.5;

export const DEFAULT_RULES = {
  moveThresholdPct: 8,          // alert when a coin moves this much in 24h
  targets: [],                  // [{ coin:'bitcoin', above: 150000 }] or { below: ... } (CAD)
  fearGreed: { low: 20, high: 80 },
  botSignals: true,             // alert when a strategy bot buys or sells
};

const API = 'https://api.coingecko.com/api/v3';
export async function fetchPrices(fetchFn = fetch) {
  const ids = COINS.map(c => c.id).join(',');
  const r = await fetchFn(`${API}/simple/price?ids=${ids}&vs_currencies=cad&include_24hr_change=true`);
  if (!r.ok) throw new Error('Price service busy (' + r.status + ')');
  const j = await r.json();
  const out = {};
  for (const c of COINS) if (j[c.id]) out[c.id] = { price: j[c.id].cad, change24: j[c.id].cad_24h_change ?? 0 };
  return out;
}
export async function fetchHistory(id, days, fetchFn = fetch) {
  const r = await fetchFn(`${API}/coins/${id}/market_chart?vs_currency=cad&days=${days}&interval=daily`);
  if (!r.ok) throw new Error('History busy for ' + symOf(id) + ' (' + r.status + ')');
  const j = await r.json();
  const m = {};
  for (const [ts, p] of j.prices) m[new Date(ts).toISOString().slice(0, 10)] = p; // last value per day wins
  return m;
}
export async function fetchFearGreed(limit, fetchFn = fetch) {
  const r = await fetchFn(`https://api.alternative.me/fng/?limit=${limit}`);
  if (!r.ok) throw new Error('Fear & Greed unavailable');
  const j = await r.json();
  const m = {};
  for (const d of j.data) m[new Date(+d.timestamp * 1000).toISOString().slice(0, 10)] = { value: +d.value, label: d.value_classification };
  return m;
}

// ---------- Strategy bots ----------
export const BOTS = [
  { key: 'cash', name: 'Do nothing', blurb: 'Keeps the $14 as cash. The bar every bot has to beat.' },
  { key: 'hodl', name: 'Buy & hold Bitcoin', blurb: 'Buys BTC on day one and never touches it.' },
  { key: 'momentum', name: 'Hot-hand chaser', blurb: 'Every 7 days jumps into whichever coin rose most that week — like copying the trader on a hot streak.' },
  { key: 'dip', name: 'Dip buyer', blurb: 'Buys BTC after a 10% drop from its 2-week high. Sells at +8% profit or −12% loss.' },
  { key: 'fear', name: 'Fear & Greed contrarian', blurb: 'Buys BTC when the market is in "extreme fear" (<25), sells at "extreme greed" (>75).' },
];

// hist: { coinId: { 'YYYY-MM-DD': price } }, fng: { date: {value} }, start: dollars, feePct
// Fetch with patience: CoinGecko's free tier refuses bursts, so back off and retry.
export async function patient(fn, { waits = [20000, 45000, 60000], onWait = () => {}, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  for (let i = 0; ; i++) {
    try { return await fn(); }
    catch (e) { if (i >= waits.length) throw e; onWait(waits[i]); await sleep(waits[i]); }
  }
}

export function runBots(hist, fng, { start = 14, feePct = DEFAULT_FEE_PCT, latest = null, windowDays = null } = {}) {
  const f = feePct / 100;
  let dates = Object.keys(hist.bitcoin || {}).sort().filter(d => COINS.every(c => hist[c.id] && hist[c.id][d] != null));
  if (windowDays) dates = dates.slice(-(windowDays + 1));
  if (dates.length < 15) return { dates, results: [] };
  const px = (id, i) => (latest && i === dates.length - 1 && latest[id]) ? latest[id].price : hist[id][dates[i]];

  const results = BOTS.map(b => {
    const s = { cash: start, coin: null, qty: 0, entry: 0, trades: [], curve: [] };
    s.fees = 0;
    const buy = (id, i, why) => { s.fees += s.cash * f; s.qty = s.cash * (1 - f) / px(id, i); s.coin = id; s.entry = px(id, i); s.trades.push({ date: dates[i], side: 'BUY', coin: id, price: px(id, i), why }); s.cash = 0; };
    const sell = (i, why) => { s.fees += s.qty * px(s.coin, i) * f; s.cash = s.qty * px(s.coin, i) * (1 - f); s.trades.push({ date: dates[i], side: 'SELL', coin: s.coin, price: px(s.coin, i), why }); s.coin = null; s.qty = 0; };

    for (let i = 0; i < dates.length; i++) {
      if (b.key === 'hodl' && i === 0) buy('bitcoin', i, 'Day one');
      if (b.key === 'momentum' && i >= 7 && (i - 7) % 7 === 0) {
        let best = null, bestR = -Infinity;
        for (const c of COINS) { const r = px(c.id, i) / px(c.id, i - 7); if (r > bestR) { bestR = r; best = c.id; } }
        if (best !== s.coin) { if (s.coin) sell(i, 'Lost the hot hand'); buy(best, i, `Best week: +${((bestR - 1) * 100).toFixed(1)}%`); }
      }
      if (b.key === 'dip') {
        const p = px('bitcoin', i);
        if (!s.coin && i >= 14) {
          let hi = 0; for (let k = i - 14; k < i; k++) hi = Math.max(hi, px('bitcoin', k));
          if (p <= hi * 0.9) buy('bitcoin', i, `Down ${((1 - p / hi) * 100).toFixed(0)}% from 2-week high`);
        } else if (s.coin) {
          if (p >= s.entry * 1.08) sell(i, 'Took +8% profit');
          else if (p <= s.entry * 0.88) sell(i, 'Stop-loss −12%');
        }
      }
      if (b.key === 'fear' && fng) {
        const g = fng[dates[i]];
        if (g) {
          if (!s.coin && g.value < 25) buy('bitcoin', i, `Extreme fear (${g.value})`);
          else if (s.coin && g.value > 75) sell(i, `Extreme greed (${g.value})`);
        }
      }
      s.curve.push(s.coin ? s.qty * px(s.coin, i) : s.cash);
    }
    const value = s.curve[s.curve.length - 1];
    return { ...b, value, gainPct: (value / start - 1) * 100, holding: s.coin, trades: s.trades, curve: s.curve, feesPaid: s.fees };
  });
  return { dates, results };
}

// ---------- Alerts ----------
// Returns [{key, title, body}] — key is used to avoid repeating the same alert.
export function checkAlerts({ prices, fngToday, bots, rules, lastPrices = {} }) {
  const out = [];
  const day = new Date().toISOString().slice(0, 10);
  for (const c of COINS) {
    const p = prices[c.id]; if (!p) continue;
    if (Math.abs(p.change24) >= rules.moveThresholdPct) {
      const up = p.change24 > 0;
      out.push({ key: `move-${c.id}-${up ? 'up' : 'down'}-${day}`, title: `${c.sym} ${up ? '▲' : '▼'} ${Math.abs(p.change24).toFixed(1)}% in 24h`, body: `Now ${fmtCad(p.price)}. Big moves cut both ways — check your paper bots before acting.` });
    }
  }
  for (const t of rules.targets || []) {
    const p = prices[t.coin]; if (!p) continue;
    const prev = lastPrices[t.coin];
    if (t.above != null && p.price >= t.above && (prev == null || prev < t.above))
      out.push({ key: `tgt-${t.coin}-above-${t.above}-${day}`, title: `${symOf(t.coin)} crossed above ${fmtCad(t.above)}`, body: `Now ${fmtCad(p.price)}.` });
    if (t.below != null && p.price <= t.below && (prev == null || prev > t.below))
      out.push({ key: `tgt-${t.coin}-below-${t.below}-${day}`, title: `${symOf(t.coin)} dropped below ${fmtCad(t.below)}`, body: `Now ${fmtCad(p.price)}.` });
  }
  if (fngToday && rules.fearGreed) {
    if (fngToday.value <= rules.fearGreed.low) out.push({ key: `fng-low-${day}`, title: `Extreme fear: ${fngToday.value}/100`, body: 'Market mood is very negative. Contrarians buy here; it can keep falling.' });
    if (fngToday.value >= rules.fearGreed.high) out.push({ key: `fng-high-${day}`, title: `Extreme greed: ${fngToday.value}/100`, body: 'Market mood is euphoric. Historically a risky time to buy.' });
  }
  if (rules.botSignals && bots && bots.dates.length) {
    const last = bots.dates[bots.dates.length - 1];
    for (const b of bots.results) for (const t of b.trades) if (t.date === last)
      out.push({ key: `bot-${b.key}-${t.side}-${t.coin}-${last}`, title: `${b.name}: ${t.side} ${symOf(t.coin)}`, body: `${t.why}. Price ${fmtCad(t.price)}.` });
  }
  return out;
}

export function fmtCad(n) {
  if (n == null || isNaN(n)) return '—';
  const d = n >= 100 ? 0 : n >= 1 ? 2 : 4;
  return '$' + n.toLocaleString('en-CA', { minimumFractionDigits: d, maximumFractionDigits: d });
}
