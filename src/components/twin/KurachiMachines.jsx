import { memo, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import StatusGlow from "./StatusGlow";
import { phaseFor, useCycleFlash } from "./twinHooks";

/* 倉知 factory machines: RPSW sewing line, ALC02 laser, RPNC01 camera frame, clicker press. */

const BOX_GEO = new THREE.BoxGeometry(1, 1, 1);
const CYL_GEO = new THREE.CylinderGeometry(1, 1, 1, 16);

// Sewing line (Richpeace-style cream body)
const MAT_CREAM = new THREE.MeshStandardMaterial({ color: "#ece6d6", roughness: 0.5 });
const MAT_ALU = new THREE.MeshStandardMaterial({ color: "#cbd5e1", roughness: 0.35, metalness: 0.55 });
const MAT_TABLE_TOP = new THREE.MeshStandardMaterial({ color: "#e5e7eb", roughness: 0.6 });
const MAT_FABRIC = new THREE.MeshStandardMaterial({ color: "#1f2937", roughness: 0.85 });
const MAT_DARK = new THREE.MeshStandardMaterial({ color: "#111827", roughness: 0.55, metalness: 0.3 });
const MAT_GREY = new THREE.MeshStandardMaterial({ color: "#64748b", roughness: 0.6 });
const MAT_HEAD_WHITE = new THREE.MeshStandardMaterial({ color: "#f8fafc", roughness: 0.4 });
const MAT_NEEDLE = new THREE.MeshStandardMaterial({ color: "#94a3b8", roughness: 0.3, metalness: 0.7 });
const MAT_BRAND_RED = new THREE.MeshStandardMaterial({ color: "#dc2626", roughness: 0.45 });
const MAT_SCREEN_ON = new THREE.MeshStandardMaterial({ color: "#0f172a", emissive: "#38bdf8", emissiveIntensity: 0.55 });
const MAT_SCREEN_OFF = new THREE.MeshStandardMaterial({ color: "#0f172a", emissive: "#38bdf8", emissiveIntensity: 0.05 });
const MAT_ESTOP = new THREE.MeshStandardMaterial({ color: "#ef4444", emissive: "#ef4444", emissiveIntensity: 0.4 });
const MAT_YELLOW = new THREE.MeshStandardMaterial({ color: "#facc15", roughness: 0.5 });

// Laser (black + red cabinet)
const MAT_LASER_BLACK = new THREE.MeshStandardMaterial({ color: "#16181d", roughness: 0.6, metalness: 0.2 });
const MAT_LASER_RED = new THREE.MeshStandardMaterial({ color: "#d9364a", roughness: 0.45 });
const MAT_HONEYCOMB = new THREE.MeshStandardMaterial({ color: "#3f4651", roughness: 0.4, metalness: 0.6 });
const MAT_PANEL_WHITE = new THREE.MeshStandardMaterial({ color: "#eef2f6", roughness: 0.5 });
const MAT_BEAM_DOT = new THREE.MeshBasicMaterial({ color: "#ff3b3b", toneMapped: false });
const MAT_SHEET = new THREE.MeshStandardMaterial({ color: "#e7d2b5", roughness: 0.9 });

// Clicker press
const MAT_OLIVE = new THREE.MeshStandardMaterial({ color: "#4a5340", roughness: 0.6 });
const MAT_CLICKER_RED = new THREE.MeshStandardMaterial({ color: "#e11d2a", roughness: 0.4 });
const MAT_BOARD_WHITE = new THREE.MeshStandardMaterial({ color: "#f5f5f4", roughness: 0.5 });
const MAT_WOOD = new THREE.MeshStandardMaterial({ color: "#d4a373", roughness: 0.8 });
const MAT_VENT = new THREE.MeshStandardMaterial({ color: "#0b0f14", roughness: 0.7 });

const DOT_GEO = new THREE.SphereGeometry(0.03, 8, 8);

function resolveCallColor(call) {
  if (!call) return null;
  if (call.leader) return "#ef4444";
  if (call.stop) return "#a855f7";
  if (call.box) return "#f59e0b";
  if (call.material) return "#3b82f6";
  if (call.quality) return "#7c3aed";
  return null;
}

/** Hover lift + call pulse on one frame material (same feel as the other twin machines). */
function useMachineFx({ status, call, selected, hovered, onTick }) {
  const groupRef = useRef();
  const pulseMatRef = useRef();
  const callColor = resolveCallColor(call);
  const running = status === "running";

  useFrame(({ clock }, delta) => {
    const targetLift = hovered || selected ? 0.06 : 0;
    const g = groupRef.current;
    const settled = !g || Math.abs(g.position.y - targetLift) < 0.001;
    const mat = pulseMatRef.current;
    if (!running && !callColor && settled) {
      if (mat && mat.emissiveIntensity !== 0) mat.emissiveIntensity = 0;
      return;
    }
    const t = clock.getElapsedTime();
    const k = Math.min(1, delta * 4);
    if (g) g.position.y += (targetLift - g.position.y) * k;
    if (mat) {
      if (callColor) {
        const pulse = (Math.sin(t * (call?.leader ? 8 : 4.5)) + 1) * 0.5;
        mat.emissive.set(callColor);
        mat.emissiveIntensity = 0.18 + pulse * (call?.leader ? 0.65 : 0.35);
      } else if (mat.emissiveIntensity !== 0) {
        mat.emissiveIntensity = 0;
      }
    }
    if (running) onTick?.(t, delta);
  });

  return { groupRef, pulseMatRef, callColor };
}

function pointerHandlers(setHovered) {
  return {
    onPointerOver: (e) => { e.stopPropagation(); setHovered(true); document.body.style.cursor = "pointer"; },
    onPointerOut: (e) => { e.stopPropagation(); setHovered(false); document.body.style.cursor = ""; },
  };
}

/**
 * RPSW: 2-head automatic sewing line (Richpeace style). Built along local X:
 * feeding roll at +X, receiving roll at -X, long aluminium table with the fabric web,
 * two cream C-frame columns (Head 1 near the feed, Head 2 near the receive end),
 * step stools on the operator side (+Z) and the machine board cabinet under Head 1.
 */
export const SewingMachine = memo(function SewingMachine({
  id, position, length = 6.8, depth = 2.4, rotationY = 0, status, cycle, call, selected, onSelect,
}) {
  const L = length;
  const D = depth;
  const off = status === "off" || status === "powerOff";
  const phase = phaseFor(id);
  const [hovered, setHovered] = useState(false);
  const flashRef = useCycleFlash(cycle);
  const needleRefs = useRef([]);
  const clampRefs = useRef([]);
  const rollRefs = useRef([]);

  const creamMat = useMemo(() => MAT_CREAM.clone(), []);
  const { groupRef, pulseMatRef } = useMachineFx({
    status, call, selected, hovered,
    onTick: (t, delta) => {
      needleRefs.current.forEach((n, i) => {
        if (n) n.position.y = 0.92 + Math.abs(Math.sin(t * 18 + i * 1.3 + phase)) * 0.05;
      });
      clampRefs.current.forEach((c, i) => {
        if (c) {
          c.position.x = c.userData.baseX + Math.sin(t * 0.9 + i * 2 + phase) * 0.22;
          c.position.z = Math.cos(t * 0.7 + i + phase) * 0.18;
        }
      });
      rollRefs.current.forEach((r) => { if (r) r.rotation.x += delta * 0.6; });
    },
  });

  const tableY = 0.78;
  const tableL = L * 0.72;
  const headXs = [L * 0.16, -L * 0.2]; // Head 1 (feed side), Head 2
  const legXs = [-tableL / 2 + 0.1, -tableL / 6, tableL / 6, tableL / 2 - 0.1];
  const effectiveGlowStatus = call?.leader || call?.stop ? "stopCall" : status;

  return (
    <group position={[position[0], 0, position[1]]} rotation={[0, rotationY, 0]}>
      <StatusGlow width={L * 0.95} depth={D * 0.85} status={effectiveGlowStatus} selected={selected} flashRef={flashRef} />
      <group ref={groupRef} onClick={(e) => { e.stopPropagation(); onSelect?.(id); }} {...pointerHandlers(setHovered)}>
        {/* Base plinth */}
        <mesh position={[0, 0.07, -D * 0.12]} scale={[tableL, 0.14, 0.6]} geometry={BOX_GEO} material={creamMat} ref={(m) => { if (m) pulseMatRef.current = m.material; }} castShadow receiveShadow />
        {/* Table legs */}
        {legXs.flatMap((x) => [-1, 1].map((s) => (
          <mesh key={`leg-${x}-${s}`} position={[x, tableY / 2, s * (D * 0.4)]} scale={[0.06, tableY, 0.06]} geometry={BOX_GEO} material={MAT_ALU} />
        )))}
        {/* Table frame + top + fabric web running end to end */}
        <mesh position={[0, tableY, 0]} scale={[tableL, 0.06, D * 0.86]} geometry={BOX_GEO} material={MAT_ALU} castShadow receiveShadow />
        <mesh position={[0, tableY + 0.035, 0]} scale={[tableL - 0.06, 0.012, D * 0.82]} geometry={BOX_GEO} material={MAT_TABLE_TOP} receiveShadow />
        <mesh position={[0, tableY + 0.045, 0]} scale={[L * 0.9, 0.006, D * 0.5]} geometry={BOX_GEO} material={MAT_FABRIC} receiveShadow />

        {/* Template clamp frames that move under the heads */}
        {headXs.map((hx, i) => (
          <group key={`clamp-${i}`} ref={(g) => { if (g) { g.userData.baseX = hx; clampRefs.current[i] = g; } }} position={[hx, tableY + 0.06, 0]}>
            {[-1, 1].map((s) => (
              <mesh key={`cx-${s}`} position={[0, 0, s * D * 0.28]} scale={[1.3, 0.03, 0.05]} geometry={BOX_GEO} material={MAT_ALU} />
            ))}
            {[-1, 1].map((s) => (
              <mesh key={`cz-${s}`} position={[s * 0.63, 0, 0]} scale={[0.05, 0.03, D * 0.56]} geometry={BOX_GEO} material={MAT_ALU} />
            ))}
          </group>
        ))}

        {/* Two C-frame columns with sewing heads */}
        {headXs.map((hx, i) => (
          <group key={`col-${i}`} position={[hx, 0, 0]}>
            <mesh position={[0, 0.95, -D * 0.47]} scale={[0.55, 1.9, 0.38]} geometry={BOX_GEO} material={creamMat} castShadow />
            <mesh position={[0, 1.78, -D * 0.2]} scale={[0.42, 0.32, D * 0.6]} geometry={BOX_GEO} material={creamMat} castShadow />
            <mesh position={[0, 1.98, -D * 0.2]} scale={[0.22, 0.08, D * 0.5]} geometry={BOX_GEO} material={MAT_DARK} />
            {/* Brand plate */}
            <mesh position={[0.28, 1.25, -D * 0.4]} scale={[0.005, 0.14, 0.1]} geometry={BOX_GEO} material={MAT_BRAND_RED} />
            {/* Head hanging over the table */}
            <mesh position={[0, 1.38, D * 0.04]} scale={[0.24, 0.5, 0.26]} geometry={BOX_GEO} material={MAT_HEAD_WHITE} castShadow />
            <mesh position={[0, 1.66, D * 0.04]} scale={[0.2, 0.18, 0.22]} geometry={BOX_GEO} material={MAT_GREY} />
            <mesh ref={(m) => { needleRefs.current[i] = m; }} position={[0, 0.92, D * 0.04]} scale={[0.04, 0.22, 0.04]} geometry={BOX_GEO} material={MAT_NEEDLE} />
            {/* Start/Stop button box on the table edge */}
            <group position={[0.4, tableY + 0.02, D * 0.43]}>
              <mesh scale={[0.18, 0.06, 0.06]} geometry={BOX_GEO} material={MAT_DARK} />
              <mesh position={[-0.04, 0.035, 0]} scale={[0.02, 0.02, 0.02]} geometry={CYL_GEO} material={MAT_ESTOP} />
            </group>
            {/* Step stool on the operator side */}
            <group position={[0.1, 0, D / 2 + 0.38]}>
              <mesh position={[0, 0.22, 0]} scale={[0.6, 0.04, 0.4]} geometry={BOX_GEO} material={MAT_TABLE_TOP} />
              <mesh position={[0, 0.44, -0.08]} scale={[0.6, 0.04, 0.26]} geometry={BOX_GEO} material={MAT_TABLE_TOP} />
              {[-0.28, 0.28].map((x) => (
                <mesh key={x} position={[x, 0.22, 0]} scale={[0.03, 0.44, 0.38]} geometry={BOX_GEO} material={MAT_ALU} />
              ))}
            </group>
          </group>
        ))}

        {/* Machine computer panel on Head 1 column */}
        <group position={[headXs[0] - 0.05, 1.5, -D * 0.27]}>
          <mesh scale={[0.32, 0.24, 0.05]} geometry={BOX_GEO} material={MAT_GREY} />
          <mesh position={[0, 0, 0.03]} scale={[0.26, 0.18, 0.005]} geometry={BOX_GEO} material={off ? MAT_SCREEN_OFF : MAT_SCREEN_ON} />
        </group>

        {/* Machine boards cabinet under the feed-side table */}
        <mesh position={[tableL * 0.33, 0.4, D * 0.05]} scale={[tableL * 0.26, 0.62, D * 0.6]} geometry={BOX_GEO} material={MAT_GREY} castShadow />
        <mesh position={[tableL * 0.33, 0.4, D * 0.351]} scale={[tableL * 0.22, 0.5, 0.005]} geometry={BOX_GEO} material={MAT_ALU} />
        {/* Air compressor regulator + yellow cable ramp */}
        <mesh position={[-0.2, 0.18, D * 0.2]} scale={[0.14, 0.16, 0.1]} geometry={BOX_GEO} material={MAT_ALU} />
        <mesh position={[tableL * 0.42, 0.02, D / 2 + 0.35]} scale={[0.8, 0.04, 0.3]} geometry={BOX_GEO} material={MAT_YELLOW} />

        {/* Feeding (+X) and receiving (-X) roll stands */}
        {[1, -1].map((s, i) => (
          <group key={`roll-${s}`} position={[s * (L / 2 - 0.25), 0, 0]}>
            {[-1, 1].map((z) => (
              <mesh key={z} position={[0, 0.45, z * D * 0.32]} scale={[0.12, 0.9, 0.12]} geometry={BOX_GEO} material={MAT_CREAM} castShadow />
            ))}
            <mesh position={[0, 0.08, 0]} scale={[0.5, 0.1, D * 0.7]} geometry={BOX_GEO} material={MAT_CREAM} />
            <mesh ref={(m) => { rollRefs.current[i] = m; }} position={[0, 0.82, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[0.17, D * 0.6, 0.17]} geometry={CYL_GEO} material={MAT_FABRIC} castShadow />
            <mesh position={[0, 0.82, D * 0.34]} rotation={[Math.PI / 2, 0, 0]} scale={[0.07, 0.12, 0.07]} geometry={CYL_GEO} material={MAT_DARK} />
          </group>
        ))}
      </group>
    </group>
  );
});

/**
 * ALC02: CO2 laser cutter (black + red cabinet) shown without its lid.
 * Work bay with honeycomb bed on the left, control tower on the right (+X),
 * front (+Z) red panels, casters. The laser head scans the bed while running.
 */
export const LaserCutter = memo(function LaserCutter({
  id, position, length = 2.4, depth = 1.45, rotationY = 0, status, cycle, call, selected, onSelect,
}) {
  const L = length;
  const D = depth;
  const off = status === "off" || status === "powerOff";
  const phase = phaseFor(id);
  const [hovered, setHovered] = useState(false);
  const flashRef = useCycleFlash(cycle);
  const gantryRef = useRef();
  const headRef = useRef();
  const dotRef = useRef();

  const bayL = L * 0.74;
  const bayX = -L * 0.13;
  const towerL = L - bayL;
  const towerX = bayX + bayL / 2 + towerL / 2;
  const bodyTop = 0.78;

  const { groupRef, pulseMatRef } = useMachineFx({
    status, call, selected, hovered,
    onTick: (t) => {
      if (gantryRef.current) gantryRef.current.position.z = Math.sin(t * 0.8 + phase) * D * 0.3;
      if (headRef.current) headRef.current.position.x = bayX + Math.sin(t * 2.3 + phase) * bayL * 0.38;
      if (dotRef.current) dotRef.current.scale.setScalar(0.8 + Math.abs(Math.sin(t * 20)) * 0.6);
    },
  });

  const running = status === "running";
  const effectiveGlowStatus = call?.leader || call?.stop ? "stopCall" : status;

  return (
    <group position={[position[0], 0, position[1]]} rotation={[0, rotationY, 0]}>
      <StatusGlow width={L} depth={D} status={effectiveGlowStatus} selected={selected} flashRef={flashRef} />
      <group ref={groupRef} onClick={(e) => { e.stopPropagation(); onSelect?.(id); }} {...pointerHandlers(setHovered)}>
        {/* Caster frame */}
        <mesh position={[0, 0.07, 0]} scale={[L * 0.95, 0.06, D * 0.9]} geometry={BOX_GEO} material={MAT_LASER_BLACK} />
        {[-1, 1].flatMap((sx) => [-1, 1].map((sz) => (
          <mesh key={`c-${sx}-${sz}`} position={[sx * L * 0.43, 0.035, sz * D * 0.4]} rotation={[Math.PI / 2, 0, 0]} scale={[0.035, 0.03, 0.035]} geometry={CYL_GEO} material={MAT_DARK} />
        )))}
        {/* Lower body (black) */}
        <mesh position={[0, 0.43, 0]} scale={[L, 0.66, D]} geometry={BOX_GEO} castShadow receiveShadow>
          <meshStandardMaterial ref={pulseMatRef} color="#16181d" roughness={0.6} metalness={0.2} />
        </mesh>
        {/* Front red panels */}
        <mesh position={[bayX, 0.56, D / 2 + 0.006]} scale={[bayL * 0.94, 0.16, 0.01]} geometry={BOX_GEO} material={MAT_LASER_RED} />
        <mesh position={[bayX, 0.3, D / 2 + 0.006]} scale={[bayL * 0.94, 0.3, 0.01]} geometry={BOX_GEO} material={MAT_LASER_RED} />
        {/* Side red panels */}
        {[-1, 1].map((s) => (
          <mesh key={`sp-${s}`} position={[s * (L / 2 + 0.006), 0.42, 0]} scale={[0.01, 0.46, D * 0.8]} geometry={BOX_GEO} material={MAT_LASER_RED} />
        ))}

        {/* Open work bay: walls + honeycomb bed (no lid) */}
        <mesh position={[bayX, bodyTop + 0.12, -D / 2 + 0.04]} scale={[bayL, 0.24, 0.08]} geometry={BOX_GEO} material={MAT_LASER_BLACK} castShadow />
        <mesh position={[bayX, bodyTop + 0.12, -D / 2 + 0.09]} scale={[bayL * 0.92, 0.18, 0.01]} geometry={BOX_GEO} material={MAT_LASER_RED} />
        <mesh position={[bayX, bodyTop + 0.03, D / 2 - 0.04]} scale={[bayL, 0.06, 0.08]} geometry={BOX_GEO} material={MAT_LASER_BLACK} />
        <mesh position={[bayX - bayL / 2 + 0.05, bodyTop + 0.12, 0]} scale={[0.1, 0.24, D]} geometry={BOX_GEO} material={MAT_LASER_BLACK} castShadow />
        <mesh position={[bayX, bodyTop - 0.02, 0.02]} scale={[bayL - 0.14, 0.02, D - 0.2]} geometry={BOX_GEO} material={MAT_HONEYCOMB} receiveShadow />
        <mesh position={[bayX - bayL * 0.12, bodyTop - 0.005, 0.12]} scale={[bayL * 0.35, 0.005, D * 0.35]} geometry={BOX_GEO} material={MAT_SHEET} />

        {/* Laser gantry (Y rail) + head */}
        <group ref={gantryRef}>
          <mesh position={[bayX, bodyTop + 0.08, 0]} scale={[bayL - 0.16, 0.05, 0.08]} geometry={BOX_GEO} material={MAT_DARK} />
          <group ref={headRef} position={[bayX, 0, 0]}>
            <mesh position={[0, bodyTop + 0.08, 0.06]} scale={[0.08, 0.12, 0.08]} geometry={BOX_GEO} material={MAT_NEEDLE} />
            <mesh ref={dotRef} position={[0, bodyTop + 0.005, 0.06]} geometry={DOT_GEO} material={MAT_BEAM_DOT} visible={running} />
          </group>
        </group>
        {/* Side rails along Z */}
        {[-1, 1].map((s) => (
          <mesh key={`rail-${s}`} position={[bayX + s * (bayL / 2 - 0.12), bodyTop + 0.05, 0]} scale={[0.03, 0.03, D - 0.2]} geometry={BOX_GEO} material={MAT_NEEDLE} />
        ))}

        {/* Control tower (+X) with white panel, key switch and e-stop */}
        <mesh position={[towerX, bodyTop + 0.14, 0]} scale={[towerL, 0.28, D]} geometry={BOX_GEO} material={MAT_LASER_BLACK} castShadow />
        <mesh position={[towerX + towerL / 2 + 0.006, bodyTop + 0.12, -D * 0.1]} scale={[0.01, 0.2, D * 0.5]} geometry={BOX_GEO} material={MAT_LASER_RED} />
        <group position={[towerX, bodyTop + 0.3, D * 0.15]} rotation={[-0.35, 0, 0]}>
          <mesh scale={[towerL * 0.8, 0.03, D * 0.32]} geometry={BOX_GEO} material={MAT_PANEL_WHITE} />
          <mesh position={[0, 0.018, -0.03]} scale={[towerL * 0.45, 0.005, D * 0.12]} geometry={BOX_GEO} material={off ? MAT_SCREEN_OFF : MAT_SCREEN_ON} />
        </group>
        <group position={[towerX, bodyTop - 0.02, D / 2 + 0.01]}>
          <mesh position={[towerL * 0.18, 0, 0.02]} rotation={[Math.PI / 2, 0, 0]} scale={[0.05, 0.04, 0.05]} geometry={CYL_GEO} material={MAT_YELLOW} />
          <mesh position={[towerL * 0.18, 0, 0.05]} rotation={[Math.PI / 2, 0, 0]} scale={[0.035, 0.04, 0.035]} geometry={CYL_GEO} material={MAT_ESTOP} />
          <mesh position={[-towerL * 0.18, 0, 0.02]} rotation={[Math.PI / 2, 0, 0]} scale={[0.025, 0.03, 0.025]} geometry={CYL_GEO} material={MAT_NEEDLE} />
        </group>
      </group>
    </group>
  );
});

/**
 * Overhead camera frame for RPNC01 (camera CNC): aluminium portal over the cutter bed with
 * two light/camera panels under the top and a camera unit in the middle. Purely visual; sits on
 * top of the regular NcCutter at the same position.
 */
export const CameraFrame = memo(function CameraFrame({ position, length = 3.2, depth = 2.0, height = 2.5, rotationY = 0 }) {
  const W = length + 0.4;
  const Dd = depth + 0.7;
  const corners = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => [sx * W / 2, sz * Dd / 2]));
  return (
    <group position={[position[0], 0, position[1]]} rotation={[0, rotationY, 0]}>
      {corners.map(([x, z]) => (
        <group key={`p-${x}-${z}`} position={[x, 0, z]}>
          <mesh position={[0, height / 2, 0]} scale={[0.08, height, 0.08]} geometry={BOX_GEO} material={MAT_ALU} castShadow />
          <mesh position={[0, 0.03, 0]} scale={[0.22, 0.06, 0.22]} geometry={BOX_GEO} material={MAT_GREY} />
        </group>
      ))}
      {/* Mid post on each long side */}
      {[-1, 1].map((sz) => (
        <mesh key={`mid-${sz}`} position={[0, height / 2, sz * Dd / 2]} scale={[0.07, height, 0.07]} geometry={BOX_GEO} material={MAT_ALU} />
      ))}
      {/* Top rectangle + cross beams */}
      {[-1, 1].map((sz) => (
        <mesh key={`tx-${sz}`} position={[0, height, sz * Dd / 2]} scale={[W + 0.08, 0.08, 0.08]} geometry={BOX_GEO} material={MAT_ALU} castShadow />
      ))}
      {[-W / 2, -W / 6, W / 6, W / 2].map((x) => (
        <mesh key={`tz-${x}`} position={[x, height, 0]} scale={[0.08, 0.08, Dd + 0.08]} geometry={BOX_GEO} material={MAT_ALU} castShadow />
      ))}
      {/* Light / camera panels under the top */}
      {[-W / 4, W / 4].map((x) => (
        <mesh key={`pn-${x}`} position={[x, height - 0.16, 0]} scale={[W * 0.4, 0.03, Dd * 0.6]} geometry={BOX_GEO} material={MAT_GREY} />
      ))}
      {[-W / 4, W / 4].map((x) => (
        <mesh key={`led-${x}`} position={[x, height - 0.18, 0]} scale={[W * 0.36, 0.006, Dd * 0.54]} geometry={BOX_GEO}>
          <meshStandardMaterial color="#f8fafc" emissive="#e0f2fe" emissiveIntensity={0.35} />
        </mesh>
      ))}
      {[-W / 4, W / 4].map((x) => (
        <mesh key={`hang-${x}`} position={[x, height - 0.08, 0]} scale={[0.04, 0.16, 0.04]} geometry={BOX_GEO} material={MAT_ALU} />
      ))}
      {/* Camera unit */}
      <group position={[0, height - 0.12, 0]}>
        <mesh scale={[0.18, 0.14, 0.14]} geometry={BOX_GEO} material={MAT_DARK} />
        <mesh position={[0, -0.1, 0]} scale={[0.04, 0.06, 0.04]} geometry={CYL_GEO} material={MAT_NEEDLE} />
      </group>
    </group>
  );
});

/**
 * Clicker press (swing-arm die cutter): olive pedestal, white cutting board, red swing head.
 * No machine id and no live status: decorative only.
 */
export const ClickerPress = memo(function ClickerPress({ position, rotationY = 0 }) {
  return (
    <group position={[position[0], 0, position[1]]} rotation={[0, rotationY, 0]}>
      {/* Wooden skid */}
      {[-0.3, 0.3].map((x) => (
        <mesh key={`sk-${x}`} position={[x, 0.04, 0]} scale={[0.1, 0.08, 0.95]} geometry={BOX_GEO} material={MAT_WOOD} castShadow />
      ))}
      {[-0.38, 0.38].map((z) => (
        <mesh key={`sk2-${z}`} position={[0, 0.11, z]} scale={[0.85, 0.06, 0.1]} geometry={BOX_GEO} material={MAT_WOOD} />
      ))}
      {/* Pedestal + vent panel facing the operator (+Z) */}
      <mesh position={[0, 0.5, 0]} scale={[0.52, 0.78, 0.48]} geometry={BOX_GEO} material={MAT_OLIVE} castShadow receiveShadow />
      <mesh position={[0, 0.38, 0.245]} scale={[0.38, 0.4, 0.01]} geometry={BOX_GEO} material={MAT_VENT} />
      <mesh position={[0, 0.5, 0.252]} scale={[0.12, 0.08, 0.005]} geometry={BOX_GEO} material={MAT_BOARD_WHITE} />
      {/* Deck + white cutting board */}
      <mesh position={[0, 0.96, 0]} scale={[0.95, 0.16, 0.66]} geometry={BOX_GEO} material={MAT_OLIVE} castShadow />
      <mesh position={[0, 1.065, 0]} scale={[1.0, 0.05, 0.7]} geometry={BOX_GEO} material={MAT_BOARD_WHITE} receiveShadow />
      {/* Red swing head */}
      <group position={[0.05, 1.1, -0.05]}>
        <mesh position={[0, 0.02, 0]} scale={[0.72, 0.03, 0.5]} geometry={BOX_GEO} material={MAT_NEEDLE} />
        <mesh position={[0, 0.07, 0]} scale={[0.7, 0.06, 0.48]} geometry={BOX_GEO} material={MAT_CLICKER_RED} castShadow />
        <mesh position={[0.12, 0.2, -0.04]} rotation={[0, 0, 0.5]} scale={[0.42, 0.18, 0.26]} geometry={BOX_GEO} material={MAT_CLICKER_RED} castShadow />
        <mesh position={[0.26, 0.22, -0.04]} rotation={[0, 0, Math.PI / 2]} scale={[0.08, 0.28, 0.08]} geometry={CYL_GEO} material={MAT_DARK} />
        {/* Two handle posts */}
        {[-0.25, 0.2].map((x) => (
          <mesh key={`hp-${x}`} position={[x, 0.24, 0.12]} scale={[0.025, 0.32, 0.025]} geometry={CYL_GEO} material={MAT_DARK} />
        ))}
      </group>
    </group>
  );
});
