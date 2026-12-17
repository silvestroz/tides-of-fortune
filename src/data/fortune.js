// Long-term goals. Original tables: ship's specialists, special items, treasure maps, the Top 10 pirate captains,
// retirement trades and the weighting of the final score. Single source: the logic is in src/game/fortune.js,
// src/game/pirateLords.js and src/game/retirement.js.

// ---- Specialists: one of each at most, found aboard prizes (capture screen). Effects read through Fortune.fx.
export const SPECIALISTS = {
  carpenter:    { name: 'Carpenter',       effect: 'R repairs ×1.6 on the hull, ceiling at sea 85%' },
  sailmaker:    { name: 'Sailmaker',       effect: 'R repairs ×1.6 on the sails, +4% speed' },
  cooper:       { name: 'Cooper',          effect: 'Provisions eaten −30%' },
  gunner:       { name: 'Gunner',          effect: 'Broadside reload −15%' },
  surgeon:      { name: 'Surgeon',         effect: 'Men lost under fire −30%, hunger less deadly, lighter wounds' },
  navigator:    { name: 'Navigator',       effect: '+5% speed, the hull scrapes less on reefs (−50%)' },
  quartermaster:{ name: 'Quartermaster',   effect: 'Morale wear at sea −40%, desertions −50%' },
  cook:         { name: 'Cook',            effect: 'Morale +0.4 per day at sea while provisions last' },
};
export const SPECIALIST_IDS = Object.keys(SPECIALISTS);
// chance that a specialist not yet aboard is found on a prize, by the role of the captured ship
export const SPECIALIST_CHANCE = { merchant: 0.3, patrol: 0.4, hunter: 0.45, pirate: 0.4, lord: 1 };

// ---- Special items: 10 categories × 2 levels. state.items[cat] = 1 | 2.
export const ITEMS = {
  sword:      { name: ['Toledo sword', 'Master’s blade'],             effect: ['Duel wind-up −8%', 'Duel wind-up −15%'] },
  pistol:     { name: ['Horse pistol', 'Brace of pistols'],            effect: ['A shot when boarding: 60% chance to wound', 'A shot when boarding: a sure wound'] },
  armor:      { name: ['Leather breastplate', 'Steel cuirass'],        effect: ['+1 wound taken in a duel', '+2 wounds taken in a duel'] },
  spyglass:   { name: ['Spyglass', 'Dutch telescope'],                 effect: ['Sight range +25% (chart, ships identified)', 'Sight range +50% (chart, ships identified)'] },
  barometer:  { name: ['Barometer', 'Marine barometer'],               effect: ['Storm damage −40%', 'Storm damage −65%'] },
  disguise:   { name: ['Merchant’s coat', 'False papers and a wig'],   effect: ['Hostile port: 60% chance to slip past the soldiers', 'Hostile port: never arrested, market and shipyard open'] },
  instrument: { name: ['Fiddle', 'Bagpipes'],                          effect: ['Morale +0.3 per day at sea', 'Morale +0.6 per day at sea'] },
  remedy:     { name: ['Cinchona bark', 'Physician’s chest'],          effect: ['Deaths from hunger −40%, health +5', 'Deaths from hunger −70%, health +10'] },
  jewel:      { name: ['Signet ring', 'Pearl necklace'],               effect: ['Mission rewards +10%', 'Mission rewards +20%'] },
  hat:        { name: ['Laced tricorn', 'Plumed hat'],                 effect: ['Volunteers +20%, bounty −10%', 'Volunteers +40%, bounty −20%'] },
  lockpick:   { name: ['Skeleton key', 'Lockpicking kit'],             effect: ['Escape: the grille gives in 3.5 s instead of 7', 'Escape: the grille gives in 1.5 s'] },
};
export const ITEM_IDS = Object.keys(ITEMS);
export const ITEM_PRICE = [0, 900, 2800];        // base price at the traveller, per level (±25 %)
export const MAP_PIECE_PRICE = 450;              // one treasure-map piece from the traveller

// ---- Treasure maps: 4 pieces → an assembled map that shows a cove (islands.coves).
export const TREASURE = {
  pieces: 4,
  digRange: 320,                 // m: distance to the spot on the beach to dig (F)
  gold: [3500, 9000],            // gold found
  itemChance: 0.5,               // an item (level 2 at 40 %) in the chest
  avengerDelay: [20, 45],        // s before the avenging pirate appears
  captureMapChance: 0.22,        // a piece in a prize's strongbox
  captureItemChance: 0.1,        // an item in a prize's strongbox
};

// ---- Top 10 pirate captains at the start of a career (original names). fame = starting renown, difficulty = duel
// level (a floor: it rises with renown), type = starting ship. The board then lives (LORD_WORLD below).
export const PIRATE_LORDS = [
  { id: 'gallowglass', name: 'Ambrose Gallowglass', nick: 'the Raven',       ship: 'Crown of Ashes',      type: 'heavyfrigate', fame: 300, difficulty: 0.92 },
  { fem: true, id: 'hespera',     name: 'Hespera Quill',       nick: 'Mother Grey',     ship: 'Last Word',           type: 'frigate',      fame: 260, difficulty: 0.88 },
  { id: 'wrenn',       name: 'Tobias Wrenn',        nick: 'Clinker',         ship: 'Iron Jaw',            type: 'raider',       fame: 225, difficulty: 0.85 },
  { fem: true, id: 'ardent',      name: 'Salomé Ardent',       nick: 'the Red Widow',   ship: 'Veuve Rouge',         type: 'lightfrigate', fame: 195, difficulty: 0.82 },
  { id: 'coldwater',   name: 'Jasper Coldwater',    nick: 'Icewater',        ship: 'Restless',            type: 'corvette',     fame: 165, difficulty: 0.78 },
  { id: 'malbec',      name: 'Ignace Malbec',       nick: 'Three-Fingers',   ship: 'Bonne Aubaine',       type: 'snow',         fame: 140, difficulty: 0.74 },
  { fem: true, id: 'harrowgate',  name: 'Rosalind Harrowgate', nick: 'the Lantern',     ship: 'Will-o’-the-Wisp',    type: 'topschooner',  fame: 115, difficulty: 0.7 },
  { id: 'lamproie',    name: 'Bastien Lamproie',    nick: 'the Leech',       ship: 'Ventouse',            type: 'brig',         fame: 95,  difficulty: 0.66 },
  { id: 'skarre',      name: 'Nils Skarre',         nick: 'the Mute',        ship: 'Silence',             type: 'brigantine',   fame: 75,  difficulty: 0.62 },
  { id: 'pinch',       name: 'Ezekiel Pinch',       nick: 'Little Iron',     ship: 'Sea Flea',            type: 'cutter',       fame: 55,  difficulty: 0.58 },
];
export const LORD_TUNING = {
  spawnRange: 3600,      // m: a captain puts to sea near his lair when the player approaches it
  cruise: 900,           // m: cruising radius around the lair
  maxAlive: 2,
  respawnDays: 1,        // a captain who fled puts to sea again after this delay
  goldBonus: [2500, 6000],
  crewF: 1.0,            // full crew
  gunPower: 1.15,
};
// the player's renown (ranking): per prize, rank, mission, treasure; per Top 10 captain defeated `lord` + `lordShare`
// × his renown on that day; `downfall` = share of the renown lost when a misfortune strikes ('player:downfall' kinds)
export const PLAYER_FAME = { capture: 3, rank: 4, mission: 3, treasure: 12, lord: 80, lordShare: 0.2,
  downfall: { shipwreck: 0.1, prison: 0.06, marooned: 0.08 } };

// ---- The living Top 10 (src/game/lordsBoard.js, pure; driven by src/game/pirateLords.js once per calendar day).
// Every rate is per day of the board's calendar: one calendar day, a long absence ashore (share-out, prison)
// counting `jumpDays` days at most.
export const LORD_WORLD = {
  jumpDays: 12,
  // daily renown of the captain ranked r (1 = most feared, among the captains): base × (1 + rankK × (10 − r) / 9)
  // × a draw in [1 − jitter / 2, 1 + jitter / 2] × max(0.2, 1 − renown / ceiling)
  gain: { base: 0.16, rankK: 1.5, jitter: 0.6, ceiling: 800 },
  // a fight between two captains at most `span` places apart, `chance` per day; the winner (odds ∝ renown^1.5)
  // takes `take` × the loser's renown; the loser is sunk (`sink`) or loses `loss` of his renown
  fight: { chance: 0.05, span: 3, take: 0.15, sink: 0.35, loss: 0.25 },
  // a navy sinks a captain: `chance` per day for the n° 1, up to × (1 + lowK) for the n° 10; one a day at most
  navy: { chance: 0.0012, lowK: 1.5 },
  // one of the `ranks` most feared falls (to anyone, the player included): the captain who takes his place gains
  // `take` × his renown
  succession: { ranks: 3, take: 0.25 },
  newcomer: { fame: [45, 80] },   // a newcomer's renown when he takes a vacant place
  guardMargin: 6,       // the world's churn never makes the player n° 1: the new leader keeps this much ahead
  protectDays: 2,       // a captain sighted at sea by the player cannot fall in the daily draw for this long
  fallenShown: { days: 15, max: 3 },   // captains struck off lately, still listed (struck through) in the Ledger
  news: 14,             // board news kept for the tavern (state.lordsWorld.news)
  // old save (state.lords without state.lordsWorld): the captains catch up `perYear` days of renown per year of the
  // captain's age beyond 24, `maxDays` at most; nobody passes the player during that catch-up
  migrate: { perYear: 12, maxDays: 220 },
};
// a captain's ship follows the best renown he has reached ([renown, type], read bottom-up), within the pirate cap of
// his lair's sea tier (src/data/seaZones.js ZONE_TIERS[t].cap.pirate) and never beyond `LORD_MAX_CLASS`
export const LORD_LADDER = [[0, 'cutter'], [70, 'brigantine'], [90, 'brig'], [110, 'topschooner'], [135, 'snow'],
  [160, 'corvette'], [190, 'lightfrigate'], [220, 'raider'], [250, 'frigate'], [290, 'heavyfrigate']];
export const LORD_MAX_CLASS = 4;
// newcomers (original names): first names by sex, surnames, nicknames, ship names; drawn without repeats
export const LORD_NAMES = {
  first: {
    m: ['Cornelius', 'Abel', 'Hiram', 'Lucan', 'Marius', 'Benedict', 'Corentin', 'Joaquín', 'Pieter', 'Alaric', 'Dunstan',
      'Ruben', 'Severin', 'Lorcan', 'Ishmael', 'Quentin', 'Mathias', 'Absalom'],
    f: ['Isolde', 'Perpetua', 'Morwenna', 'Clémence', 'Leonor', 'Tamsin', 'Griselda', 'Aurélie', 'Brígida', 'Wilhelmina'],
  },
  last: ['Thorncastle', 'Vanterpool', 'Cardew', 'Mercadier', 'Ravensworth', 'Ollivant', 'Saltonstall', 'Dravenor',
    'Escalante', 'Kettleby', 'Marrow', 'Penhallow', 'Rookwood', 'Strand', 'Vellacott', 'Winterbourne', 'Hollinshead',
    'Brackwater', 'Oakhanger', 'Duvernay', 'Leclerq', 'Valdemar', 'Ashgrove', 'Sallow'],
  nick: ['the Heron', 'Saltjaw', 'the Gravedigger', 'Black Tallow', 'the Magpie', 'Old Brine', 'the Undertaker',
    'Copperhead', 'the Weaver', 'Hangfire', 'the Bishop', 'Ninefathoms', 'the Wasp', 'Burnt Sugar', 'Cold Comfort',
    'the Gannet', 'Half-Moon', 'Grey Gull', 'the Tinker', 'Rattlebones', 'the Cormorant', 'Saint Nobody', 'the Moth',
    'Brimstone', 'the Locksmith', 'Deadlight', 'the Cuckoo', 'Whistler', 'the Ferryman', 'Splinter', 'the Abbess',
    'Quicklime', 'the Owl', 'Sixpence', 'the Shrike', 'Tar-and-Feathers', 'the Hound', 'Ember', 'the Miller', 'Driftwood'],
  ship: ['Gallows Bird', 'Ill Omen', 'Hungry Tide', 'Widow’s Mite', 'Salt Mercy', 'Thirteenth Hour', 'Grave Lantern',
    'Sour Wine', 'Broken Oath', 'Black Lamb', 'Red Ledger', 'Fortune’s Fool', 'Cold Harbour', 'Drowned Bell', 'Shrike',
    'Mocking Gull', 'Merciless', 'Long Shadow', 'Saint Nemo', 'Bitter Almond', 'Night Heron', 'Cutpurse', 'Revenant',
    'Scald', 'Weeping Saint', 'Last Ember', 'Harrow', 'Felon’s Luck', 'Hollow Crown', 'Sea Wolf', 'Quarrel', 'Nightjar',
    'Grim Tidings', 'Lucky Wretch', 'Wormwood', 'Blind Justice', 'Tallow Moon', 'Spite', 'Hard Bargain', 'Dead Calm'],
};

// ---- End of career
export const AGEING = {
  retireAge: 58,                 // forced retirement at this age (was 62)
  healthAgeFrom: 34,             // health declines beyond this age (was 38)
  healthPerYear: 5,              // health points lost per year beyond it (was 4; health reaches zero at 54 without wounds)
  healthPerWound: 9,             // per wound (duel lost, shipwreck)
  surgeonWound: 0.6,             // the surgeon eases wounds
  duelAgeSlow: 0.012,            // duel wind-up +1.2 % per year beyond healthAgeFrom
};
// Final score: each line is shown on the retirement screen.
export const SCORE = {
  wealthDiv: 250,                // (savings + gold) / 250
  rank: 10,                      // per rank held (all nations together)
  acresDiv: 40,                  // acres / 40
  capture: 2, mission: 5, treasure: 20, lord: 25, topLordBonus: 30,   // defeating the n° 1
  spouse: 40,                    // married in an older save (a governor's daughter, state.spouse)
  agePenaltyFrom: 45, agePenalty: 2, wound: 3,
};
// Retirement trade by score (minimum threshold).
export const RETIRE_TRADES = [
  [0,   'Beggar',                 'You end your days holding out your hand on the quay, telling of your prizes to anyone who buys a drink.'],
  [30,  'Fisherman',              'A boat, some nets and the memory of broadsides.'],
  [70,  'Tavern keeper',          'Your tavern is the busiest in the port: people come for your stories.'],
  [120, 'Merchant',               'A counting house on the harbour and a few chartered ships.'],
  [180, 'Shipowner',              'Your ships fly your flag on every trade route.'],
  [250, 'Planter',                'A great plantation, a house with columns and land as far as the eye can see.'],
  [330, 'Harbour master',         'The Crown entrusts you with the policing of its roads.'],
  [420, 'King’s councillor',      'You are consulted on the affairs of the colonies.'],
  [520, 'Lieutenant governor',    'You govern in the King’s name in his absence.'],
  [650, 'Governor',               'The palace is yours: your career ends at the summit.'],
];
export function retireTrade(score) {
  let r = RETIRE_TRADES[0];
  for (const t of RETIRE_TRADES) if (score >= t[0]) r = t;
  return { min: r[0], title: r[1], text: r[2], next: RETIRE_TRADES[RETIRE_TRADES.indexOf(r) + 1] || null };
}

// ---- Renown and loot: a Top 10 captain's bounty and strongbox grow with his renown on the day he falls.
// t = clamp((fame − from) / span, 0, cap); bounty = goldBonus[0] + (goldBonus[1] − goldBonus[0]) × t^curve,
// × (1 + topBonus) for the n° 1, × a draw in [1 − jitter, 1 + jitter]. With the defaults:
//   renown 55 → ~2,600 · 100 → ~3,400 · 165 → ~4,300 · 225 → ~5,100 · 300 → ~6,000 · 400 → ~7,200 · 500+ → ~8,300
//   (ceiling, t = 1.8); the n° 1 ×1.15 (6,900 at 300). Before: a flat draw in 2,500–6,000 whatever the captain.
// His strongbox (boarding spoils, src/game/boarding.js) × lootMul = 1 + loot × min(t, cap): ×1.0 at 55, ×1.6 at 300,
// ×2.1 at the ceiling. Ordinary pirates have no renown of their own: their loot follows their ship class only.
export const FAME_LOOT = { from: 50, span: 250, cap: 1.8, curve: 0.85, topBonus: 0.15, jitter: 0.08, loot: 0.6 };
const fameT = fame => Math.max(0, Math.min(FAME_LOOT.cap, ((fame || 0) - FAME_LOOT.from) / FAME_LOOT.span));
export function lordBounty(fame, rank = 10, rnd = Math.random) {
  const [a, b] = LORD_TUNING.goldBonus;
  const base = a + (b - a) * Math.pow(fameT(fame), FAME_LOOT.curve);
  return Math.round(base * (rank === 1 ? 1 + FAME_LOOT.topBonus : 1) * (1 + (rnd() * 2 - 1) * FAME_LOOT.jitter) / 10) * 10;
}
export const lordLootMul = fame => 1 + FAME_LOOT.loot * fameT(fame);

// ---- Wreck salvage (src/game/salvage.js): a ship that goes down within sight leaves a wreck that can be salvaged for
// `life` s of game time, by a ship carrying the Carpenter (he knows where to cut into a hull), stopped (speed
// < stopSpeed m/s) within reachR m (+ half her length) for workS s. Loot: a share of what a boarding would have given
// (boardingSpoils): goldShare of the strongbox (× lordLootMul for a Top 10 captain), goodsShare of her largest lot and
// of her provisions. A boarded prize gives ~4× more gold plus her goods, men and hull: sinking never pays better.
export const SALVAGE = { life: 120, max: 5, sightR: 2600, reachR: 55, stopSpeed: 1.6, workS: 6, needs: 'carpenter',
  goldShare: [0.18, 0.28], goodsShare: 0.25, barrelsEvery: 18 };
