// Runs hourly in GitHub Actions. Checks prices against alerts.json and pushes alerts to your phone via ntfy.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { COINS, DEFAULT_RULES, fetchPrices, fetchHistory, fetchFearGreed, runBots, checkAlerts, patient } from '../engine.js';

const TOPIC = process.env.NTFY_TOPIC;
if (!TOPIC) { console.error('Missing NTFY_TOPIC secret — see README step 5.'); process.exit(1); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const readJson = (f, d) => { try { return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : d; } catch { return d; } };

const cfg = readJson('alerts.json', {});
const rules = { ...DEFAULT_RULES, ...cfg };
const state = readJson('notifier/state.json', { seen: {}, lastPrices: {}, lastBotDay: null });
const today = new Date().toISOString().slice(0, 10);

const prices = await patient(() => fetchPrices());
let fng = {};
try { fng = await fetchFearGreed((cfg.days || 90) + 10); } catch (e) { console.log('Fear & Greed skipped:', e.message); }
const fngToday = fng[Object.keys(fng).sort().pop()];

// Bot trades only change once a day, so only rebuild them on the first run of each day.
let bots = null;
if (rules.botSignals && state.lastBotDay !== today) {
  try {
    const hist = {};
    for (const c of COINS) { hist[c.id] = await patient(() => fetchHistory(c.id, cfg.days || 90)); await sleep(10000); }
    bots = runBots(hist, fng, { start: 14, feePct: cfg.feePct ?? 1.5, latest: prices, windowDays: cfg.days || 90 });
    state.lastBotDay = today;
  } catch (e) { console.log('Bot check skipped this hour:', e.message); }
}

const alerts = checkAlerts({ prices, fngToday, bots, rules, lastPrices: state.lastPrices });
let sent = 0;
for (const a of alerts) {
  if (state.seen[a.key]) continue;
  const r = await fetch('https://ntfy.sh/', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic: TOPIC, title: a.title, message: a.body, tags: ['chart_with_upwards_trend'] }),
  });
  if (r.ok) { state.seen[a.key] = Date.now(); sent++; } else console.log('ntfy failed', r.status);
}
for (const k in state.seen) if (Date.now() - state.seen[k] > 7 * 864e5) delete state.seen[k];
state.lastPrices = Object.fromEntries(Object.entries(prices).map(([k, v]) => [k, v.price]));
writeFileSync('notifier/state.json', JSON.stringify(state, null, 2));
console.log(`Checked ${Object.keys(prices).length} coins, ${alerts.length} alert(s) found, ${sent} sent.`);
