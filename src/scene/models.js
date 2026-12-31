import * as THREE from '../../vendor/three.module.min.js';
import { TEAMS } from '../config/units.js';

// Shared geometry cache so 200+ miniatures stay silky smooth
const GEO = {
  sphere: new THREE.SphereGeometry(1, 14, 12),
  sphereLow: new THREE.SphereGeometry(1, 10, 8),
  capsule: new THREE.CapsuleGeometry(0.5, 0.7, 6, 12),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 12),
  cone: new THREE.ConeGeometry(1, 1, 12),
  box: new THREE.BoxGeometry(1, 1, 1),
  torus: new THREE.TorusGeometry(1, 0.14, 8, 24),
  ring: new THREE.CylinderGeometry(1, 1.08, 0.08, 20),
};

const matCache = new Map();
export function toyMat(hex, roughness = 0.48, metalness = 0.04, extra = null) {
  const key = `${hex}_${roughness}_${metalness}_${extra ? JSON.stringify(extra) : ''}`;
  if (matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshStandardMaterial({
    color: hex,
    roughness,
    metalness,
    ...(extra || {}),
  });
  matCache.set(key, m);
  return m;
}

function makeBaseRing(radius, teamId) {
  const team = TEAMS[teamId];
  const base = new THREE.Mesh(GEO.ring, toyMat(team.colorInt, 0.35, 0.08));
  base.scale.set(radius, 1, radius);
  base.position.y = 0.04;
  base.receiveShadow = true;
  base.castShadow = false;
  return base;
}

function enableShadows(root, cast = true) {
  root.traverse((obj) => {
    if (obj.isMesh && !obj.userData.noShadow) {
      obj.castShadow = cast;
      obj.receiveShadow = true;
    }
  });
}

/**
 * Builds a procedural toy-box miniature 3D model for any of the 12 unit types.
 */
export function createUnitModel(type, teamId) {
  const team = TEAMS[teamId];
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const parts = { body, teamId };
  const teamMat = toyMat(team.colorInt, 0.36, 0.06);

  if (type === 'ant') {
    const base = makeBaseRing(0.32, teamId);
    root.add(base);
    parts.baseRing = base;

    const shellMat = toyMat(teamId === 'A' ? 0x2e2a38 : 0x4b1d1d, 0.28, 0.12);
    const darkMat = toyMat(0x1e1a1a, 0.4, 0.05);

    const gaster = new THREE.Mesh(GEO.sphereLow, shellMat);
    gaster.scale.set(0.18, 0.16, 0.25);
    gaster.position.set(0, 0.22, -0.25);
    body.add(gaster);

    const stripe = new THREE.Mesh(GEO.torus, teamMat);
    stripe.scale.set(0.16, 0.16, 0.16);
    stripe.position.set(0, 0.22, -0.24);
    body.add(stripe);

    const thorax = new THREE.Mesh(GEO.sphereLow, shellMat);
    thorax.scale.set(0.13, 0.12, 0.17);
    thorax.position.set(0, 0.2, 0.02);
    body.add(thorax);

    const head = new THREE.Group();
    head.position.set(0, 0.23, 0.24);
    body.add(head);
    const headMesh = new THREE.Mesh(GEO.sphereLow, shellMat);
    headMesh.scale.set(0.15, 0.13, 0.15);
    head.add(headMesh);

    const mandibles = [];
    for (const side of [-1, 1]) {
      const mand = new THREE.Mesh(GEO.cone, teamMat);
      mand.scale.set(0.04, 0.13, 0.04);
      mand.position.set(side * 0.07, -0.02, 0.14);
      mand.rotation.x = Math.PI * 0.48;
      mand.rotation.z = side * -0.35;
      head.add(mand);
      mandibles.push(mand);

      const ant = new THREE.Mesh(GEO.cyl, darkMat);
      ant.scale.set(0.014, 0.18, 0.014);
      ant.position.set(side * 0.06, 0.11, 0.09);
      ant.rotation.x = 0.65;
      ant.rotation.z = side * -0.45;
      head.add(ant);
    }

    const legs = [];
    for (const side of [-1, 1]) {
      for (const zOff of [-0.1, 0.02, 0.14]) {
        const leg = new THREE.Mesh(GEO.cyl, darkMat);
        leg.scale.set(0.022, 0.22, 0.022);
        leg.position.set(side * 0.16, 0.11, zOff);
        leg.rotation.z = side * 0.72;
        body.add(leg);
        legs.push(leg);
      }
    }

    parts.head = head;
    parts.legs = legs;
    parts.mandibles = mandibles;
  } else if (type === 'cat') {
    const base = makeBaseRing(0.45, teamId);
    root.add(base);
    parts.baseRing = base;

    const furMat = toyMat(0xe89b52, 0.56, 0.02);
    const creamMat = toyMat(0xfff0d6, 0.58, 0.02);
    const pinkMat = toyMat(0xff9bb0, 0.5, 0.02);
    const eyeMat = toyMat(0x49d46e, 0.2, 0.1);
    const bellMat = toyMat(0xffd24c, 0.25, 0.45);

    const torso = new THREE.Mesh(GEO.capsule, furMat);
    torso.rotation.x = Math.PI / 2;
    torso.scale.set(0.42, 0.48, 0.4);
    torso.position.set(0, 0.38, 0);
    body.add(torso);

    const chest = new THREE.Mesh(GEO.sphereLow, creamMat);
    chest.scale.set(0.18, 0.18, 0.16);
    chest.position.set(0, 0.34, 0.28);
    body.add(chest);

    // Team collar + tiny gold bell
    const collar = new THREE.Mesh(GEO.torus, teamMat);
    collar.scale.set(0.18, 0.18, 0.22);
    collar.position.set(0, 0.46, 0.31);
    collar.rotation.x = 0.45;
    body.add(collar);

    const bell = new THREE.Mesh(GEO.sphereLow, bellMat);
    bell.scale.setScalar(0.055);
    bell.position.set(0, 0.36, 0.42);
    body.add(bell);

    // 4 nimble legs
    const legs = [];
    for (const [lx, lz] of [[-0.13, 0.24], [0.13, 0.24], [-0.13, -0.22], [0.13, -0.22]]) {
      const leg = new THREE.Mesh(GEO.cyl, furMat);
      leg.scale.set(0.055, 0.28, 0.055);
      leg.position.set(lx, 0.18, lz);
      body.add(leg);
      legs.push(leg);
    }

    // Perky cat head
    const head = new THREE.Group();
    head.position.set(0, 0.56, 0.36);
    body.add(head);

    const skull = new THREE.Mesh(GEO.sphere, furMat);
    skull.scale.set(0.21, 0.19, 0.2);
    head.add(skull);

    const muzzle = new THREE.Mesh(GEO.sphereLow, creamMat);
    muzzle.scale.set(0.11, 0.08, 0.09);
    muzzle.position.set(0, -0.04, 0.16);
    head.add(muzzle);

    const nose = new THREE.Mesh(GEO.sphereLow, pinkMat);
    nose.scale.set(0.04, 0.03, 0.035);
    nose.position.set(0, -0.01, 0.23);
    head.add(nose);

    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(GEO.cone, furMat);
      ear.scale.set(0.08, 0.16, 0.07);
      ear.position.set(side * 0.12, 0.19, -0.01);
      ear.rotation.z = side * -0.22;
      head.add(ear);

      const eye = new THREE.Mesh(GEO.sphereLow, eyeMat);
      eye.scale.set(0.04, 0.045, 0.03);
      eye.position.set(side * 0.085, 0.03, 0.17);
      head.add(eye);
    }

    // Expressive tall curved tail
    const tail = new THREE.Group();
    tail.position.set(0, 0.44, -0.34);
    body.add(tail);
    const tailSeg = new THREE.Mesh(GEO.capsule, furMat);
    tailSeg.scale.set(0.09, 0.36, 0.09);
    tailSeg.position.set(0, 0.22, -0.1);
    tailSeg.rotation.x = -0.38;
    tail.add(tailSeg);

    parts.head = head;
    parts.torso = torso;
    parts.legs = legs;
    parts.tail = tail;
  } else if (type === 'rat') {
    const base = makeBaseRing(0.32, teamId);
    root.add(base);
    parts.baseRing = base;

    const furMat = toyMat(0x7c7682, 0.62, 0.02);
    const pinkMat = toyMat(0xf4a4b4, 0.52, 0.02);
    // Per-instance eye material so eyes ignite bright glowing RED when attacking!
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1a1c22 });

    const torso = new THREE.Mesh(GEO.sphere, furMat);
    torso.scale.set(0.19, 0.16, 0.28);
    torso.position.set(0, 0.2, -0.04);
    body.add(torso);

    // Team collar stripe
    const collar = new THREE.Mesh(GEO.torus, teamMat);
    collar.scale.set(0.13, 0.13, 0.15);
    collar.position.set(0, 0.2, 0.14);
    body.add(collar);

    // Pointed rat head
    const head = new THREE.Group();
    head.position.set(0, 0.22, 0.24);
    body.add(head);

    const snout = new THREE.Mesh(GEO.cone, furMat);
    snout.rotation.x = Math.PI / 2;
    snout.scale.set(0.12, 0.26, 0.11);
    snout.position.set(0, -0.01, 0.08);
    head.add(snout);

    const nose = new THREE.Mesh(GEO.sphereLow, pinkMat);
    nose.scale.setScalar(0.038);
    nose.position.set(0, -0.01, 0.21);
    head.add(nose);

    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(GEO.sphereLow, pinkMat);
      ear.scale.set(0.075, 0.085, 0.03);
      ear.position.set(side * 0.1, 0.09, -0.04);
      head.add(ear);

      const eye = new THREE.Mesh(GEO.sphereLow, eyeMat);
      eye.scale.setScalar(0.038);
      eye.position.set(side * 0.068, 0.04, 0.08);
      eye.userData.noShadow = true;
      head.add(eye);
    }

    // Long curved pink tail
    const tail = new THREE.Group();
    tail.position.set(0, 0.16, -0.3);
    body.add(tail);
    const tailMesh = new THREE.Mesh(GEO.cyl, pinkMat);
    tailMesh.rotation.x = Math.PI * 0.44;
    tailMesh.scale.set(0.025, 0.42, 0.025);
    tailMesh.position.set(0, 0.02, -0.18);
    tail.add(tailMesh);

    parts.head = head;
    parts.tail = tail;
    parts.eyeMat = eyeMat;
  } else if (type === 'ape') {
    const base = makeBaseRing(0.98, teamId);
    root.add(base);
    parts.baseRing = base;

    // Rich, readable Silverback Gorilla palette (warm dark espresso fur, iconic silverback saddle, leathery chest & face)
    const furMat = toyMat(0x49413d, 0.72, 0.02);
    const darkFurMat = toyMat(0x362f2c, 0.74, 0.02);
    const silverMat = toyMat(0xb9c0c8, 0.66, 0.04);
    const chestMat = toyMat(0x6e6058, 0.6, 0.03);
    const skinMat = toyMat(0x5c4f49, 0.56, 0.03);
    const nostrilMat = toyMat(0x231d1b, 0.5, 0.02);
    const whiteMat = toyMat(0xf4f0e8, 0.25, 0.04);
    const pupilMat = toyMat(0x1b1512, 0.15, 0.08);
    const toothMat = toyMat(0xf5efe0, 0.3, 0.04);

    // Muscular crouched gorilla hind legs + splayed primate feet
    const legs = [];
    for (const side of [-1, 1]) {
      const legPivot = new THREE.Group();
      legPivot.position.set(side * 0.36, 0.62, -0.22);

      const thigh = new THREE.Mesh(GEO.capsule, furMat);
      thigh.scale.set(0.38, 0.42, 0.4);
      thigh.position.set(0, -0.18, 0.05);
      thigh.rotation.x = 0.26;
      legPivot.add(thigh);

      const calf = new THREE.Mesh(GEO.capsule, darkFurMat);
      calf.scale.set(0.3, 0.34, 0.32);
      calf.position.set(0, -0.44, -0.02);
      calf.rotation.x = -0.16;
      legPivot.add(calf);

      const foot = new THREE.Mesh(GEO.sphereLow, skinMat);
      foot.scale.set(0.22, 0.11, 0.32);
      foot.position.set(side * 0.02, -0.56, 0.12);
      legPivot.add(foot);

      // Opposable big toe pad on inside of foot
      const toe = new THREE.Mesh(GEO.sphereLow, skinMat);
      toe.scale.set(0.08, 0.07, 0.12);
      toe.position.set(-side * 0.14, -0.56, 0.14);
      legPivot.add(toe);

      body.add(legPivot);
      legs.push(legPivot);
    }

    // Hunched V-tapered muscular gorilla torso (narrower hips, huge broad shoulders & sculpted chest)
    const pelvis = new THREE.Mesh(GEO.sphere, darkFurMat);
    pelvis.scale.set(0.56, 0.44, 0.52);
    pelvis.position.set(0, 0.72, -0.18);
    body.add(pelvis);

    const upperTorso = new THREE.Mesh(GEO.sphere, furMat);
    upperTorso.scale.set(0.74, 0.66, 0.64);
    upperTorso.position.set(0, 1.24, 0.05);
    upperTorso.rotation.x = 0.24;
    body.add(upperTorso);

    // Broad muscular traps / nape hump
    const traps = new THREE.Mesh(GEO.sphere, furMat);
    traps.scale.set(0.58, 0.36, 0.46);
    traps.position.set(0, 1.66, 0.04);
    body.add(traps);

    // Iconic pale Silverback saddle wrapping across the broad shoulders and down the spine!
    const silverSaddle = new THREE.Mesh(GEO.sphere, silverMat);
    silverSaddle.scale.set(0.68, 0.56, 0.48);
    silverSaddle.position.set(0, 1.32, -0.2);
    silverSaddle.rotation.x = 0.32;
    body.add(silverSaddle);

    const silverLower = new THREE.Mesh(GEO.sphereLow, silverMat);
    silverLower.scale.set(0.52, 0.34, 0.32);
    silverLower.position.set(0, 0.92, -0.34);
    body.add(silverLower);

    // Bare leathery muscular pectoral plates & strong gorilla belly (breaks up front silhouette!)
    for (const side of [-1, 1]) {
      const pec = new THREE.Mesh(GEO.sphereLow, chestMat);
      pec.scale.set(0.32, 0.27, 0.22);
      pec.position.set(side * 0.26, 1.36, 0.46);
      pec.rotation.y = side * 0.22;
      body.add(pec);
    }

    const abs = new THREE.Mesh(GEO.sphereLow, chestMat);
    abs.scale.set(0.42, 0.34, 0.24);
    abs.position.set(0, 0.96, 0.38);
    body.add(abs);

    // Sculpted Silverback Gorilla Head (sagittal crest, heavy brow ridge, realistic eyes, wide nostrils, strong jaw!)
    const head = new THREE.Group();
    head.position.set(0, 1.78, 0.44);
    body.add(head);

    // Main cranium + distinctive tall silverback sagittal crest
    const skull = new THREE.Mesh(GEO.sphere, furMat);
    skull.scale.set(0.35, 0.34, 0.36);
    head.add(skull);

    const crest = new THREE.Mesh(GEO.sphereLow, darkFurMat);
    crest.scale.set(0.24, 0.22, 0.28);
    crest.position.set(0, 0.22, -0.05);
    head.add(crest);

    // Rounded primate ears tucked cleanly on the sides of the skull
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(GEO.sphereLow, skinMat);
      ear.scale.set(0.08, 0.11, 0.06);
      ear.position.set(side * 0.34, 0.04, -0.02);
      head.add(ear);
    }

    // Heavy overhanging gorilla brow ridge
    const brow = new THREE.Mesh(GEO.capsule, darkFurMat);
    brow.rotation.z = Math.PI / 2;
    brow.scale.set(0.11, 0.36, 0.12);
    brow.position.set(0, 0.12, 0.27);
    head.add(brow);

    // Recessed expressive gorilla face mask
    const facePlate = new THREE.Mesh(GEO.sphereLow, skinMat);
    facePlate.scale.set(0.26, 0.22, 0.16);
    facePlate.position.set(0, -0.01, 0.25);
    head.add(facePlate);

    // Realistic dark eyes with white sclera & bright catchlight tucked beneath the brow
    for (const side of [-1, 1]) {
      const eyeWhite = new THREE.Mesh(GEO.sphereLow, whiteMat);
      eyeWhite.scale.set(0.052, 0.042, 0.032);
      eyeWhite.position.set(side * 0.11, 0.045, 0.33);
      head.add(eyeWhite);

      const pupil = new THREE.Mesh(GEO.sphereLow, pupilMat);
      pupil.scale.setScalar(0.028);
      pupil.position.set(side * 0.11, 0.045, 0.355);
      pupil.userData.noShadow = true;
      head.add(pupil);
    }

    // Wide flat gorilla nose bridge + twin dark nostrils
    const nose = new THREE.Mesh(GEO.sphereLow, skinMat);
    nose.scale.set(0.14, 0.09, 0.1);
    nose.position.set(0, -0.03, 0.37);
    head.add(nose);

    for (const side of [-1, 1]) {
      const nostril = new THREE.Mesh(GEO.sphereLow, nostrilMat);
      nostril.scale.set(0.034, 0.026, 0.024);
      nostril.position.set(side * 0.055, -0.045, 0.44);
      nostril.userData.noShadow = true;
      head.add(nostril);
    }

    // Strong protruding lower jaw + fierce furrowed mouth with subtle fangs
    const muzzle = new THREE.Mesh(GEO.sphereLow, chestMat);
    muzzle.scale.set(0.24, 0.15, 0.2);
    muzzle.position.set(0, -0.14, 0.29);
    head.add(muzzle);

    const mouthLine = new THREE.Mesh(GEO.box, nostrilMat);
    mouthLine.scale.set(0.24, 0.042, 0.06);
    mouthLine.position.set(0, -0.14, 0.44);
    head.add(mouthLine);

    for (const side of [-1, 1]) {
      const fang = new THREE.Mesh(GEO.cone, toothMat);
      fang.rotation.x = Math.PI;
      fang.scale.set(0.024, 0.052, 0.024);
      fang.position.set(side * 0.075, -0.145, 0.46);
      fang.userData.noShadow = true;
      head.add(fang);
    }

    // Massive muscular articulated knuckle-walking gorilla arms!
    const arms = [];
    for (const side of [-1, 1]) {
      const armPivot = new THREE.Group();
      armPivot.position.set(side * 0.78, 1.44, 0.16);

      // Huge bulging shoulder deltoid
      const shoulder = new THREE.Mesh(GEO.sphere, furMat);
      shoulder.scale.set(0.34, 0.32, 0.32);
      shoulder.position.set(-side * 0.04, 0.02, 0);
      armPivot.add(shoulder);

      // Thick furred upper bicep angled slightly outward
      const upper = new THREE.Mesh(GEO.capsule, furMat);
      upper.scale.set(0.36, 0.56, 0.36);
      upper.position.set(side * 0.08, -0.34, 0.06);
      upper.rotation.z = side * 0.16;
      upper.rotation.x = -0.14;
      armPivot.add(upper);

      // Heavy muscular forearm angled forward to knuckle-walk
      const forearm = new THREE.Mesh(GEO.capsule, darkFurMat);
      forearm.scale.set(0.34, 0.58, 0.34);
      forearm.position.set(side * 0.12, -0.82, 0.24);
      forearm.rotation.x = -0.36;
      forearm.rotation.z = -side * 0.08;
      armPivot.add(forearm);

      // Broad leathery gorilla knuckle-fist + distinct thumb
      const fist = new THREE.Mesh(GEO.sphere, skinMat);
      fist.scale.set(0.24, 0.21, 0.27);
      fist.position.set(side * 0.1, -1.18, 0.38);
      armPivot.add(fist);

      const thumb = new THREE.Mesh(GEO.capsule, skinMat);
      thumb.scale.set(0.085, 0.14, 0.085);
      thumb.position.set(-side * 0.08, -1.16, 0.44);
      thumb.rotation.z = side * 0.65;
      armPivot.add(thumb);

      body.add(armPivot);
      arms.push(armPivot);
    }

    parts.head = head;
    parts.legs = legs;
    parts.arms = arms;
  } else if (type === 'bush_baby') {
    const base = makeBaseRing(0.38, teamId);
    root.add(base);
    parts.baseRing = base;

    const furMat = toyMat(0x9e958d, 0.64, 0.02);
    const bellyMat = toyMat(0xded6cc, 0.66, 0.02);
    const earInnerMat = toyMat(0xe8a5b2, 0.56, 0.02);
    const irisMat = toyMat(0xd98a36, 0.18, 0.08);
    const pupilMat = toyMat(0x111216, 0.1, 0.12);
    const shineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    // Plump upright crouching body
    const torso = new THREE.Mesh(GEO.sphere, furMat);
    torso.scale.set(0.22, 0.25, 0.22);
    torso.position.set(0, 0.3, 0);
    body.add(torso);

    const belly = new THREE.Mesh(GEO.sphereLow, bellyMat);
    belly.scale.set(0.15, 0.19, 0.12);
    belly.position.set(0, 0.28, 0.13);
    body.add(belly);

    // Team scarf/collar
    const scarf = new THREE.Mesh(GEO.torus, teamMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.scale.set(0.17, 0.17, 0.18);
    scarf.position.set(0, 0.45, 0.02);
    body.add(scarf);

    // Springy hind feet & tiny cute paws
    const legs = [];
    for (const side of [-1, 1]) {
      const foot = new THREE.Mesh(GEO.capsule, furMat);
      foot.rotation.x = Math.PI / 2;
      foot.scale.set(0.08, 0.18, 0.08);
      foot.position.set(side * 0.13, 0.1, 0.08);
      body.add(foot);
      legs.push(foot);

      const paw = new THREE.Mesh(GEO.sphereLow, bellyMat);
      paw.scale.set(0.06, 0.06, 0.08);
      paw.position.set(side * 0.15, 0.35, 0.18);
      body.add(paw);
    }

    // Iconic Giant-Eyed Big-Eared Bush Baby Head!
    const head = new THREE.Group();
    head.position.set(0, 0.56, 0.06);
    body.add(head);

    const skull = new THREE.Mesh(GEO.sphere, furMat);
    skull.scale.set(0.22, 0.2, 0.2);
    head.add(skull);

    const nose = new THREE.Mesh(GEO.sphereLow, earInnerMat);
    nose.scale.set(0.045, 0.035, 0.04);
    nose.position.set(0, -0.02, 0.2);
    head.add(nose);

    for (const side of [-1, 1]) {
      // Oversized perky bush baby ears
      const ear = new THREE.Mesh(GEO.sphere, furMat);
      ear.scale.set(0.12, 0.18, 0.05);
      ear.position.set(side * 0.22, 0.14, -0.02);
      ear.rotation.z = side * -0.42;
      head.add(ear);

      const earIn = new THREE.Mesh(GEO.sphereLow, earInnerMat);
      earIn.scale.set(0.08, 0.12, 0.03);
      earIn.position.set(side * 0.22, 0.13, 0.01);
      earIn.rotation.z = side * -0.42;
      head.add(earIn);

      // HUGE adorable round bush baby eyes + pupil + highlight!
      const iris = new THREE.Mesh(GEO.sphere, irisMat);
      iris.scale.set(0.09, 0.095, 0.06);
      iris.position.set(side * 0.095, 0.03, 0.16);
      head.add(iris);

      const pupil = new THREE.Mesh(GEO.sphereLow, pupilMat);
      pupil.scale.set(0.065, 0.07, 0.05);
      pupil.position.set(side * 0.095, 0.03, 0.19);
      head.add(pupil);

      const shine = new THREE.Mesh(GEO.sphereLow, shineMat);
      shine.scale.setScalar(0.022);
      shine.position.set(side * 0.075, 0.055, 0.23);
      shine.userData.noShadow = true;
      head.add(shine);
    }

    // Long fluffy bushy tail!
    const tail = new THREE.Group();
    tail.position.set(0, 0.25, -0.2);
    body.add(tail);
    const tailBase = new THREE.Mesh(GEO.capsule, furMat);
    tailBase.scale.set(0.13, 0.45, 0.13);
    tailBase.position.set(0, 0.18, -0.22);
    tailBase.rotation.x = -0.68;
    const tailTip = new THREE.Mesh(GEO.sphere, bellyMat);
    tailTip.scale.set(0.11, 0.11, 0.13);
    tailTip.position.set(0, 0.36, -0.42);
    tail.add(tailBase, tailTip);

    parts.head = head;
    parts.legs = legs;
    parts.tail = tail;
  } else if (type === 'elephant') {
    const base = makeBaseRing(1.52, teamId);
    root.add(base);
    parts.baseRing = base;

    const skinMat = toyMat(0x88919c, 0.62, 0.03);
    const earInnerMat = toyMat(0xbfa4aa, 0.65, 0.02);
    const ivoryMat = toyMat(0xfff7e2, 0.28, 0.08);
    const goldMat = toyMat(0xe5b842, 0.28, 0.45);
    const eyeMat = toyMat(0x1b1e24, 0.2, 0.1);

    // 4 thick sturdy pillar legs
    const legs = [];
    for (const [lx, lz] of [[-0.54, 0.72], [0.54, 0.72], [-0.54, -0.72], [0.54, -0.72]]) {
      const legGroup = new THREE.Group();
      legGroup.position.set(lx, 1.0, lz);
      const legMesh = new THREE.Mesh(GEO.cyl, skinMat);
      legMesh.scale.set(0.28, 1.02, 0.28);
      legMesh.position.y = -0.48;
      const foot = new THREE.Mesh(GEO.cyl, ivoryMat);
      foot.scale.set(0.29, 0.12, 0.29);
      foot.position.y = -0.94;
      legGroup.add(legMesh, foot);
      body.add(legGroup);
      legs.push(legGroup);
    }

    // Massive rounded elephant barrel body
    const torso = new THREE.Mesh(GEO.sphere, skinMat);
    torso.scale.set(1.12, 1.06, 1.48);
    torso.position.set(0, 1.62, -0.04);
    body.add(torso);

    // Royal team-colored saddle cloth + golden trim
    const saddle = new THREE.Mesh(GEO.box, teamMat);
    saddle.scale.set(1.85, 0.72, 1.18);
    saddle.position.set(0, 2.02, -0.05);
    body.add(saddle);

    const trim = new THREE.Mesh(GEO.box, goldMat);
    trim.scale.set(1.9, 0.14, 1.24);
    trim.position.set(0, 1.68, -0.05);
    body.add(trim);

    // Huge Expressive Elephant Head + Flapping Fan Ears + Ivory Tusks + Articulated Trunk!
    const head = new THREE.Group();
    head.position.set(0, 2.05, 1.28);
    body.add(head);

    const skull = new THREE.Mesh(GEO.sphere, skinMat);
    skull.scale.set(0.76, 0.78, 0.72);
    head.add(skull);

    // Eyes
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(GEO.sphereLow, eyeMat);
      eye.scale.setScalar(0.095);
      eye.position.set(side * 0.56, 0.12, 0.44);
      head.add(eye);
    }

    // Two Giant Floppy Fan Ears!
    const ears = [];
    for (const side of [-1, 1]) {
      const earPivot = new THREE.Group();
      earPivot.position.set(side * 0.66, 0.14, -0.06);
      const earMesh = new THREE.Mesh(GEO.sphere, skinMat);
      earMesh.scale.set(0.54, 0.74, 0.14);
      earMesh.position.set(side * 0.34, -0.08, -0.05);
      const earInner = new THREE.Mesh(GEO.sphereLow, earInnerMat);
      earInner.scale.set(0.36, 0.5, 0.08);
      earInner.position.set(side * 0.32, -0.08, 0.04);
      earPivot.add(earMesh, earInner);
      earPivot.rotation.y = side * -0.25;
      head.add(earPivot);
      ears.push(earPivot);
    }

    // Two Gleaming Sweeping Ivory Tusks!
    for (const side of [-1, 1]) {
      const tusk = new THREE.Mesh(GEO.cone, ivoryMat);
      tusk.scale.set(0.11, 0.92, 0.11);
      tusk.position.set(side * 0.36, -0.34, 0.68);
      tusk.rotation.x = 1.18;
      tusk.rotation.z = side * -0.22;
      head.add(tusk);
    }

    // Articulated Curved Elephant Trunk!
    const trunk = new THREE.Group();
    trunk.position.set(0, -0.14, 0.64);
    head.add(trunk);

    const tr1 = new THREE.Mesh(GEO.capsule, skinMat);
    tr1.scale.set(0.32, 0.66, 0.32);
    tr1.position.set(0, -0.4, 0.12);
    tr1.rotation.x = 0.24;
    const tr2 = new THREE.Mesh(GEO.capsule, skinMat);
    tr2.scale.set(0.24, 0.56, 0.24);
    tr2.position.set(0, -0.94, 0.32);
    tr2.rotation.x = 0.62;
    trunk.add(tr1, tr2);

    // Cute swishing tufted tail
    const tail = new THREE.Group();
    tail.position.set(0, 1.52, -1.44);
    body.add(tail);
    const tailRod = new THREE.Mesh(GEO.cyl, skinMat);
    tailRod.scale.set(0.06, 0.72, 0.06);
    tailRod.position.set(0, -0.32, -0.1);
    tailRod.rotation.x = 0.28;
    tail.add(tailRod);

    parts.head = head;
    parts.ears = ears;
    parts.trunk = trunk;
    parts.legs = legs;
    parts.tail = tail;
  } else if (type === 'roman') {
    const base = makeBaseRing(0.5, teamId);
    root.add(base);
    parts.baseRing = base;

    const armorMat = toyMat(0xc8cdd6, 0.32, 0.48);
    const goldMat = toyMat(0xe5b842, 0.28, 0.52);
    const skinMat = toyMat(0xf0c29c, 0.54, 0.0);
    const leatherMat = toyMat(0x7c492d, 0.72, 0.02);

    const legL = new THREE.Mesh(GEO.capsule, skinMat);
    legL.scale.set(0.22, 0.32, 0.22);
    legL.position.set(-0.14, 0.3, 0);
    const legR = legL.clone();
    legR.position.x = 0.14;
    body.add(legL, legR);

    // Team tunic skirt + shiny lorica breastplate
    const skirt = new THREE.Mesh(GEO.cyl, teamMat);
    skirt.scale.set(0.27, 0.32, 0.24);
    skirt.position.y = 0.55;
    body.add(skirt);

    const torso = new THREE.Mesh(GEO.capsule, armorMat);
    torso.scale.set(0.5, 0.42, 0.38);
    torso.position.y = 0.86;
    body.add(torso);

    // Helmet + Iconic Transverse Plume Crest!
    const head = new THREE.Group();
    head.position.set(0, 1.28, 0);
    body.add(head);

    const face = new THREE.Mesh(GEO.sphere, skinMat);
    face.scale.set(0.2, 0.21, 0.2);
    head.add(face);

    const helm = new THREE.Mesh(GEO.sphere, armorMat);
    helm.scale.set(0.24, 0.22, 0.24);
    helm.position.y = 0.06;
    head.add(helm);

    const crest = new THREE.Mesh(GEO.box, teamMat);
    crest.scale.set(0.08, 0.22, 0.44);
    crest.position.set(0, 0.28, 0);
    head.add(crest);

    // Large Scutum Shield (rotates forward when Shield Wall locks!)
    const shieldGroup = new THREE.Group();
    shieldGroup.position.set(-0.32, 0.82, 0.26);
    body.add(shieldGroup);

    const shieldPlate = new THREE.Mesh(GEO.box, teamMat);
    shieldPlate.scale.set(0.56, 0.86, 0.09);
    const shieldRim = new THREE.Mesh(GEO.box, goldMat);
    shieldRim.scale.set(0.6, 0.9, 0.05);
    shieldRim.position.z = -0.01;
    const shieldBoss = new THREE.Mesh(GEO.sphereLow, goldMat);
    shieldBoss.scale.set(0.11, 0.11, 0.08);
    shieldBoss.position.z = 0.06;
    shieldGroup.add(shieldRim, shieldPlate, shieldBoss);

    // Gladius Short Sword
    const swordGroup = new THREE.Group();
    swordGroup.position.set(0.32, 0.84, 0.16);
    body.add(swordGroup);
    const hilt = new THREE.Mesh(GEO.cyl, leatherMat);
    hilt.rotation.x = Math.PI / 2;
    hilt.scale.set(0.04, 0.18, 0.04);
    const blade = new THREE.Mesh(GEO.box, armorMat);
    blade.scale.set(0.06, 0.04, 0.56);
    blade.position.z = 0.34;
    swordGroup.add(hilt, blade);

    parts.head = head;
    parts.legs = [legL, legR];
    parts.shield = shieldGroup;
    parts.sword = swordGroup;
  } else if (type === 'roman_spearman') {
    const base = makeBaseRing(0.48, teamId);
    root.add(base);
    parts.baseRing = base;

    const bronzeMat = toyMat(0xd4a45a, 0.32, 0.45);
    const ironMat = toyMat(0xc8cdd6, 0.28, 0.55);
    const woodMat = toyMat(0x8c5a34, 0.72, 0.02);
    const skinMat = toyMat(0xf0c29c, 0.54, 0.0);

    const legL = new THREE.Mesh(GEO.capsule, skinMat);
    legL.scale.set(0.22, 0.32, 0.22);
    legL.position.set(-0.14, 0.3, 0);
    const legR = legL.clone();
    legR.position.x = 0.14;
    body.add(legL, legR);

    const skirt = new THREE.Mesh(GEO.cyl, teamMat);
    skirt.scale.set(0.26, 0.32, 0.23);
    skirt.position.y = 0.55;
    body.add(skirt);

    const torso = new THREE.Mesh(GEO.capsule, bronzeMat);
    torso.scale.set(0.48, 0.42, 0.36);
    torso.position.y = 0.86;
    body.add(torso);

    const head = new THREE.Group();
    head.position.set(0, 1.28, 0);
    body.add(head);

    const face = new THREE.Mesh(GEO.sphere, skinMat);
    face.scale.set(0.2, 0.21, 0.2);
    head.add(face);

    const helm = new THREE.Mesh(GEO.sphere, bronzeMat);
    helm.scale.set(0.24, 0.22, 0.24);
    helm.position.y = 0.06;
    head.add(helm);

    const crest = new THREE.Mesh(GEO.cone, teamMat);
    crest.scale.set(0.11, 0.34, 0.24);
    crest.position.set(0, 0.3, -0.02);
    head.add(crest);

    // Round bronze-rimmed Roman parma buckler shield
    const shield = new THREE.Mesh(GEO.cyl, teamMat);
    shield.rotation.x = Math.PI / 2;
    shield.scale.set(0.32, 0.07, 0.32);
    shield.position.set(-0.34, 0.84, 0.18);
    body.add(shield);

    const shieldRim = new THREE.Mesh(GEO.torus, bronzeMat);
    shieldRim.scale.set(0.32, 0.32, 0.18);
    shieldRim.position.set(-0.34, 0.84, 0.2);
    body.add(shieldRim);

    // Articulated Spear-Throwing Arm + Long Roman Pilum!
    const spearArm = new THREE.Group();
    spearArm.position.set(0.34, 1.04, 0.06);
    body.add(spearArm);

    const spear = new THREE.Group();
    const shaft = new THREE.Mesh(GEO.cyl, woodMat);
    shaft.rotation.x = Math.PI / 2;
    shaft.scale.set(0.032, 1.45, 0.032);
    shaft.position.z = 0.25;
    const tip = new THREE.Mesh(GEO.cone, ironMat);
    tip.rotation.x = Math.PI / 2;
    tip.scale.set(0.065, 0.36, 0.065);
    tip.position.z = 1.12;
    spear.add(shaft, tip);
    spearArm.add(spear);

    parts.head = head;
    parts.legs = [legL, legR];
    parts.spearArm = spearArm;
    parts.spear = spear;
  } else if (type === 'soldier') {
    const base = makeBaseRing(0.46, teamId);
    root.add(base);
    parts.baseRing = base;

    const uniformMat = toyMat(0x5f7350, 0.62, 0.02);
    const vestMat = toyMat(0x3f4c36, 0.58, 0.04);
    const skinMat = toyMat(0xf2c6a0, 0.52, 0.0);
    const gunMat = toyMat(0x2c3038, 0.35, 0.35);
    const bootMat = toyMat(0x3b312a, 0.7, 0.02);

    const legL = new THREE.Mesh(GEO.capsule, uniformMat);
    legL.scale.set(0.24, 0.34, 0.24);
    legL.position.set(-0.14, 0.32, 0);
    const legR = legL.clone();
    legR.position.x = 0.14;
    body.add(legL, legR);

    for (const lx of [-0.14, 0.14]) {
      const boot = new THREE.Mesh(GEO.sphereLow, bootMat);
      boot.scale.set(0.13, 0.09, 0.17);
      boot.position.set(lx, 0.11, 0.04);
      body.add(boot);
    }

    const torso = new THREE.Mesh(GEO.capsule, uniformMat);
    torso.scale.set(0.5, 0.45, 0.36);
    torso.position.y = 0.78;
    body.add(torso);

    const vest = new THREE.Mesh(GEO.box, vestMat);
    vest.scale.set(0.46, 0.38, 0.34);
    vest.position.set(0, 0.8, 0.01);
    body.add(vest);

    const backpack = new THREE.Mesh(GEO.box, teamMat);
    backpack.scale.set(0.32, 0.34, 0.18);
    backpack.position.set(0, 0.82, -0.22);
    body.add(backpack);

    const head = new THREE.Group();
    head.position.set(0, 1.24, 0);
    body.add(head);

    const face = new THREE.Mesh(GEO.sphere, skinMat);
    face.scale.set(0.2, 0.21, 0.2);
    head.add(face);

    const helmet = new THREE.Mesh(GEO.sphere, uniformMat);
    helmet.scale.set(0.24, 0.2, 0.25);
    helmet.position.set(0, 0.07, -0.01);
    head.add(helmet);

    const band = new THREE.Mesh(GEO.torus, teamMat);
    band.rotation.x = Math.PI / 2;
    band.scale.set(0.23, 0.23, 0.2);
    band.position.set(0, 0.04, 0);
    head.add(band);

    const weaponGroup = new THREE.Group();
    weaponGroup.position.set(0.22, 0.84, 0.18);
    body.add(weaponGroup);

    const receiver = new THREE.Mesh(GEO.box, gunMat);
    receiver.scale.set(0.09, 0.12, 0.44);
    receiver.position.set(0, 0, 0.15);
    weaponGroup.add(receiver);

    const barrel = new THREE.Mesh(GEO.cyl, gunMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.scale.set(0.032, 0.42, 0.032);
    barrel.position.set(0, 0.02, 0.5);
    weaponGroup.add(barrel);

    const mag = new THREE.Mesh(GEO.box, gunMat);
    mag.scale.set(0.06, 0.18, 0.08);
    mag.position.set(0, -0.11, 0.22);
    mag.rotation.x = 0.22;
    weaponGroup.add(mag);

    const stock = new THREE.Mesh(GEO.box, gunMat);
    stock.scale.set(0.075, 0.12, 0.22);
    stock.position.set(0, -0.02, -0.14);
    weaponGroup.add(stock);

    const muzzleFlash = new THREE.Mesh(GEO.sphereLow, new THREE.MeshBasicMaterial({ color: 0xffe46b }));
    muzzleFlash.scale.set(0.14, 0.14, 0.22);
    muzzleFlash.position.set(0, 0.02, 0.76);
    muzzleFlash.visible = false;
    muzzleFlash.userData.noShadow = true;
    weaponGroup.add(muzzleFlash);

    parts.head = head;
    parts.legs = [legL, legR];
    parts.weapon = weaponGroup;
    parts.muzzleFlash = muzzleFlash;
  } else if (type === 'flamethrower') {
    const base = makeBaseRing(0.5, teamId);
    root.add(base);
    parts.baseRing = base;

    const coatMat = toyMat(0x7a7254, 0.68, 0.02);
    const helmMat = toyMat(0x4e5840, 0.55, 0.1);
    const tankMat = toyMat(0xc93b2b, 0.34, 0.28);
    const steelMat = toyMat(0x3a3f47, 0.38, 0.4);
    const skinMat = toyMat(0xf0c29c, 0.54, 0.0);

    const legL = new THREE.Mesh(GEO.capsule, coatMat);
    legL.scale.set(0.24, 0.34, 0.24);
    legL.position.set(-0.14, 0.32, 0);
    const legR = legL.clone();
    legR.position.x = 0.14;
    body.add(legL, legR);

    const torso = new THREE.Mesh(GEO.capsule, coatMat);
    torso.scale.set(0.52, 0.46, 0.38);
    torso.position.y = 0.8;
    body.add(torso);

    // Twin iconic pressurized fuel tanks on back!
    for (const side of [-0.13, 0.13]) {
      const tank = new THREE.Mesh(GEO.capsule, tankMat);
      tank.scale.set(0.22, 0.42, 0.22);
      tank.position.set(side, 0.88, -0.28);
      body.add(tank);
    }
    const tankBand = new THREE.Mesh(GEO.box, teamMat);
    tankBand.scale.set(0.46, 0.12, 0.24);
    tankBand.position.set(0, 0.88, -0.28);
    body.add(tankBand);

    // WWII wide-brimmed helmet + gas-mask-like visor
    const head = new THREE.Group();
    head.position.set(0, 1.26, 0);
    body.add(head);

    const face = new THREE.Mesh(GEO.sphere, skinMat);
    face.scale.set(0.2, 0.21, 0.2);
    head.add(face);

    const helm = new THREE.Mesh(GEO.sphere, helmMat);
    helm.scale.set(0.27, 0.2, 0.28);
    helm.position.set(0, 0.09, 0);
    head.add(helm);

    const brim = new THREE.Mesh(GEO.cyl, teamMat);
    brim.scale.set(0.31, 0.04, 0.32);
    brim.position.set(0, 0.05, 0);
    head.add(brim);

    // Flame wand + glowing pilot light
    const weaponGroup = new THREE.Group();
    weaponGroup.position.set(0.24, 0.82, 0.18);
    body.add(weaponGroup);

    const wand = new THREE.Mesh(GEO.cyl, steelMat);
    wand.rotation.x = Math.PI / 2;
    wand.scale.set(0.055, 0.78, 0.055);
    wand.position.set(0, 0, 0.34);
    weaponGroup.add(wand);

    const nozzle = new THREE.Mesh(GEO.cyl, tankMat);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.scale.set(0.075, 0.16, 0.075);
    nozzle.position.set(0, 0, 0.74);
    weaponGroup.add(nozzle);

    const pilotFlame = new THREE.Mesh(GEO.sphereLow, new THREE.MeshBasicMaterial({ color: 0xff9b26 }));
    pilotFlame.scale.set(0.09, 0.12, 0.09);
    pilotFlame.position.set(0, 0.05, 0.86);
    pilotFlame.userData.noShadow = true;
    weaponGroup.add(pilotFlame);

    parts.head = head;
    parts.legs = [legL, legR];
    parts.weapon = weaponGroup;
    parts.pilotFlame = pilotFlame;
  } else if (type === 'tank') {
    const base = makeBaseRing(1.64, teamId);
    root.add(base);
    parts.baseRing = base;

    const hullMat = toyMat(0x5c734b, 0.48, 0.24);
    const hullDarkMat = toyMat(0x435436, 0.54, 0.22);
    const trackMat = toyMat(0x25292e, 0.78, 0.08);
    const treadRibMat = toyMat(0x3a4048, 0.62, 0.22);
    const wheelRimMat = toyMat(0x4d5e41, 0.5, 0.22);
    const steelMat = toyMat(0x3e454f, 0.36, 0.52);
    const hubMat = toyMat(0x8c96a0, 0.34, 0.58);
    const woodMat = toyMat(0x87623d, 0.68, 0.04);
    const headlightMat = new THREE.MeshBasicMaterial({ color: 0xfff0b3 });
    const slitMat = toyMat(0x16191e, 0.25, 0.3);

    // --- DETAILED CATERPILLAR TRACK PODS (Left & Right) ---
    for (const side of [-1, 1]) {
      const sx = side * 0.94;

      // Main track belt loop + rounded front/rear sprocket ends
      const trackBody = new THREE.Mesh(GEO.box, trackMat);
      trackBody.scale.set(0.5, 0.54, 2.15);
      trackBody.position.set(sx, 0.34, 0);
      body.add(trackBody);

      for (const endZ of [-1.06, 1.06]) {
        const endRoll = new THREE.Mesh(GEO.cyl, trackMat);
        endRoll.rotation.z = Math.PI / 2;
        endRoll.scale.set(0.27, 0.5, 0.27);
        endRoll.position.set(sx, 0.35, endZ);
        body.add(endRoll);

        // Front drive sprocket / rear idler wheel with metallic hub
        const sprocket = new THREE.Mesh(GEO.cyl, steelMat);
        sprocket.rotation.z = Math.PI / 2;
        sprocket.scale.set(0.2, 0.54, 0.2);
        sprocket.position.set(sx, 0.37, endZ);
        body.add(sprocket);

        const sHub = new THREE.Mesh(GEO.cyl, hubMat);
        sHub.rotation.z = Math.PI / 2;
        sHub.scale.set(0.085, 0.57, 0.085);
        sHub.position.set(sx, 0.37, endZ);
        body.add(sHub);
      }

      // 4 recessed road wheels with olive rims + steel hubs
      for (const wz of [-0.72, -0.24, 0.24, 0.72]) {
        const wheel = new THREE.Mesh(GEO.cyl, wheelRimMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.scale.set(0.21, 0.54, 0.21);
        wheel.position.set(sx, 0.28, wz);
        body.add(wheel);

        const hub = new THREE.Mesh(GEO.cyl, hubMat);
        hub.rotation.z = Math.PI / 2;
        hub.scale.set(0.085, 0.57, 0.085);
        hub.position.set(sx, 0.28, wz);
        body.add(hub);
      }

      // Armored upper mudguard fenders + side armor skirt with team stripe
      const fender = new THREE.Mesh(GEO.box, hullDarkMat);
      fender.scale.set(0.58, 0.1, 2.58);
      fender.position.set(sx, 0.67, 0);
      body.add(fender);

      const frontFlap = new THREE.Mesh(GEO.box, hullDarkMat);
      frontFlap.scale.set(0.56, 0.18, 0.12);
      frontFlap.position.set(sx, 0.59, 1.32);
      frontFlap.rotation.x = -0.32;
      body.add(frontFlap);

      const sideSkirt = new THREE.Mesh(GEO.box, hullMat);
      sideSkirt.scale.set(0.07, 0.22, 2.24);
      sideSkirt.position.set(side * 1.22, 0.55, 0);
      body.add(sideSkirt);

      // Subtle team-colored armor marking stripe along the side skirt
      const skirtStripe = new THREE.Mesh(GEO.box, teamMat);
      skirtStripe.scale.set(0.085, 0.075, 0.85);
      skirtStripe.position.set(side * 1.22, 0.56, 0.35);
      body.add(skirtStripe);
    }

    // --- SCULPTED ARMORED HULL ---
    const lowerHull = new THREE.Mesh(GEO.box, hullDarkMat);
    lowerHull.scale.set(1.42, 0.46, 2.34);
    lowerHull.position.set(0, 0.54, 0);
    body.add(lowerHull);

    const upperHull = new THREE.Mesh(GEO.box, hullMat);
    upperHull.scale.set(1.56, 0.42, 2.02);
    upperHull.position.set(0, 0.88, -0.06);
    body.add(upperHull);

    // Sloped front glacis armor plate
    const glacis = new THREE.Mesh(GEO.box, hullMat);
    glacis.scale.set(1.54, 0.34, 0.72);
    glacis.position.set(0, 0.78, 1.04);
    glacis.rotation.x = 0.52;
    body.add(glacis);

    // Team armor badge plate on front glacis
    const glacisBadge = new THREE.Mesh(GEO.box, teamMat);
    glacisBadge.scale.set(0.56, 0.06, 0.34);
    glacisBadge.position.set(0, 0.9, 1.08);
    glacisBadge.rotation.x = 0.52;
    body.add(glacisBadge);

    // Driver armored viewport visor + bow hull machine gun
    const driverVisor = new THREE.Mesh(GEO.box, hullDarkMat);
    driverVisor.scale.set(0.36, 0.12, 0.16);
    driverVisor.position.set(-0.38, 1.02, 0.92);
    body.add(driverVisor);

    const visorSlit = new THREE.Mesh(GEO.box, slitMat);
    visorSlit.scale.set(0.28, 0.045, 0.17);
    visorSlit.position.set(-0.38, 1.02, 0.93);
    body.add(visorSlit);

    const bowMount = new THREE.Mesh(GEO.sphereLow, steelMat);
    bowMount.scale.set(0.11, 0.11, 0.11);
    bowMount.position.set(0.42, 0.9, 1.14);
    body.add(bowMount);

    const bowMg = new THREE.Mesh(GEO.cyl, steelMat);
    bowMg.rotation.x = Math.PI / 2;
    bowMg.scale.set(0.032, 0.38, 0.032);
    bowMg.position.set(0.42, 0.9, 1.32);
    body.add(bowMg);

    // Twin warm glowing front headlights + steel tow hooks
    for (const side of [-1, 1]) {
      const lampHousing = new THREE.Mesh(GEO.cyl, hullDarkMat);
      lampHousing.rotation.x = Math.PI / 2;
      lampHousing.scale.set(0.095, 0.14, 0.095);
      lampHousing.position.set(side * 0.88, 0.8, 1.12);
      body.add(lampHousing);

      const lampLens = new THREE.Mesh(GEO.sphereLow, headlightMat);
      lampLens.scale.set(0.075, 0.075, 0.04);
      lampLens.position.set(side * 0.88, 0.8, 1.19);
      lampLens.userData.noShadow = true;
      body.add(lampLens);

      const towHook = new THREE.Mesh(GEO.torus, steelMat);
      towHook.scale.set(0.07, 0.07, 0.07);
      towHook.position.set(side * 0.54, 0.54, 1.32);
      body.add(towHook);
    }

    // Rear engine louvers, exhaust pipes & twin strapped reserve fuel drums!
    for (const side of [-0.36, 0.36]) {
      const grill = new THREE.Mesh(GEO.box, slitMat);
      grill.scale.set(0.52, 0.05, 0.44);
      grill.position.set(side, 1.1, -0.78);
      body.add(grill);

      const exhaust = new THREE.Mesh(GEO.cyl, treadRibMat);
      exhaust.rotation.x = Math.PI / 2;
      exhaust.scale.set(0.07, 0.34, 0.07);
      exhaust.position.set(side * 1.3, 0.82, -1.16);
      body.add(exhaust);

      const fuelDrum = new THREE.Mesh(GEO.cyl, hullDarkMat);
      fuelDrum.rotation.z = Math.PI / 2;
      fuelDrum.scale.set(0.16, 0.54, 0.16);
      fuelDrum.position.set(side * 1.18, 0.92, -1.24);
      body.add(fuelDrum);
    }

    // Side wooden stowage crate on left fender
    const stowCrate = new THREE.Mesh(GEO.box, woodMat);
    stowCrate.scale.set(0.32, 0.22, 0.56);
    stowCrate.position.set(-0.96, 0.83, -0.42);
    body.add(stowCrate);

    // --- INDEPENDENTLY ROTATING CAST-ARMOR TURRET ---
    const turret = new THREE.Group();
    turret.position.set(0, 1.12, -0.02);
    body.add(turret);

    // Turret collar ring
    const turretRing = new THREE.Mesh(GEO.cyl, hullDarkMat);
    turretRing.scale.set(0.76, 0.12, 0.76);
    turretRing.position.y = 0.04;
    turret.add(turretRing);

    // Sculpted cast-steel turret body + rear bustle stowage box
    const turretCore = new THREE.Mesh(GEO.sphere, hullMat);
    turretCore.scale.set(0.76, 0.44, 0.84);
    turretCore.position.set(0, 0.28, 0.02);
    turret.add(turretCore);

    const turretTop = new THREE.Mesh(GEO.cyl, hullMat);
    turretTop.scale.set(0.62, 0.18, 0.68);
    turretTop.position.set(0, 0.48, -0.02);
    turret.add(turretTop);

    const bustle = new THREE.Mesh(GEO.box, hullDarkMat);
    bustle.scale.set(0.84, 0.36, 0.48);
    bustle.position.set(0, 0.34, -0.74);
    turret.add(bustle);

    // Side turret team emblems + smoke grenade dischargers!
    for (const side of [-1, 1]) {
      const emblem = new THREE.Mesh(GEO.box, teamMat);
      emblem.scale.set(0.08, 0.2, 0.44);
      emblem.position.set(side * 0.72, 0.32, -0.04);
      emblem.rotation.z = -side * 0.18;
      turret.add(emblem);

      for (const gz of [0.22, 0.36]) {
        const smokeTube = new THREE.Mesh(GEO.cyl, steelMat);
        smokeTube.scale.set(0.042, 0.18, 0.042);
        smokeTube.position.set(side * 0.72, 0.38, gz);
        smokeTube.rotation.z = -side * 0.55;
        smokeTube.rotation.x = 0.4;
        turret.add(smokeTube);
      }
    }

    // Commander's raised cupola + team hatch cover + roof pintle machine gun
    const cupola = new THREE.Mesh(GEO.cyl, hullDarkMat);
    cupola.scale.set(0.28, 0.16, 0.28);
    cupola.position.set(-0.2, 0.62, -0.14);
    turret.add(cupola);

    const hatchLid = new THREE.Mesh(GEO.cyl, teamMat);
    hatchLid.scale.set(0.24, 0.06, 0.24);
    hatchLid.position.set(-0.2, 0.72, -0.14);
    turret.add(hatchLid);

    // Roof-mounted pintle MG on cupola
    const mgPost = new THREE.Mesh(GEO.cyl, steelMat);
    mgPost.scale.set(0.025, 0.18, 0.025);
    mgPost.position.set(0.24, 0.64, 0.04);
    turret.add(mgPost);

    const mgBody = new THREE.Mesh(GEO.box, steelMat);
    mgBody.scale.set(0.08, 0.09, 0.26);
    mgBody.position.set(0.24, 0.75, 0.12);
    turret.add(mgBody);

    const mgBarrel = new THREE.Mesh(GEO.cyl, steelMat);
    mgBarrel.rotation.x = Math.PI / 2;
    mgBarrel.scale.set(0.022, 0.42, 0.022);
    mgBarrel.position.set(0.24, 0.76, 0.42);
    turret.add(mgBarrel);

    // Slender whip radio antenna with tiny team pennant
    const antenna = new THREE.Mesh(GEO.cyl, steelMat);
    antenna.scale.set(0.014, 1.05, 0.014);
    antenna.position.set(0.38, 1.02, -0.68);
    antenna.rotation.x = -0.12;
    turret.add(antenna);

    const pennant = new THREE.Mesh(GEO.box, teamMat);
    pennant.scale.set(0.02, 0.12, 0.22);
    pennant.position.set(0.38, 1.46, -0.84);
    turret.add(pennant);

    // Heavy Armored Gun Mantlet
    const mantlet = new THREE.Mesh(GEO.box, hullDarkMat);
    mantlet.scale.set(0.62, 0.34, 0.32);
    mantlet.position.set(0, 0.32, 0.72);
    turret.add(mantlet);

    // Recoiling Main Cannon Barrel Group (bore evacuator + slotted muzzle brake + muzzle flash!)
    const barrelGroup = new THREE.Group();
    barrelGroup.position.set(0, 0.32, 0.62);
    turret.add(barrelGroup);

    const barrelCollar = new THREE.Mesh(GEO.cyl, hullMat);
    barrelCollar.rotation.x = Math.PI / 2;
    barrelCollar.scale.set(0.14, 0.32, 0.14);
    barrelCollar.position.z = 0.26;
    barrelGroup.add(barrelCollar);

    const barrel = new THREE.Mesh(GEO.cyl, steelMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.scale.set(0.095, 1.72, 0.095);
    barrel.position.z = 0.88;
    barrelGroup.add(barrel);

    // Mid-barrel bore evacuator / fume extractor bulge
    const evacuator = new THREE.Mesh(GEO.cyl, hullDarkMat);
    evacuator.rotation.x = Math.PI / 2;
    evacuator.scale.set(0.135, 0.34, 0.135);
    evacuator.position.z = 0.96;
    barrelGroup.add(evacuator);

    // Heavy slotted muzzle brake
    const muzzleBrake = new THREE.Mesh(GEO.box, trackMat);
    muzzleBrake.scale.set(0.24, 0.21, 0.3);
    muzzleBrake.position.z = 1.72;
    barrelGroup.add(muzzleBrake);

    const muzzleTip = new THREE.Mesh(GEO.cyl, slitMat);
    muzzleTip.rotation.x = Math.PI / 2;
    muzzleTip.scale.set(0.08, 0.06, 0.08);
    muzzleTip.position.z = 1.87;
    barrelGroup.add(muzzleTip);

    const muzzleFlash = new THREE.Mesh(GEO.sphereLow, new THREE.MeshBasicMaterial({ color: 0xffc847 }));
    muzzleFlash.scale.set(0.48, 0.48, 0.66);
    muzzleFlash.position.z = 2.04;
    muzzleFlash.visible = false;
    muzzleFlash.userData.noShadow = true;
    barrelGroup.add(muzzleFlash);

    parts.turret = turret;
    parts.barrelGroup = barrelGroup;
    parts.muzzleFlash = muzzleFlash;
  } else if (type === 'terminator') {
    const base = makeBaseRing(0.66, teamId);
    root.add(base);
    parts.baseRing = base;

    const chromeMat = toyMat(0xcbd3de, 0.22, 0.75);
    const darkSteelMat = toyMat(0x464e5a, 0.34, 0.65);
    const redEyeMat = new THREE.MeshBasicMaterial({ color: 0xff192c });
    const coreMat = new THREE.MeshBasicMaterial({ color: team.colorInt });

    // Heavy hydraulic chrome legs
    const legL = new THREE.Mesh(GEO.capsule, darkSteelMat);
    legL.scale.set(0.28, 0.44, 0.28);
    legL.position.set(-0.2, 0.38, 0);
    const legR = legL.clone();
    legR.position.x = 0.2;
    body.add(legL, legR);

    for (const side of [-0.2, 0.2]) {
      const knee = new THREE.Mesh(GEO.sphereLow, chromeMat);
      knee.scale.set(0.14, 0.14, 0.14);
      knee.position.set(side, 0.38, 0.08);
      body.add(knee);
    }

    // Armored Endoskeleton Ribcage & Glowing Power Core
    const torso = new THREE.Mesh(GEO.box, chromeMat);
    torso.scale.set(0.68, 0.62, 0.42);
    torso.position.y = 0.96;
    body.add(torso);

    const core = new THREE.Mesh(GEO.sphereLow, coreMat);
    core.scale.set(0.16, 0.16, 0.08);
    core.position.set(0, 0.98, 0.22);
    core.userData.noShadow = true;
    body.add(core);

    for (const side of [-1, 1]) {
      const pauldron = new THREE.Mesh(GEO.sphere, chromeMat);
      pauldron.scale.set(0.22, 0.2, 0.24);
      pauldron.position.set(side * 0.42, 1.18, 0);
      body.add(pauldron);

      const stripe = new THREE.Mesh(GEO.box, teamMat);
      stripe.scale.set(0.12, 0.06, 0.26);
      stripe.position.set(side * 0.42, 1.32, 0);
      body.add(stripe);
    }

    // Menacing Chrome Terminator Skull + Glowing Red Eyes!
    const head = new THREE.Group();
    head.position.set(0, 1.48, 0.02);
    body.add(head);

    const skull = new THREE.Mesh(GEO.sphere, chromeMat);
    skull.scale.set(0.24, 0.27, 0.24);
    head.add(skull);

    const jaw = new THREE.Mesh(GEO.box, darkSteelMat);
    jaw.scale.set(0.26, 0.12, 0.22);
    jaw.position.set(0, -0.14, 0.06);
    head.add(jaw);

    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(GEO.sphereLow, redEyeMat);
      eye.scale.set(0.055, 0.04, 0.045);
      eye.position.set(side * 0.09, 0.03, 0.21);
      eye.userData.noShadow = true;
      head.add(eye);
    }

    // Heavy Futuristic Plasma Blaster Arm
    const weapon = new THREE.Group();
    weapon.position.set(0.42, 0.96, 0.18);
    body.add(weapon);

    const gunBody = new THREE.Mesh(GEO.box, darkSteelMat);
    gunBody.scale.set(0.16, 0.2, 0.72);
    gunBody.position.z = 0.28;
    weapon.add(gunBody);

    const plasmaRail = new THREE.Mesh(GEO.box, redEyeMat);
    plasmaRail.scale.set(0.06, 0.06, 0.62);
    plasmaRail.position.set(0, 0.08, 0.34);
    plasmaRail.userData.noShadow = true;
    weapon.add(plasmaRail);

    const muzzleFlash = new THREE.Mesh(GEO.sphereLow, new THREE.MeshBasicMaterial({ color: 0xff3b7d }));
    muzzleFlash.scale.set(0.22, 0.22, 0.3);
    muzzleFlash.position.set(0, 0.02, 0.76);
    muzzleFlash.visible = false;
    muzzleFlash.userData.noShadow = true;
    weapon.add(muzzleFlash);

    const leftArm = new THREE.Mesh(GEO.capsule, chromeMat);
    leftArm.scale.set(0.22, 0.44, 0.22);
    leftArm.position.set(-0.44, 0.88, 0.1);
    leftArm.rotation.x = 0.35;
    body.add(leftArm);

    // Twin chrome Jetpack Thrusters + blazing flame cones (visible during short jetpack flights!)
    const jetpack = new THREE.Group();
    jetpack.position.set(0, 0.96, -0.28);
    body.add(jetpack);
    const jetpackFlames = [];
    const jetFlameMatOuter = new THREE.MeshBasicMaterial({ color: 0x38d9ff, transparent: true, opacity: 0.88 });
    const jetFlameMatCore = new THREE.MeshBasicMaterial({ color: 0xfff59d });
    for (const side of [-0.16, 0.16]) {
      const pod = new THREE.Mesh(GEO.capsule, darkSteelMat);
      pod.scale.set(0.14, 0.32, 0.14);
      pod.position.set(side, 0, 0);
      const nozzle = new THREE.Mesh(GEO.cyl, chromeMat);
      nozzle.scale.set(0.09, 0.12, 0.09);
      nozzle.position.set(side, -0.24, 0);
      jetpack.add(pod, nozzle);

      const flameGroup = new THREE.Group();
      flameGroup.position.set(side, -0.32, 0);
      const fOuter = new THREE.Mesh(GEO.cone, jetFlameMatOuter);
      fOuter.rotation.x = Math.PI;
      fOuter.scale.set(0.11, 0.52, 0.11);
      fOuter.position.y = -0.24;
      fOuter.userData.noShadow = true;
      const fCore = new THREE.Mesh(GEO.cone, jetFlameMatCore);
      fCore.rotation.x = Math.PI;
      fCore.scale.set(0.06, 0.34, 0.06);
      fCore.position.y = -0.16;
      fCore.userData.noShadow = true;
      flameGroup.add(fOuter, fCore);
      flameGroup.visible = false;
      jetpack.add(flameGroup);
      jetpackFlames.push(flameGroup);
    }

    parts.head = head;
    parts.legs = [legL, legR];
    parts.weapon = weapon;
    parts.leftArm = leftArm;
    parts.muzzleFlash = muzzleFlash;
    parts.jetpackFlames = jetpackFlames;
  } else if (type === 'unicorn') {
    const base = makeBaseRing(0.76, teamId);
    root.add(base);
    parts.baseRing = base;

    const coatMat = toyMat(0xfffaf6, 0.34, 0.04);
    const hoofMat = toyMat(0xe8c78a, 0.4, 0.12);
    const hornMat = toyMat(0xffd24c, 0.22, 0.38, { emissive: 0x442a00, emissiveIntensity: 0.25 });
    const maneColors = [0xff5e7e, 0xffb347, 0xffee66, 0x6ce596, 0x6bc5ff, 0xc37bff];

    const torso = new THREE.Mesh(GEO.capsule, coatMat);
    torso.rotation.x = Math.PI / 2;
    torso.scale.set(0.76, 0.85, 0.72);
    torso.position.set(0, 0.86, 0);
    body.add(torso);

    const saddle = new THREE.Mesh(GEO.box, teamMat);
    saddle.scale.set(0.8, 0.38, 0.56);
    saddle.position.set(0, 0.96, -0.02);
    body.add(saddle);

    const legs = [];
    for (const [lx, lz] of [[-0.24, 0.42], [0.24, 0.42], [-0.24, -0.42], [0.24, -0.42]]) {
      const legGroup = new THREE.Group();
      legGroup.position.set(lx, 0.68, lz);
      const legMesh = new THREE.Mesh(GEO.cyl, coatMat);
      legMesh.scale.set(0.11, 0.58, 0.11);
      legMesh.position.y = -0.26;
      const hoof = new THREE.Mesh(GEO.cyl, hoofMat);
      hoof.scale.set(0.12, 0.12, 0.12);
      hoof.position.y = -0.56;
      legGroup.add(legMesh, hoof);
      body.add(legGroup);
      legs.push(legGroup);
    }

    const neckGroup = new THREE.Group();
    neckGroup.position.set(0, 1.02, 0.56);
    body.add(neckGroup);

    const neck = new THREE.Mesh(GEO.capsule, coatMat);
    neck.scale.set(0.4, 0.46, 0.4);
    neck.position.set(0, 0.32, 0.14);
    neck.rotation.x = 0.4;
    neckGroup.add(neck);

    const headMesh = new THREE.Mesh(GEO.sphere, coatMat);
    headMesh.scale.set(0.24, 0.22, 0.36);
    headMesh.position.set(0, 0.62, 0.35);
    headMesh.rotation.x = 0.22;
    neckGroup.add(headMesh);

    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(GEO.cone, coatMat);
      ear.scale.set(0.07, 0.18, 0.07);
      ear.position.set(side * 0.13, 0.82, 0.24);
      ear.rotation.z = side * -0.25;
      neckGroup.add(ear);
    }

    const horn = new THREE.Mesh(GEO.cone, hornMat);
    horn.scale.set(0.085, 0.72, 0.085);
    horn.position.set(0, 0.86, 0.62);
    horn.rotation.x = 0.82;
    neckGroup.add(horn);

    maneColors.forEach((hex, idx) => {
      const tuft = new THREE.Mesh(GEO.sphereLow, toyMat(hex, 0.42, 0.02));
      tuft.scale.set(0.11, 0.12, 0.11);
      tuft.position.set(0, 0.76 - idx * 0.11, 0.15 - idx * 0.06);
      neckGroup.add(tuft);
    });

    const tailGroup = new THREE.Group();
    tailGroup.position.set(0, 0.92, -0.72);
    body.add(tailGroup);
    maneColors.slice(0, 4).forEach((hex, idx) => {
      const tuft = new THREE.Mesh(GEO.sphereLow, toyMat(hex, 0.42, 0.02));
      tuft.scale.set(0.12, 0.14, 0.14);
      tuft.position.set(0, -idx * 0.11, -0.08 - idx * 0.07);
      tailGroup.add(tuft);
    });

    parts.head = neckGroup;
    parts.legs = legs;
    parts.tail = tailGroup;
  } else if (type === 'zombie') {
    const base = makeBaseRing(0.46, teamId);
    root.add(base);
    parts.baseRing = base;

    const skinMat = toyMat(0x7fb86a, 0.64, 0.02);
    const darkSkinMat = toyMat(0x639952, 0.66, 0.02);
    const pantsMat = toyMat(0x474a57, 0.75, 0.0);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xeaff78 });

    const legL = new THREE.Mesh(GEO.capsule, pantsMat);
    legL.scale.set(0.24, 0.34, 0.24);
    legL.position.set(-0.14, 0.3, 0);
    const legR = legL.clone();
    legR.position.x = 0.14;
    body.add(legL, legR);

    const torso = new THREE.Mesh(GEO.capsule, teamMat);
    torso.scale.set(0.48, 0.46, 0.36);
    torso.position.set(0, 0.76, 0.04);
    torso.rotation.x = 0.22;
    body.add(torso);

    const head = new THREE.Group();
    head.position.set(0, 1.18, 0.12);
    head.rotation.z = 0.16;
    body.add(head);

    const skull = new THREE.Mesh(GEO.sphere, skinMat);
    skull.scale.set(0.23, 0.24, 0.23);
    head.add(skull);

    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(GEO.sphereLow, eyeMat);
      eye.scale.set(0.045, 0.045, 0.045);
      eye.position.set(side * 0.08, 0.03, 0.2);
      eye.userData.noShadow = true;
      head.add(eye);
    }

    const armL = new THREE.Mesh(GEO.capsule, darkSkinMat);
    armL.scale.set(0.18, 0.38, 0.18);
    armL.position.set(-0.27, 0.92, 0.3);
    armL.rotation.x = Math.PI * 0.46;

    const armR = armL.clone();
    armR.position.x = 0.27;
    armR.rotation.x = Math.PI * 0.42;
    body.add(armL, armR);

    parts.head = head;
    parts.legs = [legL, legR];
    parts.arms = [armL, armR];
  } else if (type === 'trex') {
    const base = makeBaseRing(1.52, teamId);
    root.add(base);
    parts.baseRing = base;

    const bodyMat = toyMat(0x63984d, 0.5, 0.04);
    const bellyMat = toyMat(0xd6c78d, 0.58, 0.02);
    const ridgeMat = toyMat(0x416b35, 0.52, 0.04);
    const toothMat = toyMat(0xffffff, 0.25, 0.05);
    const eyeMat = toyMat(0xffd038, 0.2, 0.1);

    const legL = new THREE.Group();
    legL.position.set(-0.62, 1.35, -0.1);
    const thighL = new THREE.Mesh(GEO.capsule, bodyMat);
    thighL.scale.set(0.68, 0.72, 0.8);
    thighL.position.y = -0.35;
    const shinL = new THREE.Mesh(GEO.cyl, bodyMat);
    shinL.scale.set(0.28, 0.75, 0.32);
    shinL.position.set(0, -0.88, -0.08);
    const footL = new THREE.Mesh(GEO.box, bodyMat);
    footL.scale.set(0.68, 0.26, 0.92);
    footL.position.set(0, -1.2, 0.18);
    legL.add(thighL, shinL, footL);

    const legR = legL.clone();
    legR.position.x = 0.62;
    body.add(legL, legR);

    const torso = new THREE.Mesh(GEO.capsule, bodyMat);
    torso.rotation.x = Math.PI * 0.34;
    torso.scale.set(1.55, 1.65, 1.55);
    torso.position.set(0, 1.85, 0.05);
    body.add(torso);

    const belly = new THREE.Mesh(GEO.sphere, bellyMat);
    belly.scale.set(0.84, 0.98, 1.08);
    belly.position.set(0, 1.6, 0.36);
    body.add(belly);

    const collar = new THREE.Mesh(GEO.torus, teamMat);
    collar.scale.set(0.64, 0.64, 0.72);
    collar.rotation.x = Math.PI * 0.42;
    collar.position.set(0, 2.52, 0.56);
    body.add(collar);

    for (let i = 0; i < 4; i++) {
      const ridge = new THREE.Mesh(GEO.sphereLow, ridgeMat);
      ridge.scale.set(0.22, 0.24, 0.28);
      ridge.position.set(0, 2.55 - i * 0.24, 0.35 - i * 0.52);
      body.add(ridge);
    }

    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(GEO.capsule, bodyMat);
      arm.scale.set(0.22, 0.32, 0.22);
      arm.position.set(side * 0.64, 1.88, 0.92);
      arm.rotation.x = 0.85;
      arm.rotation.z = side * -0.25;
      body.add(arm);
    }

    const tail = new THREE.Group();
    tail.position.set(0, 1.55, -0.95);
    body.add(tail);
    const tailSeg1 = new THREE.Mesh(GEO.cone, bodyMat);
    tailSeg1.rotation.x = -Math.PI * 0.54;
    tailSeg1.scale.set(0.66, 2.4, 0.66);
    tailSeg1.position.set(0, 0.1, -1.1);
    tail.add(tailSeg1);

    const head = new THREE.Group();
    head.position.set(0, 2.92, 0.96);
    body.add(head);

    const cranium = new THREE.Mesh(GEO.sphere, bodyMat);
    cranium.scale.set(0.62, 0.52, 0.68);
    cranium.position.set(0, 0.28, 0.14);
    head.add(cranium);

    const snout = new THREE.Mesh(GEO.capsule, bodyMat);
    snout.rotation.x = Math.PI / 2;
    snout.scale.set(0.86, 0.72, 0.78);
    snout.position.set(0, 0.22, 0.72);
    head.add(snout);

    const pupilMat = toyMat(0x1b1e23, 0.2, 0.1);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(GEO.sphereLow, eyeMat);
      eye.scale.set(0.15, 0.15, 0.15);
      eye.position.set(side * 0.48, 0.46, 0.32);
      head.add(eye);

      const pupil = new THREE.Mesh(GEO.sphereLow, pupilMat);
      pupil.scale.set(0.075, 0.085, 0.075);
      pupil.position.set(side * 0.57, 0.46, 0.38);
      head.add(pupil);

      const nostril = new THREE.Mesh(GEO.sphereLow, ridgeMat);
      nostril.scale.set(0.06, 0.05, 0.06);
      nostril.position.set(side * 0.22, 0.38, 1.15);
      head.add(nostril);
    }

    for (const side of [-1, 1]) {
      for (const tz of [0.5, 0.78, 1.04]) {
        const tooth = new THREE.Mesh(GEO.cone, toothMat);
        tooth.scale.set(0.075, 0.2, 0.075);
        tooth.rotation.x = Math.PI;
        tooth.position.set(side * 0.32, -0.1, tz);
        head.add(tooth);
      }
    }

    const lowerJaw = new THREE.Group();
    lowerJaw.position.set(0, -0.1, 0.04);
    head.add(lowerJaw);

    const jawMesh = new THREE.Mesh(GEO.capsule, bellyMat);
    jawMesh.rotation.x = Math.PI / 2;
    jawMesh.scale.set(0.7, 0.65, 0.4);
    jawMesh.position.set(0, -0.08, 0.6);
    lowerJaw.add(jawMesh);

    parts.head = head;
    parts.lowerJaw = lowerJaw;
    parts.legs = [legL, legR];
    parts.tail = tail;
  } else if (type === 'cyclops') {
    const base = makeBaseRing(1.42, teamId);
    root.add(base);
    parts.baseRing = base;

    const skinMat = toyMat(0xd48e66, 0.56, 0.02);
    const leatherMat = toyMat(0x6e4328, 0.74, 0.02);
    const woodMat = toyMat(0x8a5b36, 0.78, 0.02);
    const rockMat = toyMat(0x969188, 0.8, 0.04);
    const whiteMat = toyMat(0xffffff, 0.2, 0.05);
    const irisMat = toyMat(0xff9f2e, 0.2, 0.1);
    const pupilMat = toyMat(0x18191e, 0.2, 0.1);

    // Towering stout legs
    const legL = new THREE.Group();
    legL.position.set(-0.5, 1.15, 0);
    const legLMesh = new THREE.Mesh(GEO.capsule, skinMat);
    legLMesh.scale.set(0.66, 0.82, 0.66);
    legLMesh.position.y = -0.5;
    legL.add(legLMesh);
    const legR = legL.clone();
    legR.position.x = 0.5;
    body.add(legL, legR);

    // Massive barrel torso + team tunic & leather strap
    const tunic = new THREE.Mesh(GEO.cyl, teamMat);
    tunic.scale.set(0.95, 0.78, 0.86);
    tunic.position.y = 1.25;
    body.add(tunic);

    const torso = new THREE.Mesh(GEO.sphere, skinMat);
    torso.scale.set(1.06, 1.05, 0.88);
    torso.position.y = 2.08;
    body.add(torso);

    const strap = new THREE.Mesh(GEO.torus, leatherMat);
    strap.scale.set(0.98, 0.92, 0.45);
    strap.rotation.z = 0.55;
    strap.position.set(0, 2.05, 0.05);
    body.add(strap);

    // Giant Head with ONE Big Center Cyclops Eye!
    const head = new THREE.Group();
    head.position.set(0, 3.16, 0.14);
    body.add(head);

    const skull = new THREE.Mesh(GEO.sphere, skinMat);
    skull.scale.set(0.54, 0.58, 0.54);
    head.add(skull);

    // Heavy brow ridge
    const brow = new THREE.Mesh(GEO.box, skinMat);
    brow.scale.set(0.62, 0.14, 0.24);
    brow.position.set(0, 0.22, 0.42);
    head.add(brow);

    // Iconic Single Giant Eye
    const sclera = new THREE.Mesh(GEO.sphere, whiteMat);
    sclera.scale.set(0.24, 0.2, 0.16);
    sclera.position.set(0, 0.05, 0.46);
    head.add(sclera);

    const iris = new THREE.Mesh(GEO.sphereLow, irisMat);
    iris.scale.set(0.13, 0.13, 0.1);
    iris.position.set(0, 0.05, 0.56);
    head.add(iris);

    const pupil = new THREE.Mesh(GEO.sphereLow, pupilMat);
    pupil.scale.set(0.065, 0.065, 0.08);
    pupil.position.set(0, 0.05, 0.61);
    head.add(pupil);

    // Right Arm: Colossal Tree-Trunk Club!
    const clubArm = new THREE.Group();
    clubArm.position.set(1.12, 2.48, 0.1);
    body.add(clubArm);

    const rArmMesh = new THREE.Mesh(GEO.capsule, skinMat);
    rArmMesh.scale.set(0.5, 0.85, 0.5);
    rArmMesh.position.set(0, -0.58, 0.12);
    clubArm.add(rArmMesh);

    const club = new THREE.Mesh(GEO.cyl, woodMat);
    club.scale.set(0.28, 2.15, 0.28);
    club.position.set(0.05, -0.82, 0.96);
    club.rotation.x = Math.PI * 0.38;
    clubArm.add(club);

    // Left Arm: Boulder-Hurling Arm + Carried Boulder!
    const throwArm = new THREE.Group();
    throwArm.position.set(-1.12, 2.48, 0.1);
    body.add(throwArm);

    const lArmMesh = new THREE.Mesh(GEO.capsule, skinMat);
    lArmMesh.scale.set(0.5, 0.85, 0.5);
    lArmMesh.position.set(0, -0.58, 0.12);
    throwArm.add(lArmMesh);

    const handBoulder = new THREE.Mesh(GEO.sphereLow, rockMat);
    handBoulder.scale.set(0.42, 0.36, 0.4);
    handBoulder.position.set(-0.04, -1.12, 0.42);
    throwArm.add(handBoulder);

    parts.head = head;
    parts.legs = [legL, legR];
    parts.clubArm = clubArm;
    parts.throwArm = throwArm;
    parts.handBoulder = handBoulder;
  } else if (type === 'elf_archer') {
    const base = makeBaseRing(0.46, teamId);
    root.add(base);
    parts.baseRing = base;

    const tunicMat = toyMat(0x2f7d46, 0.58, 0.02);
    const cloakMat = toyMat(0x215c33, 0.65, 0.02);
    const skinMat = toyMat(0xfae0c8, 0.5, 0.0);
    const hairMat = toyMat(0xf5d469, 0.45, 0.04);
    const woodMat = toyMat(0x9e693b, 0.6, 0.04);
    const leatherMat = toyMat(0x6e4427, 0.72, 0.02);

    const legL = new THREE.Mesh(GEO.capsule, leatherMat);
    legL.scale.set(0.2, 0.34, 0.2);
    legL.position.set(-0.12, 0.3, 0);
    const legR = legL.clone();
    legR.position.x = 0.12;
    body.add(legL, legR);

    const torso = new THREE.Mesh(GEO.capsule, tunicMat);
    torso.scale.set(0.44, 0.46, 0.34);
    torso.position.y = 0.8;
    body.add(torso);

    // Team sash & flowing elven cloak
    const sash = new THREE.Mesh(GEO.torus, teamMat);
    sash.rotation.x = Math.PI / 2;
    sash.scale.set(0.24, 0.22, 0.24);
    sash.position.y = 0.68;
    body.add(sash);

    const cloak = new THREE.Mesh(GEO.cone, cloakMat);
    cloak.scale.set(0.38, 0.86, 0.24);
    cloak.position.set(0, 0.72, -0.18);
    cloak.rotation.x = 0.16;
    body.add(cloak);

    // Quiver of arrows on back
    const quiver = new THREE.Mesh(GEO.cyl, leatherMat);
    quiver.scale.set(0.08, 0.42, 0.08);
    quiver.position.set(-0.14, 0.96, -0.22);
    quiver.rotation.z = 0.32;
    body.add(quiver);

    // Head + Blonde Hair + Pointed Elf Ears!
    const head = new THREE.Group();
    head.position.set(0, 1.24, 0);
    body.add(head);

    const face = new THREE.Mesh(GEO.sphere, skinMat);
    face.scale.set(0.19, 0.21, 0.19);
    head.add(face);

    const hair = new THREE.Mesh(GEO.sphere, hairMat);
    hair.scale.set(0.22, 0.2, 0.22);
    hair.position.set(0, 0.06, -0.03);
    head.add(hair);

    const circlet = new THREE.Mesh(GEO.torus, teamMat);
    circlet.rotation.x = Math.PI / 2;
    circlet.scale.set(0.21, 0.21, 0.16);
    circlet.position.y = 0.09;
    head.add(circlet);

    for (const side of [-1, 1]) {
      const elfEar = new THREE.Mesh(GEO.cone, skinMat);
      elfEar.scale.set(0.04, 0.16, 0.04);
      elfEar.position.set(side * 0.22, 0.02, -0.01);
      elfEar.rotation.z = side * -1.15;
      head.add(elfEar);
    }

    // Graceful Curved Wooden Longbow!
    const bowGroup = new THREE.Group();
    bowGroup.position.set(0.24, 0.88, 0.3);
    body.add(bowGroup);

    const bowArc = new THREE.Mesh(GEO.torus, woodMat);
    bowArc.scale.set(0.42, 0.56, 0.22);
    bowArc.rotation.y = Math.PI / 2;
    bowArc.position.z = -0.1;
    // Clip visual look with a bowstring cylinder
    const bowString = new THREE.Mesh(GEO.cyl, toyMat(0xf5f5f5, 0.5));
    bowString.scale.set(0.012, 0.96, 0.012);
    bowString.position.z = -0.22;
    bowGroup.add(bowArc, bowString);

    parts.head = head;
    parts.legs = [legL, legR];
    parts.bow = bowGroup;
  } else if (type === 'mage') {
    const base = makeBaseRing(0.5, teamId);
    root.add(base);
    parts.baseRing = base;

    const robeMat = toyMat(0x4b338c, 0.62, 0.04);
    const hatMat = toyMat(0x3a2473, 0.62, 0.04);
    const goldMat = toyMat(0xffd24c, 0.25, 0.5);
    const skinMat = toyMat(0xf5d4b8, 0.54, 0.0);
    const beardMat = toyMat(0xf4f6fa, 0.65, 0.0);
    const woodMat = toyMat(0x7a4e2c, 0.72, 0.02);
    const orbMat = new THREE.MeshBasicMaterial({ color: 0x6bf7ff });

    // Flowing conical wizard robe
    const robe = new THREE.Mesh(GEO.cone, robeMat);
    robe.scale.set(0.42, 1.06, 0.42);
    robe.position.y = 0.56;
    body.add(robe);

    const belt = new THREE.Mesh(GEO.torus, teamMat);
    belt.rotation.x = Math.PI / 2;
    belt.scale.set(0.27, 0.27, 0.22);
    belt.position.y = 0.66;
    body.add(belt);

    // Head + Flowing White Beard + Iconic Pointed Wizard Hat!
    const head = new THREE.Group();
    head.position.set(0, 1.18, 0);
    body.add(head);

    const face = new THREE.Mesh(GEO.sphere, skinMat);
    face.scale.set(0.2, 0.2, 0.2);
    head.add(face);

    const beard = new THREE.Mesh(GEO.cone, beardMat);
    beard.rotation.x = Math.PI;
    beard.scale.set(0.16, 0.34, 0.14);
    beard.position.set(0, -0.2, 0.14);
    head.add(beard);

    const hatBrim = new THREE.Mesh(GEO.cyl, hatMat);
    hatBrim.scale.set(0.38, 0.045, 0.38);
    hatBrim.position.y = 0.14;
    head.add(hatBrim);

    const hatBand = new THREE.Mesh(GEO.torus, teamMat);
    hatBand.rotation.x = Math.PI / 2;
    hatBand.scale.set(0.22, 0.22, 0.18);
    hatBand.position.y = 0.19;
    head.add(hatBand);

    const hatTip = new THREE.Mesh(GEO.cone, hatMat);
    hatTip.scale.set(0.22, 0.64, 0.22);
    hatTip.position.set(0, 0.46, -0.04);
    hatTip.rotation.x = -0.18;
    head.add(hatTip);

    // Arcane Wizard Staff + Glowing Pulsing Crystal Orb!
    const staffGroup = new THREE.Group();
    staffGroup.position.set(0.36, 0.85, 0.14);
    body.add(staffGroup);

    const staffPole = new THREE.Mesh(GEO.cyl, woodMat);
    staffPole.scale.set(0.042, 1.55, 0.042);
    staffPole.position.y = 0.05;
    const orbRing = new THREE.Mesh(GEO.torus, goldMat);
    orbRing.scale.set(0.17, 0.17, 0.14);
    orbRing.position.y = 0.88;
    const orb = new THREE.Mesh(GEO.sphereLow, orbMat);
    orb.scale.setScalar(0.13);
    orb.position.y = 0.88;
    orb.userData.noShadow = true;
    staffGroup.add(staffPole, orbRing, orb);

    parts.head = head;
    parts.staff = staffGroup;
    parts.orb = orb;
  }

  // Green Zombie infection aura ring
  const infectRing = new THREE.Mesh(
    GEO.torus,
    new THREE.MeshBasicMaterial({ color: 0x8dff42, transparent: true, opacity: 0.78 })
  );
  infectRing.rotation.x = Math.PI / 2;
  const ringScale =
    type === 'trex' ? 1.85 : type === 'cyclops' || type === 'tank' || type === 'elephant' ? 1.65 :
    type === 'ape' ? 1.05 : type === 'unicorn' ? 0.92 :
    type === 'ant' || type === 'rat' ? 0.45 : 0.62;
  infectRing.scale.set(ringScale, ringScale, ringScale);
  infectRing.position.y = 0.24;
  infectRing.visible = false;
  infectRing.userData.noShadow = true;
  root.add(infectRing);
  parts.infectRing = infectRing;

  // Floating toy-box panic exclamation badge (!) shown when overwhelmed & fleeing
  const panicBadge = new THREE.Group();
  const panicMat = new THREE.MeshBasicMaterial({ color: 0xffd23f });
  const panicStem = new THREE.Mesh(GEO.capsule, panicMat);
  panicStem.scale.set(0.11, 0.28, 0.11);
  panicStem.position.y = 0.26;
  panicStem.userData.noShadow = true;
  const panicDot = new THREE.Mesh(GEO.sphereLow, panicMat);
  panicDot.scale.setScalar(0.085);
  panicDot.position.y = 0.0;
  panicDot.userData.noShadow = true;
  panicBadge.add(panicStem, panicDot);
  const badgeY =
    type === 'trex' ? 4.72 : type === 'cyclops' ? 4.52 :
    type === 'elephant' ? 3.62 :
    type === 'ape' ? 2.65 : type === 'unicorn' ? 2.45 :
    type === 'cat' ? 1.25 : type === 'ant' || type === 'rat' ? 0.92 : 1.95;
  panicBadge.position.y = badgeY;
  panicBadge.visible = false;
  root.add(panicBadge);
  parts.panicBadge = panicBadge;
  parts.panicBaseY = badgeY;

  // Compact 3D team-colored Health Bar above Large Units (Tank, Cyclops, T-Rex, Elephant) — hidden at 100% HP!
  if (type === 'tank' || type === 'cyclops' || type === 'trex' || type === 'elephant') {
    const hpBarGroup = new THREE.Group();
    const hpBarY =
      type === 'trex' ? 4.28 :
      type === 'cyclops' ? 4.08 :
      type === 'elephant' ? 3.2 : 2.55;
    hpBarGroup.position.set(0, hpBarY, 0);
    hpBarGroup.visible = false;

    const hpBg = new THREE.Mesh(
      GEO.box,
      new THREE.MeshBasicMaterial({ color: 0x1b202b, transparent: true, opacity: 0.78 })
    );
    hpBg.scale.set(2.2, 0.22, 0.08);
    hpBg.userData.noShadow = true;

    const hpBarMaxW = 2.08;
    const hpBarFill = new THREE.Mesh(
      GEO.box,
      new THREE.MeshBasicMaterial({ color: team.colorInt })
    );
    hpBarFill.scale.set(hpBarMaxW, 0.14, 0.1);
    hpBarFill.userData.noShadow = true;

    hpBarGroup.add(hpBg, hpBarFill);
    root.add(hpBarGroup);
    parts.hpBarGroup = hpBarGroup;
    parts.hpBarFill = hpBarFill;
    parts.hpBarMaxW = hpBarMaxW;
  }

  // Animated 3D Flame Aura shown when a unit is caught on fire by a Flamethrower!
  const fireAura = new THREE.Group();
  const fScale =
    type === 'trex' || type === 'cyclops' || type === 'elephant' ? 1.8 :
    type === 'tank' ? 1.55 :
    type === 'ape' || type === 'unicorn' ? 1.1 :
    type === 'ant' || type === 'rat' ? 0.55 : 0.82;
  const fMatOuter = new THREE.MeshBasicMaterial({ color: 0xff5a1f, transparent: true, opacity: 0.78 });
  const fMatMid = new THREE.MeshBasicMaterial({ color: 0xffa62b, transparent: true, opacity: 0.86 });
  const fMatCore = new THREE.MeshBasicMaterial({ color: 0xfff078, transparent: true, opacity: 0.92 });

  const flame1 = new THREE.Mesh(GEO.cone, fMatOuter);
  flame1.scale.set(0.45 * fScale, 0.95 * fScale, 0.45 * fScale);
  flame1.position.set(0, 0.55 * fScale, 0);
  flame1.userData.noShadow = true;

  const flame2 = new THREE.Mesh(GEO.cone, fMatMid);
  flame2.scale.set(0.32 * fScale, 0.78 * fScale, 0.32 * fScale);
  flame2.position.set(0.16 * fScale, 0.48 * fScale, 0.12 * fScale);
  flame2.userData.noShadow = true;

  const flame3 = new THREE.Mesh(GEO.cone, fMatCore);
  flame3.scale.set(0.24 * fScale, 0.62 * fScale, 0.24 * fScale);
  flame3.position.set(-0.14 * fScale, 0.44 * fScale, -0.08 * fScale);
  flame3.userData.noShadow = true;

  fireAura.add(flame1, flame2, flame3);
  fireAura.position.y = type === 'tank' ? 0.8 : 0.22;
  fireAura.visible = false;
  root.add(fireAura);
  parts.fireAura = fireAura;

  // Skip shadow-casting on tiny Ants & Rats to cut thousands of draw calls in huge 500-600 unit swarms!
  const castShadows = type !== 'ant' && type !== 'rat';
  enableShadows(root, castShadows);
  return { root, parts };
}

/**
 * Creates a sculpted Toy-Box Ant Nest mound with dark tunnel entrance,
 * tiny team flag, glowing halo ring, and a 3D destructible health bar.
 */
export function createAntNestModel(teamId) {
  const team = TEAMS[teamId];
  const root = new THREE.Group();

  const dirtMat = toyMat(0x9b6b43, 0.88, 0.0);
  const darkDirtMat = toyMat(0x7c5030, 0.9, 0.0);
  const holeMat = toyMat(0x23160f, 0.95, 0.0);
  const teamMat = toyMat(team.colorInt, 0.35, 0.06);

  const mound = new THREE.Mesh(GEO.sphere, dirtMat);
  mound.scale.set(1.55, 0.92, 1.55);
  mound.position.y = 0.1;
  root.add(mound);

  const rim = new THREE.Mesh(GEO.torus, darkDirtMat);
  rim.rotation.x = Math.PI / 2;
  rim.scale.set(0.42, 0.42, 0.62);
  rim.position.y = 0.92;
  root.add(rim);

  const hole = new THREE.Mesh(GEO.cyl, holeMat);
  hole.scale.set(0.38, 0.2, 0.38);
  hole.position.y = 0.88;
  root.add(hole);

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const clod = new THREE.Mesh(GEO.sphereLow, darkDirtMat);
    clod.scale.set(0.28, 0.18, 0.24);
    clod.position.set(Math.cos(a) * 1.45, 0.08, Math.sin(a) * 1.45);
    root.add(clod);
  }

  const pole = new THREE.Mesh(GEO.cyl, toyMat(0xd9b382, 0.6));
  pole.scale.set(0.04, 1.45, 0.04);
  pole.position.set(0.75, 1.1, 0.2);
  root.add(pole);

  const flag = new THREE.Mesh(GEO.cone, teamMat);
  flag.rotation.z = -Math.PI / 2;
  flag.scale.set(0.22, 0.56, 0.06);
  flag.position.set(1.03, 1.65, 0.2);
  root.add(flag);

  const halo = new THREE.Mesh(
    GEO.torus,
    new THREE.MeshBasicMaterial({ color: team.colorInt, transparent: true, opacity: 0.42 })
  );
  halo.rotation.x = Math.PI / 2;
  halo.scale.set(1.75, 1.75, 0.5);
  halo.position.y = 0.08;
  halo.userData.noShadow = true;
  root.add(halo);

  const hpBarGroup = new THREE.Group();
  hpBarGroup.position.set(0, 2.35, 0);
  hpBarGroup.visible = false;

  const hpBg = new THREE.Mesh(GEO.box, new THREE.MeshBasicMaterial({ color: 0x1b2029 }));
  hpBg.scale.set(2.1, 0.22, 0.12);
  hpBg.userData.noShadow = true;

  const hpBarFill = new THREE.Mesh(GEO.box, new THREE.MeshBasicMaterial({ color: team.colorInt }));
  hpBarFill.scale.set(1.98, 0.14, 0.15);
  hpBarFill.userData.noShadow = true;

  hpBarGroup.add(hpBg, hpBarFill);
  root.add(hpBarGroup);

  enableShadows(root);
  return { root, mound, halo, hpBarGroup, hpBarFill };
}
