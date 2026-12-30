import * as THREE from '../../vendor/three.module.min.js';
import { ACTIVE_UNIT_ORDER, TERRAIN_ORDER } from '../config/units.js';
import { createUnitModel } from './models.js';
import { createTerrainPropModel } from './terrainProps.js';

/**
 * Renders crisp transparent 3D portrait thumbnails of every actual toy-box unit model
 * using a short-lived offscreen renderer, auto-framed tightly via each model's bounding box.
 */
export function generateUnitThumbnails(size = 128) {
  const thumbs = {};
  let renderer = null;

  try {
    renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    renderer.setSize(size, size);
    renderer.setPixelRatio(1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    const scene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight(0xffffff, 0xc9b896, 1.15);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff8eb, 1.55);
    key.position.set(6, 10, 8);
    scene.add(key);

    const rim = new THREE.DirectionalLight(0x9ed2ff, 0.55);
    rim.position.set(-7, 5, -6);
    scene.add(rim);

    const camera = new THREE.PerspectiveCamera(34, 1, 0.05, 60);
    const box = new THREE.Box3();
    const center = new THREE.Vector3();
    const dims = new THREE.Vector3();

    // Flattering per-unit 3/4 portrait yaw angles so signature features face the viewer!
    const customAngles = {
      ant: 0.95,
      cat: 0.92,
      rat: 0.95,
      ape: 0.42,
      bush_baby: 0.48,
      elephant: 0.72,
      roman: 0.48,
      roman_spearman: 0.56,
      soldier: 0.52,
      flamethrower: 0.68,
      tank: 0.72,
      terminator: 0.44,
      trex: 0.85,
      unicorn: 0.88,
      zombie: 0.46,
      cyclops: 0.4,
      elf_archer: 0.58,
      mage: 0.46,
    };

    for (const id of ACTIVE_UNIT_ORDER) {
      const { root, parts } = createUnitModel(id, 'A');

      // Hide ground base disc in portrait icons so the miniature silhouette stands out cleanly
      if (parts.baseRing) parts.baseRing.visible = false;
      // Show Rats' signature red eyes in their portrait icon!
      if (id === 'rat' && parts.eyeMat) {
        parts.eyeMat.color.setHex(0xff1426);
      }

      root.rotation.y = customAngles[id] ?? 0.65;
      scene.add(root);
      root.updateMatrixWorld(true);

      box.setFromObject(root);
      box.getCenter(center);
      box.getSize(dims);

      const maxDim = Math.max(dims.x, dims.y, dims.z, 0.25);
      const fovRad = THREE.MathUtils.degToRad(camera.fov);
      const dist = (maxDim * 0.58) / Math.tan(fovRad / 2);

      camera.position.set(center.x, center.y + maxDim * 0.22, center.z + dist * 1.15);
      camera.lookAt(center.x, center.y - maxDim * 0.03, center.z);

      renderer.clear();
      renderer.render(scene, camera);
      thumbs[id] = renderer.domElement.toDataURL('image/png');

      scene.remove(root);
    }

    // Also render crisp 3D portraits for the 4 battlefield terrain modifier brushes!
    for (const tid of TERRAIN_ORDER) {
      const { root } = createTerrainPropModel(tid, 0, 0, tid === 'wall' ? 0.55 : 0.35, true);
      scene.add(root);
      root.updateMatrixWorld(true);

      box.setFromObject(root);
      box.getCenter(center);
      box.getSize(dims);

      const maxDim = Math.max(dims.x, dims.y, dims.z, 0.5);
      const fovRad = THREE.MathUtils.degToRad(camera.fov);
      const dist = (maxDim * 0.62) / Math.tan(fovRad / 2);

      const elev = tid === 'lake' || tid === 'mud' ? 0.92 : 0.38;
      camera.position.set(center.x, center.y + maxDim * elev, center.z + dist * 1.15);
      camera.lookAt(center.x, center.y, center.z);

      renderer.clear();
      renderer.render(scene, camera);
      thumbs[`terrain_${tid}`] = renderer.domElement.toDataURL('image/png');

      scene.remove(root);
    }
  } catch (err) {
    console.warn('Could not render 3D unit thumbnails, falling back to emoji icons:', err);
  } finally {
    if (renderer) {
      renderer.dispose();
      const gl = renderer.getContext();
      if (gl && gl.getExtension) {
        const lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
      }
    }
  }

  return thumbs;
}
