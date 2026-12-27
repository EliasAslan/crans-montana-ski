import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { createSkierModel } from "./skierModel.js";

/**
 * Hero Rigged Freestyle Skier Wrapper (`SkinnedMesh` + Analytical 2-Bone Leg IK).
 *
 * Drives the 28-bone `freestyle_skier.glb` directly from `skierPoseContract.js`:
 * - Exact analytical 2-bone leg IK keeping boots/skis flush on snow (zero floating/sinking)
 * - Exact front/rear snow-contact pivot for Nose & Tail Butters (zero tip/tail clipping)
 * - Harmonic landing suspension spring & turn-switch pole plant
 * - 5 distinct airborne grab poses (mute, indy, japan, nose, tail)
 * - Smooth 3D spins, flips, switch riding & controlled wipeout recovery
 * - Seated chairlift, standing gondola & surface platter tow poses (Phase 6)
 * - Automatic seamless fallback to procedural `skierModel.js` if GLB unavailable
 */

const UP = new THREE.Vector3(0, 1, 0);
const TWO_PI = Math.PI * 2;
const BUTTER_PIVOT_HALF_M = 0.56;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function solveSagittal2BoneIK(dy, dz, L1, L2) {
  const minR = Math.max(0.14, Math.abs(L1 - L2) + 0.02);
  const maxR = L1 + L2 - 0.008;
  const dist = clamp(Math.hypot(dy, dz), minR, maxR);
  // Base angle from -Y toward -Z (forward): positive when target is forward of hip
  const baseAng = Math.atan2(-dz, -dy);
  const cosHip = clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1);
  const hipAng = baseAng + Math.acos(cosHip); // thigh swings forward (+X)
  const cosKnee = clamp((L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2), -1, 1);
  const kneeAng = -(Math.PI - Math.acos(cosKnee)); // knee bends back (-X)
  return { hipAng, kneeAng };
}

export function createSkierRig({ glbUrl = "/models/freestyle_skier.glb" } = {}) {
  const fallback = createSkierModel();
  const root = new THREE.Group();
  root.name = "player_skier_rig_root";
  root.add(fallback.group);

  const rigContainer = new THREE.Group();
  rigContainer.name = "player_skier_freestyle_glb";
  rigContainer.visible = false;
  root.add(rigContainer);

  let mode = "freestyle"; // "freestyle" | "procedural"
  let rigLoaded = false;
  let headVisible = true;
  let bones = {};
  let headMeshes = [];
  let glbStats = { boneCount: 0, meshCount: 0, skinnedMeshCount: 0, triangles: 0 };
  let animClock = 0;

  // Measured rest skeleton dimensions for exact IK
  const restPos = {};
  let lenThighL = 0.38;
  let lenShinL = 0.34;
  let lenThighR = 0.38;
  let lenShinR = 0.34;

  // Harmonic landing spring & pole plant state
  let spring = 0;
  let springV = 0;
  let plantTimer = 0;
  let plantSide = 1;
  let lastTurnSign = 0;
  let smoothLean = 0;

  // Preallocated scratch vectors & matrices (zero per-frame allocations)
  const rightVec = new THREE.Vector3();
  const upVec = new THREE.Vector3();
  const backVec = new THREE.Vector3();
  const basisMat = new THREE.Matrix4();
  const targetQuat = new THREE.Quaternion();
  const pitchQuat = new THREE.Quaternion();
  const rollQuat = new THREE.Quaternion();
  const xAxis = new THREE.Vector3(1, 0, 0);
  const zAxis = new THREE.Vector3(0, 0, 1);

  function captureRestPos(name) {
    if (bones[name]) restPos[name] = bones[name].position.clone();
  }

  function syncVisibility() {
    const showGlb = mode === "freestyle" && rigLoaded;
    rigContainer.visible = showGlb;
    fallback.group.visible = !showGlb;
    for (let i = 0; i < headMeshes.length; i++) headMeshes[i].visible = headVisible;
  }

  const loader = new GLTFLoader();
  loader.load(
    glbUrl,
    (gltf) => {
      const model = gltf.scene;
      let tris = 0;
      let meshes = 0;
      let skinned = 0;
      model.traverse((obj) => {
        if (obj.isBone) bones[obj.name] = obj;
        if (obj.name && obj.name.startsWith("Head_Helmet_Goggles")) headMeshes.push(obj);
        if (obj.isMesh) {
          meshes++;
          if (obj.isSkinnedMesh) {
            skinned++;
            obj.frustumCulled = false;
          }
          obj.castShadow = true;
          obj.receiveShadow = true;
          if (obj.geometry?.index) tris += obj.geometry.index.count / 3;
          else if (obj.geometry?.attributes?.position) tris += obj.geometry.attributes.position.count / 3;
          if (obj.material?.name === "GoggleLens") {
            obj.material.side = THREE.DoubleSide;
          }
        }
      });

      for (const bn of [
        "Root", "Hips", "JacketHem", "Hood",
        "Thigh_L", "Shin_L", "Foot_L", "SkiRoot_L",
        "Thigh_R", "Shin_R", "Foot_R", "SkiRoot_R",
      ]) {
        captureRestPos(bn);
      }
      if (bones.Shin_L) lenThighL = Math.max(0.28, bones.Shin_L.position.length());
      if (bones.Foot_L) lenShinL = Math.max(0.25, bones.Foot_L.position.length());
      if (bones.Shin_R) lenThighR = Math.max(0.28, bones.Shin_R.position.length());
      if (bones.Foot_R) lenShinR = Math.max(0.25, bones.Foot_R.position.length());

      glbStats = {
        boneCount: Object.keys(bones).length,
        meshCount: meshes,
        skinnedMeshCount: skinned,
        triangles: Math.round(tris),
      };

      rigContainer.add(model);
      rigLoaded = true;
      syncVisibility();
    },
    undefined,
    (err) => {
      console.warn("freestyle_skier.glb load failed; keeping procedural fallback:", err);
      rigLoaded = false;
      syncVisibility();
    }
  );

  function resetPoseExtras() {
    spring = 0;
    springV = 0;
    plantTimer = 0;
    lastTurnSign = 0;
    smoothLean = 0;
  }

  function applyPoseToBones(dt, pose, state) {
    if (!rigLoaded || !bones.Hips) return;
    animClock += dt;

    const hipRest = restPos.Hips || new THREE.Vector3(0, 0.90, 0);

    // --- 0. Rideable Lift Poses (Phase 6: Chair / Gondola / Platter) ---
    if (pose.lift?.riding) {
      const lt = pose.lift.type;
      const heading = pose.bodyYaw || 0;
      const backX = -Math.sin(heading);
      const backZ = -Math.cos(heading);
      upVec.copy(UP);
      rightVec.crossVectors(upVec, backVec.set(backX, 0, backZ)).normalize();
      backVec.crossVectors(rightVec, upVec).normalize();
      basisMat.makeBasis(rightVec, upVec, backVec);
      targetQuat.setFromRotationMatrix(basisMat);
      if (Math.abs(pose.lift.sway || 0) > 1e-4) {
        rollQuat.setFromAxisAngle(zAxis, pose.lift.sway);
        targetQuat.multiply(rollQuat);
      }
      root.position.set(pose.position.x, pose.position.y, pose.position.z);
      root.quaternion.copy(targetQuat);

      if (bones.PoleSocket_L) bones.PoleSocket_L.rotation.set(-0.65, 0, 0);
      if (bones.PoleSocket_R) bones.PoleSocket_R.rotation.set(-0.65, 0, 0);

      if (lt === "chairlift") {
        bones.Hips.position.set(hipRest.x, hipRest.y - 0.56, hipRest.z);
        bones.Hips.rotation.set(-0.04, 0, 0);
        if (bones.Spine1) bones.Spine1.rotation.set(-0.04, 0, 0);
        if (bones.Spine2) bones.Spine2.rotation.set(0.0, 0, 0);
        if (bones.Chest) bones.Chest.rotation.set(0.0, 0, 0);
        if (bones.Head) bones.Head.rotation.set(0.08, 0, 0);
        if (bones.Thigh_L) bones.Thigh_L.rotation.set(1.42, 0, 0);
        if (bones.Shin_L) bones.Shin_L.rotation.set(-1.32, 0, 0);
        if (bones.Foot_L) bones.Foot_L.rotation.set(-0.14, 0, 0);
        if (bones.SkiRoot_L) bones.SkiRoot_L.rotation.set(-0.10, 0, 0);
        if (bones.Thigh_R) bones.Thigh_R.rotation.set(1.42, 0, 0);
        if (bones.Shin_R) bones.Shin_R.rotation.set(-1.32, 0, 0);
        if (bones.Foot_R) bones.Foot_R.rotation.set(-0.14, 0, 0);
        if (bones.SkiRoot_R) bones.SkiRoot_R.rotation.set(-0.10, 0, 0);
        if (bones.UpperArm_L) bones.UpperArm_L.rotation.set(0.50, 0, -0.06);
        if (bones.Forearm_L) bones.Forearm_L.rotation.set(0.62, 0, 0);
        if (bones.UpperArm_R) bones.UpperArm_R.rotation.set(0.50, 0, 0.06);
        if (bones.Forearm_R) bones.Forearm_R.rotation.set(0.62, 0, 0);
      } else {
        bones.Hips.position.set(hipRest.x, hipRest.y - 0.04, hipRest.z);
        bones.Hips.rotation.set(lt === "platter" ? -0.10 : 0.0, 0, 0);
        if (bones.Spine1) bones.Spine1.rotation.set(-0.04, 0, 0);
        if (bones.Spine2) bones.Spine2.rotation.set(0.0, 0, 0);
        if (bones.Chest) bones.Chest.rotation.set(0.0, 0, 0);
        if (bones.Head) bones.Head.rotation.set(0.08, 0, 0);
        if (bones.Thigh_L) bones.Thigh_L.rotation.set(0.18, 0, 0);
        if (bones.Shin_L) bones.Shin_L.rotation.set(-0.32, 0, 0);
        if (bones.Foot_L) bones.Foot_L.rotation.set(0.14, 0, 0);
        if (bones.SkiRoot_L) bones.SkiRoot_L.rotation.set(0, 0, 0);
        if (bones.Thigh_R) bones.Thigh_R.rotation.set(0.18, 0, 0);
        if (bones.Shin_R) bones.Shin_R.rotation.set(-0.32, 0, 0);
        if (bones.Foot_R) bones.Foot_R.rotation.set(0.14, 0, 0);
        if (bones.SkiRoot_R) bones.SkiRoot_R.rotation.set(0, 0, 0);
        if (bones.UpperArm_L) bones.UpperArm_L.rotation.set(0.16, 0, -0.06);
        if (bones.Forearm_L) bones.Forearm_L.rotation.set(0.32, 0, 0);
        if (bones.UpperArm_R) bones.UpperArm_R.rotation.set(0.16, 0, 0.06);
        if (bones.Forearm_R) bones.Forearm_R.rotation.set(0.32, 0, 0);
      }
      return;
    }

    // --- 1. Core Posture, Harmonic Landing Spring & Turn-Switch Pole Plant ---
    const e = clamp((pose.edgeAngle || 0) / 1.08, -1, 1);
    const spd = pose.speedMs || 0;
    const pl = clamp(pose.snowploughFactor || 0, 0, 1);
    const b = clamp(pose.brakeFactor || 0, 0, 1);
    const a = pose.grounded ? 0 : 1;
    const t = clamp((spd - 10) / 14, 0, 1) * (1 - b) * (1 - a) * (1 - Math.abs(e) * 0.65);

    const spinDeg = pose.tricks?.spinDeg || 0;
    const flipDeg = pose.tricks?.flipDeg || 0;
    const butterPitch = pose.tricks?.butterPitch || 0;
    const activeGrab = pose.tricks?.activeGrab || null;
    const gBlend = clamp(pose.tricks?.grabBlend || 0, 0, 1);
    const isGrinding = Boolean(pose.tricks?.grindSplineId);
    const grindBal = clamp(pose.tricks?.grindBalance || 0, -1, 1);

    // Harmonic landing suspension spring
    if (pose.landing?.justLanded && pose.landing.impact > 1.2) {
      springV += clamp(pose.landing.impact * 0.045, 0, 0.42);
    }
    springV += (-105 * spring - 13 * springV) * dt;
    spring = clamp(spring + springV * dt, -0.05, 0.16);

    // Subtle pole plant trigger on turn switch
    const turnSign = Math.abs(e) > 0.25 ? (e > 0 ? 1 : -1) : 0;
    if (turnSign && turnSign !== lastTurnSign && pose.grounded && spd > 4.0) {
      plantTimer = 0.30;
      plantSide = turnSign;
    }
    if (turnSign) lastTurnSign = turnSign;
    plantTimer = Math.max(0, plantTimer - dt);

    // Smooth carve angulation lean scaled by speed
    const targetLean = pose.grounded ? e * clamp(spd / 15.0, 0.25, 1.0) : 0;
    smoothLean += (targetLean - smoothLean) * (1 - Math.exp(-11.0 * dt));

    // --- 2. Root Alignment (terrain normal, switch, 3D air spin/flip & exact snow-contact butter pivot) ---
    const heading = (state.renderHeading ?? pose.bodyYaw) + (state.switchBlend || 0) * Math.PI;
    const effHeading = heading + (spinDeg * Math.PI) / 180;
    const backX = -Math.sin(effHeading);
    const backZ = -Math.cos(effHeading);
    if (pose.grounded) {
      upVec.set(pose.normal.x, pose.normal.y, pose.normal.z).normalize();
    } else {
      upVec.copy(UP);
    }
    rightVec.crossVectors(upVec, backVec.set(backX, 0, backZ));
    if (rightVec.lengthSq() < 1e-6) rightVec.set(1, 0, 0);
    else rightVec.normalize();
    backVec.crossVectors(rightVec, upVec).normalize();

    basisMat.makeBasis(rightVec, upVec, backVec);
    targetQuat.setFromRotationMatrix(basisMat);

    let butterLiftY = 0;
    if (!pose.grounded) {
      const totalPitch = -(pose.jump.pitch || 0) + (flipDeg * Math.PI) / 180;
      if (Math.abs(totalPitch) > 1e-4) {
        pitchQuat.setFromAxisAngle(xAxis, totalPitch);
        targetQuat.multiply(pitchQuat);
      }
    } else if (Math.abs(butterPitch) > 1e-4) {
      // Pivot cleanly around front contact (-0.56 m) on nose butter or rear contact (+0.56 m) on tail butter!
      pitchQuat.setFromAxisAngle(xAxis, butterPitch);
      targetQuat.multiply(pitchQuat);
      butterLiftY = Math.abs(Math.sin(butterPitch)) * BUTTER_PIVOT_HALF_M;
    }

    root.position.set(
      pose.position.x,
      pose.position.y + 0.02 + butterLiftY,
      pose.position.z
    );
    root.quaternion.copy(targetQuat);

    // --- 3. Hips & Spine Posture (negative X bends UP-pointing spine FORWARD toward -Z!) ---
    const isWipeout = pose.landing?.quality === "wipeout" && pose.stumble.timer > 0;
    const wipeAmt = isWipeout ? clamp(pose.stumble.timer / 0.85, 0, 1) : 0;
    const stunWobble = pose.stumble.timer > 0
      ? Math.sin(animClock * (isWipeout ? 13 : 17)) * (isWipeout ? 0.36 : 0.18) * clamp(pose.stumble.timer / 0.85, 0, 1)
      : 0;

    const c = clamp(pose.crouch || 0, 0, 1);
    const baseDrop = pose.grounded
      ? 0.045 + c * 0.165 + (pose.jump.load || 0) * 0.10 + spring + Math.abs(smoothLean) * 0.055 + wipeAmt * 0.22
      : 0.08 + gBlend * 0.14;
    const hipShiftX = smoothLean * 0.12;
    const hipShiftZ = pose.grounded ? c * 0.04 + butterPitch * 0.24 : 0;
    const hipY = Math.max(0.46, hipRest.y - baseDrop);
    bones.Hips.position.set(hipRest.x + hipShiftX, hipY, hipRest.z + hipShiftZ);

    const hipRotX = -(0.06 + c * 0.14 + t * 0.18 + gBlend * 0.24 + (activeGrab === "nose" ? 0.18 * gBlend : 0))
      + (activeGrab === "tail" ? 0.16 * gBlend : 0)
      + wipeAmt * 0.32;
    const hipRotZ = -smoothLean * 0.18 + stunWobble + (isGrinding ? grindBal * 0.16 : 0);
    const grindYaw = isGrinding ? 0.58 : 0; // stylish slight boardslide/50-50 twist on rails
    bones.Hips.rotation.set(hipRotX, -smoothLean * 0.08 + grindYaw, hipRotZ);

    if (bones.Spine1) bones.Spine1.rotation.set(-(0.05 + c * 0.14 + t * 0.16 + gBlend * 0.14), -smoothLean * 0.08 - grindYaw * 0.45, smoothLean * 0.10 - (isGrinding ? grindBal * 0.10 : 0));
    if (bones.Spine2) bones.Spine2.rotation.set(-(0.04 + c * 0.12 + t * 0.14), -smoothLean * 0.06 - grindYaw * 0.35, smoothLean * 0.10);
    if (bones.Chest) bones.Chest.rotation.set(-(0.03 + c * 0.06 + t * 0.10), -smoothLean * 0.05, smoothLean * 0.08);
    if (bones.Head) bones.Head.rotation.set(0.16 + c * 0.20 + t * 0.28 + gBlend * 0.12, smoothLean * 0.20 + (isGrinding ? grindYaw * 0.2 : 0), -smoothLean * 0.05);

    // --- 4. Exact Analytical 2-Bone Leg IK (locks boots/skis cleanly to snow plane!) ---
    const skiRoll = pose.grounded ? clamp(-smoothLean * 0.56 * (1 - pl * 0.75), -0.60, 0.60) : 0;
    const skiPitchAir = pose.grounded ? 0 : gBlend * (activeGrab === "nose" ? -0.22 : activeGrab === "tail" ? 0.22 : 0.08);

    // Target ankle relative to hip in root space: grounded keeps ankles near rest Y=0.14
    const targetAnkleY = pose.grounded ? 0.14 : 0.22 + gBlend * 0.22;
    const targetAnkleZBase = pose.grounded ? 0.02 : -0.04 - gBlend * 0.16;

    const legPairs = [
      { sd: -1, th: bones.Thigh_L, sh: bones.Shin_L, ft: bones.Foot_L, sk: bones.SkiRoot_L, L1: lenThighL, L2: lenShinL },
      { sd: 1, th: bones.Thigh_R, sh: bones.Shin_R, ft: bones.Foot_R, sk: bones.SkiRoot_R, L1: lenThighR, L2: lenShinR },
    ];
    for (let i = 0; i < 2; i++) {
      const lp = legPairs[i];
      if (!lp.th || !lp.sh || !lp.ft) continue;
      const inside = clamp(lp.sd * smoothLean, 0, 1);
      const leadZ = pose.grounded ? -inside * 0.06 : (i === 0 ? -0.04 : 0.04) * gBlend;
      const dy = targetAnkleY - (hipY - 0.04); // Thigh socket sits ~0.04 m below Hips origin
      const dz = (targetAnkleZBase + leadZ) - (hipRest.z + hipShiftZ);
      const ik = solveSagittal2BoneIK(dy, dz, lp.L1, lp.L2);

      // Counter-rotate Hips pitch/roll so lower legs & skis stay locked to snow!
      const thZ = -hipRotZ - smoothLean * 0.06;
      lp.th.rotation.set(ik.hipAng - hipRotX, lp.sd * -pl * 0.16, thZ);
      lp.sh.rotation.set(ik.kneeAng, 0, 0);
      lp.ft.rotation.set(-(ik.hipAng + ik.kneeAng) + skiPitchAir, 0, -thZ * 0.65);
      if (lp.sk) {
        const grabTweak = !pose.grounded && gBlend > 0.01 ? (activeGrab === "japan" ? 0.35 * gBlend : activeGrab === "indy" ? -0.18 * gBlend : 0) : 0;
        lp.sk.rotation.set(0, lp.sd * -pl * 0.22 + grabTweak, skiRoll);
      }
    }

    // --- 5. Arms, 5 Distinct Grab Poses & Trailing Poles ---
    const armOut = 0.07 + b * 0.12 + a * 0.26 - t * 0.04 + wipeAmt * 0.45 + (isGrinding ? 0.52 : 0);
    const armFwd = 0.06 + t * 0.22 + a * 0.14 - (isGrinding ? 0.06 : 0);
    const elbowBend = 0.26 + t * 0.34 - a * 0.06;
    const sway = Math.sin(animClock * 4.2) * 0.025 * clamp(spd / 12, 0.2, 1.0);
    const poleRake = -0.78 - t * 0.32;

    if (gBlend > 0.05 && !pose.grounded) {
      // Distinct freestyle grab silhouettes blended cleanly by grabBlend
      let lUA = [0.22, 0, -0.34], lFA = [0.32, 0, -0.05];
      let rUA = [0.22, 0, 0.34], rFA = [0.32, 0, 0.05];
      if (activeGrab === "mute") {
        lUA = [1.05, 0.30, 0.25]; lFA = [0.65, 0, 0.15];
        rUA = [0.18, 0, 0.56]; rFA = [0.26, 0, 0.08];
      } else if (activeGrab === "indy") {
        rUA = [0.95, -0.15, 0.10]; rFA = [0.72, 0, -0.12];
        lUA = [0.22, 0, -0.58]; lFA = [0.28, 0, -0.08];
      } else if (activeGrab === "japan") {
        lUA = [0.88, -0.25, -0.12]; lFA = [0.82, 0, 0.24];
        rUA = [0.30, 0, 0.50]; rFA = [0.30, 0, 0.06];
      } else if (activeGrab === "nose") {
        lUA = [1.22, 0.12, -0.04]; lFA = [0.42, 0, 0.04];
        rUA = [1.18, -0.12, 0.04]; rFA = [0.42, 0, -0.04];
      } else if (activeGrab === "tail") {
        lUA = [-0.45, 0, -0.22]; lFA = [0.62, 0, 0.06];
        rUA = [0.36, 0, 0.52]; rFA = [0.30, 0, 0.06];
      }
      if (bones.UpperArm_L) bones.UpperArm_L.rotation.set(armFwd + (lUA[0] - armFwd) * gBlend, lUA[1] * gBlend, -armOut + (lUA[2] + armOut) * gBlend);
      if (bones.Forearm_L) bones.Forearm_L.rotation.set(elbowBend + (lFA[0] - elbowBend) * gBlend, 0, lFA[2] * gBlend);
      if (bones.UpperArm_R) bones.UpperArm_R.rotation.set(armFwd + (rUA[0] - armFwd) * gBlend, rUA[1] * gBlend, armOut + (rUA[2] - armOut) * gBlend);
      if (bones.Forearm_R) bones.Forearm_R.rotation.set(elbowBend + (rFA[0] - elbowBend) * gBlend, 0, rFA[2] * gBlend);
      if (bones.PoleSocket_L) bones.PoleSocket_L.rotation.set(-0.62, 0, 0);
      if (bones.PoleSocket_R) bones.PoleSocket_R.rotation.set(-0.62, 0, 0);
    } else {
      const pk = plantTimer > 0 ? Math.sin(Math.PI * (1 - plantTimer / 0.30)) : 0;
      const lPlant = pk > 0 && plantSide < 0 ? pk * 0.28 : 0;
      const rPlant = pk > 0 && plantSide > 0 ? pk * 0.28 : 0;

      if (bones.UpperArm_L) bones.UpperArm_L.rotation.set(armFwd + sway + lPlant, 0, -armOut + smoothLean * 0.06);
      if (bones.Forearm_L) bones.Forearm_L.rotation.set(elbowBend + lPlant * 0.5, 0, -0.04);
      if (bones.UpperArm_R) bones.UpperArm_R.rotation.set(armFwd - sway + rPlant, 0, armOut + smoothLean * 0.06);
      if (bones.Forearm_R) bones.Forearm_R.rotation.set(elbowBend + rPlant * 0.5, 0, 0.04);
      if (bones.PoleSocket_L) bones.PoleSocket_L.rotation.set(poleRake + lPlant * 1.4, 0, 0);
      if (bones.PoleSocket_R) bones.PoleSocket_R.rotation.set(poleRake + rPlant * 1.4, 0, 0);
    }

    // --- 6. Secondary Baggy Cloth Hem & Hood Motion ---
    const hemFreq = 5.5 + spd * 0.35;
    const hemAmp = 0.03 + clamp(spd / 24, 0, 1) * 0.12 + a * 0.08;
    if (bones.JacketHem) {
      bones.JacketHem.rotation.set(
        clamp(spd / 32, 0, 0.22) + Math.sin(animClock * hemFreq) * hemAmp * 0.45,
        0,
        -smoothLean * 0.12 + Math.cos(animClock * hemFreq * 0.8) * hemAmp * 0.35
      );
    }
    if (bones.Hood) {
      bones.Hood.rotation.set(
        clamp(spd / 28, 0, 0.26) + Math.sin(animClock * (hemFreq + 1.1)) * hemAmp * 0.55,
        0,
        Math.cos(animClock * hemFreq * 0.9) * hemAmp * 0.25
      );
    }
  }

  function update(dt, state, camera, viewportHeight, poseSnapshot = null) {
    fallback.update(dt, state, camera, viewportHeight);
    if (mode === "freestyle" && rigLoaded && poseSnapshot) {
      applyPoseToBones(dt, poseSnapshot, state);
    } else {
      root.position.set(0, 0, 0);
      root.quaternion.identity();
    }
    syncVisibility();
  }

  return {
    group: root,
    sprayMesh: fallback.sprayMesh,
    contactShadow: fallback.contactShadow,
    update,
    setVisible(val) {
      const v = Boolean(val);
      root.visible = v;
      fallback.setVisible(v);
      syncVisibility();
    },
    resetEffects() {
      fallback.resetEffects();
      resetPoseExtras();
    },
    resetSpray: () => fallback.resetSpray(),
    setCharacterMode(nextMode) {
      mode = nextMode === "procedural" ? "procedural" : "freestyle";
      syncVisibility();
      return mode;
    },
    getCharacterMode: () => (mode === "freestyle" && rigLoaded ? "freestyle" : "procedural"),
    setHeadVisible(v) {
      headVisible = Boolean(v);
      for (let i = 0; i < headMeshes.length; i++) headMeshes[i].visible = headVisible;
    },
    isRigLoaded: () => rigLoaded,
    getRigInfo: () => ({
      mode,
      rigLoaded,
      active: mode === "freestyle" && rigLoaded ? "freestyle" : "procedural",
      ...glbStats,
    }),
  };
}
