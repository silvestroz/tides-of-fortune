// Captain's profile (game.profile, src/game/profile.js): the axes of a playing style, what each deed weighs, the
// archetypes named after the dominant axis (or the two leading ones), and the tavern talk that repeats it.
// Purely descriptive: nothing here changes the game.
export const PROFILE_AXES = [
  { id: 'gunnery',  name: 'Gunnery',     what: 'ships sunk or struck by your broadsides' },
  { id: 'boarding', name: 'Boarding',    what: 'ships carried by boarding, towns taken' },
  { id: 'missions', name: 'Missions',    what: 'governors’ missions accomplished' },
  { id: 'trade',    name: 'Trade',       what: 'cargoes sold at a profit' },
  { id: 'explore',  name: 'Exploration', what: 'places charted, treasures dug up' },
  { id: 'salvage',  name: 'Salvage',     what: 'wrecks searched and stripped' },
  { id: 'hunt',     name: 'The hunt',    what: 'Top 10 captains and sea beasts brought down' },
];
export const PROFILE_AXIS_IDS = PROFILE_AXES.map(a => a.id);
// weight of one deed on its axis
export const PROFILE_WEIGHTS = {
  sunk: 1, struck: 1, boarded: 1.5, town: 3, mission: 2, sale: 0.5, profitPer: 1500, saleMax: 3, discovery: 1, treasure: 3,
  salvage: 1, lord: 4, creature: 2,
};
export const PROFILE_RULES = {
  minPoints: 6,      // below: no archetype yet (“Untried captain”)
  blend: 0.7,        // the second axis at 70% of the first or more: the blend of the two, when it has a name
  balanced: 0.24,    // leading share below this: a captain of every trade
  rumourChance: 0.4,
};
// archetypes: one per axis, a few blends of the two leading axes (key: the two ids in PROFILE_AXIS_IDS order)
export const ARCHETYPES = {
  gunnery:  { name: 'Sea Wolf',            line: 'fights at long range and lets the guns do the talking' },
  boarding: { name: 'Corsair',             line: 'closes in, grapples and carries ships cutlass in hand' },
  missions: { name: 'Privateer',           line: 'sails under commission and serves the governors well' },
  trade:    { name: 'Merchant Adventurer', line: 'buys cheap, sells dear and fights only when it pays' },
  explore:  { name: 'Explorer',            line: 'goes where the charts are blank' },
  salvage:  { name: 'Wrecker',             line: 'lives off what the sea has already taken' },
  hunt:     { name: 'Pirate Hunter',       line: 'hunts the most feared of the Brethren and the beasts of the deep' },
  'gunnery+boarding': { name: 'Buccaneer',         line: 'pounds a ship to splinters, then boards what is left' },
  'gunnery+missions': { name: 'King’s Captain',    line: 'wages the Crown’s wars with a full broadside' },
  'boarding+missions': { name: 'Letter-of-Marque Man', line: 'takes prizes by the cutlass, with a commission in his pocket' },
  'boarding+trade': { name: 'Freebooter',          line: 'takes a cargo by force and sells it in the next port' },
  'gunnery+trade':  { name: 'Armed Trader',        line: 'carries guns for the cargo’s sake and uses them' },
  'missions+trade': { name: 'Company Captain',     line: 'carries the governors’ errands and a full hold with them' },
  'trade+explore':  { name: 'Merchant Venturer',   line: 'looks for new markets beyond the known charts' },
  'explore+salvage': { name: 'Treasure Seeker',    line: 'chases every old wreck and every cross on a map' },
  'gunnery+hunt':   { name: 'Scourge of the Brethren', line: 'sends the great pirate captains to the bottom' },
  'boarding+hunt':  { name: 'Scourge of the Brethren', line: 'boards the great pirate captains on their own decks' },
  balanced: { name: 'Gentleman of Fortune', line: 'turns his hand to every trade of the sea' },
  untried:  { name: 'Untried Captain',     line: 'has yet to make a name' },
};
// tavern talk ({ name, Arch, arch, line, top }) — British English
export const PROFILE_TALK = {
  who: ['an old hand at the bar', 'a ship’s carpenter', 'the barman', 'a one-eyed bosun', 'a sailmaker'],
  lines: [
    c => `They say ${c.name} ${c.line}. ${c.AArch}, if ever there was one.`,
    c => `${c.name}? ${c.AArch}, through and through: ${c.top} is all that captain thinks of.`,
    c => `Every harbour has its tale of ${c.name}. The ${c.arch}, they call that one.`,
    c => `Ask anyone on the quay: ${c.name} ${c.line}.`,
  ],
};
