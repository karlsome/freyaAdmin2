import { memo, useRef, useState } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import StatusGlow from "./StatusGlow";
import { hashUnit, phaseFor, useCycleFlash } from "./twinHooks";
import { NC_DEPTH, ncLengthFor } from "../../data/factoryLayouts/kose";

const COLORS = {
  frame: "#e9edf2",
  base: "#3b4048",
  carriage: "#2f343b",
  beam: "#d5dae1",
  rail: "#25292f",
  table: "#e7d2b5",
  conveyor: "#86cf9a",
  slat: "#5ea874",
  head: "#f4f6f8",
  cap: "#f08a4b",
  tube: "#1f2328",
  light: "#ff7a2f",
};

// Shared geometries across all 18 NC cutters (eliminates ~430 duplicate GPU buffers & 50k RoundedBox triangles)
const BOX_GEO = new THREE.BoxGeometry(1, 1, 1);
const CYL_GEO = new THREE.CylinderGeometry(1, 1, 1, 8);
const NOZZLE_GEO = new THREE.CylinderGeometry(0.012, 0.02, 0.05, 8);
const TIP_GEO = new THREE.SphereGeometry(0.025, 8, 8);
const SCREEN_GEO = new THREE.PlaneGeometry(0.2, 0.13);

// Shared static materials across all 18 NC cutters
const MAT_BASE = new THREE.MeshStandardMaterial({ color: COLORS.base, roughness: 0.7 });
const MAT_TABLE = new THREE.MeshStandardMaterial({ color: COLORS.table, roughness: 0.9 });
const MAT_CONVEYOR = new THREE.MeshStandardMaterial({ color: COLORS.conveyor, roughness: 0.8 });
const MAT_SLAT = new THREE.MeshStandardMaterial({ color: COLORS.slat });
const MAT_CARRIAGE = new THREE.MeshStandardMaterial({ color: COLORS.carriage, roughness: 0.5 });
const MAT_BEAM = new THREE.MeshStandardMaterial({ color: COLORS.beam, roughness: 0.35, metalness: 0.3 });
const MAT_RAIL = new THREE.MeshStandardMaterial({ color: COLORS.rail });
const MAT_HEAD = new THREE.MeshStandardMaterial({ color: COLORS.head, roughness: 0.4 });
const MAT_CAP = new THREE.MeshStandardMaterial({ color: COLORS.cap, roughness: 0.5 });
const MAT_NOZZLE = new THREE.MeshStandardMaterial({ color: "#9aa3ad", metalness: 0.7, roughness: 0.3 });
const MAT_TIP = new THREE.MeshBasicMaterial({ color: "#ffb26b", toneMapped: false });
const MAT_TUBE = new THREE.MeshStandardMaterial({ color: COLORS.tube, roughness: 0.5, metalness: 0.4 });
const MAT_PED_TOP = new THREE.MeshStandardMaterial({ color: COLORS.frame, roughness: 0.4 });
const MAT_PED_SCREEN_ON = new THREE.MeshStandardMaterial({ color: "#1e293b", emissive: "#38bdf8", emissiveIntensity: 0.5 });
const MAT_PED_SCREEN_OFF = new THREE.MeshStandardMaterial({ color: "#1e293b", emissive: "#38bdf8", emissiveIntensity: 0.05 });
const MAT_PED_STOP = new THREE.MeshStandardMaterial({ color: "#ef4444", emissive: "#ef4444", emissiveIntensity: 0.4 });
const MAT_PED_KNOB = new THREE.MeshStandardMaterial({ color: "#f8fafc" });

function moveTowards(current, target, maxDelta) {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}

function pickNextCncStep(st, t, minX, maxX, maxZ) {
  const spanX = maxX - minX;
  const r = Math.random();

  if (r < 0.22) {
    // Rapid G00 traverse to a new region on the cutting bed (blade lifted)
    st.mode = "rapid";
    st.targetX = minX + Math.random() * spanX;
    st.targetZ = (Math.random() * 2 - 1) * maxZ;
    st.speedX = 0.75 + Math.random() * 0.65;
    st.speedZ = 0.85 + Math.random() * 0.65;
    st.headSpread = 0.09 + Math.random() * 0.09;
    st.cutting = false;
    st.nextAt = t + 0.35 + Math.random() * 0.55;
  } else if (r < 0.52) {
    // Longitudinal X cutting stroke (steady feedrate along X, holding or slightly tapering Z)
    st.mode = "cutX";
    const dir = st.cmdX > (minX + maxX) * 0.5 ? -1 : 1;
    const stroke = (0.25 + Math.random() * 0.65) * spanX;
    st.targetX = Math.max(minX, Math.min(maxX, st.cmdX + dir * stroke));
    st.targetZ = Math.max(-maxZ, Math.min(maxZ, st.cmdZ + (Math.random() - 0.5) * maxZ * 0.35));
    st.speedX = 0.18 + Math.random() * 0.32;
    st.speedZ = 0.12 + Math.random() * 0.2;
    st.cutting = true;
    st.nextAt = t + 1.0 + Math.random() * 1.9;
  } else if (r < 0.76) {
    // Cross-cut / slitting pass across Z while indexing X slightly
    st.mode = "cutZ";
    const stepX = (Math.random() - 0.45) * spanX * 0.18;
    st.targetX = Math.max(minX, Math.min(maxX, st.cmdX + stepX));
    const zDir = st.cmdZ >= 0 ? -1 : 1;
    st.targetZ = zDir * (0.45 + Math.random() * 0.55) * maxZ;
    st.speedX = 0.22 + Math.random() * 0.25;
    st.speedZ = 0.28 + Math.random() * 0.38;
    st.headSpread = 0.095 + Math.random() * 0.08;
    st.cutting = true;
    st.nextAt = t + 0.75 + Math.random() * 1.4;
  } else if (r < 0.91) {
    // Local contour / die-cut nesting pass (rapid small oscillations around anchor point)
    st.mode = "contour";
    st.anchorX = st.cmdX;
    st.anchorZ = st.cmdZ;
    st.ampX = 0.035 + Math.random() * 0.075;
    st.ampZ = 0.045 + Math.random() * 0.11;
    st.freqX = 4.5 + Math.random() * 6.5;
    st.freqZ = 5.5 + Math.random() * 7.5;
    st.cutting = true;
    st.nextAt = t + 0.9 + Math.random() * 1.6;
  } else {
    // Short dwell / blade plunge / vacuum lock pause
    st.mode = "dwell";
    st.targetX = st.cmdX;
    st.targetZ = st.cmdZ;
    st.cutting = false;
    st.nextAt = t + 0.22 + Math.random() * 0.65;
  }
}

function Tube({ from, to, radius = 0.022 }) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const length = Math.hypot(dx, dy, dz);
  const mid = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2];
  // Orient cylinder (default along Y) toward the segment direction
  const rotation = dx !== 0 ? [0, 0, Math.PI / 2] : dz !== 0 ? [Math.PI / 2, 0, 0] : [0, 0, 0];
  return (
    <mesh
      position={mid}
      rotation={rotation}
      scale={[radius, length, radius]}
      geometry={CYL_GEO}
      material={MAT_TUBE}
    />
  );
}

/**
 * Low-poly model of the 小瀬 NC flatbed cutting machine:
 * white/charcoal body, beige cutting bed, green conveyor feed, charcoal gantry with
 * orange indicator lights, 1–2 white cutting heads, black tubular safety rails and a
 * control pedestal. The gantry and heads execute randomized, unsynchronized CNC toolpaths while running.
 */
/**
 * Second gantry beam for double-beam cutters (RPNC01). Same look as the main gantry with one head;
 * runs its own randomized toolpath on the far half of the bed while the machine is running.
 */
function SecondGantry({ id, D, minX, maxX, maxZ, running, off, callColor }) {
  const restX = off ? maxX : minX + hashUnit(id, 7) * (maxX - minX);
  const gantryRef = useRef();
  const headRef = useRef();
  const tipRef = useRef();
  const lightMats = useRef([]);
  const cncRef = useRef(null);
  const phase = phaseFor(`${id}:beam2`);

  useFrame(({ clock }, delta) => {
    const t = clock.getElapsedTime();
    const dt = Math.min(delta, 0.1);
    const k = Math.min(1, dt * 4);
    if (running) {
      if (!cncRef.current) {
        const x = gantryRef.current ? gantryRef.current.position.x : restX;
        cncRef.current = { mode: "cutX", cmdX: x, cmdZ: 0, targetX: x, targetZ: 0, anchorX: x, anchorZ: 0, speedX: 0.25, speedZ: 0.3, ampX: 0.05, ampZ: 0.07, freqX: 5.5, freqZ: 6.5, cutting: true, nextAt: t + 0.4 + Math.random() * 1.5 };
      }
      const st = cncRef.current;
      if (t >= st.nextAt) pickNextCncStep(st, t, minX, maxX, maxZ);
      if (st.mode === "contour") {
        st.cmdX = Math.max(minX, Math.min(maxX, st.anchorX + Math.sin(t * st.freqX + phase) * st.ampX));
        st.cmdZ = Math.max(-maxZ, Math.min(maxZ, st.anchorZ + Math.cos(t * st.freqZ + phase) * st.ampZ));
      } else {
        st.cmdX = moveTowards(st.cmdX, st.targetX, st.speedX * dt);
        st.cmdZ = moveTowards(st.cmdZ, st.targetZ, st.speedZ * dt);
      }
      const servo = Math.min(1, dt * 14);
      if (gantryRef.current) gantryRef.current.position.x += (st.cmdX - gantryRef.current.position.x) * servo;
      if (headRef.current) headRef.current.position.z += (st.cmdZ - headRef.current.position.z) * servo;
    } else {
      cncRef.current = null;
      if (gantryRef.current) gantryRef.current.position.x += (restX - gantryRef.current.position.x) * k;
      if (headRef.current) headRef.current.position.z += (0 - headRef.current.position.z) * k;
    }
    const cutting = running && (cncRef.current?.cutting ?? true);
    const intensity = callColor
      ? 2.8 + Math.sin(t * 9) * 1.6
      : running
        ? (cutting ? 2.4 : 1.5) + Math.sin(t * 6 + phase) * 0.55
        : off ? 0.1 : 0.8;
    lightMats.current.forEach((m) => { if (m) m.emissiveIntensity = intensity; });
    if (tipRef.current) tipRef.current.scale.setScalar(cutting ? 1 : 0.001);
  });

  return (
    <group ref={gantryRef} position={[restX, 0, 0]}>
      {[-1, 1].map((side) => (
        <group key={side} position={[0, 0.63, side * (D / 2 + 0.05)]}>
          <mesh scale={[0.28, 0.44, 0.2]} geometry={BOX_GEO} material={MAT_CARRIAGE} />
          <mesh position={[0, 0.08, side * 0.102]} scale={[0.1, 0.03, 0.005]} geometry={BOX_GEO}>
            <meshStandardMaterial
              ref={(m) => { lightMats.current[side > 0 ? 1 : 0] = m; }}
              color={callColor || COLORS.light}
              emissive={callColor || COLORS.light}
              emissiveIntensity={off ? 0.1 : 0.8}
              toneMapped={false}
            />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.76, 0]} scale={[0.17, 0.13, D + 0.14]} geometry={BOX_GEO} material={MAT_BEAM} castShadow />
      <mesh position={[0.1, 0.71, 0]} scale={[0.04, 0.04, D + 0.02]} geometry={BOX_GEO} material={MAT_RAIL} />
      <group ref={headRef}>
        <group position={[0.15, 0, 0]}>
          <mesh position={[0, 0.62, 0]} scale={[0.1, 0.3, 0.12]} geometry={BOX_GEO} material={MAT_HEAD} />
          <mesh position={[0, 0.8, 0]} scale={[0.11, 0.07, 0.13]} geometry={BOX_GEO} material={MAT_CAP} />
          <mesh position={[0, 0.47, 0]} geometry={NOZZLE_GEO} material={MAT_NOZZLE} />
          <mesh ref={tipRef} position={[0, 0.455, 0]} geometry={TIP_GEO} material={MAT_TIP} />
        </group>
      </group>
    </group>
  );
}

const NcCutter = memo(function NcCutter({ id, position, noOfHead = 1, tableLength = 1200, length, depth, rotationY = 0, beams = 1, status, selected, cycle, call, onSelect }) {
  const L = length || ncLengthFor(tableLength);
  const D = depth || NC_DEPTH;
  const heads = Math.max(1, Math.min(2, Number(noOfHead) || 1));
  const running = status === "running";
  const phase = phaseFor(id);

  // Per-machine deterministic rest/initial coordinates so even idle or freshly-mounted machines never line up
  // Double-beam machines split the bed: beam 1 works the feed half, beam 2 the far half
  const doubleBeam = Number(beams) === 2;
  const minX = doubleBeam ? -L * 0.24 : -L * 0.14;
  const maxX = doubleBeam ? L * 0.04 : L * 0.36;
  const maxZ = D * 0.25;
  const gantryRestX = (status === "off" || status === "powerOff")
    ? (doubleBeam ? -L * 0.24 : -L * 0.16)
    : minX + hashUnit(id, 1) * (maxX - minX);
  const initialStartX = running
    ? minX + hashUnit(id, 2) * (maxX - minX)
    : gantryRestX;
  const initialStartZ = running
    ? (hashUnit(id, 3) * 2 - 1) * maxZ
    : 0;

  const groupRef = useRef();
  const gantryRef = useRef();
  const headsRef = useRef();
  const head0Ref = useRef();
  const head1Ref = useRef();
  const frameMatRef = useRef();
  const lightMats = useRef([]);
  const tipRef = useRef();
  const cncRef = useRef(null);
  const [hovered, setHovered] = useState(false);
  const flashRef = useCycleFlash(cycle);

  const callColor = call?.leader
    ? "#ef4444"
    : call?.stop
      ? "#a855f7"
      : call?.box
        ? "#f59e0b"
        : call?.material
          ? "#3b82f6"
          : call?.quality
            ? "#7c3aed"
            : null;

  useFrame(({ clock }, delta) => {
    const t = clock.getElapsedTime();
    const hasFlash = flashRef.current !== null && flashRef.current !== undefined && (t - flashRef.current) < 0.8;
    const targetLift = hovered || selected ? 0.06 : 0;

    // Fast path: if machine is not running, not calling, not flashing, and already settled at rest pose, skip per-frame work
    if (!running && !callColor && !hasFlash) {
      const gX = gantryRef.current ? Math.abs(gantryRef.current.position.x - gantryRestX) : 0;
      const hZ = headsRef.current ? Math.abs(headsRef.current.position.z) : 0;
      const grpY = groupRef.current ? Math.abs(groupRef.current.position.y - targetLift) : 0;
      const idleIntensity = (status === "off" || status === "powerOff") ? 0.1 : 0.8;
      if (gX < 0.001 && hZ < 0.001 && grpY < 0.001) {
        if (frameMatRef.current && frameMatRef.current.emissiveIntensity !== 0) {
          frameMatRef.current.emissiveIntensity = 0;
        }
        lightMats.current.forEach((m) => {
          if (m && m.emissiveIntensity !== idleIntensity) m.emissiveIntensity = idleIntensity;
        });
        if (tipRef.current && tipRef.current.scale.x !== 0.001) {
          tipRef.current.scale.setScalar(0.001);
        }
        return;
      }
    }

    const dt = Math.min(delta, 0.1);
    const k = Math.min(1, dt * 4);

    if (running) {
      if (!cncRef.current) {
        const initX = gantryRef.current ? gantryRef.current.position.x : initialStartX;
        const initZ = headsRef.current ? headsRef.current.position.z : initialStartZ;
        cncRef.current = {
          mode: "cutX",
          cmdX: initX,
          cmdZ: initZ,
          targetX: initX,
          targetZ: initZ,
          anchorX: initX,
          anchorZ: initZ,
          speedX: 0.25,
          speedZ: 0.3,
          ampX: 0.05,
          ampZ: 0.07,
          freqX: 5.5,
          freqZ: 6.5,
          headSpread: 0.11,
          cutting: true,
          nextAt: 0,
        };
        pickNextCncStep(cncRef.current, t, minX, maxX, maxZ);
        // Stagger initial step expiry so machines mounted together never transition at the same instant
        cncRef.current.nextAt = t + 0.15 + Math.random() * 1.8;
      }

      const st = cncRef.current;
      if (t >= st.nextAt) {
        pickNextCncStep(st, t, minX, maxX, maxZ);
      }

      if (st.mode === "contour") {
        const cx = st.anchorX + Math.sin(t * st.freqX + phase) * st.ampX;
        const cz = st.anchorZ + Math.cos(t * st.freqZ + phase) * st.ampZ;
        st.cmdX = Math.max(minX, Math.min(maxX, cx));
        st.cmdZ = Math.max(-maxZ, Math.min(maxZ, cz));
      } else {
        st.cmdX = moveTowards(st.cmdX, st.targetX, st.speedX * dt);
        st.cmdZ = moveTowards(st.cmdZ, st.targetZ, st.speedZ * dt);
      }

      const servoLerp = Math.min(1, dt * 14);
      if (gantryRef.current) {
        gantryRef.current.position.x += (st.cmdX - gantryRef.current.position.x) * servoLerp;
      }
      if (headsRef.current) {
        headsRef.current.position.z += (st.cmdZ - headsRef.current.position.z) * servoLerp;
      }
      if (heads === 2 && head0Ref.current && head1Ref.current) {
        const targetSpread = st.headSpread || 0.11;
        head0Ref.current.position.z += (-targetSpread - head0Ref.current.position.z) * k;
        head1Ref.current.position.z += (targetSpread - head1Ref.current.position.z) * k;
      }
    } else {
      if (gantryRef.current) {
        gantryRef.current.position.x += (gantryRestX - gantryRef.current.position.x) * k;
      }
      if (headsRef.current) {
        headsRef.current.position.z += (0 - headsRef.current.position.z) * k;
      }
    }

    if (groupRef.current) {
      groupRef.current.position.y += (targetLift - groupRef.current.position.y) * k;
    }
    if (frameMatRef.current) {
      if (callColor) {
        const pulse = (Math.sin(t * (call?.leader ? 8 : 4.5)) + 1) * 0.5;
        frameMatRef.current.emissive.set(callColor);
        frameMatRef.current.emissiveIntensity = 0.18 + pulse * (call?.leader ? 0.65 : 0.35);
      } else if (frameMatRef.current.emissiveIntensity !== 0) {
        frameMatRef.current.emissiveIntensity = 0;
      }
    }
    const isActivelyCutting = running && (cncRef.current?.cutting ?? true);
    const lightIntensity = callColor
      ? 2.8 + Math.sin(t * 9) * 1.6
      : running
        ? (isActivelyCutting ? 2.4 : 1.5) + Math.sin(t * (5 + hashUnit(id, 4) * 3) + phase) * 0.55
        : (status === "off" || status === "powerOff")
          ? 0.1
          : 0.8;
    lightMats.current.forEach((m) => {
      if (m) m.emissiveIntensity = lightIntensity;
    });
    if (tipRef.current) {
      const age = flashRef.current ? t - flashRef.current : Infinity;
      const s = age < 0.8 ? 1 + (1 - age / 0.8) * 2.5 : isActivelyCutting ? 1 : 0.001;
      tipRef.current.scale.setScalar(s);
    }
  });

  const handlePointer = (over) => (e) => {
    e.stopPropagation();
    setHovered(over);
    document.body.style.cursor = over ? "pointer" : "";
  };

  const headOffsets = heads === 2 ? [-0.11, 0.11] : [0];
  const slats = [-0.3, -0.1, 0.1, 0.3];
  const effectiveGlowStatus = call?.leader || call?.stop ? "stopCall" : status;

  return (
    <group position={[position[0], 0, position[1]]} rotation={[0, rotationY, 0]}>
      <StatusGlow width={L + 0.5} depth={D} status={effectiveGlowStatus} selected={selected} flashRef={flashRef} />

      <group
        ref={groupRef}
        onClick={(e) => { e.stopPropagation(); onSelect?.(id); }}
        onPointerOver={handlePointer(true)}
        onPointerOut={handlePointer(false)}
      >
        {/* Body (primary shadow caster) */}
        <mesh position={[0, 0.17, 0]} scale={[L * 0.96, 0.34, D * 0.94]} geometry={BOX_GEO} material={MAT_BASE} castShadow receiveShadow />
        <mesh position={[0, 0.385, 0]} scale={[L, 0.09, D]} geometry={BOX_GEO} receiveShadow>
          <meshStandardMaterial ref={frameMatRef} color={COLORS.frame} roughness={0.45} />
        </mesh>

        {/* Cutting bed + conveyor feed */}
        <mesh position={[L * 0.1, 0.44, 0]} scale={[L * 0.74, 0.03, D * 0.84]} geometry={BOX_GEO} material={MAT_TABLE} receiveShadow />
        <mesh position={[-L * 0.4, 0.44, 0]} scale={[L * 0.16, 0.03, D * 0.84]} geometry={BOX_GEO} material={MAT_CONVEYOR} receiveShadow />
        {slats.map((f) => (
          <mesh key={f} position={[-L * 0.4 + f * L * 0.16, 0.457, 0]} scale={[0.012, 0.006, D * 0.84]} geometry={BOX_GEO} material={MAT_SLAT} />
        ))}

        {/* Gantry */}
        <group ref={gantryRef} position={[initialStartX, 0, 0]}>
          {[-1, 1].map((side) => (
            <group key={side} position={[0, 0.63, side * (D / 2 + 0.05)]}>
              <mesh scale={[0.28, 0.44, 0.2]} geometry={BOX_GEO} material={MAT_CARRIAGE} />
              <mesh position={[0, 0.08, side * 0.102]} scale={[0.1, 0.03, 0.005]} geometry={BOX_GEO}>
                <meshStandardMaterial
                  ref={(m) => { lightMats.current[side > 0 ? 1 : 0] = m; }}
                  color={callColor || COLORS.light}
                  emissive={callColor || COLORS.light}
                  emissiveIntensity={(status === "off" || status === "powerOff") ? 0.1 : 0.8}
                  toneMapped={false}
                />
              </mesh>
            </group>
          ))}
          <mesh position={[0, 0.76, 0]} scale={[0.17, 0.13, D + 0.14]} geometry={BOX_GEO} material={MAT_BEAM} castShadow />
          <mesh position={[-0.1, 0.71, 0]} scale={[0.04, 0.04, D + 0.02]} geometry={BOX_GEO} material={MAT_RAIL} />

          {/* Cutting heads */}
          <group ref={headsRef} position={[0, 0, initialStartZ]}>
            {headOffsets.map((z, idx) => (
              <group key={z} ref={idx === 0 ? head0Ref : head1Ref} position={[-0.15, 0, z]}>
                <mesh position={[0, 0.62, 0]} scale={[0.1, 0.3, 0.12]} geometry={BOX_GEO} material={MAT_HEAD} />
                <mesh position={[0, 0.8, 0]} scale={[0.11, 0.07, 0.13]} geometry={BOX_GEO} material={MAT_CAP} />
                <mesh position={[0, 0.47, 0]} geometry={NOZZLE_GEO} material={MAT_NOZZLE} />
              </group>
            ))}
            <mesh ref={tipRef} position={[-0.15, 0.455, 0]} geometry={TIP_GEO} material={MAT_TIP} />
          </group>
        </group>

        {doubleBeam && (
          <SecondGantry
            id={id}
            D={D}
            minX={L * 0.14}
            maxX={L * 0.44}
            maxZ={maxZ}
            running={running}
            off={status === "off" || status === "powerOff"}
            callColor={callColor}
          />
        )}

        {/* Back safety frame */}
        <Tube from={[L / 2 + 0.08, 0, -D / 2 - 0.06]} to={[L / 2 + 0.08, 1.0, -D / 2 - 0.06]} />
        <Tube from={[L / 2 + 0.08, 0, D / 2 + 0.06]} to={[L / 2 + 0.08, 1.0, D / 2 + 0.06]} />
        <Tube from={[L / 2 + 0.08, 1.0, -D / 2 - 0.06]} to={[L / 2 + 0.08, 1.0, D / 2 + 0.06]} />
        <Tube from={[L / 2 + 0.08, 0.55, -D / 2 - 0.06]} to={[L / 2 + 0.08, 0.55, D / 2 + 0.06]} radius={0.015} />
        {/* Front rail */}
        <Tube from={[-L / 2 - 0.04, 0, -D / 2 + 0.05]} to={[-L / 2 - 0.04, 0.56, -D / 2 + 0.05]} radius={0.018} />
        <Tube from={[-L / 2 - 0.04, 0, D / 2 - 0.05]} to={[-L / 2 - 0.04, 0.56, D / 2 - 0.05]} radius={0.018} />
        <Tube from={[-L / 2 - 0.04, 0.56, -D / 2 + 0.05]} to={[-L / 2 - 0.04, 0.56, D / 2 - 0.05]} radius={0.018} />

        {/* Control pedestal */}
        <group position={[-L / 2 - 0.3, 0, D / 2 - 0.22]}>
          <mesh position={[0, 0.28, 0]} scale={[0.3, 0.56, 0.3]} geometry={BOX_GEO} material={MAT_BASE} />
          <mesh position={[0, 0.61, 0]} scale={[0.38, 0.1, 0.36]} geometry={BOX_GEO} material={MAT_PED_TOP} />
          <mesh
            position={[0.02, 0.665, 0.03]}
            rotation={[-Math.PI / 2, 0, 0]}
            geometry={SCREEN_GEO}
            material={(status === "off" || status === "powerOff") ? MAT_PED_SCREEN_OFF : MAT_PED_SCREEN_ON}
          />
          <mesh position={[-0.12, 0.68, -0.12]} scale={[0.025, 0.04, 0.025]} geometry={CYL_GEO} material={MAT_PED_STOP} />
          {[-0.04, 0.04].map((z) => (
            <mesh key={z} position={[0.13, 0.72, z - 0.1]} scale={[0.018, 0.12, 0.018]} geometry={CYL_GEO} material={MAT_PED_KNOB} />
          ))}
        </group>
      </group>
    </group>
  );
});

export default NcCutter;
