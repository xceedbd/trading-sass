# Analysis Engine – Detection Rules

_Status: DRAFT for owner review. Every parameter in `code` is configurable in
the admin panel (per trading style) and must be confirmed by the owner._

This turns the owner's SMC / Wyckoff framework into **deterministic rules**
that a computer can apply the same way every time. Items marked
**⚠ NEEDS DEFINITION** are discretionary today and need an agreed numeric
definition before they can be coded.

All rules run on **closed candles only** (no repainting). Each detector is a
class implementing `IDetector<TInput, TOutput>` in
`packages/analysis-engine` (see ARCHITECTURE.md §5).

---

## 0. Inputs and timeframes

Candles: `{ time, open, high, low, close, volume }` (tick volume on forex).
All TFs are resampled from M1 (history from H1/D1), see RESEARCH.md §2.

| Style | Bias (HTF) | Structure (MTF) | Entry (LTF) |
|---|---|---|---|
| Swing | MN, W1, D1 | — | H4, H1 |
| Day | D1, H12, H6 | H1, M30 | M15, M5 |
| Scalp | H6, H4 | M30 | M5, M3, M2, M1 |

Utility values used everywhere: `ATR(14)` per TF; `pip`/`point` per symbol.

---

## 1. Swing points (foundation of everything)

- **Fractal swing high** at bar *i*: `high[i]` is the highest high of bars
  `i-n … i+n`. Swing low mirrors it. Default `n = 2` (LTF), `3` (MTF), `5` (HTF).
- Confirmed only after `n` bars close to the right (lag is accepted).
- **Significance filter:** a swing is kept only if the move away from it is
  ≥ `minSwingAtr = 1.0 × ATR`.

## 2. Market structure

- **Trend state** per TF: `bullish` (HH + HL), `bearish` (LH + LL), `ranging`.
- **BOS (Break of Structure):** candle **closes** beyond the last *confirmed*
  swing in the trend direction. Default `breakBy = close` (option: wick).
- **CHoCH (Change of Character):** first close beyond the last swing *against*
  the trend (the protected low in an uptrend / protected high in a downtrend).
- **Protected vs targeted:** in an uptrend, the HL that produced the last BOS is
  *protected*; the latest high is *targeted*. Mirror for downtrend.
- **Levels of structure:**
  - *External / swing structure* = swings with `n` of the TF.
  - *Internal structure* = swings with `n = 1` inside the current external leg.
- **Staircasing:** consecutive BOS in the same direction where each new
  protected level is above (bull) the previous ⇒ `staircaseCount` feature.
- **Overall bias:** weighted vote of HTF trend states
  (e.g. MN 0.2, W1 0.3, D1 0.5 for swing). Bias = sign of the sum; if
  |sum| < `0.3` ⇒ `neutral` ⇒ no signal.
- **Targets:** nearest opposing *targeted* swing / liquidity pool (see §5).

## 3. Supply & Demand zones (POIs)

| Concept | Rule |
|---|---|
| **Pivot zone – single candle** | Last opposite-colour candle before an impulsive move that causes a **BOS**. Zone = that candle's body→wick (config: `body` / `wick` / `bodyToWick`). Impulse = displacement ≥ `1.5 × ATR` within ≤ 3 candles. |
| **Pivot zone – multi candle (HTF)** | Same, but the base is 2–`maxBaseCandles=5` small candles (each range ≤ `0.6 × ATR`). Zone = high/low of the base. |
| **Range-created zone** | A detected range (§6) that is left by a displacement that breaks structure. Zone = range high→low (or the range extreme half). |
| **Internal range zone** | The lowest/highest sub-range (last `k` candles) inside a range before the breakout. |
| **FVG (imbalance)** | 3-candle pattern: bullish if `low[i+1] > high[i-1]`; gap = `high[i-1]…low[i+1]`. Min size `0.2 × ATR`. Filled when price trades through 50% (config) or 100%. |
| **Buy-to-sell / Sell-to-buy** | Supply = last *up-move* (buy candles) before the bearish displacement; demand = last *down-move* before bullish displacement. Implemented as the multi-candle variant above. |
| **Decisional vs Extreme** | *Extreme* = the zone at the origin of the whole leg (last zone before the swing low/high). *Decisional* = the zone that caused the most recent BOS inside the leg. |
| **Breaker** | A demand zone that is broken by a close below it, then retested from below ⇒ becomes supply (and mirror). Same as flip (§9). |
| **Zone validity** | `fresh` (never touched), `tested`, `mitigated` (traded through > 50%), `invalid` (closed through). Only `fresh` / `tested ≤ 1` zones are POIs. |

**Zone quality score (0–100)** = weighted: created BOS (+25), left FVG (+20),
swept liquidity before forming (+20), in premium/discount correct side (+15),
HTF alignment (+10), freshness (+10).

**Select POI:** highest-score valid zone on the bias side, inside discount (for
longs) / premium (for shorts) of the current dealing range.

## 4. Inducement & liquidity purge

- **Liquidity purge (sweep):** a wick trades beyond a liquidity level (§5) by
  ≥ `0.1 × ATR` and the candle **closes back** inside. Feature: `sweptLevelId`.
- **Inducement** ⚠ NEEDS DEFINITION. Proposed: the first internal swing low
  (for longs) that forms *between* current price and the selected POI; valid
  POI entries require that inducement is swept first.

## 5. Liquidity

- **Equal highs/lows (EQH/EQL):** ≥ 2 swing highs within
  `eqTolerance = 0.1 × ATR` (or N pips), not yet swept.
- **Trendline liquidity:** ≥ 3 swing lows (or highs) that fit a line with
  max deviation `0.15 × ATR`; liquidity rests just beyond the line.
- **Curved liquidity** ⚠ NEEDS DEFINITION. Proposed: ≥ 3 swings fitting a
  parabola (accelerating trend) with R² ≥ 0.9.
- **Buy-side / sell-side liquidity curve:** list of unswept highs (buy-side)
  above price and lows (sell-side) below, weighted by count of touches and TF.
- **Using liquidity to enter:** sweep of sell-side liquidity into a demand POI
  + LTF CHoCH ⇒ long trigger (mirror for shorts).

## 6. Ranges

- **Significant range:** ≥ `minRangeCandles = 20` candles where the high and
  low are each touched ≥ 2 times and the range height ≤ `rangeMaxAtr = 6 × ATR`.
- **Equilibrium** = 50%. **Premium** > 50%, **discount** < 50%.
  **Extreme premium** > 75%, **extreme discount** < 25%.
- **Deviation:** price trades outside the range by ≤ `0.25 × range height`
  and closes back inside within ≤ 3 candles.
- **Range deviation strategy:** after a deviation below the low and close back
  inside ⇒ long, SL below deviation wick, TP1 = EQ, TP2 = opposite range extreme.
- **Range reversal model:** deviation + LTF CHoCH back into the range.
- **Fixed range as confluence:** a range from a higher TF used only as a
  premium/discount filter.

## 7. Bollinger Band range

- BB(20, 2) on the entry/structure TF. "Range regime" when band width
  (`(upper-lower)/middle`) is in its lowest `30%` of the last 100 bars.
- Signal: close outside a band then close back inside, inside a ranging regime
  ⇒ mean-reversion toward middle band. Used as a confluence, not standalone.

## 8. Order flow

- **Range → Initiation → Mitigation → Continuation (RIMC):** state machine per TF:
  1. *Range* detected (§6).
  2. *Initiation:* displacement + BOS out of the range.
  3. *Mitigation:* price returns into the zone the initiation created.
  4. *Continuation:* new BOS in the initiation direction.
- **Fractal order flow:** run the same state machine on HTF, MTF, LTF; a
  signal requires LTF *mitigation → continuation* inside the HTF/MTF POI.
- **Internal order flow:** the state machine on internal structure (`n = 1`).
- **Advanced / countertrend order flow** ⚠ NEEDS DEFINITION. Proposed:
  countertrend = LTF order flow opposite to HTF bias that is allowed only when
  price is at an HTF extreme zone and targets HTF EQ; risk reduced 50%.

## 9. Supply ↔ Demand flip

- **Supply → demand flip:** a supply zone is closed through by a bullish
  displacement that makes a BOS; on return to the zone, it is treated as demand.
- Mirror for demand → supply. Same as breaker in §3.

## 10. Wyckoff ⚠ NEEDS DEFINITION (largest discretionary area)

Proposed deterministic approximation (accumulation; distribution mirrored):
- **Phase A:** a selling climax (SC) = largest-range bearish candle in last 50
  with volume ≥ `2 × avg`; automatic rally (AR) = next swing high. Range = SC→AR.
- **Phase B:** price oscillates in range ≥ `minRangeCandles`.
- **Phase C – Spring:** deviation below SC low (§6) with close back inside.
- **Phase D – SOS/LPS:** BOS above AR, then higher low (LPS) above range EQ.
- **Phase E:** markup (trend continuation).
- Entry models: Spring + LTF CHoCH, or LPS retest.

Tick volume on forex is a proxy only; this may need owner tuning.

---

## 11. Signal pipeline (the owner's 5 steps)

1. **HTF:** compute bias (§2), list HTF POIs (§3), liquidity targets (§5),
   ranges & premium/discount (§6).
2. **MTF:** structure, order-flow state (§8); keep POIs aligned with bias.
3. **LTF:** wait for price in POI ⇒ sweep/inducement (§4) ⇒ LTF CHoCH/BOS ⇒
   LTF entry zone (the LTF zone/FVG created by that CHoCH).
4. **Scenario & entry:** build scenario(s): primary (with bias) and
   alternative. Entry = zone edge or 50% of zone (config `entryMode`).
   SL = beyond zone extreme / sweep wick + `slBuffer = 0.1 × ATR` + spread.
5. **Targets:** TP = next opposing liquidity pool / targeted swing;
   TP1 = 1:2 for partial close; final TP = liquidity target.

### Confluence scoring & filters
A confluence is any one of: HTF bias aligned, POI in discount/premium,
liquidity swept, FVG in zone, CHoCH on LTF, zone fresh, Wyckoff spring/LPS,
range deviation, BB range signal, flip zone, inducement taken.

**Signal emitted only if:**
- `confluences ≥ 3` (owner rule), **and**
- `RR(entry, SL, final TP) ≥ 3` (owner rule), **and**
- spread ≤ `maxSpread`, no high-impact news within ±`newsBlackoutMin` (later),
  **and** no open signal on same symbol & style.

Signal output: `{ symbol, style, direction, entryZone[low,high], entry, sl,
tp1(1:2), tpFinal, rr, confluences[], score, timeframes, expiresAt }`.
Signals expire if entry isn't hit within `expiry` (e.g. scalp 2h, day 12h,
swing 5d) or if invalidation level is hit first.

## 12. Trade management (owner rule)
- At **1:2** close **50%**, move SL to **entry** (break-even + spread).
- Remainder runs to final TP.
- If lot < 2 × broker min lot ⇒ skip partial close, only move SL to BE.

## 13. Risk & position size
`lot = (balance × riskPct) / (SL distance in points × pointValue per lot)`,
rounded **down** to the broker's `lotStep`, clamped to `[minLot, maxLot]`.
If rounded lot < minLot ⇒ do not trade, notify user.
Daily loss limit: if realized + floating loss today ≥ user limit ⇒ disable
auto-trading until next server day; notify.

## 14. Backtesting & validation (required before go-live)
- Event-driven backtester replays M1 candles through the **same** engine
  classes (no separate logic), with spread & commission model.
- Metrics: win rate, avg RR, expectancy, max drawdown, profit factor, trades
  per month, per symbol and per style.
- Walk-forward: tune parameters on period A, test on period B.
- Visual review tool: owner can open any detected structure on a chart and
  mark it correct / wrong ⇒ improves parameters.
