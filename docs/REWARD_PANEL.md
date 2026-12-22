# Reward panel

Side sheet that hands over what a deed earned (maquettes I / J / K validées le 19/12/2026).

- Collector `src/ui/rewards.js` (`game.rewards`, start-up, ~5 kB): listens to `career:mission` done, `career:promote`,
  `lord:defeated`, `treasure:dug` (triggers) and joins `badge:earned`, `fortune:hire`, `fortune:item`, `treasure:piece`,
  a Top 10 captain's `boarding:end` strongbox and `lords:rank` when they fall within 1 s (JOIN_MS). Figures are
  snapshotted when the events happen (reputation before/after, merit and RANK_MERIT, renown before/after via
  `playerFame`, Top 10 place, lordBounty).
- Panel `src/ui/rewardPanel.js` + `rewardPanel.css` (CSS injected as `?inline`, the build merges imported CSS into the
  start-up sheet): loaded with `import()` at the first reward. World frozen behind (`game.frozen`), Enter / Escape
  close, L closes and opens the Ledger. prefers-reduced-motion: no slide, coins, stamp or glow.
- Sizes: short (J) an ordinary mission; normal (I) with a promotion, a badge, the map made whole or loot found; grand (K)
  a Top 10 captain (black ribbon), a treasure dug up, or a named captain's head (quarry).
- Sum's parts: `career.js` keeps `m.pay` on each offer (base, km × rate, cargo bonus, rank bonus, sea tier ×, jewel ×).
  Old offers without it read “Agreed with the governor of …”.
- The celebrations (`celebrations.js`) no longer show the ribbons of those events nor the badges / map pieces / strongbox
  told in a panel (`rewards.absorbs(tag)`), and wait while a panel is due or open. In `?shot=` scenes the panel is off
  and the old ribbons remain.
- Test: `node tools/test-reward-panel.mjs [--shots dir] [--sizes 1366x768,1920x1080]`.

## Level-4 sheets (UI lot D, 19/12/2026)

Every great event uses the same frame on the right, defeats included. `src/ui/panelSheet.js` (start-up, strings only,
node-safe) builds the sheet: `sheetHtml({ tone, size, ribbon, title, sub, gold, rows, text, choices, row, notes, cls })`;
`asPanelHost(game, host)` turns the screen's own container into the host and keeps it hidden (`.rw-wait`) until the
panel's CSS is there (`game.rewards.load()`, the same deferred import; `preloadPanel(game)` fetches it during the beat
before: boarding start, player sunk or struck, land battle start). Styles: end of `rewardPanel.css`.

| Screen | File | Tone / size | Keys (unchanged logic) |
|---|---|---|---|
| Shipwreck (lugger / refloat) | `boarding.js` `_shipwreckScreen` | loss · normal | Enter/Space = lugger if offered, else refloat |
| Prison, marooned (lugger / freedom / escape) | `boarding.js` `_captivityScreen` | loss · normal | Enter/Space = lugger if offered, else freedom |
| Mutiny choice (duel / give in) | `mutiny.js` `open` | grave (black ribbon) · normal | 1 / 2, Escape inert |
| Mutiny outcome (new) | `mutiny.js` `_result` | win or loss · short | Enter/Space/button close |
| Town assault result | `landBattle.js` `_outcome` | win (gold, coins) · normal / loss · short | Enter = re-embark (keep) |

Tones: `win` red ribbon, gold amount with coins; `loss` blood ribbon, tarnished frame, dark veil, no coins; `grave` black
ribbon. Choices are real buttons (`data-c` / `data-act` kept, so the handlers did not move), the key shown through kc().
The dark celebration roundel is stamped on the sheet (captivity, shipwreck, mutiny outcome); a mutiny told on its
outcome sheet drops the band ribbon. The prize screen after a won boarding (keep / burn / release + transshipment)
stays a centred sheet: its 4-column transshipment table with six move buttons per row does not fit a 44 % panel.
Captures: `test-contrast` scenes shipwreck, prison, mutiny, mutiny-outcome.
