import * as THREE from "three";

/**
 * Reusable piste rendering module (M4D-Polish).
 * - Map Mode defaults to clean, difficulty-tinted groomed snow ribbons (VISUAL-ONLY
 *   estimated widths: 22 m blue, 19 m red, 15 m black) so runs read smoothly without
 *   spaghetti tube clutter.
 * - Centerline QA tubes default OFF (instantly toggleable via UI) and remain slim/soft.
 * - Both ribbons and centerlines are clickable for Feature Inspector provenance.
 */

const DIFFICULTY_HEX = {
  blue: 0x1e78e8,
  red: 0xd93030,
  black: 0x20252e,
  yellow_itinerary: 0xe5b81a,
  unknown: 0x7d8b99,
};

const RIBBON_STYLE = {
  blue: { color: 0x1d4ed8, emissive: 0x1e40af, opacity: 0.40 },
  red: { color: 0xb91c1c, emissive: 0x991b1b, opacity: 0.40 },
  black: { color: 0x111827, emissive: 0x090d14, opacity: 0.52 },
};

const DIFFICULTY_LIFT_Y = {
  blue: 1.45,
  red: 1.75,
  black: 2.05,
  yellow_itinerary: 2.25,
  unknown: 1.35,
};

// VISUAL-ONLY estimated groomed corridor widths (meters) — NOT verified OSM widths.
const VISUAL_GROOMED_WIDTH_M = {
  blue: 22,
  red: 19,
  black: 15,
  yellow_itinerary: 0, // Off-piste / un-groomed itinerary
  unknown: 0,
};

const SELECTED_HEX = 0x00d8e8;
const ANOMALY_HEX = 0xf59e0b;

const WIDTH_PRESETS = {
  thin: { downhill: 1.15, other: 0.85 },
  qa: { downhill: 3.1, other: 1.75 },
};

function smoothChaikinXZ(points, passes = 2) {
  // Visual-only corner smoothing for groomed ribbons (raw OSM pointsLocal stays untouched).
  // Preserves optional 4th component (variable width in meters).
  let pts = points.map((p) => (p.length >= 4 ? [p[0], p[1], p[2], p[3]] : [p[0], p[1], p[2], 0]));
  for (let pass = 0; pass < passes; pass++) {
    if (pts.length < 3) break;
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (i > 0) {
        next.push([
          a[0] * 0.75 + b[0] * 0.25,
          a[1] * 0.75 + b[1] * 0.25,
          a[2] * 0.75 + b[2] * 0.25,
          a[3] * 0.75 + b[3] * 0.25,
        ]);
      }
      if (i < pts.length - 2) {
        next.push([
          a[0] * 0.25 + b[0] * 0.75,
          a[1] * 0.25 + b[1] * 0.75,
          a[2] * 0.25 + b[2] * 0.75,
          a[3] * 0.25 + b[3] * 0.75,
        ]);
      }
    }
    next.push(pts[pts.length - 1]);
    pts = next;
  }
  return pts;
}

function densifyPolylineXZ(points, maxStepM = 3.5) {
  if (points.length < 2) return points;
  const out = [points[0]];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dist = Math.hypot(b[0] - a[0], b[2] - a[2]);
    if (dist <= maxStepM) {
      out.push(b);
      continue;
    }
    const steps = Math.ceil(dist / maxStepM);
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      out.push([
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
        a[3] + (b[3] - a[3]) * t,
      ]);
    }
  }
  return out;
}

function buildGroomedRibbonGeometry(pointsLocal, fallbackWidthM, sampleTerrain, liftOffset, widthProfile = null) {
  // Variable-width groomed ribbon:
  // - Uses evidence-based per-vertex widths from piste_widths.json when available
  // - 2-pass Chaikin corner smoothing + <=3.5 m longitudinal subdivision
  // - 5-point terrain-sampled cross-section to eliminate convex-ridge snow poking
  // - Keeps FULL width at true connected junctions (no pinched gaps!); rounded taper only on free ends
  const vWidths = widthProfile?.vertexWidthsM;
  const hasPerVertex = Array.isArray(vWidths) && vWidths.length === pointsLocal.length;
  const ptsWithW = pointsLocal.map((p, i) => [p[0], p[1], p[2], hasPerVertex ? vWidths[i] : fallbackWidthM]);

  const smoothed = smoothChaikinXZ(ptsWithW, 2);
  const dense = densifyPolylineXZ(smoothed, 3.5);
  const n = dense.length;
  const cols = 5; // [-1, -0.5, 0, +0.5, +1] * halfW
  const colFracs = [-1.0, -0.5, 0.0, 0.5, 1.0];

  const cumDist = new Float32Array(n);
  for (let i = 1; i < n; i++) {
    cumDist[i] = cumDist[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][2] - dense[i - 1][2]);
  }
  const totalLen = Math.max(cumDist[n - 1], 1);
  const taperLen = Math.min(16.0, totalLen * 0.18);
  const joinStart = Boolean(widthProfile?.junctionStart);
  const joinEnd = Boolean(widthProfile?.junctionEnd);

  const segRight = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = dense[i + 1][0] - dense[i][0];
    const dz = dense[i + 1][2] - dense[i][2];
    const l = Math.hypot(dx, dz) || 1;
    segRight.push([-dz / l, dx / l]);
  }

  const positions = new Float32Array(n * cols * 3);
  const indices = new Uint32Array((n - 1) * (cols - 1) * 6);

  for (let i = 0; i < n; i++) {
    let rx, rz, miterScale = 1.0;
    if (i === 0) {
      [rx, rz] = segRight[0];
    } else if (i === n - 1) {
      [rx, rz] = segRight[n - 2];
    } else {
      const [r0x, r0z] = segRight[i - 1];
      const [r1x, r1z] = segRight[i];
      let bx = r0x + r1x;
      let bz = r0z + r1z;
      const bl = Math.hypot(bx, bz);
      if (bl < 1e-4) {
        rx = r0x;
        rz = r0z;
      } else {
        bx /= bl;
        bz /= bl;
        rx = bx;
        rz = bz;
        const dot = Math.max(bx * r1x + bz * r1z, 0.45);
        miterScale = Math.min(1.0 / dot, 1.25);
      }
    }

    // Rounded end-cap taper ONLY at unconnected endpoints; keep full width at true junctions!
    const dStart = cumDist[i];
    const dEnd = totalLen - cumDist[i];
    let capFactor = 1.0;
    if (!joinStart && dStart < taperLen) {
      const u = Math.min(Math.max(dStart / Math.max(taperLen, 0.1), 0), 1);
      capFactor = Math.min(capFactor, 0.14 + 0.86 * Math.sin(u * Math.PI * 0.5));
    }
    if (!joinEnd && dEnd < taperLen) {
      const u = Math.min(Math.max(dEnd / Math.max(taperLen, 0.1), 0), 1);
      capFactor = Math.min(capFactor, 0.14 + 0.86 * Math.sin(u * Math.PI * 0.5));
    }

    const halfWBase = Math.max(dense[i][3] || fallbackWidthM, 4.0) * 0.5;
    const effHalf = halfWBase * miterScale * capFactor;
    const [cx, cy, cz] = dense[i];

    for (let c = 0; c < cols; c++) {
      const f = colFracs[c];
      const px = cx + rx * effHalf * f;
      const pz = cz + rz * effHalf * f;
      const s = sampleTerrain ? sampleTerrain(px, pz) : null;
      const py = (s ? s.y : cy) + liftOffset;
      const base = (i * cols + c) * 3;
      positions[base] = px;
      positions[base + 1] = py;
      positions[base + 2] = pz;
    }
  }

  let p = 0;
  for (let i = 0; i < n - 1; i++) {
    const rowA = i * cols;
    const rowB = (i + 1) * cols;
    for (let c = 0; c < cols - 1; c++) {
      const a = rowA + c;
      const b = rowA + c + 1;
      const d = rowB + c;
      const e = rowB + c + 1;
      indices[p++] = a;
      indices[p++] = d;
      indices[p++] = b;
      indices[p++] = b;
      indices[p++] = d;
      indices[p++] = e;
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  geom.computeVertexNormals();
  return geom;
}

export function createPisteLayers(pistes, sampleTerrain, pisteWidths = null) {
  const outlineIds = new Set(pisteWidths?.polygonOutlineIds || []);
  const perPisteW = pisteWidths?.perPiste || {};
  const downhillGroup = new THREE.Group();
  downhillGroup.name = "pistes_downhill";

  const ribbonGroup = new THREE.Group();
  ribbonGroup.name = "pistes_groomed_ribbons_visual_only";

  const otherGroup = new THREE.Group();
  otherGroup.name = "pistes_other";

  const anomalyGroup = new THREE.Group();
  anomalyGroup.name = "pistes_m2_anomalies";

  const pickables = [];
  const meshesById = new Map();
  const tubeEntries = [];

  function registerMesh(id, mesh) {
    let arr = meshesById.get(id);
    if (!arr) {
      arr = [];
      meshesById.set(id, arr);
    }
    arr.push(mesh);
  }

  const ribbonLiftByDiff = { blue: 0.62, red: 0.74, black: 0.86 };

  // Shared materials by difficulty (5 tube + 3 ribbon + 1 selected instead of 300+ clones!)
  const tubeMatCache = new Map();
  const ribbonMatCache = new Map();
  const selectedMat = new THREE.MeshStandardMaterial({
    color: SELECTED_HEX,
    emissive: SELECTED_HEX,
    emissiveIntensity: 0.85,
    roughness: 0.55,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const anomalyMat = new THREE.MeshBasicMaterial({
    color: ANOMALY_HEX,
    transparent: true,
    opacity: 0.65,
    wireframe: true,
  });

  function getTubeMat(hex, isDownhill) {
    const key = `${hex}_${isDownhill ? 1 : 0}`;
    if (!tubeMatCache.has(key)) {
      tubeMatCache.set(
        key,
        new THREE.MeshStandardMaterial({
          color: hex,
          emissive: hex,
          emissiveIntensity: isDownhill ? 0.18 : 0.1,
          roughness: 0.65,
          metalness: 0.0,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        })
      );
    }
    return tubeMatCache.get(key);
  }

  function getRibbonMat(diff) {
    if (!ribbonMatCache.has(diff)) {
      const rStyle = RIBBON_STYLE[diff];
      ribbonMatCache.set(
        diff,
        new THREE.MeshStandardMaterial({
          color: rStyle.color,
          emissive: rStyle.emissive,
          emissiveIntensity: 0.22,
          roughness: 0.8,
          metalness: 0.0,
          transparent: true,
          opacity: rStyle.opacity,
          depthWrite: false,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        })
      );
    }
    return ribbonMatCache.get(diff);
  }

  for (const piste of pistes) {
    if (!piste.pointsLocal || piste.pointsLocal.length < 2) continue;
    const wInfo = perPisteW[piste.id] || null;
    if (outlineIds.has(piste.id) || wInfo?.isAreaPolygonOutline) {
      // Closed OSM `area=yes` polygon outlines are rendered in the baked terrain snowpack,
      // not as bogus looping centerline ribbons/tubes.
      continue;
    }
    const pisteMeta = wInfo
      ? {
          ...piste,
          widthSource: wInfo.widthSource,
          widthConfidence: wInfo.confidence,
          widthMinM: wInfo.minM,
          widthMedianM: wInfo.medianM,
          widthMaxM: wInfo.maxM,
        }
      : piste;
    const isDownhill = piste.pisteType === "downhill";
    const liftY = isDownhill
      ? DIFFICULTY_LIFT_Y[piste.difficulty] ?? 1.5
      : 1.25;
    const pts = piste.pointsLocal.map(([x, y, z]) => new THREE.Vector3(x, y + liftY, z));
    const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
    const segs = Math.min(Math.max(pts.length * 2, 16), 200);

    const thinGeom = new THREE.TubeGeometry(
      curve,
      segs,
      isDownhill ? WIDTH_PRESETS.thin.downhill : WIDTH_PRESETS.thin.other,
      5,
      false
    );

    const baseColor = isDownhill
      ? DIFFICULTY_HEX[piste.difficulty] ?? DIFFICULTY_HEX.unknown
      : 0x6f8499;
    const mat = getTubeMat(baseColor, isDownhill);

    const mesh = new THREE.Mesh(thinGeom, mat);
    mesh.name = piste.id;
    mesh.userData = { featureType: "piste", data: pisteMeta, baseMaterial: mat };

    if (isDownhill) {
      downhillGroup.add(mesh);
      const ribbonW = VISUAL_GROOMED_WIDTH_M[piste.difficulty] ?? 0;
      const rStyle = RIBBON_STYLE[piste.difficulty];
      if (ribbonW > 0 && rStyle) {
        const rGeom = buildGroomedRibbonGeometry(
          piste.pointsLocal,
          ribbonW,
          sampleTerrain,
          ribbonLiftByDiff[piste.difficulty] ?? 0.6,
          wInfo
        );
        const rMat = getRibbonMat(piste.difficulty);
        const rMesh = new THREE.Mesh(rGeom, rMat);
        rMesh.name = `${piste.id}_ribbon`;
        rMesh.userData = { featureType: "piste", data: pisteMeta, baseMaterial: rMat };
        ribbonGroup.add(rMesh);
        pickables.push(rMesh);
        registerMesh(piste.id, rMesh);
      } else if (piste.difficulty === "yellow_itinerary") {
        const yMesh = new THREE.Mesh(thinGeom, mat);
        yMesh.userData = { featureType: "piste", data: pisteMeta, baseMaterial: mat };
        ribbonGroup.add(yMesh);
        pickables.push(yMesh);
        registerMesh(piste.id, yMesh);
      }
    } else {
      otherGroup.add(mesh);
    }
    pickables.push(mesh);
    registerMesh(piste.id, mesh);
    // Defer QA tube geometry creation until QA width mode is actually enabled
    tubeEntries.push({ mesh, thinGeom, qaGeom: null, curve, segs, isDownhill });

    if (piste.hasM2Anomaly) {
      const aGeom = new THREE.TubeGeometry(curve, segs, 4.2, 5, false);
      const aMesh = new THREE.Mesh(aGeom, anomalyMat);
      aMesh.userData = { featureType: "piste", data: piste };
      anomalyGroup.add(aMesh);
    }
  }

  downhillGroup.visible = false;
  otherGroup.visible = false;
  anomalyGroup.visible = false;

  function setDifficultyFilter(filter) {
    const match = (mesh) => {
      if (filter === "all") return true;
      return mesh.userData?.data?.difficulty === filter;
    };
    for (const child of ribbonGroup.children) child.visible = match(child);
    for (const child of downhillGroup.children) child.visible = match(child);
  }

  let currentHighlightedId = null;

  return {
    downhillGroup,
    ribbonGroup,
    otherGroup,
    anomalyGroup,
    pickables,
    setDifficultyFilter,
    setWidthMode(mode) {
      const useQa = mode === "qa";
      for (const e of tubeEntries) {
        if (useQa && !e.qaGeom) {
          e.qaGeom = new THREE.TubeGeometry(
            e.curve,
            e.segs,
            e.isDownhill ? WIDTH_PRESETS.qa.downhill : WIDTH_PRESETS.qa.other,
            5,
            false
          );
        }
        e.mesh.geometry = useQa ? e.qaGeom : e.thinGeom;
      }
    },
    highlight(selectedId) {
      if (currentHighlightedId && meshesById.has(currentHighlightedId)) {
        for (const m of meshesById.get(currentHighlightedId)) {
          m.material = m.userData.baseMaterial;
        }
      }
      currentHighlightedId = selectedId;
      if (selectedId && meshesById.has(selectedId)) {
        for (const m of meshesById.get(selectedId)) {
          m.material = selectedMat;
        }
      }
    },
  };
}
