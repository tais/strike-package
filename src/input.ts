import { idleInput, type PlayerInput } from './sim/world.ts';

/** One set of keys: the left hand steers with WASD, Space and Shift, the right hand rests on H, J, K and L. */
const HOLD: Record<string, string> = {
  KeyA: 'left', KeyD: 'right', KeyW: 'climb', KeyS: 'dive', Space: 'gun', ShiftLeft: 'burner', ShiftRight: 'burner',
  // Held down only matters in arcade mode, where a weapon key keeps firing.
  KeyJ: 'air', KeyK: 'ground',
};
const TAP: Record<string, 'missile' | 'bomb' | 'nextTarget' | 'counter' | 'pause' | 'mute' | 'voice' | 'confirm' | 'arrows'> = {
  KeyJ: 'missile', KeyK: 'bomb', KeyL: 'counter', KeyH: 'nextTarget', Escape: 'pause', KeyP: 'pause', KeyM: 'mute', KeyV: 'voice', Enter: 'confirm',
  // They don't fly the jet, but whoever tries them hears which keys do.
  ArrowLeft: 'arrows', ArrowRight: 'arrows', ArrowUp: 'arrows', ArrowDown: 'arrows',
};

/** What the controls are called on screen: keys, or the buttons of a gamepad. */
export interface Names { air: string; ground: string; counter: string; gun: string; next: string; up: string; down: string; left: string; right: string }
export const KEYS: Names = { air: 'J', ground: 'K', counter: 'L', gun: 'Space', next: 'H', up: 'W', down: 'S', left: 'A', right: 'D' };
const PAD: Names = { air: 'A', ground: 'X', counter: 'B', gun: 'RT', next: 'Y', up: '↑', down: '↓', left: '←', right: '→' };

/** Keyboard and gamepad, merged into one input frame. */
export class Input {
  // Keys are matched by position, so the layout also works on AZERTY and QWERTZ keyboards.
  private held = new Set<string>(); private taps = new Set<string>(); private pad: boolean[] = [];
  padActive = false;
  get names(): Names { return this.padActive ? PAD : KEYS; }
  constructor() {
    addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (HOLD[e.code]) { this.held.add(e.code); this.padActive = false; }
      if (TAP[e.code] && !e.repeat) this.taps.add(TAP[e.code]);
      if (this.capture && (HOLD[e.code] || TAP[e.code])) e.preventDefault();
    });
    addEventListener('keyup', (e) => { this.held.delete(e.code); });
    addEventListener('blur', () => this.held.clear());
  }
  private down(what: string) { for (const c of this.held) if (HOLD[c] === what) return true; return false; }
  /** While flying, keep space and the arrow keys from scrolling the page. */
  capture = false;
  holding(key: 'air' | 'ground') { return this.down(key) || !!this.pad[key === 'air' ? 0 : 2]; }
  took(name: string) { const h = this.taps.has(name); this.taps.delete(name); return h; }
  flush() { this.taps.clear(); }

  read(): PlayerInput {
    const i = idleInput(), on = (k: string) => (this.down(k) ? 1 : 0);
    i.x = on('right') - on('left'); i.climb = on('climb') - on('dive');
    i.gun = this.down('gun'); i.burner = this.down('burner');
    const g = [...(navigator.getGamepads?.() ?? [])].find((q) => q && q.connected && q.mapping === 'standard');
    if (g) {
      const dz = (v: number) => (Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84), b = g.buttons.map((q) => q.pressed || q.value > 0.4);
      const ax = dz(g.axes[0]), cl = -dz(g.axes[1]);
      if (ax || cl || b.some(Boolean)) this.padActive = true;
      if (ax) i.x = ax;
      if (cl) i.climb = cl;
      i.gun ||= !!b[7]; i.burner ||= !!b[6];
      const map = [['missile', 0], ['counter', 1], ['bomb', 2], ['nextTarget', 3], ['pause', 9], ['confirm', 0]] as const;
      for (const [n, k] of map) if (b[k] && !this.pad[k]) this.taps.add(n);
      this.pad = b;
    }
    i.missile = this.took('missile'); i.bomb = this.took('bomb'); i.nextTarget = this.took('nextTarget'); i.counter = this.took('counter');
    return i;
  }
}
