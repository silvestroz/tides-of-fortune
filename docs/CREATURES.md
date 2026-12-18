# Legendary creatures

Code: `src/data/creatures.js` (tables), `src/game/creatures.js` (system, `game.creatures`), `src/world/creatureArt.js`
(3D, dynamic import on the first appearance), `src/shots/creature.js` (showcase), `tools/test-creatures.mjs` (test).

## The three creatures (original, no outside licence)
| kind | name | behaviour | strikes | hp | speed |
|---|---|---|---|---|---|
| `kraken` | the kraken | clings abeam, arms rise and slam across the deck | men (1–3), rigging, a little hull | 120 | 3.6 m/s |
| `serpent` | the sea serpent | circles the ship, humps out of the water, rears and strikes | hull, 0–2 men | 90 | 4.2 m/s |
| `whale` | the pale leviathan | bone-white, harpoon-scarred; charges, rams, passes, comes again | heavy hull | 160 | 3.0 m/s |

## Rules
- **Rhythm**: hazard clock on calm sailing (same gating as the lookout's finds). Mean interval 100 min in trade routes,
  50 min in perilous seas, **never in guarded waters** nor within 400 m of them. None in the first 15 min of a career.
  One at a time; while one is about, the lookout calls nothing else.
- **Sequence**: lookout's cry (journal, compass and minimap marker) → a wake under water heading for the ship →
  surfaces within 260 m → fight. Every third of its life lost, it dives (unhittable) and comes up on the other side.
  Under 30–40 % it may break off for good (driven off: a third of the gold).
- **Strikes never take the hull under 12 %**: a creature alone cannot sink the ship.
- **Running away always works**: every creature is slower than a ship under sail; beyond 1,250 m, or after 7 min, it
  loses the ship and sounds.
- **Guns**: round, chain and grape hit its body (hit spheres = the chain points the art is drawn from); the broadsides
  auto-range on it (`combat.aimTarget`).
- **Rewards (slain)**: gold × the zone's reward (ambergris, ink, scales…), a trophy (`state.creatures.trophies`), a
  medium celebration, the hidden gold badge *Leviathan Slayer* (counter `creatures`), a tavern rumour for 60 days.
  Without a fresh deed, taverns sometimes tell a whaler's myth naming a perilous sea (a hint where to look).

## Art and cost
One mesh per kind, one draw call, one program (`creature60/32/14`). "Chain skinning": the CPU moves a chain of control
points (60 / 32 / 14) uploaded as uniforms; the vertex shader follows it with a Catmull-Rom spline and builds a frame at
each vertex. Colours baked per vertex (mottling, belly, scars, barnacles, suckers); eyes glow faintly. No image file.
Nothing is fetched, built or compiled before the first creature of a session (separate 8 kB chunk; compiled with
`precompile` while it is still far off and under water).

## Tools
- `?creature=kraken|serpent|whale`: one at once, anywhere at sea.
- `?shot=creature&kind=…&pose=fight|strike|stalk|dead&view=chase|detail&d=70&live=1`.
- `node tools/test-creatures.mjs [--node] [--shots folder]`.

## Showcase framing and whale (18/12/2026)
- `?shot=creature`: the camera stands off the brig's beam, ahead of its rigging and low (7–9 m), so the creature is the subject and no sail crosses it (whale: closer, lookAt 1.5 m, fov 42).
- Whale rides higher (base −0.55 m instead of −1.2 m, the head lifts 1.4 m when surfaced) and its hide is more mottled grey: it reads as a whale, not a white stripe.
