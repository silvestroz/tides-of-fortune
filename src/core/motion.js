// The player's system asks for less movement (prefers-reduced-motion: reduce): camera shakes are damped, the
// celebrations appear without flying coins, the picture's flash is soft (the CSS side: feed.css, celebrations.css).
// reducedMotion() -> bool, live (follows a change of the setting while the game runs); false outside a browser.
const query = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export const reducedMotion = () => !!query?.matches;
