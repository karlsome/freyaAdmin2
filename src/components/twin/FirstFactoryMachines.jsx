import { memo, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import StatusGlow from "./StatusGlow";
import { phaseFor, useCycleFlash } from "./twinHooks";

/* 第一工場 PSA laminating line (PSA1 / PSA2), modelled on the real line:
   pale mint machine frames, yellow cabinet doors, a long dryer oven on a raised
   platform with yellow railings and a stair, unwinder at one end, rewinder at the other. */

const BOX_GEO = new THREE.BoxGeometry(1, 1, 1);
const CYL_GEO = new THREE.CylinderGeometry(1, 1, 1, 18);

const MAT_MINT = new THREE.MeshStandardMaterial({ color: "#d5e6df", roughness: 0.55, metalness: 0.1 });
const MAT_MINT_DARK = new THREE.MeshStandardMaterial({ color: "#b7cdc4", roughness: 0.6 });
const MAT_OVEN = new THREE.MeshStandardMaterial({ color: "#e4ece8", roughness: 0.45, metalness: 0.15 });
const MAT_YELLOW = new THREE.MeshStandardMaterial({ color: "#f5b400", roughness: 0.45 });
const MAT_DECK = new THREE.MeshStandardMaterial({ color: "#a8b5b0", roughness: 0.7, metalness: 0.3 });
const MAT_DARK = new THREE.MeshStandardMaterial({ color: "#1f2937", roughness: 0.6, metalness: 0.2 });
const MAT_ROLL_BLACK = new THREE.MeshStandardMaterial({ color: "#2b2f36", roughness: 0.85 });
const MAT_KRAFT = new THREE.MeshStandardMaterial({ color: "#c9a27a", roughness: 0.9 });
const MAT_STEEL = new THREE.MeshStandardMaterial({ color: "#cbd5e1", roughness: 0.3, metalness: 0.7 });
const MAT_GLASS = new THREE.MeshStandardMaterial({ color: "#dbeafe", roughness: 0.1, transparent: true, opacity: 0.25 });
const MAT_WEB = new THREE.MeshStandardMaterial({ color: "#b08a64", roughness: 0.8, side: THREE.DoubleSide });
const MAT_PANEL = new THREE.MeshStandardMaterial({ color: "#eef2f0", roughness: 0.5 });
const MAT_RED = new THREE.MeshStandardMaterial({ color: "#ef4444", emissive: "#ef4444", emissiveIntensity: 0.35 });
const MAT_GREEN_BTN = new THREE.MeshStandardMaterial({ color: "#22c55e", emissive: "#22c55e", emissiveIntensity: 0.3 });
const MAT_SCREEN_ON = new THREE.MeshStandardMaterial({ color: "#0f172a", emissive: "#38bdf8", emissiveIntensity: 0.55 });
const MAT_SCREEN_OFF = new THREE.MeshStandardMaterial({ color: "#0f172a", emissive: "#38bdf8", emissiveIntensity: 0.05 });

function resolveCallColor(call) {
  if (!call) return null;
  if (call.leader) return "#ef4444";
  if (call.stop) return "#a855f7";
  if (call.box) return "#f59e0b";
  if (call.material) return "#3b82f6";
  if (call.quality) return "#7c3aed";
  return null;
}

/** Railing along local X at height y (posts + top rail + mid rail). */
function RailX({ x0, x1, y, z }) {
  const len = x1 - x0;
  const n = Math.max(2, Math.round(len / 0.9) + 1);
  return (
    <group>
      {Array.from({ length: n }, (_, i) => (
        <mesh key={i} position={[x0 + (len * i) / (n - 1), y + 0.5, z]} scale={[0.04, 1.0, 0.04]} geometry={BOX_GEO} material={MAT_YELLOW} />
      ))}
      <mesh position={[(x0 + x1) / 2, y + 1.0, z]} scale={[len, 0.05, 0.05]} geometry={BOX_GEO} material={MAT_YELLOW} />
      <mesh position={[(x0 + x1) / 2, y + 0.5, z]} scale={[len, 0.04, 0.04]} geometry={BOX_GEO} material={MAT_YELLOW} />
    </group>
  );
}

/** Railing along local Z. */
function RailZ({ z0, z1, y, x }) {
  const len = z1 - z0;
  const n = Math.max(2, Math.round(len / 0.9) + 1);
  return (
    <group>
      {Array.from({ length: n }, (_, i) => (
        <mesh key={i} position={[x, y + 0.5, z0 + (len * i) / (n - 1)]} scale={[0.04, 1.0, 0.04]} geometry={BOX_GEO} material={MAT_YELLOW} />
      ))}
      <mesh position={[x, y + 1.0, (z0 + z1) / 2]} scale={[0.05, 0.05, len]} geometry={BOX_GEO} material={MAT_YELLOW} />
      <mesh position={[x, y + 0.5, (z0 + z1) / 2]} scale={[0.04, 0.04, len]} geometry={BOX_GEO} material={MAT_YELLOW} />
    </group>
  );
}

/** Cabinet with yellow double doors facing +Z (as on the unwinder / rewinder). */
function YellowCabinet({ position, w, h, d }) {
  return (
    <group position={position}>
      <mesh position={[0, h / 2, 0]} scale={[w, h, d]} geometry={BOX_GEO} material={MAT_MINT} castShadow receiveShadow />
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[s * w * 0.22, h * 0.42, d / 2 + 0.005]} scale={[w * 0.4, h * 0.6, 0.01]} geometry={BOX_GEO} material={MAT_YELLOW} />
          <mesh position={[s * w * 0.05, h * 0.42, d / 2 + 0.02]} scale={[0.03, 0.12, 0.02]} geometry={BOX_GEO} material={MAT_PANEL} />
        </group>
      ))}
    </group>
  );
}

/**
 * PSA laminating line, built along local X (unwinder at -X, rewinder at +X), operator side +Z.
 * length ≈ line length, depth ≈ footprint width incl. platform.
 */
export const PsaLine = memo(function PsaLine({
  id, position, length = 9, depth = 3.6, rotationY = 0, status, cycle, call, selected, onSelect,
}) {
  const L = length;
  const D = depth;
  const off = status === "off" || status === "powerOff";
  const running = status === "running";
  const phase = phaseFor(id);
  const [hovered, setHovered] = useState(false);
  const flashRef = useCycleFlash(cycle);
  const groupRef = useRef();
  const rollRefs = useRef([]);
  const webDashRefs = useRef([]);
  const heaterMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: "#fb923c", emissive: "#f97316", emissiveIntensity: 0.05, roughness: 0.5 }),
    []
  );
  const frameMat = useMemo(() => MAT_MINT.clone(), []);
  // Materials animated in useFrame are reached through refs (set from a mesh that uses them)
  const frameMatRef = useRef(null);
  const heaterMatRef = useRef(null);
  const callColor = resolveCallColor(call);

  // Layout along X
  const deckY = 2.3;                 // dryer platform height
  const ovenX0 = -L * 0.22;          // dryer starts after the coating head
  const ovenX1 = L * 0.27;          // ends before the rewinder so it stays visible
  const ovenLen = ovenX1 - ovenX0;
  const ovenMid = (ovenX0 + ovenX1) / 2;
  const ovenD = D * 0.42;            // oven box width (back side of the deck)
  const ovenZ = -D * 0.14;
  const deckD = D * 0.82;
  const webY = 1.05;
  const dashCount = 10;

  useFrame(({ clock }, delta) => {
    const g = groupRef.current;
    const targetLift = hovered || selected ? 0.05 : 0;
    if (g) g.position.y += (targetLift - g.position.y) * Math.min(1, delta * 4);
    const t = clock.getElapsedTime();
    const fm = frameMatRef.current;
    if (fm && callColor) {
      const pulse = (Math.sin(t * (call?.leader ? 8 : 4.5)) + 1) * 0.5;
      fm.emissive.set(callColor);
      fm.emissiveIntensity = 0.15 + pulse * (call?.leader ? 0.55 : 0.3);
    } else if (fm && fm.emissiveIntensity !== 0) {
      fm.emissiveIntensity = 0;
    }
    const heater = heaterMatRef.current;
    if (heater) heater.emissiveIntensity = running ? 0.45 + Math.sin(t * 1.6 + phase) * 0.15 : 0.05;
    if (!running) return;
    rollRefs.current.forEach((r) => { if (r) r.rotation.y += delta * 1.2; });
    // Marks moving along the web (unwinder -> rewinder)
    const span = L * 0.86;
    webDashRefs.current.forEach((m, i) => {
      if (!m) return;
      const u = ((t * 0.5 + i / dashCount + phase) % 1 + 1) % 1;
      m.position.x = -span / 2 + u * span;
    });
  });

  const effectiveGlowStatus = call?.leader || call?.stop ? "stopCall" : status;
  const columnXs = [ovenX0 - 0.1, ovenX0 + ovenLen * 0.34, ovenX0 + ovenLen * 0.67, ovenX1 + 0.1];
  const columnZs = [-deckD / 2 + 0.1, deckD / 2 - 0.1];

  return (
    <group position={[position[0], 0, position[1]]} rotation={[0, rotationY, 0]}>
      <StatusGlow width={L} depth={D} status={effectiveGlowStatus} selected={selected} flashRef={flashRef} />
      <group
        ref={groupRef}
        onClick={(e) => { e.stopPropagation(); onSelect?.(id); }}
        onPointerOver={(e) => { e.stopPropagation(); setHovered(true); document.body.style.cursor = "pointer"; }}
        onPointerOut={(e) => { e.stopPropagation(); setHovered(false); document.body.style.cursor = ""; }}
      >
        {/* ── Unwinder / laminating station (-X) ── */}
        <YellowCabinet position={[-L / 2 + 0.75, 0, D * 0.08]} w={1.3} h={0.9} d={1.1} />
        <mesh ref={(m) => { if (m) frameMatRef.current = m.material; }} position={[-L / 2 + 0.75, 0.95, D * 0.08]} scale={[1.35, 0.08, 1.15]} geometry={BOX_GEO} material={frameMat} castShadow />
        {/* Black material roll on the unwinder */}
        <mesh
          ref={(m) => { rollRefs.current[0] = m; }}
          position={[-L / 2 + 0.45, 1.25, D * 0.08]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[0.3, 1.0, 0.3]}
          geometry={CYL_GEO}
          material={MAT_ROLL_BLACK}
          castShadow
        />
        {/* Side frames holding the roll */}
        {[-1, 1].map((s) => (
          <mesh key={`uf-${s}`} position={[-L / 2 + 0.45, 0.95, D * 0.08 + s * 0.58]} scale={[0.5, 0.9, 0.06]} geometry={BOX_GEO} material={MAT_MINT_DARK} />
        ))}
        {/* Operator control panel on a post */}
        <group position={[-L / 2 + 0.2, 0, D / 2 - 0.25]}>
          <mesh position={[0, 0.55, 0]} scale={[0.08, 1.1, 0.08]} geometry={BOX_GEO} material={MAT_MINT_DARK} />
          <mesh position={[0, 1.25, 0]} scale={[0.5, 0.42, 0.18]} geometry={BOX_GEO} material={MAT_PANEL} castShadow />
          <mesh position={[0, 1.3, 0.095]} scale={[0.3, 0.16, 0.01]} geometry={BOX_GEO} material={off ? MAT_SCREEN_OFF : MAT_SCREEN_ON} />
          {[-0.12, 0, 0.12].map((x, i) => (
            <mesh key={x} position={[x, 1.13, 0.1]} rotation={[Math.PI / 2, 0, 0]} scale={[0.025, 0.02, 0.025]} geometry={CYL_GEO} material={i === 2 ? MAT_GREEN_BTN : MAT_RED} />
          ))}
        </group>

        {/* ── Coating head: tall frame with a glass hood on top ── */}
        <group position={[-L * 0.3, 0, 0]}>
          {[-1, 1].flatMap((sx) => [-1, 1].map((sz) => (
            <mesh key={`ch-${sx}-${sz}`} position={[sx * 0.4, 1.4, sz * 0.62]} scale={[0.12, 2.8, 0.12]} geometry={BOX_GEO} material={frameMat} castShadow />
          )))}
          <mesh position={[0, 0.9, 0]} scale={[0.95, 0.5, 1.3]} geometry={BOX_GEO} material={MAT_MINT} castShadow />
          <mesh position={[0, 2.85, 0]} scale={[0.95, 0.1, 1.35]} geometry={BOX_GEO} material={MAT_MINT_DARK} />
          {/* Glass hood */}
          <mesh position={[0, 3.35, 0]} scale={[0.9, 0.9, 1.25]} geometry={BOX_GEO} material={MAT_GLASS} />
          {[-1, 1].flatMap((sx) => [-1, 1].map((sz) => (
            <mesh key={`gh-${sx}-${sz}`} position={[sx * 0.45, 3.35, sz * 0.62]} scale={[0.04, 0.9, 0.04]} geometry={BOX_GEO} material={MAT_PANEL} />
          )))}
          <mesh position={[0, 3.82, 0]} scale={[0.95, 0.05, 1.3]} geometry={BOX_GEO} material={MAT_PANEL} />
          {/* Coating rollers */}
          {[0.12, -0.12].map((x, i) => (
            <mesh key={x} ref={(m) => { rollRefs.current[1 + i] = m; }} position={[x, 1.45, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[0.1, 1.15, 0.1]} geometry={CYL_GEO} material={MAT_STEEL} />
          ))}
          {/* Monitor on an arm, facing the operator side */}
          <mesh position={[0.3, 1.7, 0.85]} scale={[0.05, 0.05, 0.4]} geometry={BOX_GEO} material={MAT_DARK} />
          <mesh position={[0.3, 1.7, 1.05]} scale={[0.4, 0.32, 0.04]} geometry={BOX_GEO} material={MAT_DARK} />
          <mesh position={[0.3, 1.7, 1.075]} scale={[0.34, 0.26, 0.005]} geometry={BOX_GEO} material={off ? MAT_SCREEN_OFF : MAT_SCREEN_ON} />
        </group>

        {/* ── Raised dryer platform ── */}
        {columnXs.flatMap((x) => columnZs.map((z) => (
          <mesh key={`col-${x}-${z}`} position={[x, deckY / 2, z]} scale={[0.16, deckY, 0.16]} geometry={BOX_GEO} material={frameMat} castShadow />
        )))}
        {/* Deck beams + grating */}
        {columnZs.map((z) => (
          <mesh key={`beam-${z}`} position={[ovenMid, deckY - 0.12, z]} scale={[ovenLen + 0.4, 0.22, 0.14]} geometry={BOX_GEO} material={MAT_MINT_DARK} castShadow />
        ))}
        <mesh position={[ovenMid, deckY, 0]} scale={[ovenLen + 0.4, 0.05, deckD]} geometry={BOX_GEO} material={MAT_DECK} castShadow receiveShadow />
        {/* Dryer oven box on the back half of the deck */}
        <mesh position={[ovenMid, deckY + 0.55, ovenZ - deckD * 0.12]} scale={[ovenLen - 0.2, 1.05, ovenD]} geometry={BOX_GEO} material={MAT_OVEN} castShadow />
        {/* Oven panel seams + heater windows */}
        {Array.from({ length: 5 }, (_, i) => {
          const x = ovenX0 + 0.1 + ((ovenLen - 0.2) * (i + 0.5)) / 5;
          return (
            <group key={`seg-${i}`}>
              <mesh position={[x + (ovenLen - 0.2) / 10, deckY + 0.55, ovenZ - deckD * 0.12 + ovenD / 2 + 0.005]} scale={[0.03, 1.0, 0.01]} geometry={BOX_GEO} material={MAT_MINT_DARK} />
              <mesh position={[x, deckY + 0.75, ovenZ - deckD * 0.12 + ovenD / 2 + 0.008]} scale={[0.35, 0.12, 0.01]} geometry={BOX_GEO} material={heaterMat} ref={i === 0 ? (m) => { if (m) heaterMatRef.current = m.material; } : undefined} />
            </group>
          );
        })}
        {/* Exhaust duct going up from the oven */}
        <mesh position={[ovenX0 + ovenLen * 0.2, deckY + 1.5, ovenZ - deckD * 0.12]} scale={[0.22, 0.9, 0.22]} geometry={CYL_GEO} material={MAT_STEEL} />
        <mesh position={[ovenX0 + ovenLen * 0.75, deckY + 1.5, ovenZ - deckD * 0.12]} scale={[0.22, 0.9, 0.22]} geometry={CYL_GEO} material={MAT_STEEL} />
        {/* Yellow railings around the platform */}
        <RailX x0={ovenX0 - 0.1} x1={ovenX1 + 0.1} y={deckY} z={deckD / 2} />
        <RailX x0={ovenX0 - 0.1} x1={ovenX1 + 0.1} y={deckY} z={-deckD / 2} />
        <RailZ z0={-deckD / 2 + 0.7} z1={deckD / 2} y={deckY} x={ovenX0 - 0.1} />
        <RailZ z0={-deckD / 2} z1={deckD / 2} y={deckY} x={ovenX1 + 0.1} />
        {/* Stair up to the platform at the coating-head end (back side) */}
        <group position={[ovenX0 - 0.1, 0, -deckD / 2 + 0.35]}>
          {Array.from({ length: 8 }, (_, i) => (
            <mesh key={i} position={[-0.25 - i * 0.2, deckY - (i + 1) * (deckY / 9), 0]} scale={[0.22, 0.04, 0.6]} geometry={BOX_GEO} material={MAT_DECK} />
          ))}
          {[-0.32, 0.32].map((z) => (
            <mesh
              key={z}
              position={[-0.95, deckY / 2, z]}
              rotation={[0, 0, Math.atan2(deckY, 1.8)]}
              scale={[Math.hypot(deckY, 1.8), 0.08, 0.05]}
              geometry={BOX_GEO}
              material={MAT_YELLOW}
            />
          ))}
        </group>

        {/* ── Web path under the platform with idler rollers ── */}
        <mesh position={[0, webY, 0]} scale={[L * 0.86, 0.01, 1.0]} geometry={BOX_GEO} material={MAT_WEB} receiveShadow />
        {Array.from({ length: dashCount }, (_, i) => (
          <mesh
            key={`dash-${i}`}
            ref={(m) => { webDashRefs.current[i] = m; }}
            position={[-L * 0.43 + (L * 0.86 * i) / dashCount, webY + 0.012, 0]}
            scale={[0.12, 0.005, 0.9]}
            geometry={BOX_GEO}
            material={MAT_KRAFT}
          />
        ))}
        {[ovenX0 + 0.5, ovenMid, ovenX1 - 0.5].map((x, i) => (
          <group key={`idler-${i}`} position={[x, 0, 0]}>
            <mesh ref={(m) => { rollRefs.current[3 + i] = m; }} position={[0, webY - 0.06, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[0.06, 1.1, 0.06]} geometry={CYL_GEO} material={MAT_STEEL} />
            {[-1, 1].map((s) => (
              <mesh key={s} position={[0, (webY - 0.06) / 2, s * 0.58]} scale={[0.08, webY - 0.06, 0.08]} geometry={BOX_GEO} material={MAT_MINT_DARK} />
            ))}
          </group>
        ))}
        {/* Electrical box on a stand (operator side, under the platform) */}
        <group position={[ovenX0 + ovenLen * 0.45, 0, deckD / 2 - 0.15]}>
          <mesh position={[0, 0.5, 0]} scale={[0.1, 1.0, 0.1]} geometry={BOX_GEO} material={MAT_MINT_DARK} />
          <mesh position={[0, 1.25, 0]} scale={[0.6, 0.7, 0.3]} geometry={BOX_GEO} material={MAT_PANEL} castShadow />
          <mesh position={[0.1, 1.35, 0.155]} scale={[0.12, 0.16, 0.01]} geometry={BOX_GEO} material={MAT_RED} />
        </group>

        {/* ── Rewinder (+X): kraft roll + yellow cabinet ── */}
        <YellowCabinet position={[L / 2 - 0.95, 0, D * 0.12]} w={1.1} h={1.1} d={1.0} />
        <mesh
          ref={(m) => { rollRefs.current[6] = m; }}
          position={[L / 2 - 0.4, 1.0, D * 0.05]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[0.34, 1.05, 0.34]}
          geometry={CYL_GEO}
          material={MAT_KRAFT}
          castShadow
        />
        {[-1, 1].map((s) => (
          <mesh key={`rf-${s}`} position={[L / 2 - 0.4, 0.6, D * 0.05 + s * 0.6]} scale={[0.5, 1.2, 0.07]} geometry={BOX_GEO} material={frameMat} castShadow />
        ))}
        {/* Paper core cart next to the rewinder */}
        <group position={[L / 2 - 1.2, 0, D / 2 - 0.25]}>
          <mesh position={[0, 0.55, 0]} scale={[0.9, 0.04, 0.45]} geometry={BOX_GEO} material={MAT_KRAFT} />
          {[-0.12, 0, 0.12].map((z) => (
            <mesh key={z} position={[0, 0.35, z]} rotation={[0, 0, Math.PI / 2]} scale={[0.06, 0.85, 0.06]} geometry={CYL_GEO} material={MAT_KRAFT} />
          ))}
          {[-0.42, 0.42].flatMap((x) => [-0.2, 0.2].map((z) => (
            <mesh key={`${x}-${z}`} position={[x, 0.3, z]} scale={[0.03, 0.6, 0.03]} geometry={BOX_GEO} material={MAT_STEEL} />
          )))}
        </group>
      </group>
    </group>
  );
});
