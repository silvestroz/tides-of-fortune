# Day/night cycle and calendar (cycle B, 17/12/2026)

One clock: one calendar day = one day/night cycle of the sky = `REAL_SECONDS_PER_DAY` = **360 s** of play
(`src/game/career.js`, was 240 s). The date turns at the sky's midnight.

- Night (sunset 19.4 h → sunrise 6.0 h) takes `NIGHT_FRAC` = 30 % of the real cycle: **108 s of night, 252 s of day**;
  golden hour (sun at 14°) → night (−6°) ≈ 25 s. The sky runs at two speeds (`src/world/sky.js`).
- Night readability: `NIGHT_LIFT` = 0.5 (sky.js) lifts ambient light, exposure (+3 %), horizon and ground a little
  (sea/land); the moon's key light and its glitter are not raised (no glare). Ships are lifted much more:
  `NIGHT_SHIP` (`src/ships/art/materials.js`): moonlit fill on hull and sails, lantern pools ×1.7 and 1.5× wider, for the
  player's ship and ships within 160 m of it (fading to nothing at 480 m); lantern glow points never under 3.5 px at
  night (tactical view from above).
- Tools only: `?daylen=<s>`, `?nightfrac=<0.1–0.6>`, `?nightlift=<0–3>` (0 = old night).

## Constants in days (all recalibrated ×1.5 on 17/12/2026 to keep real-time durations)
Rates per day `/ DAY_SCALE` (food, morale, desertion, mutiny, pay) follow the day length on their own.
Everything else counted in calendar days was divided by `DAY_RESCALE` = 1.5 (or per-day rates multiplied by it):
age (`AGE_YEAR.seaDays` 6), missions (`MISSIONS.perDay`, `slack`, `days` bounds, `hunt`, escort slack), hull wear
(`HULL_WEAR player.perDay`), village recruits (`VILLAGE.men.perDay`, fraction carried in `menF`), diplomacy
(`DIPLOMACY` chances and minimum durations, envoy deadlines), towns (`TOWNS` rates, `noteDays`), markets
(`tickMarkets` drift), convoys (`leadMax`), Top 10 (`LORD_WORLD` gain, fight, navy, protect/jump/fallen days,
migration), tavern news ages (`living.js`).
Not rescaled (time skipped ashore, or calendar only): prison and marooning sentences, the havens' weekly price swing.

## Saves
`state.dayLen` = 360 in a new game. A save without it (240 s day) is migrated once on `game:loaded`
(`Career._migrateDayLen`): active mission deadlines and the next diplomacy draw keep the same real time left
(remaining days ÷ 1.5, rounded up). Time of day, date, age and hull wear are stored as such and stay valid.

## Sun and moon path: stability (18/12/2026)
- The path flickered frame to frame: the flecks re-rolled 6x a second on a hard step and their cells (and the glitter cells) shifted with the detail normal. Now: two time slices cross-faded (2.5 Hz), cells anchored to the sea surface (no detail-normal offset in the cell index), column built from a flatter normal (`mix(up, N, 0.45)`).
- Moon road narrower (azimuth exponent ×2.2 under the moon), column ×0.32 of the day's, highlights ×0.55, lobe slightly rougher. Ship lighting (NIGHT_SHIP / NIGHT_LIFT) untouched. Day/golden hour: same look.
- Measure: `/home/claude/rt-scripts/glint2.mjs` (manual 1/60 s steps, mean |ΔR| over the lower half). Software rendering only gives the wave motion; validate the shimmer on a real GPU.
