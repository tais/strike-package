import { idleInput, type PlayerInput } from './sim/world.ts';

/** Two sets of keys do the same: arrows with F, G, C, R and T, or WASD with J, K, L, H and U, so nobody has to lift a hand. */
const HOLD: Record<string, string> = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'climb', ArrowDown: 'dive',
  KeyA: 'left', KeyD: 'right', KeyW: 'climb', KeyS: 'dive',
  Space: 'gun', ShiftLeft: 'burner', ShiftRight: 'burner',
  // Held down only matters in arcade mode, where a weapon key keeps firing.
  KeyF: 'air', KeyG: 'ground', KeyJ: 'air', KeyK: 'ground',
};
const TAP: Record<string, 'missile' | 'bomb' | 'nextTarget' | 'nextAir' | 'counter' | 'pause' | 'mute' | 'voice' | 'confirm'> = {
  KeyF: 'missile', KeyG: 'bomb', KeyJ: 'missile', KeyK: 'bomb', KeyL: 'counter', KeyT: 'nextTarget', KeyR: 'nextAir', KeyU: 'nextTarget', KeyH: 'nextAir', KeyC: 'counter', Escape: 'pause', KeyP: 'pause', KeyM: 'mute', KeyV: 'voice', Enter: 'confirm',
};

/** What the controls are called on screen, for whatever the player is using. */
export interface Names { steer: string; air: string; ground: string; counter: string; gun: string; next: string; nextAir: string; up: string; down: string; left: string; right: string }
export const ARROWS: Names = { steer: 'Arrow keys', air: 'F', ground: 'G', counter: 'C', gun: 'Space', next: 'T', nextAir: 'R', up: '↑', down: '↓', left: '←', right: '→' };
const WASD: Names = { steer: 'WASD', air: 'J', ground: 'K', counter: 'L', gun: 'Space', next: 'U', nextAir: 'H', up: 'W', down: 'S', left: 'A', right: 'D' };
const PAD: Names = { steer: 'Left stick', air: 'A', ground: 'X', counter: 'B', gun: 'RT', next: 'Y', nextAir: 'RB', up: '↑', down: '↓', left: '←', right: '→' };
const STEER = new Map([['ArrowLeft', ARROWS], ['ArrowRight', ARROWS], ['ArrowUp', ARROWS], ['ArrowDown', ARROWS], ['KeyW', WASD], ['KeyA', WASD], ['KeyS', WASD], ['KeyD', WASD]]);
const FIRE = new Map([['KeyF', ARROWS], ['KeyG', ARROWS], ['KeyC', ARROWS], ['KeyR', ARROWS], ['KeyT', ARROWS], ['KeyH', WASD], ['KeyU', WASD], ['KeyJ', WASD], ['KeyK', WASD], ['KeyL', WASD]]);

/** Keyboard and gamepad, merged into one input frame. */
export class Input {
  // Keys are matched by position, so the layout also works on AZERTY and QWERTZ keyboards.
  private held = new Set<string>(); private taps = new Set<string>(); private pad: boolean[] = [];
  padActive = false;
  private set = ARROWS; private fired = false; private stick = ARROWS;
  get names(): Names { if (this.padActive) return PAD; const { up, down, left, right } = this.stick; return { ...this.set, up, down, left, right }; }
  constructor() {
    addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (HOLD[e.code]) { this.held.add(e.code); this.padActive = false; }
      // The weapon keys decide which letters the screen shows. Until one is used, the steering does.
      const f = FIRE.get(e.code), s = STEER.get(e.code); if (f) { this.set = f; this.fired = true; } else if (s && !this.fired) this.set = s; if (s) this.stick = s;
      if (TAP[e.code] && !e.repeat) this.taps.add(TAP[e.code]);
      if (this.capture && (HOLD[e.code] || TAP[e.code])) e.preventDefault();
    });
    addEventListener('keyup', (e) => { this.held.delete(e.code); });
    addEventListener('blur', () => this.held.clear());
  }
  private down(what: string) { for (const c of this.held) if (HOLD[c] === what) return true; return false; }
  /** While flying, keep the arrow keys and space from scrolling the page. */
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
      const map = [['missile', 0], ['counter', 1], ['bomb', 2], ['nextTarget', 3], ['nextAir', 5], ['pause', 9], ['confirm', 0]] as const;
      for (const [n, k] of map) if (b[k] && !this.pad[k]) this.taps.add(n);
      this.pad = b;
    }
    i.missile = this.took('missile'); i.bomb = this.took('bomb'); i.nextTarget = this.took('nextTarget'); i.nextAir = this.took('nextAir'); i.counter = this.took('counter');
    return i;
  }
}
