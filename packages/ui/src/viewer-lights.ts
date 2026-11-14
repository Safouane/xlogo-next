// SPDX-License-Identifier: Apache-2.0
import { AmbientLight, Color, DirectionalLight, Fog, FogExp2, type Light, Object3D, PointLight, type Scene, SpotLight } from 'three';

/**
 * The viewer's four lights and its fog (section 5.4). Each light is off,
 * ambient (colour), directional (colour, direction), point (colour,
 * position) or spot (colour, position, direction, cone angle). Two point
 * lights are on by default. Fog is off, linear (start and full-opacity
 * distances) or uniform (density). The settings last while the viewer is
 * open (decision D5).
 */

export const LIGHT_KINDS = ['off', 'ambient', 'directional', 'point', 'spot'] as const;
export type LightKind = (typeof LIGHT_KINDS)[number];
export type Triple = [number, number, number];

export interface LightSetting {
  kind: LightKind;
  /** `#rrggbb`. */
  color: string;
  position: Triple;
  /** Where the light points: directional and spot lights shine along it. */
  direction: Triple;
  /** Spot cone, in degrees from its axis to its edge. */
  angle: number;
}

export const FOG_KINDS = ['off', 'linear', 'uniform'] as const;
export type FogKind = (typeof FOG_KINDS)[number];

export interface FogSetting {
  kind: FogKind;
  /** Linear fog: where it starts and where it is complete, in steps from the camera. */
  start: number;
  end: number;
  /** Uniform fog: how quickly it thickens. */
  density: number;
}

/** A light at a position, pointing at the origin. */
const light = (kind: LightKind, position: Triple): LightSetting => {
  const length = Math.hypot(...position) || 1;
  const direction = position.map((value) => Math.round((-value / length) * 1000) / 1000) as Triple;
  return { kind, color: '#ffffff', position, direction, angle: 30 };
};

export function defaultLights(): LightSetting[] {
  return [light('point', [500, 500, 800]), light('point', [-600, -300, 400]), light('off', [0, 800, 0]), light('off', [0, -800, 0])];
}

export function defaultFog(): FogSetting {
  return { kind: 'off', start: 500, end: 2500, density: 0.0008 };
}

/** The Three.js light for a setting, or undefined when it is off. */
function makeLight(setting: LightSetting): Light | undefined {
  const color = new Color(setting.color);
  const [px, py, pz] = setting.position;
  const [dx, dy, dz] = setting.direction;
  switch (setting.kind) {
    case 'off':
      return undefined;
    case 'ambient':
      return new AmbientLight(color, 0.8);
    case 'directional': {
      const made = new DirectionalLight(color, 1.2);
      // A directional light shines from its position towards its target; only the direction counts.
      made.position.set(-dx, -dy, -dz);
      made.target.position.set(0, 0, 0);
      return made;
    }
    case 'point': {
      const made = new PointLight(color, 1.4, 0, 0);
      made.position.set(px, py, pz);
      return made;
    }
    case 'spot': {
      const made = new SpotLight(color, 2, 0, (Math.min(89, Math.max(1, setting.angle)) * Math.PI) / 180, 0.2, 0);
      made.position.set(px, py, pz);
      made.target.position.set(px + dx, py + dy, pz + dz);
      return made;
    }
  }
}

/** Keeps the scene's lights and fog in step with the settings. */
export class ViewerLighting {
  private readonly holder = new Object3D();

  constructor(
    private readonly scene: Scene,
    readonly lights: LightSetting[] = defaultLights(),
    readonly fog: FogSetting = defaultFog(),
  ) {
    scene.add(this.holder);
    this.apply();
  }

  apply(): void {
    this.holder.clear();
    for (const setting of this.lights) {
      const made = makeLight(setting);
      if (!made) continue;
      this.holder.add(made);
      // A light's target must be in the scene for its direction to count.
      if (made instanceof DirectionalLight || made instanceof SpotLight) this.holder.add(made.target);
    }
    const background = this.scene.background instanceof Color ? this.scene.background : new Color(0x10141a);
    const { kind, start, end, density } = this.fog;
    this.scene.fog = kind === 'linear' ? new Fog(background, Math.max(0, start), Math.max(start + 1, end)) : kind === 'uniform' ? new FogExp2(background, Math.max(0, density)) : null;
  }

  /** How many lights are on, for the tests and the benchmark report. */
  lightCount(): number {
    return this.holder.children.filter((child) => (child as Light).isLight).length;
  }
}
