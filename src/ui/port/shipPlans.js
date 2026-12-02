// Shipwright's draughts of the 27 ship types (shipyard card): one ink path per type, side elevation, wind astern.
// Each drawing was made by Recraft from the orthographic profile of the type's own 3D model (tools/shiplab.html?cam=profile),
// then traced to a single path (even-odd fill).
//
// The paths (~310 kB, ~115 kB gzipped) are not in the game bundle: they live in public/data/ship-plans.json, published
// beside the game (dist/data/), and are fetched the first time the player enters a port (PortScreen.open). Until they
// arrive, or when the game is opened from file:// (not fetched), SHIP_SIL draws an empty frame of the same size.
// Regenerate the JSON from a new trace with tools/compact-ship-plans.mjs (lossless: relative commands, minimal separators).
//   SHIP_PLAN_SIZE[type] = [width, height] (viewBox, kept here so the card's layout never jumps)
//   shipPlan(type) = path data, or null while not loaded
//   cleanPlans(json) = the entries that are path data only (commands, numbers, separators): the rest of the file is
//   dropped, never written into the page (SHIP_SIL puts the path in d="…")
export const SHIP_PLAN_SIZE = { lugger: [600, 434], sloop: [600, 433], cutter: [600, 442], ketch: [600, 393], schooner: [600, 423], topschooner: [600, 424], brigantine: [600, 420], brig: [600, 419], snow: [600, 424], aviso: [600, 469], corvette: [600, 468], raider: [600, 469], coaster: [600, 408], pink: [600, 412], storeship: [600, 413], bilander: [600, 413], merchantman: [600, 411], companyship: [600, 413], lightfrigate: [600, 469], frigate: [600, 470], heavyfrigate: [600, 467], twodecker: [600, 458], seventyfour: [600, 457], threedecker: [600, 459], nao: [600, 455], galleon: [600, 456], greatgalleon: [600, 457] };

const URL_PLANS = 'data/ship-plans.json';
let plans = null, pending = null;

export function shipPlan(type) { return plans ? (plans[type] || plans.brig || null) : null; }

const PATH_RX = /^[MmLlHhVvCcSsQqTtAaZz0-9.,eE\s+-]*$/;
export function cleanPlans(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  const out = Object.fromEntries(Object.entries(json).filter(([k, v]) => Object.hasOwn(SHIP_PLAN_SIZE, k) && typeof v === 'string' && v.length < 200000 && PATH_RX.test(v)));
  return Object.keys(out).length ? out : null;
}

// starts the download once; resolves true when the paths are there, false if the fetch failed (retried on the next call)
export function loadShipPlans() {
  if (plans) return Promise.resolve(true);
  // opened from file:// (the single HTML file offline): the browser refuses the fetch and logs an error, so don't ask
  if (location.protocol === 'file:') return Promise.resolve(false);
  if (!pending) {
    pending = fetch(URL_PLANS).then(r => (r.ok ? r.json() : null)).catch(() => null)
      .then(j => { pending = null; const c = cleanPlans(j); if (c) { plans = c; return true; } return false; });
  }
  return pending;
}
