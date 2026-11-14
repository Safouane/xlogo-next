// SPDX-License-Identifier: Apache-2.0
import type { ViewerScene } from '@xlogo-next/host-api';
import {
  Box3,
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  Points,
  PointsMaterial,
  ShapeUtils,
  Sphere,
  Sprite,
  SpriteMaterial,
  Vector2,
  Vector3,
} from 'three';

/**
 * The recorded scene of section 5.3 as Three.js objects for the viewer
 * (5.4). Logo's axes and Three's agree: x to the right, y up, z towards the
 * viewer. All polygons share one mesh, all line strips one set of segments
 * and all points one point cloud, which keeps large recordings light.
 */

type Point = readonly [number, number, number];

/** A recorded shape's vertices as points and colours from 0 to 1. */
function unpack(vertices: readonly number[]): { points: Point[]; colors: Point[] } {
  const points: Point[] = [];
  const colors: Point[] = [];
  for (let i = 0; i + 5 < vertices.length; i += 6) {
    points.push([vertices[i]!, vertices[i + 1]!, vertices[i + 2]!]);
    colors.push([vertices[i + 3]! / 255, vertices[i + 4]! / 255, vertices[i + 5]! / 255]);
  }
  return { points, colors };
}

const same = (a: Point, b: Point): boolean => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9 && Math.abs(a[2] - b[2]) < 1e-9;

/**
 * Triangles for a polygon recorded by the turtle, as indices into its points.
 * The points are laid flat in the polygon's own plane (Newell's normal), so
 * that concave outlines such as a star triangulate correctly. A degenerate
 * polygon gets a fan from its first point.
 */
export function triangulate(points: readonly Point[]): number[] {
  const count = points.length;
  if (count < 3) return [];
  // Newell's method: a normal that works for any simple polygon, convex or not.
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < count; i++) {
    const [x0, y0, z0] = points[i]!;
    const [x1, y1, z1] = points[(i + 1) % count]!;
    nx += (y0 - y1) * (z0 + z1);
    ny += (z0 - z1) * (x0 + x1);
    nz += (x0 - x1) * (y0 + y1);
  }
  const fan = (): number[] => Array.from({ length: count - 2 }, (_, i) => [0, i + 1, i + 2]).flat();
  const length = Math.hypot(nx, ny, nz);
  if (length < 1e-9) return fan();
  const normal = new Vector3(nx / length, ny / length, nz / length);
  // Two axes across the plane.
  const helper = Math.abs(normal.x) < 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
  const u = new Vector3().crossVectors(helper, normal).normalize();
  const v = new Vector3().crossVectors(normal, u);
  const flat = points.map(([x, y, z]) => new Vector2(u.x * x + u.y * y + u.z * z, v.x * x + v.y * y + v.z * z));
  const triangles = ShapeUtils.triangulateShape(flat, []);
  return triangles.length > 0 ? triangles.flat() : fan();
}

export interface BuiltScene {
  readonly root: Group;
  readonly triangles: number;
  /** Where the scene lies, to place the camera; undefined when nothing was recorded. */
  readonly bounds: Sphere | undefined;
}

/** A label as a sprite that always faces the camera, in its pen colour, `size` steps high. */
function labelSprite(text: string, color: Point, size: number, position: Point): Sprite {
  const scale = 4;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d')!;
  const font = `${size * scale}px "Segoe UI", system-ui, sans-serif`;
  context.font = font;
  canvas.width = Math.max(1, Math.ceil(context.measureText(text).width));
  canvas.height = Math.ceil(size * scale * 1.3);
  context.font = font;
  context.textBaseline = 'middle';
  context.fillStyle = `rgb(${color.map((channel) => Math.round(channel * 255)).join(' ')})`;
  context.fillText(text, 0, canvas.height / 2);
  const sprite = new Sprite(new SpriteMaterial({ map: new CanvasTexture(canvas), transparent: true, depthWrite: false }));
  sprite.scale.set(canvas.width / scale, canvas.height / scale, 1);
  // The text starts at the turtle, as `label` does.
  sprite.center.set(0, 0.5);
  sprite.position.set(...position);
  return sprite;
}

/** Builds the scene; `pointSize` is in screen pixels. */
export function buildScene(scene: ViewerScene, pointSize = 6): BuiltScene {
  const root = new Group();
  const meshPositions: number[] = [];
  const meshColors: number[] = [];
  const linePositions: number[] = [];
  const lineColors: number[] = [];
  const pointPositions: number[] = [];
  const pointColors: number[] = [];
  for (const shape of scene.shapes) {
    const { points, colors } = unpack(shape.vertices);
    if (shape.kind === 'polygon') {
      // A turtle that comes back to where it started repeats the first point.
      if (points.length > 3 && same(points[0]!, points[points.length - 1]!)) {
        points.pop();
        colors.pop();
      }
      for (const index of triangulate(points)) {
        meshPositions.push(...points[index]!);
        meshColors.push(...colors[index]!);
      }
    } else if (shape.kind === 'line') {
      for (let i = 1; i < points.length; i++) {
        linePositions.push(...points[i - 1]!, ...points[i]!);
        lineColors.push(...colors[i - 1]!, ...colors[i]!);
      }
    } else {
      for (let i = 0; i < points.length; i++) {
        pointPositions.push(...points[i]!);
        pointColors.push(...colors[i]!);
      }
    }
  }
  const geometry = (positions: number[], colors: number[]): BufferGeometry => {
    const built = new BufferGeometry();
    built.setAttribute('position', new Float32BufferAttribute(positions, 3));
    built.setAttribute('color', new Float32BufferAttribute(colors, 3));
    return built;
  };
  if (meshPositions.length > 0) {
    const built = geometry(meshPositions, meshColors);
    // Unshared vertices give each face its own normal: flat shading, as faces drawn by a turtle should look.
    built.computeVertexNormals();
    root.add(new Mesh(built, new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.6, metalness: 0 })));
  }
  if (linePositions.length > 0) root.add(new LineSegments(geometry(linePositions, lineColors), new LineBasicMaterial({ vertexColors: true })));
  if (pointPositions.length > 0) {
    root.add(new Points(geometry(pointPositions, pointColors), new PointsMaterial({ vertexColors: true, size: pointSize, sizeAttenuation: false })));
  }
  for (const label of scene.labels) {
    root.add(labelSprite(label.text, label.color.map((channel) => channel / 255) as unknown as Point, label.size, label.position));
  }
  const box = new Box3().setFromObject(root);
  return { root, triangles: meshPositions.length / 9, bounds: box.isEmpty() ? undefined : box.getBoundingSphere(new Sphere()) };
}

/** Frees the GPU memory of a built scene. */
export function disposeScene(root: Group): void {
  root.traverse((object) => {
    const item = object as Partial<Mesh>;
    item.geometry?.dispose();
    const materials = Array.isArray(item.material) ? item.material : item.material ? [item.material] : [];
    for (const material of materials) {
      (material as SpriteMaterial).map?.dispose();
      material.dispose();
    }
  });
}
