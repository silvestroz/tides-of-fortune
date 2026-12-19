# Interface zones and messages (UI lots C and B, 19/12/2026)

Reference: the UI audit of 19/12/2026 (levels 0–4). Every on-screen message has one level, and every level one place.
No zone overlaps another; nothing is placed by case-by-case offsets. Checked by `tools/test-ui-zones.mjs`
(1280×720, 1366×768, 1920×1080, 1100×760) and `tools/test-contrast.mjs`.

## Zones (hud.css, end of file)

| Level | What | Where |
|---|---|---|
| 0 | ship plates, world labels | in the scene, kept clear of every zone below (`nameplates.js` OBSTACLES, celebrations included) |
| 1 | status pill (windward, repairs, rate of fire, masts), chart legend, goal line | pill above the helm compass; legend under the chart; goal line top centre (0.95em) |
| 2 | toasts (info / good / bad) | top left column under the resource band (8.4em), 2 at most |
| 2b | prompts B, F, V | one rail (`.prompt-rail`) under the top band: B on its own line, then F and V side by side (V takes a third line under ~1200 px, where F and V would reach the toasts' column) |
| 3 | banner, celebrations at sea (small, medium, large, dark), shoal alert | the top band, `--band-top` (3.3em; 7.9em under the resource band when the window is ≤ 1480 px wide or ≤ 3:2) — one occupant at a time (`topBand.js`) |
| 4 | reward panel | right, full height (`rewardPanel.css`) |

`topBand.js` (game.hud.band): `claim(owner, el)` / `release(owner)` by the banner and the celebrations, `alert(el)` by the
shoal alert, which takes the band over its occupant (held, clock stopped). The rail is placed under the occupant
(one synchronous layout read per change), or at 3.4em (8.5em when it would reach the resource band: `.low`).

## Helm compass

At least 128 px (`--cp: max(128px, 7.9em)`), rising above the bar like a binnacle; the status pill sits above it.
Labels upright (counter-rotated with the heading), each on a plate of the band's colour above the wind vane, hidden
while under the heading readout: N E S W (19 px) and 45 / 135 / 225 / 315 (12 px; the eight numbers every 30° could
not reach 12 px without touching). “head to wind” (12 px, cream plate) shows only while the bow is inside the no-go
wedge. The compass is no longer on test-contrast's allow list.

## Messages (lot B: `src/ui/messages.js`)

Every message is a `notify` event with a `level` (or `hud.message(level, text, opts)`); `kind` is only the tone.

| Level | Route | Life |
|---|---|---|
| 1 | journal (J) only — what the HUD already shows | — |
| 2 (default) | toast, grouped ×N when identical (journal too, within 60 s), queued 2 at a time, an info waiting > 6 s is dropped | info 4 s · good 5 s · bad 6 s |
| 3 | top band, one queue with the celebrations (oldest first, `topBand.mayShow`) | 4.5 s + reading time |
| 4 | reward panel (`rewards.js`): while it is due or open, toasts and band are held (hidden, clocks stopped) | until closed |

The old flags still route (`logOnly` → 1, `major` → 3, MAJOR_RX texts → 3); the call sites that used them now pass
`level`. Port and village slips skip level 1. No news twice: the weather-gauge note (status pill + chart show it) and
the hits taken (hull / sails / men gauges, screen shake) go to the journal only, like our own hits (target card).
The shoal alert is a state that takes the band over its occupant. Tests: `tools/test-messages.mjs`,
`tools/test-ui-zones.mjs`, `tools/test-celebrations.mjs`, `tools/test-reward-panel.mjs`.
