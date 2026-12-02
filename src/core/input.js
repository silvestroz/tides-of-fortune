// Keyboard + mouse state. Physical-position controls use codes; mnemonic commands use pressedKey('m').
// Use input.down('KeyW'), input.pressed('Space') (edge, this frame).
// mouse.wheel: this frame's wheel turn in notches (+ = towards the user), within ±WHEEL_CAP.
// wheelNotches(e) -> a wheel event in notches of a mouse wheel: one event of a mouse wheel = one notch (as ever),
//   the small, frequent pixel deltas of a touchpad (or of a smooth-scrolling wheel) count for their share of a
//   100 px notch. wheelGate() -> (e) => notches, the same kept within ±WHEEL_CAP per frame, for the handlers that
//   zoom on each event (chart, sneaking, town assault).
import { mnemonic } from './keys.js';

export const WHEEL_CAP = 3;
// macOS (Chrome, Safari, Firefox) reports a mouse wheel's notches in multiples of this many pixels
const MAC_NOTCH = 4.000244140625;
export function wheelNotches(e) {
  const d = e.deltaY || 0, a = Math.abs(d);
  if (!d) return 0;
  if (e.deltaMode || a >= 40 || a % MAC_NOTCH === 0) return Math.sign(d);   // lines or pages, a Windows / Linux notch, a macOS notch
  return d / 100;
}
export function wheelGate() {
  let t = -1e9, sum = 0;
  return e => {
    const now = performance.now();
    if (now - t > 14) { t = now; sum = 0; }
    const next = Math.max(-WHEEL_CAP, Math.min(WHEEL_CAP, sum + wheelNotches(e))), n = next - sum;
    sum = next;
    return n;
  };
}

export class Input {
  constructor(dom) {
    this.keys = new Set();
    this.justPressed = new Set();
    this.justPressedKeys = new Set();   // mnemonic letters (keys.js mnemonic()): layout-independent commands
    this.mouse = { x: 0, y: 0, dx: 0, dy: 0, wheel: 0, buttons: 0, locked: false };
    addEventListener('keydown', e => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if (!this.keys.has(e.code)) { this.justPressed.add(e.code); const ch = mnemonic(e); if (ch) this.justPressedKeys.add(ch); }
      this.keys.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    dom.addEventListener('mousemove', e => { this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.dx += e.movementX; this.mouse.dy += e.movementY; });
    dom.addEventListener('mousedown', e => { this.mouse.buttons = e.buttons; this.justPressed.add('Mouse' + e.button); });
    addEventListener('mouseup', e => { this.mouse.buttons = e.buttons; });
    dom.addEventListener('wheel', e => { this.mouse.wheel = Math.max(-WHEEL_CAP, Math.min(WHEEL_CAP, this.mouse.wheel + wheelNotches(e))); e.preventDefault(); }, { passive: false });
    dom.addEventListener('contextmenu', e => e.preventDefault());
  }
  down(code) { return this.keys.has(code); }
  pressed(code) { return this.justPressed.has(code); }
  // mnemonic command by character (M, T, C, F...) — works on AZERTY/QWERTZ etc.
  pressedKey(ch) { return this.justPressedKeys.has(ch.toLowerCase()); }
  endFrame() { this.justPressed.clear(); this.justPressedKeys.clear(); this.mouse.dx = 0; this.mouse.dy = 0; this.mouse.wheel = 0; }
}
