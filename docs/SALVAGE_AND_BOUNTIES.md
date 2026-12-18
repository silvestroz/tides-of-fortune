# Wreck salvage and renown-scaled bounties

## Wreck salvage (`src/game/salvage.js`, tuning `SALVAGE` in `src/data/fortune.js`)
- Any ship that goes down within 2,600 m of the player (sunk by him or by anyone else) leaves a wreck for 120 s of
  game time (5 at most). Not for the player's own ship, nor a boarded prize (her strongbox is already taken).
- Signalled by: a message when she settles (it says whether the Carpenter is aboard), casks bobbing on the spot
  (`fx.flotsam`, renewed every 18 s), a hull mark on the minimap with a gold ring that empties as time runs out.
- Salvaging: the **Carpenter** (existing specialist) must be aboard; heave to (< 1.6 m/s) within 55 m + half the two
  hulls for 6 s. Crossing under sail does nothing; leaving resets the work. Without the Carpenter, one message.
  Why the Carpenter rather than a new diver: he already exists in saves, capture screens and badges; knowing where to
  cut into a hull is his trade; it gives a second use to a specialist found on prizes (30–45 %).
- Loot, drawn when she goes down from the boarding spoils of her type: 18–28 % of the strongbox gold (× the renown
  multiplier for a Top 10 captain, × 2 for a treasure galleon), 25 % of her largest lot of goods and of her
  provisions, within the hold. Plunder +50 % of the gold, `state.salvaged` counts them. Small celebration.
- Calibration: brig ≈ 70–300 gold + ~10 units of goods, vs a boarding of the same brig ≈ 400–1,100 gold + all her goods
  + recruits + the hull. Salvage is ~¼ of the gold and never tempts to sink rather than board; ships sunk by others
  are a modest windfall (discoveries: ~420 gold/h).

## Bounties by renown (`FAME_LOOT`, `lordBounty`, `lordLootMul` in `src/data/fortune.js`)
- Top 10 bounty = 2,500 + 3,500 × t^0.85, t = clamp((renown − 50) / 250, 0, 1.8); n° 1 × 1.15; ±8 %.
  Renown 55 → ~2,600 · 100 → ~3,400 · 165 → ~4,300 · 225 → ~5,100 · 300 → ~6,000 · 400 → ~7,200 · 500+ → ~8,300.
  Before: a flat 2,500–6,000 draw. Stored as `state.lords[id].bounty`.
- His strongbox when boarded × (1 + 0.6 t): ×1.0 at 55, ×1.6 at 300, ×2.1 at the ceiling.
- Ordinary pirates have no renown: their loot follows their ship class only.

Test: `node tools/test-salvage.mjs` (13 checks).
