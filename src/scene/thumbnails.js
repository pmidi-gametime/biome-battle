import * as THREE from '../../vendor/three.module.min.js';
import { ACTIVE_UNIT_ORDER, TERRAIN_ORDER } from '../config/units.js';
import { createUnitModel } from './models.js';
import { createTerrainPropModel } from './terrainProps.js';

/**
 * Computes a tight world-space Box3 covering ONLY visible meshes (ignoring hidden FX
 * like panic badges, fire auras, infection rings, or muzzle flashes so units fill the frame!).
 */
function computeVisibleBox(root, targetBox) {
  targetBox.makeEmpty();
  const meshBox = new THREE.Box3();
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    let cur = obj;
    while (cur) {
      if (!cur.visible) return;
      cur = cur.parent;
    }
    if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
    meshBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
    targetBox.union(meshBox);
  });
  return targetBox;
}

/**
 * Renders crisp transparent 3D portrait thumbnails of every actual toy-box unit model
 * using a short-lived offscreen renderer, tightly auto-framed to fill ~86% of the canvas.
 */
export function generateUnitThumbnails(size = 200) {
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
    const hemi = new THREE.HemisphereLight(0xffffff, 0xc9b896, 1.18);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff8eb, 1.55);
    key.position.set(6, 10, 8);
    scene.add(key);

    const rim = new THREE.DirectionalLight(0x9ed2ff, 0.58);
    rim.position.set(-7, 5, -6);
    scene.add(rim);

    const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 80);
    const box = new THREE.Box3();
    const center = new THREE.Vector3();
    const dims = new THREE.Vector3();

    // Flattering per-unit 3/4 portrait yaw angles so signature features face the viewer!
    const customAngles = {
      ant: 0.92,
      cat: 0.86,
      rat: 0.92,
      ape: 0.58,
      bush_baby: 0.48,
      elephant: 0.72,
      roman: 0.48,
      roman_spearman: 0.56,
      soldier: 0.52,
      flamethrower: 0.68,
      tank: 0.72,
      terminator: 0.44,
      trex: 0.82,
      unicorn: 0.84,
      zombie: 0.46,
      cyclops: 0.4,
      elf_archer: 0.58,
      mage: 0.46,
    };

    const frameTightly = (elevFactor, padScale = 1.08) => {
      computeVisibleBox(scene, box);
      box.getCenter(center);
      box.getSize(dims);

      const fovRad = THREE.MathUtils.degToRad(camera.fov);
      const tanHalf = Math.tan(fovRad / 2);

      // Compute exact camera distance from projected screen width/height of the tight visible bounding box
      const pitch = Math.atan(elevFactor);
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);
      const projW = dims.x;
      const projH = dims.y * cosP + dims.z * sinP;
      const depthBias = (dims.z * cosP + dims.y * sinP) * 0.45;
      const fitExtent = Math.max(projW, projH, 0.22) * 0.5 * padScale;
      const dist = fitExtent / tanHalf + depthBias;

      camera.position.set(center.x, center.y + dist * sinP, center.z + dist * cosP);
      camera.lookAt(center.x, center.y, center.z);
    };

    for (const id of ACTIVE_UNIT_ORDER) {
      const { root, parts } = createUnitModel(id, 'A');

      // Hide ground base disc & FX overlays so the miniature fills the portrait tightly!
      if (parts.baseRing) parts.baseRing.visible = false;
      if (parts.panicBadge) parts.panicBadge.visible = false;
      if (parts.fireAura) parts.fireAura.visible = false;
      if (parts.infectRing) parts.infectRing.visible = false;
      if (parts.muzzleFlash) parts.muzzleFlash.visible = false;
      // Show Rats' signature red eyes in their portrait icon!
      if (id === 'rat' && parts.eyeMat) {
        parts.eyeMat.color.setHex(0xff1426);
      }

      root.rotation.y = customAngles[id] ?? 0.65;
      scene.add(root);
      root.updateMatrixWorld(true);

      const elev = id === 'ant' || id === 'rat' || id === 'tank' ? 0.34 : 0.22;
      frameTightly(elev, 1.07);

      renderer.clear();
      renderer.render(scene, camera);
      thumbs[id] = renderer.domElement.toDataURL('image/png');

      scene.remove(root);
    }

    // Render crisp 3D portraits for all 6 battlefield terrain brushes!
    for (const tid of TERRAIN_ORDER) {
      const yaw = tid === 'wall' ? 0.55 : tid === 'fort' || tid === 'outpost' ? 0.52 : 0.35;
      const { root } = createTerrainPropModel(tid, 0, 0, yaw, true);
      scene.add(root);
      root.updateMatrixWorld(true);

      const elev = tid === 'lake' || tid === 'mud' ? 0.88 : tid === 'fort' || tid === 'outpost' ? 0.42 : 0.32;
      frameTightly(elev, 1.08);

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
