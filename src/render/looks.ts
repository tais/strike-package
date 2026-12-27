import * as THREE from 'three/webgpu';
import type { MissionDef } from '../sim/data.ts';

/** Light and air for one kind of day. Colours are what the camera sees, before the film curve. */
export interface Look {
  /** Direction toward the sun or moon. */
  sun: THREE.Vector3; sunColor: number; sunPower: number;
  sky: 'day' | 'night' | 'dusk'; skyPower: number;
  exposure: number; contrast: number; saturation: number; bloom: number; bloomFrom: number;
  fog: number; back: number; haze: number;
  /** Light falling on smoke, cloud and dust, which the lamps in the scene do not reach. */
  air: [number, number, number]; cloud: number;
  /** 0 by day, 1 by night: lamps, windows, and how far a flash reaches. */
  dark: number;
  /** How much the targeting camera turns up the picture. */
  gain: number;
  /** The pilot looks through night vision goggles: 0 for no, 1 for all the way. */
  goggles?: number;
}

const from = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize();
export const LOOKS: Record<MissionDef['look'], Look> = {
  day: { sun: from(-0.7, 0.66, -0.2), sunColor: 0xffe9cb, sunPower: 3.5, sky: 'day', skyPower: 0.62, exposure: 1.36, contrast: 1.13, saturation: 1.1, bloom: 0.42, bloomFrom: 1, fog: 0xb7c0c2, back: 0xa9b7bf, haze: 0.8, air: [1, 1, 1], cloud: 0.16, dark: 0, gain: 0.85 },
  dawn: { sun: from(0.74, 0.36, -0.3), sunColor: 0xffcf9a, sunPower: 3.5, sky: 'day', skyPower: 0.6, exposure: 1.42, contrast: 1.12, saturation: 1.08, bloom: 0.45, bloomFrom: 1, fog: 0xc6bcb0, back: 0xb9b4ae, haze: 0.95, air: [1.02, 0.92, 0.82], cloud: 0.17, dark: 0, gain: 1 },
  desert: { sun: from(-0.7, 0.66, -0.2), sunColor: 0xffe9cb, sunPower: 3.5, sky: 'day', skyPower: 0.62, exposure: 1.36, contrast: 1.13, saturation: 1.1, bloom: 0.42, bloomFrom: 1, fog: 0xcdbb9d, back: 0xc4b496, haze: 0.8, air: [1, 1, 1], cloud: 0.16, dark: 0, gain: 0.7 },
  night: { sun: from(0.46, 0.78, -0.42), sunColor: 0xb4cbf4, sunPower: 0.86, sky: 'night', skyPower: 1.5, exposure: 1.66, contrast: 1.05, saturation: 1.05, bloom: 0.74, bloomFrom: 0.65, fog: 0x1a2a3c, back: 0x16222f, haze: 0.8, air: [0.13, 0.16, 0.2], cloud: 0.2, dark: 1, gain: 7, goggles: 1 },
  dusk: { sun: from(-0.72, 0.34, -0.46), sunColor: 0xffb070, sunPower: 3.6, sky: 'dusk', skyPower: 0.8, exposure: 1.48, contrast: 1.1, saturation: 1.1, bloom: 0.5, bloomFrom: 0.95, fog: 0xb58f7c, back: 0xa98474, haze: 0.8, air: [1.02, 0.82, 0.7], cloud: 0.13, dark: 0.35, gain: 1 },
  // Cold, pale and hazy: a low sun over a grey-green sea.
  north: { sun: from(0.72, 0.42, -0.34), sunColor: 0xfff0dc, sunPower: 2.9, sky: 'day', skyPower: 0.72, exposure: 1.46, contrast: 1.1, saturation: 0.74, bloom: 0.42, bloomFrom: 1, fog: 0xb3bdc2, back: 0xa6b1b8, haze: 1.1, air: [0.95, 0.98, 1.03], cloud: 0.1, dark: 0, gain: 0.9 },
};
