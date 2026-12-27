import * as THREE from "three";
import { LIFT_STYLE } from "./config.js";
import { buildStationFallback, createWindowGlowMaterial } from "./assets.js";
import { buildPolylineLut, getGalvanizedMetalTexture, samplePolyline } from "./utils.js";

/**
 * Optimized Alpine Lift Module:
 * - Thin dark-steel twin haul/return cables with real parabolic/catenary sag between pylons.
 * - Single InstancedMesh for all 134 steel cross-arm pylons aligned to cable azimuth.
 * - 2 InstancedMesh pools for all 50+ lift terminals (standard & hero hubs, ~450 -> 2 draw calls)
 *   with instanceId raycast picking intact and Golden Hour warm window glow.
 * - 3 InstancedMesh pools for gondola, chairlift, and Funitel carriers riding exact sagged strands.
 */

const GROUND_HEX = 0x2c3e50;
const SELECTED_HEX = 0x00bcd4;

function buildCatenaryStrandPoints(pathPts, isSurface, lateralOffsetM = 0) {
  const out = [];
  const subPerSpan = isSurface ? 2 : 9;

  for (let i = 0; i < pathPts.length - 1; i++) {
    const a = pathPts[i];
    const b = pathPts[i + 1];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const horizLen = Math.hypot(dx, dz);
    if (horizLen < 0.05) continue;

    const rx = (-dz / horizLen) * lateralOffsetM;
    const rz = (dx / horizLen) * lateralOffsetM;
    const sag = isSurface ? 0 : Math.min(horizLen * LIFT_STYLE.catenarySagRatio, LIFT_STYLE.maxSagM);

    const steps = isSurface ? 1 : subPerSpan;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const sagY = 4.0 * t * (1.0 - t) * sag;
      out.push([a[0] + dx * t + rx, a[1] + dy * t - sagY, a[2] + dz * t + rz]);
    }
  }

  if (pathPts.length >= 2) {
    const a = pathPts[pathPts.length - 2];
    const b = pathPts[pathPts.length - 1];
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const l = Math.hypot(dx, dz) || 1;
    out.push([b[0] + (-dz / l) * lateralOffsetM, b[1], b[2] + (dx / l) * lateralOffsetM]);
  }
  return out;
}

function buildStrandTubeGeometry(strandPts, radius) {
  const path = new THREE.CurvePath();
  for (let i = 0; i < strandPts.length - 1; i++) {
    const a = new THREE.Vector3(...strandPts[i]);
    const b = new THREE.Vector3(...strandPts[i + 1]);
    if (a.distanceToSquared(b) > 0.01) path.add(new THREE.LineCurve3(a, b));
  }
  const segs = Math.min(Math.max(strandPts.length * 2, 14), 300);
  return new THREE.TubeGeometry(path, segs, radius, 4, false);
}

export function createLiftLayers(lifts, assetRegistry) {
  const cableGroup = new THREE.Group();
  cableGroup.name = "lifts_cables";

  const pylonGroup = new THREE.Group();
  pylonGroup.name = "lifts_osm_pylons";

  const carrierGroup = new THREE.Group();
  carrierGroup.name = "lifts_carriers_visual_only";

  const groundGroup = new THREE.Group();
  groundGroup.name = "lifts_ground_profiles";

  const stationGroup = new THREE.Group();
  stationGroup.name = "lifts_stations_stylized";

  const qaStationGroup = new THREE.Group();
  qaStationGroup.name = "lifts_stations_qa_markers";

  const pickables = [];
  const cableMeshesById = new Map();
  const stationGlbScene = assetRegistry?.station?.scene || null;

  const { material: stationMat, uniforms: stationGlowUniforms } = createWindowGlowMaterial({
    roughness: 0.85,
    metalness: 0.06,
  });

  const stationQaGeo = new THREE.CylinderGeometry(6.5, 8.5, 14, 10);
  const midStationQaGeo = new THREE.CylinderGeometry(5.5, 7.0, 12, 8);
  const qaBaseMat = new THREE.MeshStandardMaterial({ color: 0x27ae60, emissive: 0x196f3d, emissiveIntensity: 0.3 });
  const qaTopMat = new THREE.MeshStandardMaterial({ color: 0xe74c3c, emissive: 0x922b21, emissiveIntensity: 0.3 });
  const qaMidMat = new THREE.MeshStandardMaterial({ color: 0xf39c12, emissive: 0x9c640c, emissiveIntensity: 0.3 });

  const pylonInstances = [];
  const heroStations = [];
  const chairStations = [];
  const surfaceStations = [];
  const surfaceTopStations = [];
  const stationExcludeZones = [];
  const gondolaSlots = [];
  const chairSlots = [];
  const funitelSlots = [];
  const rideableLifts = [];

  for (const lift of lifts) {
    const pathPts =
      lift.cablePathLocal && lift.cablePathLocal.length >= 2
        ? lift.cablePathLocal
        : lift.cableEndpointsLocal;
    const isSurface = Boolean(lift.isSurfaceLift);
    const isChair = !isSurface && lift.liftType === "chairlift";
    const isHero = !isSurface && !isChair; // Gondolas, Funitel, Cable Cars

    const gaugeHalf = isSurface
      ? 0
      : LIFT_STYLE.twinGaugeHalfM[lift.liftType] ?? LIFT_STYLE.twinGaugeHalfM.chairlift;
    const baseHex = isSurface ? LIFT_STYLE.surfaceCableColor : LIFT_STYLE.aerialCableColor;
    const radius = isSurface ? LIFT_STYLE.surfaceCableRadius : LIFT_STYLE.aerialCableRadius;

    const cableMat = new THREE.MeshStandardMaterial({
      color: baseHex,
      emissive: 0x000000,
      emissiveIntensity: 0.0,
      roughness: 0.42,
      metalness: 0.58,
    });

    const strandOffsets = isSurface ? [0] : [-gaugeHalf, gaugeHalf];
    const liftCableMeshes = [];
    const strandLuts = [];

    for (let sIdx = 0; sIdx < strandOffsets.length; sIdx++) {
      const saggedPts = buildCatenaryStrandPoints(pathPts, isSurface, strandOffsets[sIdx]);
      const cableMesh = new THREE.Mesh(buildStrandTubeGeometry(saggedPts, radius), cableMat);
      cableMesh.name = `${lift.id}_cable_${sIdx}`;
      cableMesh.userData = { featureType: "lift", data: lift, baseColor: baseHex };
      cableGroup.add(cableMesh);
      pickables.push(cableMesh);
      liftCableMeshes.push(cableMesh);

      if (!isSurface) {
        strandLuts.push({ lut: buildPolylineLut(saggedPts), dirSign: sIdx === 0 ? 1 : -1 });
      }
    }
    cableMeshesById.set(lift.id, { meshes: liftCableMeshes, material: cableMat, baseColor: baseHex });

    // Expose exact sagged uphill strand LUT + real pylon distances for Phase 6 rideable lifts
    const upPts = buildCatenaryStrandPoints(pathPts, isSurface, isSurface ? 0 : -gaugeHalf);
    const upLut = buildPolylineLut(upPts);
    const totalUp = Math.max(upLut.total, 1);
    const pylonDists = [];
    for (const py of lift.pylonsLocal || []) {
      const [px, , pz] = py.groundLocal;
      // Approximate along-cable distance using closest vertex projection ratio
      let bestD = Infinity;
      let bestDist = 0;
      for (let j = 0; j < upLut.points.length; j++) {
        const pt = upLut.points[j];
        const dd = (px - pt[0]) * (px - pt[0]) + (pz - pt[2]) * (pz - pt[2]);
        if (dd < bestD) {
          bestD = dd;
          bestDist = upLut.cum[j];
        }
      }
      if (bestDist > 2 && bestDist < totalUp - 2) pylonDists.push(bestDist);
    }
    pylonDists.sort((a, b) => a - b);
    rideableLifts.push({
      id: lift.id,
      name: lift.name || lift.id,
      liftType: lift.liftType,
      isSurfaceLift: isSurface,
      baseStationLocal: lift.baseStationLocal,
      topStationLocal: lift.topStationLocal,
      upLut,
      pylonDistances: pylonDists,
    });

    if (!isSurface && strandLuts.length === 2) {
      const spacing = lift.liftType === "funitel" ? 300 : 125;
      const speed = lift.liftType === "funitel" ? 26 : lift.liftType === "gondola" ? 20 : 15;
      const targetList =
        lift.liftType === "funitel"
          ? funitelSlots
          : lift.liftType === "gondola" || lift.liftType === "cable_car"
            ? gondolaSlots
            : chairSlots;

      for (const strand of strandLuts) {
        const perStrand = Math.max(2, Math.floor(strand.lut.total / spacing));
        for (let k = 0; k < perStrand; k++) {
          targetList.push({
            lut: strand.lut,
            phase: (k / perStrand) * strand.lut.total,
            dirSign: strand.dirSign,
            speed,
            swaySeed: k * 1.7 + strand.dirSign * 3.1,
          });
        }
      }
    }

    for (const py of lift.pylonsLocal || []) {
      const [gx, gy, gz] = py.groundLocal;
      const h = Math.max(py.heightM || lift.displayCableClearanceM || 8.0, 3.0);

      // Find the exact vertex in pathPts matching this pylon to compute smooth incoming+outgoing cable tangent
      let bestIdx = 0;
      let bestD2 = Infinity;
      for (let j = 0; j < pathPts.length; j++) {
        const dx = gx - pathPts[j][0];
        const dz = gz - pathPts[j][2];
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestIdx = j;
        }
      }
      const prevPt = pathPts[Math.max(0, bestIdx - 1)];
      const nextPt = pathPts[Math.min(pathPts.length - 1, bestIdx + 1)];
      const bestHeading = Math.atan2(nextPt[0] - prevPt[0], nextPt[2] - prevPt[2]);

      pylonInstances.push({
        x: gx,
        y: gy - 0.5,
        z: gz,
        h: h + 0.5,
        yaw: bestHeading,
        gaugeScale: isSurface ? 0.45 : gaugeHalf / 2.35,
      });
    }

    const [sbx, sby, sbz] = lift.baseStationLocal;
    const [stx, sty, stz] = lift.topStationLocal;
    const headingBase = Math.atan2(pathPts[1][0] - pathPts[0][0], pathPts[1][2] - pathPts[0][2]);
    const lastIdx = pathPts.length - 1;
    const headingTop = Math.atan2(
      pathPts[lastIdx][0] - pathPts[lastIdx - 1][0],
      pathPts[lastIdx][2] - pathPts[lastIdx - 1][2]
    );

    const registerStation = (posArr, heading, role) => {
      // Suppress duplicate giant OSM station shells overlapping aerial terminals
      if (!isSurface) {
        stationExcludeZones.push({
          x: posArr[0],
          z: posArr[2],
          r2: isHero ? 38 * 38 : 20 * 20,
          keepMinR2: 16 * 16,
        });
      }
      if (stationGlbScene) {
        const clone = stationGlbScene.clone(true);
        const sc = isSurface ? 0.55 : isHero ? 1.15 : 0.96;
        clone.scale.setScalar(sc);
        clone.position.set(posArr[0], posArr[1] - 0.5, posArr[2]);
        clone.rotation.y = heading;
        clone.traverse((child) => {
          if (child.isMesh) {
            child.castShadow = true;
            child.receiveShadow = true;
            child.userData = { featureType: "lift", stationRole: role, data: lift };
            pickables.push(child);
          }
        });
        stationGroup.add(clone);
      } else {
        const entry = {
          x: posArr[0],
          y: posArr[1] - 0.35,
          z: posArr[2],
          yaw: heading,
          scale: isSurface ? 1.0 : isHero ? 1.06 : 1.0,
          // Keep instanceColor white so baked concrete, Swiss-red accents, glass & snow stay vibrant
          colorHex: 0xffffff,
          meta: { featureType: "lift", stationRole: role, data: lift },
        };
        if (isSurface) {
          if (role === "top") surfaceTopStations.push(entry);
          else surfaceStations.push(entry);
        } else if (isHero) {
          heroStations.push(entry);
        } else {
          chairStations.push(entry);
        }
      }
    };

    registerStation([sbx, sby, sbz], headingBase, "base");
    registerStation([stx, sty, stz], headingTop, "top");

    for (const ms of lift.midStationsLocal || []) {
      const [mx, my, mz] = ms.groundLocal;
      registerStation([mx, my, mz], headingBase, "mid");

      const mMesh = new THREE.Mesh(midStationQaGeo, qaMidMat);
      mMesh.position.set(mx, my + 6, mz);
      mMesh.userData = { featureType: "lift", stationRole: "mid", data: lift };
      qaStationGroup.add(mMesh);
      pickables.push(mMesh);
    }

    if (lift.groundPointsLocal && lift.groundPointsLocal.length >= 2) {
      const gPts = lift.groundPointsLocal.map(([x, y, z]) => new THREE.Vector3(x, y + 1.0, z));
      const gLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(gPts),
        new THREE.LineBasicMaterial({ color: GROUND_HEX, transparent: true, opacity: 0.5 })
      );
      gLine.name = `${lift.id}_ground`;
      groundGroup.add(gLine);
    }

    const baseMesh = new THREE.Mesh(stationQaGeo, qaBaseMat);
    baseMesh.position.set(sbx, sby + 7, sbz);
    baseMesh.userData = { featureType: "lift", stationRole: "base", data: lift };
    qaStationGroup.add(baseMesh);
    pickables.push(baseMesh);

    const topMesh = new THREE.Mesh(stationQaGeo, qaTopMat);
    topMesh.position.set(stx, sty + 7, stz);
    topMesh.userData = { featureType: "lift", stationRole: "top", data: lift };
    qaStationGroup.add(topMesh);
    pickables.push(topMesh);
  }

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  // Build 4 InstancedMesh pools for all procedural lift terminals (hero, chair UNI-G, surface base, surface top)
  function addStationPool(name, variant, list) {
    if (list.length === 0) return;
    const geom = buildStationFallback(variant);
    const mesh = new THREE.InstancedMesh(geom, stationMat, list.length);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const metaList = [];
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.setScalar(s.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.setHex(s.colorHex);
      mesh.setColorAt(i, color);
      metaList.push(s.meta);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.userData = { instanceMeta: metaList };
    stationGroup.add(mesh);
    pickables.push(mesh);
  }

  if (!stationGlbScene) {
    addStationPool("lift_stations_hero", "hero", heroStations);
    addStationPool("lift_stations_chair_unig", "chair", chairStations);
    addStationPool("lift_stations_surface_base", "surface", surfaceStations);
    addStationPool("lift_stations_surface_top", "surface_top", surfaceTopStations);
  }

  // Single InstancedMesh for all 134 steel pylons
  let pylonMesh = null;
  if (pylonInstances.length > 0 && assetRegistry?.pylon?.geometry) {
    const metalTex = getGalvanizedMetalTexture();
    const pylonMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: metalTex,
      bumpMap: metalTex,
      bumpScale: 0.14,
      roughness: 0.50,
      metalness: 0.48,
      envMapIntensity: 0.95,
    });
    pylonMesh = new THREE.InstancedMesh(assetRegistry.pylon.geometry, pylonMat, pylonInstances.length);
    pylonMesh.name = "lifts_pylons_instanced";
    pylonMesh.castShadow = true;
    pylonMesh.receiveShadow = true;
    for (let i = 0; i < pylonInstances.length; i++) {
      const py = pylonInstances[i];
      dummy.position.set(py.x, py.y, py.z);
      dummy.rotation.set(0, py.yaw, 0);
      dummy.scale.set(py.gaugeScale, py.h, 1.0);
      dummy.updateMatrix();
      pylonMesh.setMatrixAt(i, dummy.matrix);
    }
    pylonMesh.instanceMatrix.needsUpdate = true;
    pylonGroup.add(pylonMesh);
  }

  function setPylonHiddenNear(x, z, hidden) {
    if (!pylonMesh) return;
    for (let i = 0; i < pylonInstances.length; i++) {
      const py = pylonInstances[i];
      if (Math.hypot(py.x - x, py.z - z) < 3.0) {
        dummy.position.set(py.x, py.y, py.z);
        dummy.rotation.set(0, py.yaw, 0);
        dummy.scale.set(hidden ? 0 : py.gaugeScale, hidden ? 0 : py.h, hidden ? 0 : 1.0);
        dummy.updateMatrix();
        pylonMesh.setMatrixAt(i, dummy.matrix);
      }
    }
    pylonMesh.instanceMatrix.needsUpdate = true;
  }

  // Distinct InstancedMesh pools for gondolas, chairlifts, and Funitel cabins
  const carrierMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.34,
    metalness: 0.25,
    envMapIntensity: 1.15,
  });

  const carrierPools = [];
  function addCarrierPool(name, geom, slots) {
    if (!geom || slots.length === 0) return;
    const mesh = new THREE.InstancedMesh(geom, carrierMat, slots.length);
    mesh.name = name;
    mesh.castShadow = true;
    carrierGroup.add(mesh);
    carrierPools.push({ mesh, slots });
  }

  addCarrierPool("carriers_gondola", assetRegistry?.gondola?.geometry, gondolaSlots);
  addCarrierPool("carriers_chair", assetRegistry?.chair?.geometry, chairSlots);
  addCarrierPool("carriers_funitel", assetRegistry?.funitel?.geometry, funitelSlots);

  groundGroup.visible = false;
  qaStationGroup.visible = false;

  const pos = new THREE.Vector3();
  const dir = new THREE.Vector3();
  let elapsed = 0;

  function updateCarriers(dt) {
    if (!carrierGroup.visible || carrierPools.length === 0) return;
    elapsed += dt;
    for (const pool of carrierPools) {
      const { mesh, slots } = pool;
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        const len = Math.max(s.lut.total, 1);
        let d = (s.phase + s.dirSign * s.speed * elapsed) % len;
        if (d < 0) d += len;
        samplePolyline(s.lut, d, pos, dir);
        const sway = Math.sin(elapsed * 1.3 + s.swaySeed) * 0.045;
        dummy.position.set(pos.x, pos.y, pos.z);
        dummy.rotation.set(0, Math.atan2(dir.x, dir.z), sway);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  updateCarriers(0);

  return {
    cableGroup,
    pylonGroup,
    carrierGroup,
    carrierCount: gondolaSlots.length + chairSlots.length + funitelSlots.length,
    groundGroup,
    stationGroup,
    qaStationGroup,
    stationExcludeZones,
    pickables,
    getRideableLifts: () => rideableLifts,
    updateCarriers,
    setWindowGlow(intensity) {
      stationGlowUniforms.uWindowGlow.value = intensity;
    },
    setPylonHiddenNear,
    highlight(selectedId) {
      for (const [id, entry] of cableMeshesById.entries()) {
        if (id === selectedId) {
          entry.material.color.setHex(SELECTED_HEX);
          entry.material.emissive.setHex(SELECTED_HEX);
          entry.material.emissiveIntensity = 0.75;
        } else {
          entry.material.color.setHex(entry.baseColor);
          entry.material.emissive.setHex(0x000000);
          entry.material.emissiveIntensity = 0.0;
        }
      }
    },
  };
}
