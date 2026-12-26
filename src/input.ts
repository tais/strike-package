import { idleInput, type PlayerInput } from './sim/world.ts';

const HOLD: Record<string, string> = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'climb', ArrowDown: 'dive',
  Space: 'gun', ShiftLeft: 'burner', ShiftRight: 'burner',
};
const TAP: Record<string, 'missile' | 'bomb' | 'nextTarget' | 'counter' | 'pause' | 'mute' | 'voice' | 'confirm'> = {
  KeyF: 'missile', KeyG: 'bomb', KeyT: 'nextTarget', KeyC: 'counter', Escape: 'pause', KeyP: 'pause', KeyM: 'mute', KeyV: 'voice', Enter: 'confirm',
};

/** Keyboard and gamepad, merged into one input frame. */
export class Input {
  // Keys are matched by position, so the layout also works on AZERTY and QWERTZ keyboards.
  private held = new Set<string>(); private taps = new Set<string>(); private pad: boolean[] = [];
  padActive = false;
  constructor() {
    addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (HOLD[e.code]) { this.held.add(HOLD[e.code]); this.padActive = false; }
      if (TAP[e.code] && !e.repeat) this.taps.add(TAP[e.code]);
      if (this.capture && (HOLD[e.code] || TAP[e.code])) e.preventDefault();
    });
    addEventListener('keyup', (e) => { if (HOLD[e.code]) this.held.delete(HOLD[e.code]); });
    addEventListener('blur', () => this.held.clear());
  }
  /** While flying, keep the arrow keys and space from scrolling the page. */
  capture = false;
  took(name: string) { const h = this.taps.has(name); this.taps.delete(name); return h; }
  flush() { this.taps.clear(); }

  read(): PlayerInput {
    const i = idleInput(), h = this.held, on = (k: string) => (h.has(k) ? 1 : 0);
    i.x = on('right') - on('left'); i.climb = on('climb') - on('dive');
    i.gun = h.has('gun'); i.burner = h.has('burner');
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
