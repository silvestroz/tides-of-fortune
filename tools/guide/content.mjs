// The guide's pages: what they say. Pure data, rendered to HTML, sitemap.xml and llms.txt by tools/guide/render.mjs.
// Written to be read by players, search engines and AI assistants: every page opens with its answer, every section can
// be read on its own, every figure comes from the game's own tables (src/data/) wherever such a table exists.
// Facts typed by hand, to check when the game changes: difficulties (src/ui/menu.js DIFFS), refits (src/game/ports/
// ports.js UPGRADES), ranks and length of a day (src/game/career.js), controls (src/ui/menu.js _controls), browsers
// (index.html, loading watchdog).
// A page:  { slug, nav, title, h1, desc, lead, shot, alt, og, blocks }
//   slug   '' = /guide/, else /guide/<slug>.html        title  <title> and og:title        desc  search and link preview
//   lead   the answer in two or three sentences          shot   picture at the top (PICTURES key)   og  big words of the
//          link-preview picture (tools/guide/make-images.mjs)
// A block: 'paragraph' | { h2 } | { h3 } | { ul: [] } | { ol: [] } | { table: { caption, head, rows } } | { fig: key }
//          | { faq: [[question, answer]] } | { pics: true } (the press page's list of pictures) | { copy: text }
// Inline marks in texts: **bold**, [label](address). No HTML.
import { SHIP_TYPES, SHIP_IDS, CLASS_NAMES, classOf } from '../../src/data/shipTypes.js';
import { GOODS, generateWorld } from '../../src/data/world.js';
import { ZONE_TIERS, PERILOUS } from '../../src/data/seaZones.js';
import { SKILLS, EPOCHS } from '../../src/data/creation.js';
import { SPECIALISTS, ITEMS, TREASURE, AGEING, RETIRE_TRADES } from '../../src/data/fortune.js';
import { BADGES } from '../../src/data/badges.js';
import { REGIONS } from '../../src/data/discoveries.js';
import { CREATURES } from '../../src/data/creatures.js';
import { LAND } from '../../src/data/landbattle.js';
import { MISSIONS } from '../../src/data/missions.js';
import { FEED } from '../../src/data/feed.js';

export const SITE = 'https://tides-of-fortune.fr';
export const REPO = 'https://github.com/silvestroz/tides-of-fortune';
export const UPDATED = '2026-12-31';   // date shown on the pages, sitemap.xml: change it with the texts

const W = generateWorld(1717), n = SHIP_IDS.length, big = v => v.toLocaleString('en-GB');
const NATION = { english: 'English', spanish: 'Spanish', french: 'French', dutch: 'Dutch', pirate: 'Pirate haven' };
const FAMILY = { cotre: 'Cutters', goelette: 'Schooners', brick: 'Brigs', corvette: 'Corvettes', caboteur: 'Coasters', marchand: 'Merchantmen',
  fregate: 'Frigates', vaisseau: 'Ships of the line', galion: 'Galleons' };
const island = id => W.islands.find(i => i.id === id)?.name || '';
const goodsOf = list => list.map(g => GOODS[g].name.toLowerCase()).join(', ');
export const COUNTS = { ships: n, islands: W.islands.length, ports: W.ports.length, villages: W.villages.length, goods: Object.keys(GOODS).length,
  badges: BADGES.length, specialists: Object.keys(SPECIALISTS).length, items: Object.keys(ITEMS).length, places: REGIONS.reduce((s, r) => s + r.places, 0) };
const C = COUNTS;

// screenshots, taken in the game (docs/share/guide/<key>.jpg)
export const PICTURES = {
  sailing: { alt: 'A brig heeling under full sail on a blue Caribbean sea', cap: 'A brig on a beam reach, the fastest point of sail' },
  hud: { alt: 'A brig at sea with the compass, sea chart and ship’s card around her', cap: 'At sea: the compass and broadsides below, the chart at the top right' },
  combat: { alt: 'Two warships exchanging broadsides in clouds of gun smoke', cap: 'An English frigate and a Spanish galleon trading broadsides' },
  duel: { alt: 'Two captains crossing swords on the deck of a galleon', cap: 'A boarding ends in a sword duel between the two captains' },
  harbour: { alt: 'A fortified Caribbean harbour town below green mountains', cap: 'Fort Royal, a French port in the Windward Isles' },
  kraken: { alt: 'A crimson kraken raising its arms above a blue sea', cap: 'The kraken, one of the legendary creatures of the open sea' },
  map: { alt: 'The sea chart of the archipelago with ports, nations and sea zones', cap: 'The world map, opened with the M key' },
  market: { alt: 'The market of Havana with its table of goods and prices', cap: 'The market: prices follow supply and demand, town by town' },
  governor: { alt: 'The governor’s hall with missions and ranks', cap: 'The governor hands out missions and ranks' },
  shipyard: { alt: 'A red brig at the shipyard quay beside the list of repairs, refits and colours', cap: 'The shipyard repairs, improves and repaints your ship' },
  village: { alt: 'Thatched huts and a wooden jetty on a palm-lined beach', cap: 'Turtle Cove, a fishing village on Grand Cayman' },
  assault: { alt: 'Companies of sailors storming a colonial town, seen from above', cap: 'A town assault, played as a short tactical battle' },
};

const FREE = 'free, in the browser, with nothing to install and no account';

export const PAGES = [
  {
    slug: '', nav: 'The game', shot: 'sailing', og: 'What is Tides of Fortune?',
    title: 'What is Tides of Fortune? A free pirate game in your browser',
    h1: 'What is Tides of Fortune?',
    desc: `Tides of Fortune is a free open-world pirate game that runs in your browser: sail, trade, fight and duel across a 17th-century Caribbean of ${C.islands} islands.`,
    lead: `Tides of Fortune is a single-player, open-world pirate game set in the 17th-century Caribbean. You command a ship, follow the wind from port to port, trade, serve governors, fight broadside to broadside and board enemy ships sword in hand. It is played ${FREE}, on a computer with a keyboard and mouse.`,
    blocks: [
      { h2: 'The game at a glance' },
      { table: { head: ['', 'Tides of Fortune'], rows: [
        ['Genre', 'Open-world pirate game: sailing, naval combat, trade and career'],
        ['Platform', 'Web browser on a computer (recent Chrome, Edge or Firefox, or Safari 16.4 and later)'],
        ['Price', 'Free: no purchase, no advertising, no account'],
        ['Players', 'One'],
        ['Controls', 'Keyboard and mouse, on any keyboard layout'],
        ['Language', 'English'],
        ['Setting', `The Caribbean, starting in ${Object.values(EPOCHS).map(e => e.year).join(', ').replace(/, (\d+)$/, ' or $1')}`],
        ['Length', 'About 12 to 18 hours for a full career'],
        ['World', `${C.islands} islands, ${C.ports} ports, ${C.villages} fishing villages, ${C.ships} types of ship`],
        ['Published by', 'Adrien Pétillot, as an independent project'],
      ] } },
      { h2: 'What do you do in the game?' },
      'You start with a small ship, a crew and the flag of England, Spain, France or the Netherlands. From there the sea is open. You choose what kind of captain to be, and you can change your mind at any time.',
      { ul: [
        '**Sail.** The wind makes the speed. You trim your sails, choose your heading and read the shallows. [Sailing and naval combat](/guide/naval-combat.html)',
        '**Fight.** Broadsides, chain shot in the rigging, grapeshot on deck, then boarding and a duel with the enemy captain.',
        `**Trade.** ${C.goods} goods change price from town to town, following supply and demand.`,
        '**Serve.** Governors hand out missions, ranks and land. [Career and missions](/guide/career.html)',
        '**Explore.** Wrecks, coves, treasure maps and a few creatures sailors would rather not talk about. [The world](/guide/world.html)',
        '**Take a town**, by storm with your crew, or slip into it by night past the guards.',
      ] },
      { fig: 'combat' },
      { h2: 'What makes it different?' },
      'Cannonballs are real projectiles. The roll of the ship, the range and the swell decide where each one lands, so a broadside fired at the wrong moment ends up in the sea. When a fight breaks out, any ship nearby can join in, whatever its flag.',
      'The world also moves without you. Nations go to war and make peace, towns grow or fall ill, convoys sail on announced routes, and ten pirate captains fight for the first places of a ranking that you can climb.',
      'Almost everything you see and hear is made by code while the game runs: ships, islands, sea, music and sound. That is why a complete 3D world opens in a browser tab.',
      { h2: 'Who is it for?' },
      'For players who miss the open-world pirate games of the 2000s, and for anyone who wants a real sailing and naval combat game without installing one. Ships are quick to answer the helm: the game keeps the feel of the wind but puts pace before realism. An [assisted mode](/guide/how-to-play.html) fires the guns for you and settles boardings without a duel.',
    ],
  },
  {
    slug: 'how-to-play', nav: 'How to play', shot: 'hud', og: 'How to play',
    title: 'How to play Tides of Fortune: first steps and controls',
    h1: 'How to play Tides of Fortune',
    desc: 'First steps in Tides of Fortune: how to start a career, what to do in your first hour, the full list of controls, the difficulty levels and how saving works.',
    lead: 'Open tides-of-fortune.fr on a computer, choose “New game”, name your captain and pick a nation. A short prologue with your first mate teaches sailing, firing and boarding. After that, enter a port with F, take a mission from the governor and follow the wind.',
    blocks: [
      { h2: 'Your first hour' },
      { ol: [
        '**Create your captain.** Choose a name, a nation, a period, a difficulty and one special talent.',
        '**Play the prologue.** Your first mate shows you how to set sail, look around, fire a broadside and board a ship. You can skip it.',
        '**Enter a port (F).** Buy provisions first: the crew eats every day.',
        `**See the governor.** Accept a mission that suits your ship. You can carry ${MISSIONS.maxActive} at a time, and each has a deadline.`,
        '**Stay in guarded waters at first.** Around your home port, pirates stronger than you keep away.',
        '**Trade on the way.** Buy what a town has in plenty and sell it where it is scarce.',
        '**Take a prize.** Weaken a ship with your guns, come alongside and press B to board her.',
      ] },
      { h2: 'Controls at sea' },
      'Keys are given for a QWERTY keyboard. The game reads their position and shows the letters of your own keyboard: on AZERTY, W A S D become Z Q S D.',
      { table: { head: ['Action', 'Keys'], rows: [
        ['Make or shorten sail', 'W / S'], ['Turn the ship', 'A / D'], ['Port or starboard broadside', 'Q / E'],
        ['Fire on the side facing the enemy', 'Space'], ['Round shot, chain shot, grapeshot', '1 / 2 / 3'],
        ['Board a weakened enemy', 'B'], ['Emergency repairs, ship stopped', 'R'],
        ['Enter a port, land at a village, dig for treasure', 'F'], ['Attack a town', 'V'],
        ['Speed up time', 'T'], ['Change the view', 'C'], ['Map, ledger, journal', 'M / L / J'],
        ['Hold: throw goods overboard', 'I'], ['Take a picture', 'P'], ['Strike your colours (surrender)', 'X twice'], ['Pause and options', 'Esc'],
      ] } },
      { h2: 'Controls in a sword duel' },
      { table: { head: ['Action', 'Keys'], rows: [
        ['Fall back or advance', 'A / D'], ['Aim high or low (neither: middle)', 'W / S'], ['Cut', 'J'], ['Parry (hold)', 'K'],
        ['Dodge', 'Space'], ['Taunt', 'L'], ['Surrender (hold)', 'Y'],
      ] } },
      { h2: 'Difficulty and assisted mode' },
      'There are four difficulty levels: Cabin boy (forgiving enemies), Mate (a fair fight, recommended), Captain and Admiral. Difficulty changes how well enemy gunners and swordsmen perform.',
      'Separately, you can play in Classic or Assisted mode. In Assisted mode, your gunners fire on their own at an enemy that attacks you or that you have already hit, and boardings are won without a duel. It suits players who prefer sailing, trade and exploration.',
      { h2: 'The five talents' },
      { table: { head: ['Talent', 'Effect'], rows: Object.values(SKILLS).map(s => [s.name, s.effect]) } },
      { h2: 'Saving' },
      'The game saves by itself when you leave a port, after a battle, and every two minutes at sea outside combat. You can also save by hand at sea from the pause menu (Esc). The save lives in your browser, one career at a time: clearing the site’s data deletes it.',
    ],
  },
  {
    slug: 'naval-combat', nav: 'Sailing and combat', shot: 'combat', og: 'Sailing and naval combat',
    title: 'Sailing and naval combat in Tides of Fortune',
    h1: 'Sailing and naval combat',
    desc: 'How sailing and combat work in Tides of Fortune: points of sail, broadsides, the three kinds of shot, boarding, sword duels and what happens when you lose.',
    lead: 'A fight in Tides of Fortune is won with the wind first, then with the guns. You bring your broadside to bear, choose the shot that suits your aim, weaken the enemy and either sink her or board her. A boarding ends in a sword duel between the two captains.',
    blocks: [
      { h2: 'How does the wind work?' },
      'A ship is fastest with the wind on her side or slightly behind (beam reach, broad reach) and slow when she sails close to it. The compass shows your point of sail. Small ships with fore-and-aft sails climb towards the wind better than square-rigged ones, which is how a sloop escapes a frigate.',
      'The wind holds for a few minutes, then shifts, and its strength varies from one region to another. Squalls push you along. The edge of a storm drives a ship faster still, but the wall around its eye tears hull and sails apart.',
      { fig: 'sailing' },
      { h2: 'How do you aim a broadside?' },
      'The guns are on the sides of the ship, so you aim by turning her. Gunners raise the guns for the nearest enemy and allow for her course. The rest is up to you: distance, the roll of the deck, the waves in between and the moment you fire. A side fires once all its guns are loaded.',
      { h2: 'Which shot should you use?' },
      { table: { head: ['Shot', 'Key', 'What it does', 'Use it to'], rows: [
        ['Round shot', '1', 'Smashes the hull', 'Sink a ship, or make her surrender'],
        ['Chain shot', '2', 'Tears the sails, shorter range', 'Slow down a ship that runs'],
        ['Grapeshot', '3', 'Cuts down the crew, shorter range', 'Prepare a boarding'],
      ] } },
      { h2: 'How do you board a ship?' },
      'When an enemy is weak enough, the game shows “Board her!”. Come alongside and press B. Boarding is never automatic. You then fight her captain on deck, while the two crews fight around you: the larger your crew, the better your chances.',
      { fig: 'duel' },
      { h2: 'How do sword duels work?' },
      'You cut and parry on three lines: high, middle and low. A parry raised just before the blow lands opens your opponent’s guard. Every cut, dodge and blocked blow costs stamina. You win by wounding the other captain, or by driving him back until he has nowhere left to go.',
      'If you win, you take the gold and goods on board, part of her crew may join you, and you choose what to do with the ship: add her to your squadron, sink her or let her go. A squadron can hold seven ships besides your own.',
      { h2: 'What happens if you lose?' },
      'Defeat never ends a career. A nation throws you in prison, where you can serve your time or try to escape by night. Pirates leave you on a deserted shore with a small boat and a handful of men. After a shipwreck, you start again with a modest ship. You lose gold, goods and time.',
    ],
  },
  {
    slug: 'ships', nav: 'Ships', shot: 'harbour', og: `The ${n} ships`,
    title: `All ${n} ships in Tides of Fortune: guns, speed, hold and price`,
    h1: `The ${n} ships of Tides of Fortune`,
    desc: `The complete list of the ${n} ships in Tides of Fortune, from the lugger to the three-decker, with guns, crew, hold, draught, class and shipyard price.`,
    lead: `Tides of Fortune has ${n} types of ship in ${Object.keys(FAMILY).length} families, from the ${SHIP_TYPES.lugger.guns}-gun lugger to the ${SHIP_TYPES.threedecker.guns}-gun three-decker. Each belongs to a class from I to V that sums up her strength. You can buy them at a shipyard or capture them at sea.`,
    blocks: [
      { h2: 'Full list of ships' },
      { table: { caption: 'Figures without refits. Speed is the ship’s rating, for comparison. Draught is in metres, hold in units of cargo, price in gold.',
        head: ['Ship', 'Family', 'Class', 'Guns', 'Hull', 'Crew', 'Hold', 'Speed', 'Draught', 'Price'],
        rows: SHIP_IDS.map(id => { const t = SHIP_TYPES[id]; return [t.name, FAMILY[t.fam], CLASS_NAMES[classOf(id) - 1], t.guns, t.hull, t.crew, t.cargo, t.speed.toFixed(1), t.draft.toFixed(1), big(t.price)]; }) } },
      { h2: 'Which ship should you choose?' },
      { ul: [
        `**To begin with**, a sloop or a schooner: fast, handy, and shallow enough to cross reefs that stop larger ships. The sloop costs ${big(SHIP_TYPES.sloop.price)} gold.`,
        `**To trade**, a merchantman (${SHIP_TYPES.merchantman.cargo} units of hold) or a company ship (${SHIP_TYPES.companyship.cargo}). They are slow and lightly armed, so choose your route with care.`,
        '**To hunt and take prizes**, a brig or a corvette: enough guns and men to win, enough speed to catch.',
        '**For the perilous seas**, a frigate or better. Ships of the line cruise there, along with the most feared pirates.',
        `**For the largest prize**, the great galleon carries ${SHIP_TYPES.greatgalleon.cargo} units of cargo, the deepest hold in the game.`,
      ] },
      { h2: 'What do the classes mean?' },
      'A class is worked out from the number of guns and the strength of the hull. Class I covers small craft, class II light raiders, class III corvettes and armed traders, class IV frigates and galleons, class V the largest warships. A ship’s card at sea tells you whether she is prey, a fair match, tough, or out of your class.',
      { h2: 'How can you improve a ship?' },
      { fig: 'shipyard' },
      { table: { caption: 'Refits at the shipyard. The effect adds up at each level.', head: ['Refit', 'Effect', 'Levels'], rows: [
        ['Heavier guns', 'More range, harder blows', 3], ['Doubled planking', 'Stronger hull, +10%', 3], ['Deepened hold', '+15% cargo', 3],
        ['Copper sheathing', '+15% turning', 2], ['Fine canvas', '+6% speed', 2], ['Extra hammocks', '+10% berths', 2],
      ] } },
      'Not every yard builds every ship. Small ports build small hulls, ships of the line come from the large yards of a nation, and the medium and great galleons are built in Spanish ports only. A shipyard can also repaint your ship.',
    ],
  },
  {
    slug: 'world', nav: 'The world', shot: 'map', og: `${C.islands} islands to explore`,
    title: 'The world of Tides of Fortune: map, ports, zones and weather',
    h1: 'The world of Tides of Fortune',
    desc: `The Caribbean of Tides of Fortune: ${C.islands} islands, ${C.ports} ports under five flags, ${C.villages} fishing villages, three levels of danger, living weather and sea creatures.`,
    lead: `The game takes place in one open Caribbean archipelago of ${C.islands} islands, 16 kilometres across, with no loading between islands. It has ${C.ports} ports under the Spanish, English, French, Dutch and pirate flags, ${C.villages} neutral fishing villages, and seas that grow more dangerous away from the main ports.`,
    blocks: [
      { h2: 'All the ports' },
      { table: { head: ['Port', 'Flag', 'Island', 'Size'], rows: W.ports.map(p => [p.name, NATION[p.faction], island(p.islandId), p.size]) } },
      'Flags can change during a career, because towns can be conquered. Each port has a market, a tavern, a shipyard, a counting house and a governor, or a council of captains in the pirate havens.',
      { h2: 'The fishing villages' },
      { table: { head: ['Village', 'Island', 'Sells cheaply'], rows: W.villages.map(v => [v.name, island(v.islandId), goodsOf(v.sells)]) } },
      'Villages belong to no nation and ask no questions. You can land there to patch up your ship, take on a few fishermen, buy local goods and hear the news, even when every governor wants you hanged.',
      { fig: 'village' },
      { h2: 'How dangerous is the sea?' },
      { table: { head: ['Zone', 'Where', 'Advised ship', 'Mission rewards'], rows: [
        [ZONE_TIERS[1].name, 'Around Port Royal, Havana, Fort Royal and Willemstad', 'Any', `×${ZONE_TIERS[1].reward}`],
        [ZONE_TIERS[2].name, 'The open sea between the islands', 'Corvette or light frigate', `×${ZONE_TIERS[2].reward}`],
        [ZONE_TIERS[3].name, PERILOUS.map(z => z.name).join(', '), 'Frigate and beyond', `×${ZONE_TIERS[3].reward}`],
      ] } },
      { h2: 'What can you find at sea?' },
      { ul: [
        `**Places to chart.** Every career hides ${C.places} wrecks, coves, beacons and rocks across ${REGIONS.length} regions.`,
        '**Things adrift.** Barrels, castaways, bottles, smugglers’ boats and drifting hulks, called out by the lookout.',
        `**Treasure.** ${TREASURE.pieces} pieces make a map, the map leads to a beach, and a chest holds between ${big(TREASURE.gold[0])} and ${big(TREASURE.gold[1])} gold.`,
        `**Legendary creatures.** ${Object.values(CREATURES).map(c => c.name.replace(/^The /, 'the ')).join(', ').replace(/, ([^,]+)$/, ' and $1').replace(/^t/, 'T')} haunt the trade routes and the perilous seas. They never enter guarded waters, and you can always outrun them.`,
      ] },
      { fig: 'kraken' },
      { h2: 'Weather, day and night' },
      'A day lasts six real minutes, with a sunrise, a sunset and a starry night. The key T speeds time up. Squalls and storms form, drift and fade. The lookout calls a storm before it reaches you, and you decide whether to go round it or use its winds.',
      { h2: 'A world that changes' },
      'Wars, truces and alliances are decided day by day between the four nations. They close some ports to you and open others. Merchants, patrols, pirates and pirate hunters go about their own business, and convoys follow the routes announced in the taverns.',
    ],
  },
  {
    slug: 'career', nav: 'Career', shot: 'market', og: 'A captain’s career',
    title: 'Career in Tides of Fortune: missions, trade, ranks and retirement',
    h1: 'A captain’s career',
    desc: 'How a career unfolds in Tides of Fortune: governors’ missions, trade, ranks from ensign to duke, officers, treasure, the Top 10 pirates, badges and retirement.',
    lead: `A career begins at the age of 24 and ends at ${AGEING.retireAge} at the latest, after about 12 to 18 hours of play. In between, you earn gold, ranks, land and a reputation. When you retire, a final score decides how you end your days, from beggar to governor.`,
    blocks: [
      { h2: 'What missions are there?' },
      { ul: [
        '**Dispatches and transport:** carry letters or a cargo to another port before the deadline.',
        '**Escort:** bring a merchant ship safely to port.',
        '**Hunt:** bring down a rover, a named pirate or a smuggler.',
        '**Reconnaissance:** come close to an enemy port, count its guns and report.',
        '**Rescue:** find the survivors of a shipwreck.',
        '**Envoy:** carry an offer of peace or alliance to the governor of another nation.',
      ] },
      { h2: 'How do you make money by trading?' },
      `There are ${C.goods} goods, from salt and timber to spices and silver. Buy where a town produces, sell where it is short, and watch the price move as you trade. Prices in pirate havens swing from week to week. A hold filled beyond its capacity slows the ship down.`,
      { fig: 'governor' },
      { h2: 'Ranks and what they bring' },
      'Missions and victories against a nation’s enemies earn you merit with its governors. The ranks are Ensign, Lieutenant, Captain, Major, Colonel, Admiral, Baron, Count and Duke. They come with land and with privileges in that nation’s ports: cheaper then free repairs, better prices, easier recruiting. You can hold a rank with several nations.',
      { h2: 'Crew and morale' },
      'Your crew wants food, gold and an end to the voyage. Long months at sea and unpaid shares wear down morale, sailors desert, and a mutiny can break out. You can then face the ringleader in a duel or give in. Sharing out the plunder in port puts morale back to full, moves your own share to your savings and lets part of the crew go ashore.',
      { h2: 'Officers and special items' },
      { table: { caption: 'The eight officers are found aboard captured ships. One of each at most.', head: ['Officer', 'Effect'], rows: Object.values(SPECIALISTS).map(s => [s.name, s.effect]) } },
      `There are also ${C.items} kinds of special item in two qualities, such as a spyglass, a barometer or false papers, bought from travellers or found in strongboxes and chests.`,
      { h2: 'The Top 10 pirates' },
      'Ten pirate captains are ranked by renown. They fight each other, sink, and are replaced by newcomers. Defeating them earns you a bounty and a place in the ranking, up to first.',
      { h2: 'Attacking and sneaking into towns' },
      `With enough men you can storm a town. The assault is a short tactical battle in which you lead your companies with the mouse: hold the main square for ${LAND.holdTime} seconds to win. In a hostile port, you can also sneak in by night, using shadows, hiding places and stones thrown to lure the guards.`,
      { fig: 'assault' },
      { h2: 'Badges and retirement' },
      `${C.badges} badges reward your deeds and your misfortunes across all your careers, and some of them give your captain a nickname. At the end, wealth, ranks, land, prizes, missions and treasure make up the final score. The possible endings are, from lowest to highest: ${RETIRE_TRADES.map(t => t[1].replace(/^([A-Z])/, m => m.toLowerCase())).join(', ').replace('king’s', 'King’s')}.`,
    ],
  },
  {
    slug: 'faq', nav: 'FAQ', shot: 'duel', og: 'Questions and answers',
    title: 'Tides of Fortune FAQ: price, browsers, mobile, saving, multiplayer',
    h1: 'Questions and answers',
    desc: 'Is Tides of Fortune free? Does it run on a phone, on a Mac, with friends, offline? Short answers to the most common questions about the browser pirate game.',
    lead: 'Tides of Fortune is free, runs in a browser on a computer, needs no account and is played alone. Here are the short answers to the most common questions.',
    blocks: [
      { faq: [
        ['Is Tides of Fortune free?', 'Yes. The whole game is free. It has no purchases, no advertising and no account.'],
        ['Where can I play Tides of Fortune?', 'At https://tides-of-fortune.fr, directly in the browser. There is nothing to download or install.'],
        ['Which browsers and computers does it run on?', 'It runs on Windows, Mac and Linux computers with a recent version of Chrome, Edge or Firefox, or Safari 16.4 and later. The browser needs WebGL 2, which these versions have.'],
        ['Can I play on a phone or tablet?', 'Not for now. The game is made for a keyboard and mouse and has no touch controls.'],
        ['Can I play with a gamepad?', 'No. The game is played with a keyboard and mouse.'],
        ['Can I play offline?', `The site needs a connection. An offline version, in a single file, can be built from the source code: ${REPO}`],
        ['Is there a multiplayer mode?', 'No. Tides of Fortune is a single-player game. The other captains are controlled by the game.'],
        ['Which languages is it available in?', 'The game is in English. It adapts to your keyboard layout, including QWERTY and AZERTY.'],
        ['How long does a game last?', 'A full career lasts about 12 to 18 hours. You can stop at any time and pick it up later in the same browser.'],
        ['How are games saved?', 'The game saves automatically in your browser, and there is one saved career at a time. The save does not follow you to another computer, and clearing the site’s data deletes it.'],
        ['The game is slow. What can I do?', 'Open Options, then Graphics, and choose Performance. The game also adjusts the image size by itself to keep the picture smooth. A computer with a dedicated graphics card can use the Ultra setting.'],
        ['Do I have to fight?', 'You can live from trade, missions and exploration, but pirates may still attack you. In Assisted mode, your gunners fire on their own and boardings are settled without a duel.'],
        ['Can I choose to be a pirate?', 'Yes. You start under the flag of a nation, but you can attack whom you like, trade in the pirate havens and hoist the black flag in port. The nations you attack will send hunters after you.'],
        ['Is the game historically accurate?', 'The setting is inspired by the Caribbean between 1640 and 1680: real islands and towns, nations at war, period ships. Distances, characters and events are invented, and the sea creatures even more so.'],
        ['Who made Tides of Fortune?', 'Adrien Pétillot, as an independent project. The code was written with Claude, Anthropic’s AI model, under his direction. The game is not affiliated with any other game or publisher.'],
        ['Is the source code available?', `Yes, on GitHub: ${REPO}. The licence, PolyForm Noncommercial 1.0.0, allows any noncommercial use.`],
        ['What data does the site collect?', 'It uses no cookies. The game counts visits and a few anonymous milestones, which you can turn off in Options. Details are in the legal notice: https://tides-of-fortune.fr/legal.html'],
        ['How can I share a picture or report a problem?', `Press P in the game to take a picture. Write to ${FEED.address} to send it for the captain’s feed on the title screen, or to report a problem.`],
      ] },
    ],
  },
  {
    slug: 'press', nav: 'Pictures and texts', shot: 'sailing', og: 'Pictures and texts',
    title: 'Tides of Fortune press kit: descriptions, facts and screenshots',
    h1: 'Pictures and texts to present the game',
    desc: 'Everything needed to present Tides of Fortune in an article, a post or a video: descriptions in three lengths, key facts, screenshots with captions and links.',
    lead: 'This page gathers what you need to talk about Tides of Fortune: descriptions in three lengths, the key facts and screenshots taken in the game.',
    blocks: [
      { h2: 'Descriptions' },
      { h3: 'One sentence' },
      { copy: 'Tides of Fortune is a free open-world pirate game that runs in your browser.' },
      { h3: 'Short' },
      { copy: 'Tides of Fortune is a free, single-player pirate game set in the 17th-century Caribbean. Sail by the wind, trade between ports, serve governors, fight broadside to broadside and board enemy ships sword in hand. It runs in a browser on a computer, with nothing to install.' },
      { h3: 'Long' },
      { copy: `Tides of Fortune is an open-world pirate game for the browser. In a 17th-century Caribbean of ${C.islands} islands and ${C.ports} ports, you command one of ${C.ships} types of ship and choose your own way to fortune: merchant, privateer, pirate hunter or pirate. Sailing follows the wind. Cannonballs are real projectiles, so every broadside has to be judged against the swell. Boardings end in a sword duel between captains. On land, you can storm a town with your crew or slip past its guards by night. Nations go to war and make peace, storms cross the sea, and ten rival captains fight over a ranking that you can climb. A career lasts 12 to 18 hours and ends with a retirement that depends on what you have made of it. The game is free, has no advertising and needs no account.` },
      { h2: 'Key facts' },
      { table: { head: ['', 'Tides of Fortune'], rows: [
        ['Play', 'https://tides-of-fortune.fr'], ['Genre', 'Open-world pirate game, single-player'], ['Platform', 'Browser on a computer, keyboard and mouse'],
        ['Price', 'Free'], ['Language', 'English'], ['Online since', 'November 2026'], ['Author', 'Adrien Pétillot'], ['Contact', FEED.address],
        ['Technology', 'three.js, WebGL 2, Web Audio'], ['Source code and licence', `${REPO} (PolyForm Noncommercial 1.0.0)`],
      ] } },
      { h2: 'Screenshots' },
      `Taken in the game, without retouching. They are covered by the game’s licence, which allows noncommercial use. For any other use, write to ${FEED.address}.`,
      { pics: true },
    ],
  },
];
