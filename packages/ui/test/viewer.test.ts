// SPDX-License-Identifier: Apache-2.0
import { Fog, FogExp2, Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { defaultLights, ViewerLighting } from '../src/viewer-lights';
import { buildScene, triangulate } from '../src/viewer-scene';

/** Six numbers per vertex, as the drawing records them: x, y, z, r, g, b. */
const vertices = (points: number[][], color = [255, 0, 0]): number[] => points.flatMap((point) => [...point, ...color]);

/** Twice the signed area of a triangle laid flat in x and y. */
const area = (a: number[], b: number[], c: number[]): number => (b[0]! - a[0]!) * (c[1]! - a[1]!) - (c[0]! - a[0]!) * (b[1]! - a[1]!);

describe('the viewer scene (5.3, 5.4)', () => {
  it('triangulates convex and concave polygons in their own plane', () => {
    expect(triangulate([[0, 0, 0], [100, 0, 0], [100, 100, 0], [0, 100, 0]]).length).toBe(6);
    // An L shape: four triangles, none outside it, together covering its area of 30,000.
    const shape = [[0, 0, 0], [200, 0, 0], [200, 100, 0], [100, 100, 0], [100, 200, 0], [0, 200, 0]] as [number, number, number][];
    const triangles = triangulate(shape);
    expect(triangles.length).toBe(12);
    let total = 0;
    for (let i = 0; i < triangles.length; i += 3) total += Math.abs(area(shape[triangles[i]!]!, shape[triangles[i + 1]!]!, shape[triangles[i + 2]!]!)) / 2;
    expect(total).toBeCloseTo(30_000, 6);
    // Standing upright in the y-z plane works the same.
    expect(triangulate([[0, 0, 0], [0, 100, 0], [0, 100, 100], [0, 0, 100]]).length).toBe(6);
  });

  it('builds one mesh, one set of lines and one point cloud, with the closing point dropped', () => {
    const built = buildScene({
      shapes: [
        { kind: 'polygon', vertices: vertices([[0, 0, 0], [100, 0, 0], [100, 100, 0], [0, 100, 0], [0, 0, 0]]) },
        { kind: 'polygon', vertices: vertices([[0, 0, 50], [100, 0, 50], [50, 80, 50]], [0, 0, 255]) },
        { kind: 'line', vertices: vertices([[0, 0, 0], [0, 0, 300], [0, 50, 300]]) },
        { kind: 'points', vertices: vertices([[10, 10, 10]]) },
      ],
      labels: [],
    });
    expect(built.triangles).toBe(3);
    expect(built.root.children.map((child) => child.type)).toEqual(['Mesh', 'LineSegments', 'Points']);
    expect(built.bounds!.radius).toBeGreaterThan(150);
  });

  it('has nothing to show and no bounds when nothing was recorded', () => {
    const built = buildScene({ shapes: [], labels: [] });
    expect(built.root.children).toEqual([]);
    expect(built.bounds).toBeUndefined();
  });
});

describe('the viewer lights and fog (5.4)', () => {
  it('starts with two point lights and no fog', () => {
    const scene = new Scene();
    const lighting = new ViewerLighting(scene);
    expect(lighting.lightCount()).toBe(2);
    expect(defaultLights().map((light) => light.kind)).toEqual(['point', 'point', 'off', 'off']);
    expect(scene.fog).toBeNull();
  });

  it('changes lights and fog when their settings change', () => {
    const scene = new Scene();
    const lighting = new ViewerLighting(scene);
    lighting.lights[2]!.kind = 'spot';
    lighting.lights[3]!.kind = 'ambient';
    lighting.lights[0]!.kind = 'off';
    lighting.fog.kind = 'linear';
    lighting.apply();
    expect(lighting.lightCount()).toBe(3);
    expect(scene.fog).toBeInstanceOf(Fog);
    lighting.fog.kind = 'uniform';
    lighting.apply();
    expect(scene.fog).toBeInstanceOf(FogExp2);
  });
});
