import * as THREE from "three";

/**
 * Upgraded Procedural Articulated Skier, Grounded Contact Shadow & Dual-Layer Powder Spray.
 * Adapted from Crans-Montana Descent reference:
 * - Right-handed local rig basis via Matrix4.makeBasis(rightVec, upVec, backVec):
 *   +X = Right, +Y = Slope Up, -Z = Forward (ski tips)
 * - Analytical 2-bone leg IK keeping both boots/skis planted on snow while hips angulate inside turns
 * - Parabolic sidecut extruded skis with dynamic camber flex under carve load
 * - Canvas-printed Swiss race suit, helmet, glossy goggles, cuffed boots & pole plant
 * - Soft radial contact shadow decal tracking ground height (fades cleanly when airborne)
 * - Dual-layer THREE.Points powder spray (crisp snow granules + billowing mist)
 */

const SPRAY_CAPACITY = 720;
const UP = new THREE.Vector3(0, 1, 0);

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function makeCanvasTex(size, draw) {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  draw(c.getContext("2d"), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

function makePrintMat(w, h, paint, shininess = 55) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  paint(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return new THREE.MeshPhongMaterial({ map: t, shininess, specular: 0x444444 });
}

function makeLathe(prof, seg = 16) {
  return new THREE.LatheGeometry(prof.map(([y, r]) => new THREE.Vector2(r, y)), seg, Math.PI);
}

function buildParabolicSkiGeo() {
  const sh = new THREE.Shape();
  const L = [];
  const R = [];
  for (let i = 0; i <= 26; i++) {
    const z = -1.16 + (i / 26) * 2.22;
    const u = (z + 0.05) / 1.12;
    const w = (0.062 + 0.042 * u * u) * (z < -0.98 ? Math.max(0.18, Math.sqrt((z + 1.16) / 0.18)) : 1);
    L.push([-w, z]);
    R.push([w, z]);
  }
  [...L, ...R.reverse()].forEach(([a, b], i) => (i ? sh.lineTo(a, b) : sh.moveTo(a, b)));
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.04, bevelEnabled: false })
    .rotateX(Math.PI / 2)
    .translate(0, 0.04, 0);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    if (z < -0.82) pos.setY(i, pos.getY(i) + Math.pow(-z - 0.82, 2) * 1.5);
  }
  g.computeVertexNormals();
  return g;
}

export function createSkierModel() {
  const root = new THREE.Group();
  root.name = "player_skier_prototype";
  const lean = new THREE.Group();
  // True 1:1 adult human scale: converts ~2.20 m rig / ~2.22 m skis to 1.76 m skier on 1.78 m GS skis
  lean.scale.setScalar(0.8);
  root.add(lean);

  const gloss = (c, sh = 25) => new THREE.MeshPhongMaterial({ color: c, shininess: sh, specular: 0x3a3a3a });
  const suitMat = gloss(0xc8141f, 55);
  const pantsMat = gloss(0x14223a, 14);
  const blackMat = gloss(0x0e1014, 70);
  const whiteMat = gloss(0xf4f6fa, 60);
  const skinMat = gloss(0xd9a183, 12);
  const metalMat = gloss(0xaab4c0, 110);
  const skiBaseMat = gloss(0x10233b, 90);
  const skiAccentMat = gloss(0xd5202a, 65);

  // Canvas-printed Swiss race suit
  const torsoMat = makePrintMat(512, 256, (g, w, h) => {
    g.fillStyle = "#c8141f";
    g.fillRect(0, 0, w, h);
    for (const u of [0.25, 0.75]) {
      g.fillStyle = "#ffffff";
      g.fillRect(w * u - 26, 0, 52, h);
      g.fillStyle = "#14223a";
      g.fillRect(w * u - 14, 0, 28, h);
    }
    g.fillStyle = "#14223a";
    g.fillRect(0, h - 34, w, 34);
    // Race bib on back (u = 0.5)
    g.fillStyle = "#f4f6fa";
    g.fillRect(w / 2 - 68, 52, 136, 124);
    g.fillStyle = "#c8141f";
    g.fillRect(w / 2 - 68, 52, 136, 18);
    g.fillStyle = "#14223a";
    g.textAlign = "center";
    g.font = "bold 88px sans-serif";
    g.fillText("27", w / 2, 146);
    // Swiss cross on chest (u = 0 / 1)
    for (const cx of [0, w]) {
      g.fillStyle = "#ffffff";
      g.fillRect(cx - 9, 62, 18, 54);
      g.fillRect(cx - 27, 80, 54, 18);
    }
  });

  const legMat = makePrintMat(256, 256, (g, w, h) => {
    g.fillStyle = "#14223a";
    g.fillRect(0, 0, w, h);
    for (const u of [0.25, 0.75]) {
      g.fillStyle = "#c8141f";
      g.fillRect(w * u - 22, 0, 44, h);
      g.fillStyle = "#f4f6fa";
      g.fillRect(w * u - 5, 0, 10, h);
    }
  }, 18);

  const armMat = makePrintMat(256, 256, (g, w, h) => {
    g.fillStyle = "#c8141f";
    g.fillRect(0, 0, w, h);
    for (const u of [0.25, 0.75]) {
      g.fillStyle = "#f4f6fa";
      g.fillRect(w * u - 16, 0, 32, h);
      g.fillStyle = "#14223a";
      g.fillRect(w * u - 6, 0, 12, h);
    }
  });

  function addPart(geo, mat, parent = lean, castShadow = true) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = castShadow;
    parent.add(m);
    return m;
  }

  const shaped = (prof, mat) => addPart(makeLathe(prof), mat);
  const limb = (r1, r2, mat) => addPart(new THREE.CylinderGeometry(r2, r1, 1, 10), mat);
  const joint = (r, mat) => addPart(new THREE.SphereGeometry(r, 12, 10), mat);

  const spanTmp = new THREE.Vector3();
  function span(obj, a, b) {
    spanTmp.subVectors(b, a);
    const len = spanTmp.length();
    obj.position.copy(a).addScaledVector(spanTmp, 0.5);
    obj.scale.y = Math.max(len, 0.001);
    obj.quaternion.setFromUnitVectors(UP, spanTmp.divideScalar(len || 1));
  }

  const skiGeoBase = buildParabolicSkiGeo();
  const legs = [-1, 1].map((side) => {
    const ski = new THREE.Group();
    lean.add(ski);
    const geo = skiGeoBase.clone();
    addPart(geo, skiBaseMat, ski, true);
    addPart(new THREE.BoxGeometry(0.044, 0.014, 1.66), skiAccentMat, ski, false).position.set(0, 0.048, -0.1);
    addPart(new THREE.BoxGeometry(0.125, 0.068, 0.48), metalMat, ski, false).position.set(0, 0.085, 0.05);

    // Sculpted white/red race ski boot + bindings
    const extrudeBoot = (pts, width, mat) => {
      const sh = new THREE.Shape();
      pts.forEach(([z, y], i) => (i ? sh.lineTo(z, y) : sh.moveTo(z, y)));
      const bg = new THREE.ExtrudeGeometry(sh, {
        depth: width - 0.04,
        bevelEnabled: true,
        bevelSize: 0.02,
        bevelThickness: 0.02,
        bevelSegments: 1,
      });
      bg.translate(0, 0, -(width - 0.04) / 2);
      bg.rotateY(-Math.PI / 2);
      return addPart(bg, mat, ski, false);
    };
    extrudeBoot([[-0.2, 0.12], [0.19, 0.12], [0.2, 0.23], [0.15, 0.28], [-0.02, 0.28], [-0.08, 0.22], [-0.18, 0.2]], 0.16, whiteMat);
    extrudeBoot([[-0.02, 0.26], [0.16, 0.26], [0.18, 0.45], [0.04, 0.46]], 0.17, whiteMat);
    addPart(new THREE.BoxGeometry(0.185, 0.032, 0.11), suitMat, ski, false).position.set(0, 0.465, 0.1);
    for (const z of [-0.26, 0.26]) {
      addPart(new THREE.BoxGeometry(0.105, 0.075, 0.095), blackMat, ski, false).position.set(0, 0.125, z);
    }

    const shin = shaped([[-0.5, 0.092], [-0.32, 0.112], [-0.1, 0.108], [0.2, 0.084], [0.5, 0.076]], legMat);
    const guard = new THREE.Mesh(
      new THREE.CylinderGeometry(0.096, 0.12, 0.62, 10, 1, true, -Math.PI * 0.3, Math.PI * 0.6),
      new THREE.MeshPhongMaterial({ color: 0xf4f6fa, shininess: 80, side: THREE.DoubleSide })
    );
    guard.position.y = 0.04;
    shin.add(guard);

    const glove = new THREE.Group();
    lean.add(glove);
    addPart(new THREE.SphereGeometry(0.082, 10, 8), blackMat, glove).scale.set(0.95, 1.1, 1.05);
    addPart(new THREE.CylinderGeometry(0.065, 0.056, 0.085, 10), suitMat, glove).position.y = -0.08;

    const pole = limb(0.015, 0.011, metalMat);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.023, 0.13, 6), blackMat);
    grip.position.y = -0.47;
    pole.add(grip);

    return {
      side,
      ski,
      geo,
      baseArr: geo.attributes.position.array.slice(),
      thigh: shaped([[-0.5, 0.132], [-0.3, 0.148], [0, 0.132], [0.3, 0.106], [0.5, 0.092]], legMat),
      shin,
      knee: joint(0.094, pantsMat),
      hipJ: joint(0.104, pantsMat),
      upper: shaped([[-0.5, 0.08], [-0.2, 0.092], [0.15, 0.08], [0.5, 0.064]], armMat),
      fore: shaped([[-0.5, 0.064], [-0.25, 0.078], [0.1, 0.064], [0.36, 0.05], [0.5, 0.058]], armMat),
      shJ: joint(0.088, suitMat),
      elbowJ: joint(0.068, suitMat),
      glove,
      pole,
      basket: addPart(new THREE.ConeGeometry(0.052, 0.046, 8), blackMat),
      foot: new THREE.Vector3(),
      hip: new THREE.Vector3(),
      kn: new THREE.Vector3(),
      sh: new THREE.Vector3(),
      el: new THREE.Vector3(),
      hand: new THREE.Vector3(),
      tip: new THREE.Vector3(),
    };
  });

  const pelvis = joint(0.146, pantsMat);
  pelvis.scale.set(1.44, 0.92, 0.96);
  const torso = shaped(
    [[-0.56, 0.02], [-0.5, 0.145], [-0.36, 0.17], [-0.18, 0.154], [0.06, 0.186], [0.28, 0.222], [0.42, 0.205], [0.52, 0.125], [0.57, 0.06]],
    torsoMat
  );
  torso.scale.set(1.16, 1.0, 0.84);
  const yoke = limb(0.095, 0.095, suitMat);
  const neck = limb(0.07, 0.06, skinMat);
  const collar = addPart(new THREE.CylinderGeometry(0.09, 0.106, 0.085, 12), pantsMat);

  const head = new THREE.Group();
  lean.add(head);
  const ball = (r, m, a, b, c, d) => addPart(new THREE.SphereGeometry(r, 18, 12, a, b, c, d), m, head);
  ball(0.148, skinMat).scale.set(0.94, 1.08, 1.0);
  const helmetShell = makePrintMat(256, 128, (g, w, h) => {
    g.fillStyle = "#f4f6fa";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#c8141f";
    g.fillRect(w * 0.75 - 26, 0, 52, h);
    g.fillRect(w * 0.25 - 26, 0, 52, h);
    g.fillStyle = "#14223a";
    g.fillRect(w * 0.75 - 6, 0, 12, h);
    g.fillRect(w * 0.25 - 6, 0, 12, h);
  }, 130);
  ball(0.184, helmetShell, 0, Math.PI * 2, 0, Math.PI * 0.46).position.y = 0.012;
  ball(0.184, helmetShell, Math.PI * 1.82, Math.PI * 1.36, Math.PI * 0.455, Math.PI * 0.27).position.y = 0.012;
  // Goggles facing -Z (forward)
  ball(0.172, blackMat, Math.PI * 1.16, Math.PI * 0.68, Math.PI * 0.385, Math.PI * 0.19);
  ball(
    0.178,
    new THREE.MeshPhongMaterial({ color: 0xff7a1a, emissive: 0x3a1400, specular: 0xffffff, shininess: 220 }),
    Math.PI * 1.19, Math.PI * 0.62, Math.PI * 0.41, Math.PI * 0.14
  );
  const strap = addPart(new THREE.TorusGeometry(0.184, 0.016, 6, 22), blackMat, head);
  strap.rotation.x = Math.PI / 2;
  strap.position.y = 0.02;

  // --- Soft Grounded Contact Shadow Decal ---
  const shadowTex = makeCanvasTex(128, (g, n) => {
    const grad = g.createRadialGradient(n / 2, n / 2, n * 0.06, n / 2, n / 2, n * 0.48);
    grad.addColorStop(0, "rgba(28, 48, 82, 0.65)");
    grad.addColorStop(0.55, "rgba(38, 62, 102, 0.28)");
    grad.addColorStop(1, "rgba(38, 62, 102, 0.0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, n, n);
  });
  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 1.35), contactShadowMat);
  contactShadow.name = "skier_contact_shadow";
  contactShadow.frustumCulled = false;

  // --- Dual-Layer Soft Powder Spray (THREE.Points + ShaderMaterial, 1 draw call) ---
  const flakeTex = makeCanvasTex(64, (g, n) => {
    const r = g.createRadialGradient(n / 2, n / 2, 2, n / 2, n / 2, n / 2 - 1);
    r.addColorStop(0, "rgba(255,255,255,1)");
    r.addColorStop(0.5, "rgba(232,242,255,0.72)");
    r.addColorStop(1, "rgba(220,235,252,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, n, n);
  });

  const sp = new Float32Array(SPRAY_CAPACITY * 3).fill(-9999);
  const ss = new Float32Array(SPRAY_CAPACITY);
  const sa = new Float32Array(SPRAY_CAPACITY);
  const pVelX = new Float32Array(SPRAY_CAPACITY);
  const pVelY = new Float32Array(SPRAY_CAPACITY);
  const pVelZ = new Float32Array(SPRAY_CAPACITY);
  const pLife = new Float32Array(SPRAY_CAPACITY);
  const pMaxLife = new Float32Array(SPRAY_CAPACITY);
  const pAlphaBase = new Float32Array(SPRAY_CAPACITY);
  const pGrow = new Float32Array(SPRAY_CAPACITY);
  const pDrag = new Float32Array(SPRAY_CAPACITY);
  const pGrav = new Float32Array(SPRAY_CAPACITY);

  const sprayGeo = new THREE.BufferGeometry();
  sprayGeo.setAttribute("position", new THREE.BufferAttribute(sp, 3));
  sprayGeo.setAttribute("size", new THREE.BufferAttribute(ss, 1));
  sprayGeo.setAttribute("alpha", new THREE.BufferAttribute(sa, 1));

  const sprayMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      map: { value: flakeTex },
      scale: { value: 420 },
    },
    vertexShader: `
      attribute float size;
      attribute float alpha;
      uniform float scale;
      varying float va;
      void main() {
        va = alpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = min(size * scale / max(-mv.z, 0.5), 72.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform sampler2D map;
      varying float va;
      void main() {
        vec4 t = texture2D(map, gl_PointCoord);
        float edge = smoothstep(0.0, 0.5, t.a);
        vec3 col = mix(vec3(0.70, 0.80, 0.94), vec3(0.98, 0.99, 1.0), t.a * t.a);
        gl_FragColor = vec4(col, edge * va);
      }
    `,
  });
  const sprayMesh = new THREE.Points(sprayGeo, sprayMat);
  sprayMesh.name = "skier_snow_spray";
  sprayMesh.frustumCulled = false;

  let sprayIdx = 0;
  let spawnAccum = 0;

  function emitPuff(x, y, z, vx, vy, vz, size, life, alpha, grow) {
    const i = sprayIdx;
    sprayIdx = (sprayIdx + 1) % SPRAY_CAPACITY;
    sp[i * 3] = x;
    sp[i * 3 + 1] = y;
    sp[i * 3 + 2] = z;
    ss[i] = size;
    sa[i] = alpha;
    pVelX[i] = vx;
    pVelY[i] = vy;
    pVelZ[i] = vz;
    pLife[i] = life;
    pMaxLife[i] = life;
    pAlphaBase[i] = alpha;
    pGrow[i] = grow;
    pDrag[i] = grow > 0 ? 2.6 : 0.7;
    pGrav[i] = grow > 0 ? 2.5 : 10.8;
  }

  function burst(x, y, z, vx, vy, vz, count, power) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const r = Math.random() * power;
      const isMist = i % 3 === 0;
      emitPuff(
        x + Math.cos(ang) * 0.4,
        y + 0.14,
        z + Math.sin(ang) * 0.4,
        vx * 0.35 + Math.cos(ang) * r,
        Math.random() * power * 0.65 + 0.6,
        vz * 0.35 + Math.sin(ang) * r,
        isMist ? 0.65 + Math.random() * 0.4 : 0.14 + Math.random() * 0.1,
        0.48 + Math.random() * 0.6,
        isMist ? 0.34 : 0.88,
        isMist ? 1.8 : 0
      );
    }
  }

  function resetEffects() {
    sp.fill(-9999);
    sa.fill(0);
    pLife.fill(0);
    sprayGeo.attributes.position.needsUpdate = true;
    sprayGeo.attributes.alpha.needsUpdate = true;
    spawnAccum = 0;
    spring = 0;
    springV = 0;
    plant = 0;
  }

  // --- Animation & Pose State ---
  const pose = { rise: 0, flex: 0, crouch: 0.2, tuck: 0, edge: 0, air: 0, brake: 0, plough: 0 };
  let spring = 0;
  let springV = 0;
  let plant = 0;
  let plantSide = 1;
  let lastTurnSign = 0;
  let lastFlexApplied = -1;
  let animClock = 0;

  // Reusable scratch vectors (zero per-frame allocations)
  const smoothedUp = new THREE.Vector3(0, 1, 0);
  const targetUp = new THREE.Vector3(0, 1, 0);
  const fwdVec = new THREE.Vector3(0, 0, 1);
  const rightVec = new THREE.Vector3(-1, 0, 0);
  const backVec = new THREE.Vector3(0, 0, -1);
  const orthoFwd = new THREE.Vector3(0, 0, 1);
  const basisMat = new THREE.Matrix4();
  const pitchQuat = new THREE.Quaternion();
  const shadowQuat = new THREE.Quaternion();
  const shadowNorm = new THREE.Vector3(0, 1, 0);
  const X_AXIS = new THREE.Vector3(1, 0, 0);
  const chest = new THREE.Vector3();
  const hd = new THREE.Vector3();
  const dvTmp = new THREE.Vector3();
  const kneeFwdTmp = new THREE.Vector3();
  const handGoalTmp = new THREE.Vector3();
  const tipGoalTmp = new THREE.Vector3();
  const elBiasTmp = new THREE.Vector3();
  const poleVecTmp = new THREE.Vector3();

  function updateSpray(dt, state, camera, viewportHeight) {
    const rPos = state.renderPos;
    const h = state.renderHeading;
    const fx = Math.sin(h);
    const fz = Math.cos(h);
    const rx = -Math.cos(h);
    const rz = Math.sin(h);

    if (state.grounded && state.speedMs > 2.2) {
      const carve = Math.max(0, Math.abs(state.edge || 0) - 0.12) * clamp((state.speedMs - 4) / 20, 0, 1.3);
      const skid = Math.min(state.skid || 0, 9);
      const rate = carve * 220 + skid * 48 * (state.brakeFactor > 0.2 ? 1.5 : 1) + (state.isOffPiste ? state.speedMs * 6 : 0);
      spawnAccum += dt * rate;

      const outSide = state.brakeFactor > 0.25 ? -state.brakeSide : (state.edge > 0 ? -1 : 1);
      const force = carve * 3.8 + skid * 0.42 + (state.isOffPiste ? 1.8 : 0);

      while (spawnAccum >= 1) {
        spawnAccum -= 1;
        const foot = Math.random() < 0.65 ? outSide * 0.22 : -outSide * 0.19;
        const along = Math.random() * 1.25 - 0.85;
        const isMist = Math.random() < 0.42;
        const px = rPos.x + rx * foot + fx * along;
        const pz = rPos.z + rz * foot + fz * along;
        const push = outSide * (0.5 + Math.random() * force);
        const carry = 0.28 + Math.random() * 0.35;
        emitPuff(
          px,
          rPos.y + 0.08,
          pz,
          state.vel.x * carry + rx * push + (Math.random() - 0.5) * 1.25,
          0.5 + Math.random() * (0.85 + force * 0.65),
          state.vel.z * carry + rz * push + (Math.random() - 0.5) * 1.25,
          isMist ? 0.32 + Math.random() * 0.34 : 0.075 + Math.random() * 0.11,
          isMist ? 0.44 + Math.random() * 0.52 : 0.3 + Math.random() * 0.4,
          isMist ? 0.24 : 0.9,
          isMist ? 1.35 : 0
        );
      }
    } else {
      spawnAccum = 0;
    }

    if (state.justLanded && state.lastLandingImpact > 2.0) {
      burst(
        rPos.x, rPos.y, rPos.z,
        state.vel.x, state.vel.y, state.vel.z,
        Math.round(clamp(state.lastLandingImpact * 11, 18, 120)),
        clamp(state.lastLandingImpact * 0.55, 2.2, 7.0)
      );
    }
    if (state.justHitTree) {
      burst(rPos.x, rPos.y + 0.4, rPos.z, state.vel.x * 0.5, 1.5, state.vel.z * 0.5, 24, 3.8);
    }

    let anyActive = false;
    for (let i = 0; i < SPRAY_CAPACITY; i++) {
      if (pLife[i] <= 0) continue;
      anyActive = true;
      pLife[i] -= dt;
      if (pLife[i] <= 0) {
        pLife[i] = 0;
        sa[i] = 0;
        sp[i * 3 + 1] = -9999;
        continue;
      }
      const k = Math.exp(-pDrag[i] * dt);
      pVelX[i] *= k;
      pVelZ[i] *= k;
      pVelY[i] = pVelY[i] * k - pGrav[i] * dt;
      sp[i * 3] += pVelX[i] * dt;
      sp[i * 3 + 1] += pVelY[i] * dt;
      sp[i * 3 + 2] += pVelZ[i] * dt;
      ss[i] += pGrow[i] * dt;
      sa[i] = pAlphaBase[i] * clamp((pLife[i] / pMaxLife[i]) * 1.55, 0, 1);
    }

    if (anyActive) {
      sprayGeo.attributes.position.needsUpdate = true;
      sprayGeo.attributes.size.needsUpdate = true;
      sprayGeo.attributes.alpha.needsUpdate = true;
    }

    if (camera) {
      const hPx = viewportHeight || window.innerHeight || 800;
      sprayMat.uniforms.scale.value = hPx / (2 * Math.tan((camera.fov * Math.PI) / 360));
    }
  }

  function update(dt, state, camera = null, viewportHeight = 800) {
    animClock += dt;
    root.position.set(state.renderPos.x, state.renderPos.y, state.renderPos.z);

    // Build exact right-handed basis: +X = Right, +Y = Slope Up, -Z = Forward
    if (state.grounded) {
      targetUp.set(state.normal.x, state.normal.y, state.normal.z).normalize();
    } else {
      targetUp.set(0, 1, 0);
    }
    smoothedUp.lerp(targetUp, 1 - Math.exp(-(state.grounded ? 14.0 : 5.0) * dt)).normalize();

    fwdVec.set(Math.sin(state.renderHeading), 0, Math.cos(state.renderHeading));
    rightVec.crossVectors(fwdVec, smoothedUp);
    if (rightVec.lengthSq() < 1e-6) {
      rightVec.set(-Math.cos(state.renderHeading), 0, Math.sin(state.renderHeading));
    } else {
      rightVec.normalize();
    }
    orthoFwd.crossVectors(smoothedUp, rightVec).normalize();
    backVec.copy(orthoFwd).negate();

    basisMat.makeBasis(rightVec, smoothedUp, backVec);
    root.quaternion.setFromRotationMatrix(basisMat);

    if (!state.grounded && Math.abs(state.airPitch || 0) > 1e-4) {
      pitchQuat.setFromAxisAngle(X_AXIS, state.airPitch);
      root.quaternion.multiply(pitchQuat);
    }

    // Contact shadow tracks exact terrain surface under skier
    shadowNorm.set(state.normal.x, state.normal.y, state.normal.z).normalize();
    shadowQuat.setFromUnitVectors(new THREE.Vector3(0, 0, 1), shadowNorm);
    contactShadow.position.set(state.renderPos.x, state.groundY + 0.045, state.renderPos.z);
    contactShadow.quaternion.copy(shadowQuat);
    const airFade = clamp(state.groundClearance / 4.5, 0, 1);
    const shadowScale = 1.0 + airFade * 0.45;
    contactShadow.scale.set(shadowScale, shadowScale, 1);
    contactShadowMat.opacity = 0.58 * (1 - airFade * 0.72);

    // Pole plant trigger on turn switch
    const turnSign = Math.abs(state.edge || 0) > 0.22 ? (state.edge > 0 ? 1 : -1) : 0;
    if (turnSign && turnSign !== lastTurnSign && state.grounded && state.speedMs > 4.0) {
      plant = 0.36;
      plantSide = turnSign;
    }
    if (turnSign) lastTurnSign = turnSign;
    plant = Math.max(0, plant - dt);

    // Harmonic landing suspension spring
    if (state.justLanded && state.lastLandingImpact > 1.2) {
      springV += clamp(state.lastLandingImpact * 0.46, 0, 5.5);
    }
    springV += (-110 * spring - 13 * springV) * dt;
    spring = clamp(spring + springV * dt, -0.14, 0.55);

    const ease = (k, target, rate) => {
      pose[k] += (target - pose[k]) * Math.min(1, dt * rate);
    };
    const isTuck = state.grounded && (state.mode === "tucking" || (state.mode === "accelerating" && state.speedMs > 8));
    ease("tuck", isTuck ? 1 : 0, 5.5);
    ease("edge", state.grounded ? (state.edge || 0) : 0, 12.0);
    ease("air", state.grounded ? 0 : 1, 8.0);
    ease("brake", state.grounded ? (state.brakeFactor || 0) : 0, 9.0);
    ease("plough", state.grounded ? (state.snowploughFactor || 0) : 0, 10.0);
    ease("rise", state.grounded ? clamp((state.edgeRate || 0) / 6.0, 0, 1) : 0, 9.0);
    ease("flex", state.grounded ? Math.abs(state.edge || 0) * clamp(state.speedMs / 20.0, 0, 1) : 0, 10.0);
    const targetCrouch = Math.max(
      state.jumpLoad || 0,
      pose.tuck * 0.72,
      !state.grounded ? 0.52 : 0.16 + Math.abs(pose.edge) * 0.24 + pose.brake * 0.28
    );
    ease("crouch", targetCrouch, 10.5);

    const e = pose.edge;
    const t = pose.tuck;
    const a = pose.air;
    const b = pose.brake;
    const pl = pose.plough;
    const chatter = state.grounded
      ? Math.sin(animClock * 47) * Math.min(state.speedMs / 35, 1) * 0.011 + Math.sin(animClock * 31) * (state.skid || 0) * 0.0025
      : 0;
    const c = clamp(pose.crouch + spring, 0, 1.02);

    // Hockey-stop drops hips opposite brakeSide; carving shifts hips inside turn (+X = Right)
    const speedScale = clamp(state.speedMs / 16.0, 0.3, 1.0);
    const lay = e * speedScale - (state.brakeSide || 1) * 0.62 * b * (1 - pl * 0.85);
    const hipX = lay * 0.4;
    const hipZ = 0.06 + c * 0.22;
    let hipY = 1.1 - c * 0.4 - Math.abs(lay) * 0.19 + chatter + pose.rise * 0.12;

    // Ensure outside leg always reaches its boot comfortably
    const reach = Math.abs(hipX) + 0.14 + Math.abs(e) * 0.04;
    hipY = Math.min(hipY, 0.43 + Math.sqrt(Math.max(0.05, 0.88 * 0.88 - reach * reach)));

    const bend = 0.2 + t * 0.9 + c * 0.28 + a * 0.1;
    const lat = lay * 0.2;
    chest.set(
      hipX + Math.sin(lat) * 0.64,
      hipY + Math.cos(bend) * 0.64,
      hipZ - Math.sin(bend) * 0.64
    );

    pelvis.position.set(hipX, hipY, hipZ);
    span(torso, pelvis.position, chest);
    pelvis.rotation.z = -lay * 0.28;

    hd.set(chest.x + Math.sin(lat) * 0.12, chest.y + 0.28 - t * 0.05, chest.z - 0.08 - t * 0.09);
    span(neck, chest, hd);
    collar.position.copy(chest).lerp(hd, 0.22);
    collar.quaternion.copy(neck.quaternion);
    head.position.copy(hd);
    head.rotation.set(-0.08 * (1 - t), -e * 0.25, -lay * 0.08);

    // Analytical 2-bone leg IK + arm/pole poses
    const flexDirty = Math.abs(pose.flex - lastFlexApplied) > 0.004;
    for (let li = 0; li < 2; li++) {
      const L = legs[li];
      const sd = L.side; // -1 = Left, +1 = Right
      const inside = clamp(sd * e, 0, 1);

      L.ski.position.set(
        sd * (0.195 + Math.abs(lay) * 0.06 + pl * 0.08),
        a * 0.12 * c,
        -inside * 0.14 + a * sd * 0.04
      );
      L.ski.rotation.set(a * 0.08, sd * pl * 0.24, -lay * 0.72 * (1 - pl * 0.75));

      // Parabolic camber flex under carve load (skip GPU upload when unchanged)
      if (flexDirty) {
        const arr = L.geo.attributes.position.array;
        const baseArr = L.baseArr;
        const flexK = pose.flex * 0.045;
        for (let i = 0; i < arr.length; i += 3) {
          arr[i + 1] = baseArr[i + 1] + flexK * baseArr[i + 2] * baseArr[i + 2];
        }
        L.geo.attributes.position.needsUpdate = true;
      }

      L.foot.set(0, 0.43, 0.09).applyQuaternion(L.ski.quaternion).add(L.ski.position);
      L.hip.set(hipX + sd * 0.135 * Math.cos(lay * 0.4), hipY - sd * 0.135 * Math.sin(lay * 0.4), hipZ);

      const lenA = 0.46;
      const lenB = 0.44;
      dvTmp.subVectors(L.foot, L.hip);
      let len = dvTmp.length();
      dvTmp.divideScalar(len || 1);
      len = Math.min(len, lenA + lenB - 0.002);
      const along = (lenA * lenA - lenB * lenB + len * len) / (2 * len);
      const out = Math.sqrt(Math.max(0, lenA * lenA - along * along));
      kneeFwdTmp.set(lay * 0.52, 0, -1);
      kneeFwdTmp.addScaledVector(dvTmp, -kneeFwdTmp.dot(dvTmp)).normalize();
      L.kn.copy(L.hip).addScaledVector(dvTmp, along).addScaledVector(kneeFwdTmp, out);

      span(L.thigh, L.hip, L.kn);
      span(L.shin, L.kn, L.foot);
      L.knee.position.copy(L.kn);
      L.hipJ.position.copy(L.hip);

      L.sh.set(chest.x + sd * 0.25, chest.y - 0.085, chest.z + 0.01);
      const hPos = L.hand.set(chest.x + sd * (0.52 + b * 0.09), chest.y - 0.36 + e * sd * 0.1, chest.z - 0.32);
      hPos.y += Math.abs(e) * (sd * e > 0 ? -0.07 : 0.07);
      hPos.z -= Math.abs(e) * (sd * e > 0 ? 0 : 0.12);
      hPos.lerp(handGoalTmp.set(chest.x + sd * 0.11, chest.y - 0.2, chest.z - 0.48), t);
      hPos.lerp(handGoalTmp.set(chest.x + sd * 0.74, chest.y - 0.04 + Math.cos(animClock * 10 * sd) * 0.05, chest.z - 0.2), a);
      hPos.y = Math.max(hPos.y, 0.42);

      const tPos = L.tip.set(hPos.x + sd * 0.14, hPos.y - 0.64, hPos.z + 0.76);
      tPos.lerp(tipGoalTmp.set(hPos.x + sd * 0.2, hPos.y + 0.06, hPos.z + 1.12), t);
      tPos.lerp(tipGoalTmp.set(hPos.x + sd * 0.28, hPos.y - 0.38, hPos.z + 0.96), a);

      if (plant > 0 && sd === plantSide) {
        const pk = Math.sin(Math.PI * (1 - plant / 0.36));
        hPos.z -= pk * 0.2;
        hPos.y -= pk * 0.07;
        tPos.lerp(tipGoalTmp.set(sd * 0.72, 0.04, -0.72), pk);
      }

      L.el.copy(L.sh).add(hPos).multiplyScalar(0.5).add(elBiasTmp.set(sd * 0.1, -0.1, 0.08));
      span(L.upper, L.sh, L.el);
      span(L.fore, L.el, hPos);
      L.glove.position.copy(hPos);
      L.glove.quaternion.copy(L.fore.quaternion);
      L.shJ.position.copy(L.sh);
      L.elbowJ.position.copy(L.el);

      poleVecTmp.subVectors(tPos, hPos).setLength(1.12);
      tPos.copy(hPos).add(poleVecTmp);
      span(L.pole, hPos, tPos);
      L.basket.position.copy(hPos).addScaledVector(poleVecTmp, 0.9);
      L.basket.quaternion.copy(L.pole.quaternion);
    }

    if (flexDirty) lastFlexApplied = pose.flex;
    span(yoke, legs[0].sh, legs[1].sh);

    // Subtle stumble wobble during tree recovery
    if ((state.stunTimer || 0) > 0) {
      lean.rotation.z = Math.sin(animClock * 18) * 0.28 * clamp(state.stunTimer / 0.65, 0, 1);
      lean.position.y = Math.abs(Math.sin(animClock * 14)) * 0.096;
    } else {
      lean.rotation.z = 0;
      lean.position.y = state.grounded ? 0.02 + Math.abs(Math.sin(lay * 0.7)) * 0.064 : 0;
    }

    updateSpray(dt, state, camera, viewportHeight);
  }

  function setVisible(val) {
    const v = Boolean(val);
    root.visible = v;
    sprayMesh.visible = v;
    contactShadow.visible = v;
  }

  return {
    group: root,
    sprayMesh,
    contactShadow,
    update,
    setVisible,
    resetEffects,
    resetSpray: resetEffects,
  };
}
