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
