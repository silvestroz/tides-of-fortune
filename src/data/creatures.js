// Legendary sea creatures: pure tables and helpers (importable in node). The system is src/game/creatures.js
// (game.creatures); the 3D art src/world/creatureArt.js (loaded on the first appearance only).
//   CREATURE      rhythm and gating: one encounter per ~1–2 h of sailing in trade routes / perilous seas, never in
//                 guarded waters (tier I) — `gap[tier]` mean interval (s of calm sailing in that tier, exponential
//                 draw), `first` no creature before this much sailing in a career, spawn distance, give-up rules
//   CREATURES[k]  label, name (cries, journal), weight[tier] (draw by tier), hp (in round-shot hull damage),
//                 speed (m/s, below every ship's cruising speed: running away always works), strike (every s, hull /
//                 sails fraction of the max taken, men snatched [min, max]), reach (m: strikes within this range),
//                 flee (share of hp under which it may break off, chance), dive (s under water after a heavy hit),
//                 reward { gold [min, max] × zone reward, trophy, prize text }, hitR (m: radius of its body for
//                 cannonballs), icon
//   LOOKOUT_CREATURE[k]   the lookout's cries ({side} = 'starboard bow'…)
//   CREATURE_TALK         tavern rumours: myths (where they are seen) and the player's own deed
// Functions: creatureGap(tier, rnd) → s · pickCreature(tier, rnd) → kind · creatureReward(kind, rnd, reward)
//   · perHour(tier) (expected encounters per hour of calm sailing)
export const CREATURE = {
  gap: { 1: Infinity, 2: 6000, 3: 3000 },   // mean s of calm sailing between two creatures (tier I: never)
  first: 900,           // no creature in the first 15 min of sailing of a career
  spawnD: [700, 900],   // m from the player when first called out
  deep: 15,             // m of water under the spot at least
  lostD: 1250,          // m: beyond this the creature loses the ship and sounds (running away works)
  life: 420,            // s: after this it loses interest and sounds
  minGuard: 400,        // m: never closer than this to guarded waters (tier I) when it appears
};

export const CREATURES = {
  kraken: {
    label: 'kraken', name: 'The kraken', icon: 'combat',
    weight: { 2: 3, 3: 4 }, hp: 120, speed: 3.6, reach: 55, hitR: 9,
    strike: { every: 7.5, hull: 0.03, sails: 0.05, men: [1, 3] },
    flee: { at: 0.3, chance: 0.5 }, dive: 6,
    reward: { gold: [380, 560], trophy: 'kraken’s beak', prize: 'Its horny beak, big as a rowing boat’s bow, and a cask of ink the dyers will fight over' },
  },
  serpent: {
    label: 'sea serpent', name: 'The sea serpent', icon: 'combat',
    weight: { 2: 4, 3: 3 }, hp: 90, speed: 4.2, reach: 45, hitR: 3.2,
    strike: { every: 9, hull: 0.05, sails: 0.02, men: [0, 2] },
    flee: { at: 0.35, chance: 0.6 }, dive: 5,
    reward: { gold: [300, 460], trophy: 'serpent’s crest', prize: 'Its crimson crest-spines and a sheet of scales that ring like bronze' },
  },
  whale: {
    label: 'pale leviathan', name: 'The pale leviathan', icon: 'combat',
    weight: { 2: 2, 3: 3 }, hp: 160, speed: 3.0, reach: 40, hitR: 6,
    strike: { every: 13, hull: 0.09, sails: 0.01, men: [0, 1] },
    flee: { at: 0.4, chance: 0.7 }, dive: 8,
    reward: { gold: [520, 760], trophy: 'leviathan’s jawbone', prize: 'A block of ambergris the size of a sea chest, and its jawbone, scarred by old harpoons' },
  },
};
export const CREATURE_IDS = Object.keys(CREATURES);

export const LOOKOUT_CREATURE = {
  kraken: ['Something huge under the water, {side}! The sea is boiling!', 'Arms! Great arms in the water, {side}! Kraken!'],
  serpent: ['A serpent, {side}! Long as a frigate, and coming this way!', 'Coils in the water, {side}! God help us, a sea serpent!'],
  whale: ['A whale, {side}… white as bone, and bigger than the ship!', 'Blows, {side}! A pale monster of a whale, and it has seen us!'],
};

export const CREATURE_TALK = {
  chance: 0.3,   // share of tavern visits with a myth, when no deed of the player is fresh
  myths: [
    p => `Fishermen out past ${p} swear something with arms like mainyards came up under their sloop. Only two came home.`,
    p => `A pilot from ${p} told me of a serpent’s back rising out of a flat calm: humps, he said, like a row of barrels a cable long.`,
    p => `The whalers won’t hunt the waters of ${p} any more. A white whale sank two of their boats, and it bore their irons for a year.`,
    p => `Keep your guns loaded if you cross ${p}. Ships come out of it with their rails crushed and fewer men than they took in.`,
  ],
  deed: {
    slain: [
      (c) => `They say ${c.captain} killed ${c.what} at sea and brought home ${c.trophy}. I’ll believe it when I see it nailed over the door.`,
      (c) => `The whole quay has heard of it: ${c.what}, slain by ${c.captain}’s gunners. The ink-sellers are already asking where.`,
    ],
    fled: [
      (c) => `${c.captain} met ${c.what}, they say, and drove it off with round shot. Not many crews can say as much.`,
    ],
  },
};

const pick = (rnd, a) => a[Math.floor(rnd() * a.length) % a.length];
export function creatureGap(tier, rnd = Math.random) {
  const m = CREATURE.gap[tier] ?? Infinity;
  if (!Number.isFinite(m)) return Infinity;
  return -Math.log(1 - rnd() * 0.999) * m;
}
export function pickCreature(tier, rnd = Math.random) {
  let sum = 0; for (const k of CREATURE_IDS) sum += CREATURES[k].weight[tier] || 0;
  if (!sum) return null;
  let r = rnd() * sum;
  for (const k of CREATURE_IDS) { r -= CREATURES[k].weight[tier] || 0; if (r <= 0) return k; }
  return CREATURE_IDS[CREATURE_IDS.length - 1];
}
// slain: full reward; fled (driven off): a third of the gold, no trophy
export function creatureReward(kind, rnd, reward = 1, slain = true) {
  const R = CREATURES[kind].reward, g = R.gold[0] + rnd() * (R.gold[1] - R.gold[0]);
  return { gold: Math.round(g * reward * (slain ? 1 : 0.33) / 10) * 10, trophy: slain ? R.trophy : null };
}
export function perHour(tier) { const m = CREATURE.gap[tier]; return Number.isFinite(m) ? 3600 / m : 0; }
export function creatureCry(kind, rnd, side) { return pick(rnd, LOOKOUT_CREATURE[kind]).replace('{side}', side); }
export function creatureMyth(rnd, place) { return pick(rnd, CREATURE_TALK.myths)(place); }
export function creatureDeed(rnd, c) { return pick(rnd, CREATURE_TALK.deed[c.outcome] || CREATURE_TALK.deed.slain)(c); }
