// Townspeople: which sculpted model stands for a character described by CaptainFigure options ("look"). One place for the
// port interiors (Kit.npc), the speakers' medallions (portrait3d.js) and the spectators of the off-deck duels.
//   loadFolk(game, max) -> Promise    the ten townspeople and the seamen (sculptCaptain.js), fetched once on the way to a
//                                     port; never rejects, waits max ms at most (the drawn figures otherwise)
//   loadMate(game) -> Promise         the first mate alone (prologue, before any port); resolves to true when he is there
//   folkReady()                       true when every model is here: a scene never mixes the two styles
//   withFolk(look) -> look            the same character with its model (look.sculpt), or `look` untouched when not ready;
//                                     look.folk forces a model ('clerk', 'wright', … or 'man0'–'man4' for a seaman)
//   compileFolk(fn)                   runs fn with stand-in models of a few triangles (same programs: warm-ups);
//   compilingFolk()                   true meanwhile: nothing painted then may be kept
import { wantSculptCaptain, loadSculptFolk, loadSculptCaptains, sculptFolk, sculptSailor, sculptCaptain, sculptDummy, FOLK_IDS } from './sculptCaptain.js';

const TOWN = FOLK_IDS.filter(id => id !== 'mate');
const SEAMEN = { bandana: [0, 2], cap: [1], tricorn: [3], none: [4] };   // CREW in tools/captain/build.py, by headgear
const SHIRTED = ['keeper', 'wright'];   // modelled in shirt sleeves: joints of a seaman, no coat tails
let standIn = false, loading = null;

export function loadFolk(game, max = 4000) {
  if (!wantSculptCaptain(game)) return Promise.resolve(false);
  loading ||= Promise.all([loadSculptFolk(TOWN), loadSculptCaptains(['crew'])]).then(() => true)
    .catch(e => { loading = null; console.warn('[folk] sculpted townspeople not loaded, drawn ones instead', e); return false; });
  return Promise.race([loading, new Promise(r => setTimeout(() => r(false), max))]);
}
export function loadMate(game) {
  if (!wantSculptCaptain(game)) return Promise.resolve(false);
  return loadSculptFolk(['mate']).then(() => true).catch(e => { console.warn('[folk] first mate not loaded', e); return false; });
}
export const folkReady = () => TOWN.every(id => sculptFolk(id)) && !!sculptSailor(0);
export const compilingFolk = () => standIn;
export function compileFolk(fn) { standIn = true; try { return fn(); } finally { standIn = false; } }

function pickModel(o) {
  const hat = o.hat || 'none', n = (o.seed >>> 0) || 0;
  if (o.folk) return o.folk;
  if (o.dress) return hat === 'bonnet' ? 'maid' : 'lady';
  if (o.breastplate || hat === 'morion') return 'guard';
  if (hat === 'wig') return 'governor';
  if (o.apron) return o.sailor || hat === 'none' ? 'keeper' : 'merchant';
  if (hat === 'cap' && (o.beard || o.tool === 'hammer')) return 'wright';
  if (hat === 'wide') return 'merchant';
  if (!o.sailor && (hat === 'tricorn' || hat === 'bicorne')) return 'gent';
  const men = SEAMEN[hat] || SEAMEN.none;
  return 'man' + men[n % men.length];
}

export function withFolk(o) {
  if (!standIn && !(o.folk === 'mate' ? sculptFolk('mate') : folkReady())) return o;
  const id = pickModel(o), man = id.startsWith('man'), shirt = man || SHIRTED.includes(id);
  const sculpt = standIn ? sculptDummy(man ? 'sailor' : id === 'mate' ? 'mate' : 'folk') : man ? sculptSailor(+id[3]) : id === 'pirate' ? sculptCaptain('pirate') || sculptFolk('gent') : sculptFolk(id);
  // the joints a model is bound to depend on these: always the same for one model
  const woman = id === 'maid' || id === 'lady';
  const look = { ...o, sculpt, sailor: shirt, jacket: false, dress: woman ? o.dress || '#a8543a' : undefined, outline: false, headVary: o.headVary ?? o.seed };
  if (shirt) { look.vest = o.vest || o.waistcoat || '#5a3a24'; if (!o.sailor && o.shirt == null && !man) look.coat = '#e0d4b8'; }
  if (shirt && o.hatColor) look.bandana = o.hatColor;
  if (woman) look.trim = o.trim && id === 'lady' ? o.trim : '#c9a24a';
  return look;
}
