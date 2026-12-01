# $14 Crypto Lab — setup

Two parts:
- **The app** (Bots · Prices · My picks · Alerts) lives on GitHub Pages, like your other apps.
- **The hourly notifier** runs free on GitHub and pushes alerts to your phone through the **ntfy** app, even when the Crypto Lab app is closed.

Everything uses pretend money. Nothing connects to Wealthsimple.

---

## Part A — Put the app online (about 10 minutes)

1. Go to github.com → **New repository**. Name it `crypto-lab`, set it to **Public**, and click **Create repository**. (Public keeps GitHub Actions free with no limit. The app holds no personal data.)
2. On the new repo page, click **uploading an existing file**.
3. Unzip `crypto-lab.zip`. Drag in everything you see **except** the `.github` folder: `index.html`, `engine.js`, `sw.js`, `manifest.json`, `package.json`, `alerts.json`, `icon.svg`, `icon-192.png`, `icon-512.png`, `README.md`, `notify-workflow.yml`, and the `notifier` folder. Click **Commit changes**.
   - Mac hides folders that start with a dot, so `.github` gets its own step (B3).
4. Go to **Settings → Pages**. Under *Branch*, choose **main** and **/ (root)**, then **Save**.
5. Wait about 1 minute. Your app is at **https://mbennett76.github.io/crypto-lab/**
6. On your iPhone, open that link in Safari, tap **Share → Add to Home Screen**, and open the app from the new icon. The first load takes about 30 seconds while it downloads price history.

## Part B — Phone alerts when the app is closed (about 10 minutes)

1. Install **ntfy** from the App Store (free, by Philipp Heckel).
2. In ntfy, tap **+** and subscribe to a topic name that nobody could guess, e.g. `marc-lab-7Qx29fK`. Anyone who knows the name can read those alerts, so keep it random. Allow notifications when asked.
3. Back in the GitHub repo: **Add file → Create new file**. In the name box type exactly
   `.github/workflows/notify.yml`
   (typing the `/` creates the folders). Open `notify-workflow.yml` from the zip in TextEdit (a visible copy, since Mac hides the `.github` folder), copy all of it, paste it in, and click **Commit changes**.
4. Go to **Settings → Actions → General → Workflow permissions**, choose **Read and write permissions**, and click **Save**. This lets the notifier remember which alerts it has already sent.
5. Go to **Settings → Secrets and variables → Actions → New repository secret**. Name: `NTFY_TOPIC`. Value: your topic from step 2. Click **Add secret**.
6. Test it: **Actions** tab → **Crypto alerts** → **Run workflow**. After about 1 minute it should turn green. If anything is past your thresholds right now, your phone buzzes; if not, it stays quiet. That's normal.

From then on it runs every hour, on its own.

## Changing what alerts you

In the app, open **Alerts**, change the rules or add price targets, and tap **Copy alerts.json**. Then on GitHub open `alerts.json` → pencil icon → select all → paste → **Commit changes**. The next hourly run uses the new rules.

## What the bots do

| Bot | Rule |
|---|---|
| Do nothing | Keeps $14 cash — the bar to beat |
| Buy & hold Bitcoin | Buys BTC on day one, never sells |
| Hot-hand chaser | Every 7 days, switches into last week's best coin (like copying a trader on a streak) |
| Dip buyer | Buys BTC 10% below its 2-week high; sells at +8% or −12% |
| Fear & Greed contrarian | Buys BTC at extreme fear (<25), sells at extreme greed (>75) |

Every trade is charged the fee set in the app (default 1.5% = Wealthsimple's 0.5% fee + about 1% spread). Wealthsimple also adds a small-order surcharge on tiny trades, which isn't modelled, so real results on $14 would be a bit worse.

## Notes
- Prices come from CoinGecko's free API. If it's busy, the app waits and retries.
- The notifier saves a small file (`notifier/state.json`) each hour so it doesn't repeat itself. Those automatic commits are expected.
- GitHub pauses scheduled jobs in repos with no activity for 60 days. The hourly saves count as activity, so it should keep running.
