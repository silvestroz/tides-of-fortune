// Badges and titles: pure tables (importable in node). The system that counts and awards them is
// src/game/badges.js (game.badges); the medallion art is src/ui/badgeArt.js; the Ledger section src/ui/registry.js.
// A badge has three tiers (bronze, silver, gold) reached when its counter meets THRESHOLDS[0..2]; a hidden badge has
// one tier only (`tier`) and shows as a sealed mark until earned.
// Fields:
//   id, name          key (never change it: it is stored across careers) and displayed name
//   counter           key of the counter it reads (COUNTERS below)
//   at                thresholds [bronze, silver, gold] (one value for a hidden badge)
//   titles            [silver title, gold title] (a hidden badge: [title]); bronze never gives a title
//   mock              true: a mocking badge (repeated misfortunes); its titles are never worn automatically
//   hidden, tier      hidden badge and its only tier ('bronze' | 'silver' | 'gold')
//   what              what it counts, as the Ledger says it (“prizes taken”)
// The title rule: the silver tier unlocks a title, the gold tier replaces it with a grander one; a badge offers one
// wearable title at a time (its highest), so the list of titles stays short.
// Counters (COUNTERS[key]):
//   scope 'sum'  added up across careers (every career's count, kept in the badge store)
//   scope 'best' the best single career (in one career by nature: a rank, a fortune, a share of the chart…)
//   lower        smaller is better (a place in the Top 10); none = no value yet, start = the place progress counts from
//   unit         how the progress is written (fmt below)
export const BADGE_TIERS = ['bronze', 'silver', 'gold'];

export const COUNTERS = {
  prizes:    { scope: 'sum',  unit: 'prizes' },                       // ships beaten by the player (state.captures)
  flawless:  { scope: 'sum',  unit: 'duels' },                        // duels won without taking a wound
  charted:   { scope: 'best', unit: 'pct' },                          // share of the career's places charted (discoveries)
  lords:     { scope: 'sum',  unit: 'captains' },                     // Top 10 captains defeated by the player
  kings:     { scope: 'sum',  unit: 'times' },                        // the n° 1 of the Top 10 defeated by the player
  place:     { scope: 'best', unit: 'place', lower: true, none: 99, start: 11 }, // best place reached in the Top 10 (11th: below the ten)
  escapes:   { scope: 'sum',  unit: 'escapes' },                      // escapes from prison (infiltration)
  storm:     { scope: 'sum',  unit: 'ships' },                        // enemies beaten in a storm
  mutinies:  { scope: 'sum',  unit: 'mutinies' },                     // mutinies put down (the leader beaten in a duel)
  profit:    { scope: 'sum',  unit: 'gold' },                         // trade profit over cost
  missions:  { scope: 'sum',  unit: 'missions' },                     // governor missions accomplished
  treasures: { scope: 'sum',  unit: 'treasures' },                    // treasures dug up
  rank:      { scope: 'best', unit: 'rank' },                         // highest rank held with any nation (index of RANKS)
  fleet:     { scope: 'best', unit: 'ships' },                        // ships in the squadron at once (flagship apart)
  rescued:   { scope: 'sum',  unit: 'men' },                          // men picked up from the sea (survivors, castaways, rescue missions)
  towns:     { scope: 'sum',  unit: 'towns' },                        // town assaults won
  fortune:   { scope: 'best', unit: 'gold' },                         // savings + purse at their highest in one career
  retired:   { scope: 'best', unit: 'score' },                        // final score of a career
  wrecks:    { scope: 'sum',  unit: 'times' },                        // shipwrecks
  prisons:   { scope: 'sum',  unit: 'times' },                        // captivities in a nation's gaol
  marooned:  { scope: 'sum',  unit: 'times' },                        // marooned by pirates
  struck:    { scope: 'sum',  unit: 'times' },                        // the player's colours struck (X twice)
  duelsLost: { scope: 'sum',  unit: 'duels' },                        // duels lost
  giant:     { scope: 'sum',  unit: 'times' },                        // a ship two classes or more above the player's beaten
  galleon:   { scope: 'sum',  unit: 'times' },                        // a treasure galleon beaten
  wolf:      { scope: 'best', unit: 'ships' },                        // most enemies beaten in one calendar day
  beggar:    { scope: 'sum',  unit: 'times' },                        // careers ended as a beggar
  creatures: { scope: 'sum',  unit: 'creatures' },                    // legendary creatures slain (src/game/creatures.js)
};

// The badges, in the Ledger's order (deeds, then misfortunes, then the hidden ones)
export const BADGES = [
  { id: 'broadside', name: 'Broadside Master', counter: 'prizes', at: [8, 30, 100], what: 'prizes taken', titles: ['the Terror of the Seas', 'the Scourge of the Main'] },
  { id: 'blade', name: 'Blade of the Main', counter: 'flawless', at: [2, 8, 25], what: 'duels won without a wound', titles: ['the Unscathed', 'the Untouchable Blade'] },
  { id: 'chartmaker', name: 'Chartmaker', counter: 'charted', at: [25, 60, 100], what: 'of the lookout’s places charted in one career', titles: ['the Wayfinder', 'the Keeper of Every Chart'] },
  { id: 'lordbane', name: 'Black Flag Hunter', counter: 'lords', at: [1, 4, 12], what: 'Top 10 captains defeated', titles: ['the Pirate Hunter', 'the Bane of the Brethren'] },
  { id: 'kingslayer', name: 'Kingslayer', counter: 'kings', at: [1, 2, 3], what: 'Top 10 leaders defeated', titles: ['the Kingslayer', 'the Crownbreaker'] },
  { id: 'feared', name: 'Most Feared', counter: 'place', at: [10, 5, 1], what: 'best place in the Top 10', titles: ['the Dread Captain', 'the Most Feared'] },
  { id: 'gaolbird', name: 'Gaolbird', counter: 'escapes', at: [1, 3, 8], what: 'escapes from a gaol', titles: ['the Gaolbreaker', 'the Uncatchable'] },
  { id: 'storm', name: 'Storm Rider', counter: 'storm', at: [1, 5, 15], what: 'enemies beaten in a storm', titles: ['the Storm Rider', 'the Lord of the Tempest'] },
  { id: 'blackspot', name: 'The Black Spot', counter: 'mutinies', at: [1, 3, 6], what: 'mutinies put down', titles: ['the Iron Hand', 'the Mutineers’ Dread'] },
  { id: 'merchant', name: 'Merchant Prince', counter: 'profit', at: [3000, 25000, 120000], what: 'gold of trade profit', titles: ['the Shrewd', 'the Merchant Prince'] },
  { id: 'envoy', name: 'The Governor’s Hand', counter: 'missions', at: [5, 20, 60], what: 'missions accomplished', titles: ['the Trusted', 'the Governors’ Right Hand'] },
  { id: 'treasure', name: 'Treasure Seeker', counter: 'treasures', at: [1, 3, 8], what: 'treasures dug up', titles: ['the Treasure Seeker', 'the Finder of Hoards'] },
  { id: 'commission', name: 'King’s Commission', counter: 'rank', at: [3, 6, 9], what: 'highest rank held', titles: ['the King’s Own', 'the Noble Corsair'] },
  { id: 'commodore', name: 'Commodore', counter: 'fleet', at: [2, 4, 7], what: 'ships in your squadron at once', titles: ['the Commodore', 'the Master of Fleets'] },
  { id: 'rescuer', name: 'Fisher of Men', counter: 'rescued', at: [15, 80, 250], what: 'men picked up from the sea', titles: ['the Lifeline', 'the Saviour of Sailors'] },
  { id: 'sacker', name: 'Sacker of Towns', counter: 'towns', at: [1, 5, 15], what: 'town assaults won', titles: ['the Sacker of Towns', 'the Breaker of Walls'] },
  { id: 'coffers', name: 'Full Coffers', counter: 'fortune', at: [10000, 40000, 100000], what: 'gold in savings and purse in one career', titles: ['the Gilded', 'the Golden'] },
  { id: 'goodend', name: 'A Good End', counter: 'retired', at: [120, 330, 650], what: 'final score of a career', titles: ['the Respectable', 'the Venerable'] },
  // misfortunes, from the second one: mocking titles
  { id: 'driftwood', name: 'Driftwood', counter: 'wrecks', at: [2, 5, 12], what: 'shipwrecks', mock: true, titles: ['the Ever-Sinking', 'Davy Jones’s Lodger'] },
  { id: 'oldlag', name: 'Old Lag', counter: 'prisons', at: [2, 4, 10], what: 'spells in a gaol', mock: true, titles: ['the Gaoler’s Friend', 'the Pride of the Gaols'] },
  { id: 'sandbank', name: 'Sandbank Regular', counter: 'marooned', at: [2, 4, 10], what: 'times marooned', mock: true, titles: ['the Regular Castaway', 'the King of the Sandbank'] },
  { id: 'whiteflag', name: 'White Flag', counter: 'struck', at: [2, 6, 15], what: 'times your colours struck', mock: true, titles: ['the Quick to Yield', 'the White Flag'] },
  { id: 'pincushion', name: 'Pincushion', counter: 'duelsLost', at: [2, 5, 12], what: 'duels lost', mock: true, titles: ['the Pincushion', 'the Sieve'] },
  // hidden: one tier, revealed when earned
  { id: 'giant', name: 'Giant-Killer', counter: 'giant', at: [1], hidden: true, tier: 'gold', what: 'a ship two classes above yours beaten', titles: ['the Giant-Killer'] },
  { id: 'silverfleet', name: 'Silver Fleet’s Bane', counter: 'galleon', at: [1], hidden: true, tier: 'silver', what: 'a treasure galleon beaten', titles: ['the Bane of the Silver Fleet'] },
  { id: 'seawolf', name: 'Sea Wolf', counter: 'wolf', at: [4], hidden: true, tier: 'silver', what: 'enemies beaten in one day', titles: ['the Sea Wolf'] },
  { id: 'leviathan', name: 'Leviathan Slayer', counter: 'creatures', at: [1], hidden: true, tier: 'gold', what: 'a legendary creature of the deep slain', titles: ['the Leviathan Slayer'] },
  { id: 'penniless', name: 'Penniless', counter: 'beggar', at: [1], hidden: true, tier: 'bronze', mock: true, what: 'a career ended as a beggar', titles: ['the Penniless'] },
];
export const BADGE_BY_ID = Object.fromEntries(BADGES.map(b => [b.id, b]));
// shared rules of the system
export const BADGE_RULES = {
  careersKept: 24,    // careers kept one by one in the store; older ones are merged into `rest` (sums and bests)
  giantGap: 2,        // Giant-Killer: classes between the beaten ship and the player's ship
  beggarBelow: 30,    // Penniless: a final score under the first retirement trade
};

// Tavern talk about the player by his nickname (src/game/living.js, rumours()): at most one line per visit, drawn
// for `chance` of the four-day windows of each port, when a title is worn. c = { Nick (capitalised), nick, name
// (“Captain Elias Thorne”), prizes, place (Top 10 place, 1–11), far (another port's name) }.
const ordinal = n => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
const placeLine = c => (c.place <= 10 ? ` They put that captain ${ordinal(c.place)} among the most feared of the Brethren.` : '');
export const NICK_TALK = {
  chance: 0.35,
  who: ['an old salt by the fire', 'a sailmaker with tar on his hands', 'the barman', 'a pilot in from the cays', 'a rope-maker’s widow'],
  proud: [
    c => `On these quays they have a name for ${c.name}: ${c.nick}. ${c.prizes > 1 ? `${c.prizes} prizes so far, and the tally keeps growing.` : 'The tally of prizes is only beginning.'}${placeLine(c)}`,
    c => `${c.Nick}? I heard the name in every tavern from here to ${c.far}. ${c.name}, they say, though no two men agree on the face.`,
    c => `A gunner swore to me he once sailed with ${c.nick} — ${c.name}, if you please. He has been drinking on the story for a week.${placeLine(c)}`,
    c => `The underwriters of ${c.far} raise their premiums at the mere mention of ${c.nick}. That is ${c.name}, for those who keep accounts.`,
  ],
  mock: [
    c => `${c.Nick}: that is what they call ${c.name} down at the harbour. The sharks have learnt the name too.`,
    c => `Ever heard of ${c.nick}? ${c.name}. A fine captain, they say, if you like your voyages short.`,
    c => `The shipwrights of ${c.far} drink to ${c.nick} — ${c.name}. Never was a captain so good for their trade.`,
  ],
};
