# Sneaking / prison escape — difficulty

Code: `src/game/sneak/` (sim.js), settings `src/data/sneak.js` (SNEAK.quirk, SNEAK.skill). Test: `node tools/test-sneak.mjs [--browser]`; rate table: `node tools/sneak-rates.mjs [runs] [skills]`.

- Unpredictable rounds (`SNEAK.quirk`): a walking patroller breaks his rhythm every 7–16 s (scaled by skill): pause, about-turn, back the way he came, or a hiding spot within 14 m searched (state `search`: finds a hidden captain). After an investigation, a lure or a calmed alarm, the guard patrols a new loop around the spot.
- Difficulty follows the player's successful sneaks (`state.sneaks.ok`), not rank or fame: it measures skill at this mode itself (a high-ranked sea captain can be a stealth beginner). k = 1 − (1 − ok/6)², so it ramps up over the first sneaks then flattens. k scales sight range (×0.95→1.4), detection rate (×0.9→1.8), suspicion decay (×1.1→0.6), quirk frequency, alarm calm-down (25→45 s) and adds up to 2 guards.
- Targets (garrison 60, 32 seeds): average player (3 successes) straight-line ≤ 15 %, careful 35–55 %; beginner careful ≥ 50 %.
