import * as THREE from 'three/webgpu';
import type { MissionDef } from '../sim/data.ts';

/** Light and air for one kind of day. Colours are what the camera sees, before the film curve. */
export interface Look {
  /** Direction toward the sun or moon. */
  sun: THREE.Vector3; sunColor: number; sunPower: number;
  sky: 'day' | 'night' | 'dusk'; skyPower: number;
  exposure: number; saturation: number; bloom: number; bloomFrom: number;
  fog: number; back: number; haze: number;
  /** Light falling on smoke, cloud and dust, which the lamps in the scene do not reach. */
  air: [number, number, number]; cloud: number;
  /** 0 by day, 1 by night: lamps, windows, and how far a flash reaches. */
  dark: number;
  /** How much the targeting camera turns up the picture. */
  gain: number;
}

const from = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize();
export const LOOKS: Record<MissionDef['look'], Look> = {
  day: { sun: from(-0.62, 0.72, 0.42), sunColor: 0xffe9cb, sunPower: 3.5, sky: 'day', skyPower: 0.62, exposure: 1.32, saturation: 1.14, bloom: 0.42, bloomFrom: 1, fog: 0xb7c0c2, back: 0xa9b7bf, haze: 0.8, air: [1, 1, 1], cloud: 0.16, dark: 0, gain: 0.85 },
  desert: { sun: from(-0.62, 0.72, 0.42), sunColor: 0xffe9cb, sunPower: 3.5, sky: 'day', skyPower: 0.62, exposure: 1.32, saturation: 1.14, bloom: 0.42, bloomFrom: 1, fog: 0xcdbb9d, back: 0xc4b496, haze: 0.8, air: [1, 1, 1], cloud: 0.16, dark: 0, gain: 0.7 },
  night: { sun: from(0.46, 0.78, -0.42), sunColor: 0xb4cbf4, sunPower: 0.74, sky: 'night', skyPower: 1.75, exposure: 1.62, saturation: 1.02, bloom: 0.62, bloomFrom: 0.8, fog: 0x152033, back: 0x111a2a, haze: 0.8, air: [0.1, 0.125, 0.17], cloud: 0.2, dark: 1, gain: 8 },
  dusk: { sun: from(-0.72, 0.34, -0.46), sunColor: 0xffb070, sunPower: 3.6, sky: 'dusk', skyPower: 0.8, exposure: 1.45, saturation: 1.12, bloom: 0.5, bloomFrom: 0.95, fog: 0xb58f7c, back: 0xa98474, haze: 0.8, air: [1.02, 0.82, 0.7], cloud: 0.13, dark: 0.35, gain: 1 },
};
