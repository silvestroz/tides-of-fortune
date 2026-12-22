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
Lot fit: only N E S W (24 units = 12.3 px at 128 px), upright, each on a round plate (r 13 at 69) that lies wholly
inside the dark band (54–84), so no label crosses a ring; no ticks under the plates. The wind needle stops at the band
(the bezel's blue mark gives the direction), the heading readout (60×28, 26 units) sits inside the rose, under the
ship mark, so labels are never hidden. “head to wind” on two lines inside the rose, only in the no-go wedge.

## Text fit (lot fit, `tools/test-fit.mjs`)

Inside the components: ink out of its box (nearest clipping or painted ancestor, own plate for SVG), clipped or
ellipsised text, text × text and text × icon / gauge / key cap collisions (> 1 px), one-word last lines in short labels,
SVG labels against the shapes of their SVG (`data-fit` marks the structural lines under a plated label), and the chart's
canvas labels (minimap publishes `minimap.fit`: label and marker boxes). Ten scenes × five sizes, annotated captures
`fit-*.png`. Rules that came out of it: `#ui { text-wrap: pretty }`; ammo keys on discs beside the icons; broadsides
named Port / Starboard above their bar and state; target type and gun count on two lines (“Spanish frigate” / “28 guns”); heading readout 68×32, 30 units (15.4 px at 128 px); one column per broadside (name, bar, state) with a thin rule between; ammo key discs opaque;
chart labels (wind, ports, villages, islands) on parchment plates, placed clear of every marker (cached sprites, no font
set on the visible canvas); status pill classes `tl-up/dn/rep` (port.css styles bare `.up` as a grid row); chart and
key help hidden while the reward panel is open.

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
