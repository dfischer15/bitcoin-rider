# Bitcoin Rider

Motocross meets the timechain. Ride a physics bike across the real BTC-USD price
chart — the chart *is* the terrain. Backflip off the 2021 top, try to survive the
FTX cliff, and don't let your head touch the candle line.

Inspired by stonkrider.com. Styled after the
[Blockstream corporate brand](https://design.blockstream.com/styleguide/branding/corporate-brand.html)
(Space Grey + Blockstream Blue), with the chart kept Bitcoin orange.

## Run it

No build step. Either open `index.html` directly, or (better — avoids any
file:// quirks):

```bash
cd bitcoin-rider
python3 -m http.server 8000
# → http://localhost:8000
```

Price data is fetched live from CoinGecko on load (cached in localStorage for
1 hour).

## Controls

| Key | Action |
| --- | --- |
| ↑ / W | Gas |
| ↓ / S | Brake |
| ← / A | Wheelie · backflip in air |
| → / D | Nose dive · frontflip in air |
| Space | Jump |
| Shift | Nitro boost (earn it by landing tricks) |
| R | Reset run |
| M | Mute |
| Esc | Back to landing page |

Touch devices get on-screen GAS / JUMP / flip buttons automatically.

## Scoring

- Distance along the chart earns points continuously.
- Backflip +150, frontflip +180 (per rotation, must land it).
- Chain tricks within 4.5s for a combo multiplier, up to ×5.
- Landing tricks fills the nitro bar — hold Shift to burn it for serious speed.
- Golden ₿ coins float above the chart (+25 each); the high ones need a jump.
- Air time over ~1s pays a landing bonus; over 2.2s pays **Superman! +500**.
- Signposts mark the ATH, the cycle bottom, and (on ALL) the halvings.
- Head touches terrain → REKT / LIQUIDATED / MARGIN CALLED. Run ends, score stands.

## Shared leaderboard (optional, 5 minutes)

The game works out of the box with localStorage scores. To turn on the global
leaderboard:

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor**, paste the contents of `supabase-schema.sql`, run it.
3. In **Project Settings → API**, copy the **Project URL** and **anon public key**.
4. Paste both into `js/config.js` (`BR.SUPABASE_URL`, `BR.SUPABASE_ANON_KEY`).

The anon key is safe to ship in client code — row-level security only allows
inserting (sanity-checked) scores and reading them.

## Project layout

```
index.html            landing page + game screen + results modal
style.css             Blockstream brand theme
js/config.js          brand tokens, physics + scoring constants, Supabase keys
js/data.js            CoinGecko fetch, caching, period slicing, volatility stats
js/game.js            terrain build, Matter.js bike, tricks, rendering, HUD
js/audio.js           synthesized SFX (Web Audio, no asset files)
js/leaderboard.js     Supabase client with localStorage fallback
js/main.js            screen flow, input, results, leaderboard UI
supabase-schema.sql   leaderboard table + RLS policies
assets/               Blockstream logo lockup
```

Not financial advice.
