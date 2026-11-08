// SPDX-License-Identifier: Apache-2.0
import {
  Color,
  GridHelper,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PointLight,
  Scene,
  TorusKnotGeometry,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/** A minimal Three.js scene: this window only opens on demand, so Three.js only loads then. */
async function start(): Promise<void> {
  const host = window.xlogoHost;
  const options = await host.viewerOptions();
  const startedAt = performance.now();

  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ antialias: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const box = document.getElementById('message')!;
    box.style.display = 'flex';
    box.textContent = `3D is not available on this computer: ${message}`;
    host.viewerReport({ ok: false, error: message });
    return;
  }
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  document.body.append(renderer.domElement);

  const scene = new Scene();
  scene.background = new Color(0x10141a);
  const camera = new PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 5000);
  camera.position.set(0, 180, 620);

  const geometry = new TorusKnotGeometry(120, 36, 400, 48);
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ color: 0x2f9e7a, roughness: 0.45, metalness: 0.1 }));
  scene.add(mesh);
  scene.add(new GridHelper(900, 18, 0x5a6677, 0x2c3440));

  // Two point lights are on by default, as in specification section 5.4.
  for (const [x, y, z] of [[400, 500, 400], [-500, 200, -300]] as const) {
    const light = new PointLight(0xffffff, 1.2, 0, 0);
    light.position.set(x, y, z);
    scene.add(light);
  }

  const controls = new OrbitControls(camera, renderer.domElement);
  const draw = (): void => renderer.render(scene, camera);
  controls.addEventListener('change', draw);
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    draw();
  });
  draw();
  const loadMs = performance.now() - startedAt;

  if (options.benchmarkSeconds === undefined) return;

  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const measureFrom = performance.now();
  let frames = 0;
  renderer.setAnimationLoop(() => {
    mesh.rotation.y += 0.01;
    draw();
    frames++;
    const seconds = (performance.now() - measureFrom) / 1000;
    if (seconds < options.benchmarkSeconds!) return;
    renderer.setAnimationLoop(null);
    host.viewerReport({
      ok: true,
      webglRenderer: info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown',
      webglVendor: info ? String(gl.getParameter(info.UNMASKED_VENDOR_WEBGL)) : 'unknown',
      triangles: renderer.info.render.triangles,
      loadMs,
      frames,
      seconds,
      fps: frames / seconds,
    });
  });
}

start().catch((error: unknown) => {
  window.xlogoHost.viewerReport({ ok: false, error: error instanceof Error ? error.message : String(error) });
});
