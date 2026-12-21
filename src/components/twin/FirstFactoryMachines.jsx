import { memo, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import StatusGlow from "./StatusGlow";
import { Html } from "./HtmlOverlay";
import { phaseFor, useCycleFlash } from "./twinHooks";

/* 第一工場 PSA laminating line (PSA1 / PSA2), built from the line set-up drawing + photo:
     unwinder → conveyor → laminate gaps 1-3 (touch panel, roll temp controller)
     → packing tension rollers (+ controller) ; the film runs through the raised oven
     (OVEN 3, 2, 1 from the laminate end) and comes down to the big roll under the far end.
   Pale mint frames, yellow cabinet doors, oven on a raised platform with yellow railings,
   stair up at the far end. */

const BOX_GEO = new THREE.BoxGeometry(1, 1, 1);
const CYL_GEO = new THREE.CylinderGeometry(1, 1, 1, 20);

const MAT_MINT = new THREE.MeshStandardMaterial({ color: "#d5e6df", roughness: 0.55, metalness: 0.1 });
const MAT_MINT_DARK = new THREE.MeshStandardMaterial({ color: "#b7cdc4", roughness: 0.6 });
const MAT_OVEN = new THREE.MeshStandardMaterial({ color: "#e4ece8", roughness: 0.45, metalness: 0.15 });
const MAT_YELLOW = new THREE.MeshStandardMaterial({ color: "#f5b400", roughness: 0.45 });
const MAT_DECK = new THREE.MeshStandardMaterial({ color: "#a8b5b0", roughness: 0.7, metalness: 0.3 });
const MAT_DARK = new THREE.MeshStandardMaterial({ color: "#1f2937", roughness: 0.6, metalness: 0.2 });
const MAT_BLACK = new THREE.MeshStandardMaterial({ color: "#0b0f14", roughness: 0.5 });
const MAT_KRAFT = new THREE.MeshStandardMaterial({ color: "#c9a27a", roughness: 0.9 });
const MAT_ROLL_FILM = new THREE.MeshStandardMaterial({ color: "#6d5bd0", roughness: 0.5, metalness: 0.2 });
const MAT_STEEL = new THREE.MeshStandardMaterial({ color: "#cbd5e1", roughness: 0.3, metalness: 0.7 });
const MAT_LAMI_ROLL = new THREE.MeshStandardMaterial({ color: "#d9468f", roughness: 0.4, metalness: 0.3 });
const MAT_BELT = new THREE.MeshStandardMaterial({ color: "#4b9b5a", roughness: 0.7 });
const MAT_GLASS = new THREE.MeshStandardMaterial({ color: "#dbeafe", roughness: 0.1, transparent: true, opacity: 0.3 });
const MAT_WEB = new THREE.MeshStandardMaterial({ color: "#e2c48a", roughness: 0.8, side: THREE.DoubleSide });
const MAT_FILM = new THREE.MeshStandardMaterial({ color: "#7c6ee6", roughness: 0.4, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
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

/** Machine base from x0 to x1 with yellow double doors facing the operator side (+Z). */
function Base({ x0, x1, h, d, frameMat, matRef }) {
  const w = x1 - x0;
  const doors = Math.max(1, Math.round(w / 0.8));
  return (
    <group position={[(x0 + x1) / 2, 0, 0]}>
      <mesh
        ref={matRef ? (m) => { if (m) matRef.current = m.material; } : undefined}
        position={[0, h / 2, 0]}
        scale={[w, h, d]}
        geometry={BOX_GEO}
        material={frameMat}
        castShadow
        receiveShadow
      />
      {Array.from({ length: doors }, (_, i) => {
        const cx = -w / 2 + (w * (i + 0.5)) / doors;
        return (
          <group key={i}>
            <mesh position={[cx, h * 0.48, d / 2 + 0.006]} scale={[(w / doors) * 0.86, h * 0.68, 0.01]} geometry={BOX_GEO} material={MAT_YELLOW} />
            <mesh position={[cx + (w / doors) * 0.3, h * 0.48, d / 2 + 0.02]} scale={[0.03, 0.12, 0.02]} geometry={BOX_GEO} material={MAT_PANEL} />
          </group>
        );
      })}
    </group>
  );
}

/** Roll with its axis along Z. */
function RollZ({ x, y, r, w, material, rollRef }) {
  return (
    <mesh ref={rollRef} position={[x, y, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[r, w, r]} geometry={CYL_GEO} material={material} castShadow />
  );
}

/** Flat strip (web / film) from point a to point b in the XY plane, width w along Z. */
function Strip({ a, b, w, material }) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  return (
    <mesh
      position={[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0]}
      rotation={[0, 0, Math.atan2(dy, dx)]}
      scale={[Math.hypot(dx, dy), 0.008, w]}
      geometry={BOX_GEO}
      material={material}
    />
  );
}

/**
 * PSA laminating line, built along local X: unwinder at -X, big film roll at +X, operator side +Z.
 * mirror = flip the operator side to -Z (so PSA1's controls and walkway face PSA2).
 */
export const PsaLine = memo(function PsaLine({
  id, position, length = 12.6, depth = 4, rotationY = 0, mirror = false, status, cycle, call, selected, onSelect,
  plc = null, isJa = true,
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

  // Positions along the line as a fraction of its length (from the set-up drawing)
  const X = (f) => -L / 2 + f * L;
  const baseD = 1.3;
  const webW = 1.05;
  const webY = 1.0;                  // product web height
  const deckY = 2.4;                 // oven platform height
  const deckD = D * 0.82;
  const ovenX0 = X(0.36);
  const ovenX1 = X(1.0);
  const ovenLen = ovenX1 - ovenX0;
  const ovenBoxX1 = ovenX1 - 0.9;    // free deck at the far end where the stair arrives
  const ovenD = deckD * 0.5;
  const ovenZ = -deckD / 2 + ovenD / 2 + 0.05; // oven on the back half, walkway on the operator side
  const lamiXs = [X(0.372), X(0.415), X(0.458)];
  const tensionA = [X(0.578), 0.62];
  const tensionB = [X(0.632), 1.2];
  const filmRollX = X(0.84);
  const dashFrom = X(0.09);
  const dashTo = X(0.575);
  const dashCount = 12;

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
    // Marks moving along the product web (unwinder -> laminate -> tension)
    const span = dashTo - dashFrom;
    webDashRefs.current.forEach((m, i) => {
      if (!m) return;
      const u = ((t * 0.35 + i / dashCount + phase) % 1 + 1) % 1;
      m.position.x = dashFrom + u * span;
    });
  });

  const effectiveGlowStatus = call?.leader || call?.stop ? "stopCall" : status;
  const columnXs = [ovenX0 + 0.08, X(0.57), X(0.785), ovenX1 - 0.08];
  const columnZs = [-deckD / 2 + 0.1, deckD / 2 - 0.1];
  const front = baseD / 2; // operator-side face of the bases
  const stairW = 0.7;
  const stairZ = deckD / 2 - 0.15 - stairW / 2; // on the walkway side of the deck
  const stairRun = 2.0;
  const stepCount = 9;

  return (
    <group position={[position[0], 0, position[1]]} rotation={[0, rotationY, 0]}>
      <StatusGlow width={L} depth={D} status={effectiveGlowStatus} selected={selected} flashRef={flashRef} />
      {plc && (
        <PsaLinePlcLabels
          plc={plc}
          isJa={isJa}
          zSign={mirror ? -1 : 1}
          ovenXs={[0, 1, 2].map((zone) => ovenX0 + 0.1 + ((ovenBoxX1 - ovenX0 - 0.1) * (zone + 0.5)) / 3)}
          ovenY={deckY + 1.75}
          ovenZ={ovenZ}
          panelPos={[L / 2 + 1.6, 4.6, -D / 2]}
        />
      )}
      <group scale={[1, 1, mirror ? -1 : 1]}>
        <group
          ref={groupRef}
          onClick={(e) => { e.stopPropagation(); onSelect?.(id); }}
          onPointerOver={(e) => { e.stopPropagation(); setHovered(true); document.body.style.cursor = "pointer"; }}
          onPointerOut={(e) => { e.stopPropagation(); setHovered(false); document.body.style.cursor = ""; }}
        >
          {/* ── Unwinder ── */}
          <Base x0={X(0)} x1={X(0.135)} h={0.6} d={baseD} frameMat={frameMat} matRef={frameMatRef} />
          <RollZ x={X(0.09)} y={0.62 + 0.36} r={0.36} w={1.1} material={MAT_KRAFT} rollRef={(m) => { rollRefs.current[0] = m; }} />
          {[-1, 1].map((s) => (
            <mesh key={`uf-${s}`} position={[X(0.09), 0.85, s * 0.6]} scale={[0.4, 0.5, 0.06]} geometry={BOX_GEO} material={MAT_MINT_DARK} />
          ))}
          {/* Operator control panel on a post (start / stop) */}
          <group position={[X(0.15), 0, front + 0.55]}>
            <mesh position={[0, 0.55, 0]} scale={[0.08, 1.1, 0.08]} geometry={BOX_GEO} material={MAT_MINT_DARK} />
            <mesh position={[0, 1.25, 0]} scale={[0.5, 0.42, 0.18]} geometry={BOX_GEO} material={MAT_PANEL} castShadow />
            <mesh position={[0, 1.3, 0.095]} scale={[0.3, 0.16, 0.01]} geometry={BOX_GEO} material={off ? MAT_SCREEN_OFF : MAT_SCREEN_ON} />
            {[-0.12, 0, 0.12].map((x, i) => (
              <mesh key={x} position={[x, 1.13, 0.1]} rotation={[Math.PI / 2, 0, 0]} scale={[0.025, 0.02, 0.025]} geometry={CYL_GEO} material={i === 2 ? MAT_GREEN_BTN : MAT_RED} />
            ))}
          </group>

          {/* ── Conveyor ── */}
          <Base x0={X(0.215)} x1={X(0.35)} h={0.62} d={baseD} frameMat={frameMat} />
          <mesh position={[(X(0.215) + X(0.35)) / 2 - 0.1, 0.72, 0]} scale={[(X(0.35) - X(0.215)) * 0.75, 0.16, webW + 0.1]} geometry={BOX_GEO} material={MAT_BELT} castShadow />
          {[X(0.235), X(0.33)].map((x, i) => (
            <RollZ key={x} x={x - 0.1} y={0.72} r={0.08} w={webW + 0.12} material={MAT_BELT} rollRef={(m) => { rollRefs.current[1 + i] = m; }} />
          ))}

          {/* ── Laminate gaps 1-3 ── */}
          <Base x0={X(0.36)} x1={X(0.555)} h={0.66} d={baseD} frameMat={frameMat} />
          {lamiXs.map((x, i) => (
            <group key={`lami-${i}`}>
              <RollZ x={x} y={0.82} r={0.13} w={webW + 0.1} material={MAT_LAMI_ROLL} rollRef={(m) => { rollRefs.current[3 + i] = m; }} />
              <RollZ x={x} y={1.14} r={0.07} w={webW + 0.1} material={MAT_STEEL} />
              {[-1, 1].map((s) => (
                <mesh key={s} position={[x, 0.95, s * (webW / 2 + 0.12)]} scale={[0.32, 0.5, 0.06]} geometry={BOX_GEO} material={MAT_MINT_DARK} />
              ))}
            </group>
          ))}
          {/* Roll temp controller (black box on the front of the laminate base) */}
          <group position={[X(0.535), 0, front + 0.06]}>
            <mesh position={[0, 0.42, 0]} scale={[0.42, 0.5, 0.12]} geometry={BOX_GEO} material={MAT_BLACK} castShadow />
            <mesh position={[0, 0.5, 0.065]} scale={[0.24, 0.12, 0.01]} geometry={BOX_GEO} material={off ? MAT_SCREEN_OFF : MAT_SCREEN_ON} />
          </group>
          {/* Touch panel monitor on an arm, hanging from the platform over the laminate gaps */}
          <group position={[X(0.43), 0, 0]}>
            <mesh position={[0, 1.95, front + 0.25]} scale={[0.06, 0.8, 0.06]} geometry={BOX_GEO} material={MAT_DARK} />
            <mesh position={[0, 1.55, front + 0.28]} scale={[0.6, 0.42, 0.05]} geometry={BOX_GEO} material={MAT_DARK} castShadow />
            <mesh position={[0, 1.55, front + 0.31]} scale={[0.52, 0.34, 0.005]} geometry={BOX_GEO} material={off ? MAT_SCREEN_OFF : MAT_SCREEN_ON} />
          </group>

          {/* ── Packing tension (angled rollers) + its controller ── */}
          <RollZ x={tensionA[0]} y={tensionA[1]} r={0.1} w={webW + 0.1} material={MAT_LAMI_ROLL} rollRef={(m) => { rollRefs.current[6] = m; }} />
          <RollZ x={tensionB[0]} y={tensionB[1]} r={0.1} w={webW + 0.1} material={MAT_LAMI_ROLL} rollRef={(m) => { rollRefs.current[7] = m; }} />
          {[-1, 1].map((s) => (
            <mesh key={`tp-${s}`} position={[tensionA[0], tensionA[1] / 2, s * (webW / 2 + 0.1)]} scale={[0.08, tensionA[1], 0.08]} geometry={BOX_GEO} material={MAT_MINT_DARK} />
          ))}
          <group position={[X(0.665), 0, front + 0.35]}>
            <mesh position={[0, 0.5, 0]} scale={[0.08, 1.0, 0.08]} geometry={BOX_GEO} material={MAT_MINT_DARK} />
            <mesh position={[0, 1.15, 0]} scale={[0.42, 0.32, 0.16]} geometry={BOX_GEO} material={MAT_PANEL} castShadow />
            <mesh position={[0, 1.17, 0.085]} scale={[0.26, 0.14, 0.01]} geometry={BOX_GEO} material={off ? MAT_SCREEN_OFF : MAT_SCREEN_ON} />
            <mesh position={[0.14, 1.05, 0.085]} scale={[0.04, 0.04, 0.01]} geometry={BOX_GEO} material={MAT_RED} />
          </group>

          {/* ── Product web: unwinder → conveyor → laminate gaps → tension rollers ── */}
          <Strip a={[X(0.09), 0.62 + 0.72]} b={[X(0.16), webY]} w={webW} material={MAT_WEB} />
          <Strip a={[X(0.16), webY]} b={[tensionA[0], webY]} w={webW} material={MAT_WEB} />
          <Strip a={[tensionA[0], tensionA[1] + 0.1]} b={[tensionB[0], tensionB[1] + 0.1]} w={webW} material={MAT_WEB} />
          {Array.from({ length: dashCount }, (_, i) => (
            <mesh
              key={`dash-${i}`}
              ref={(m) => { webDashRefs.current[i] = m; }}
              position={[dashFrom + ((dashTo - dashFrom) * i) / dashCount, webY + 0.01, 0]}
              scale={[0.12, 0.005, webW * 0.9]}
              geometry={BOX_GEO}
              material={MAT_KRAFT}
            />
          ))}

          {/* ── Film path: big roll → up to the oven's far roller → through the oven → down to laminate gap 1 ── */}
          <Strip a={[filmRollX + 0.3, 1.35]} b={[ovenX1 - 0.45, deckY + 0.35]} w={webW} material={MAT_FILM} />
          <Strip a={[lamiXs[0] - 0.12, 0.85]} b={[lamiXs[0] - 0.12, deckY + 0.35]} w={webW} material={MAT_FILM} />

          {/* ── Big film roll under the far end of the oven ── */}
          <Base x0={X(0.79)} x1={X(0.995)} h={0.55} d={baseD} frameMat={frameMat} />
          <RollZ x={filmRollX} y={0.55 + 0.5} r={0.5} w={1.1} material={MAT_ROLL_FILM} rollRef={(m) => { rollRefs.current[8] = m; }} />
          {[-1, 1].map((s) => (
            <mesh key={`rf-${s}`} position={[filmRollX, 0.85, s * 0.62]} scale={[0.5, 0.6, 0.07]} geometry={BOX_GEO} material={MAT_MINT_DARK} />
          ))}

          {/* ── Raised oven platform ── */}
          {columnXs.flatMap((x) => columnZs.map((z) => (
            <mesh key={`col-${x}-${z}`} position={[x, deckY / 2, z]} scale={[0.16, deckY, 0.16]} geometry={BOX_GEO} material={frameMat} castShadow />
          )))}
          {columnZs.map((z) => (
            <mesh key={`beam-${z}`} position={[(ovenX0 + ovenX1) / 2, deckY - 0.12, z]} scale={[ovenLen, 0.22, 0.14]} geometry={BOX_GEO} material={MAT_MINT_DARK} castShadow />
          ))}
          <mesh position={[(ovenX0 + ovenX1) / 2, deckY, 0]} scale={[ovenLen, 0.05, deckD]} geometry={BOX_GEO} material={MAT_DECK} castShadow receiveShadow />
          {/* Oven box (OVEN 3 | OVEN 2 | OVEN 1 from the laminate end) */}
          <mesh position={[(ovenX0 + 0.1 + ovenBoxX1) / 2, deckY + 0.6, ovenZ]} scale={[ovenBoxX1 - ovenX0 - 0.1, 1.15, ovenD]} geometry={BOX_GEO} material={MAT_OVEN} castShadow />
          {/* Glass box over the film entry at the laminate end */}
          <mesh position={[ovenX0 + 0.45, deckY + 0.6, ovenZ + ovenD / 2 + 0.35]} scale={[0.75, 1.15, 0.7]} geometry={BOX_GEO} material={MAT_GLASS} />
          {[0, 1].flatMap((ix) => [0, 1].map((iz) => (
            <mesh
              key={`gb-${ix}-${iz}`}
              position={[ovenX0 + 0.08 + ix * 0.75, deckY + 0.6, ovenZ + ovenD / 2 + iz * 0.7]}
              scale={[0.04, 1.15, 0.04]}
              geometry={BOX_GEO}
              material={MAT_PANEL}
            />
          )))}
          {[0, 1, 2].map((zone) => {
            const zx0 = ovenX0 + 0.1 + ((ovenBoxX1 - ovenX0 - 0.1) * zone) / 3;
            const zw = (ovenBoxX1 - ovenX0 - 0.1) / 3;
            const faceZ = ovenZ + ovenD / 2 + 0.006;
            return (
              <group key={`zone-${zone}`}>
                {zone > 0 && <mesh position={[zx0, deckY + 0.6, faceZ]} scale={[0.04, 1.1, 0.01]} geometry={BOX_GEO} material={MAT_MINT_DARK} />}
                {/* Heater window per zone */}
                <mesh
                  position={[zx0 + zw / 2, deckY + 0.8, faceZ + 0.002]}
                  scale={[zw * 0.45, 0.16, 0.01]}
                  geometry={BOX_GEO}
                  material={heaterMat}
                  ref={zone === 0 ? (m) => { if (m) heaterMatRef.current = m.material; } : undefined}
                />
                {/* Exhaust duct per zone */}
                <mesh position={[zx0 + zw / 2, deckY + 1.6, ovenZ - ovenD * 0.15]} scale={[0.2, 0.9, 0.2]} geometry={CYL_GEO} material={MAT_STEEL} />
              </group>
            );
          })}
          {/* Railings: both long sides, laminate end, far end with a gap for the stair */}
          <RailX x0={ovenX0} x1={ovenX1} y={deckY} z={deckD / 2} />
          <RailX x0={ovenX0} x1={ovenX1} y={deckY} z={-deckD / 2} />
          <RailZ z0={-deckD / 2} z1={deckD / 2} y={deckY} x={ovenX0} />
          <RailZ z0={-deckD / 2} z1={stairZ - stairW / 2 - 0.05} y={deckY} x={ovenX1} />
          {/* Stair at the far end, going down away from the line */}
          <group position={[ovenX1, 0, stairZ]}>
            {Array.from({ length: stepCount }, (_, i) => (
              <mesh
                key={i}
                position={[0.12 + ((i + 0.5) * stairRun) / stepCount, deckY - ((i + 1) * deckY) / (stepCount + 1), 0]}
                scale={[stairRun / stepCount + 0.02, 0.04, stairW]}
                geometry={BOX_GEO}
                material={MAT_DECK}
              />
            ))}
            {[-1, 1].map((s) => (
              <group key={s}>
                <mesh
                  position={[0.12 + stairRun / 2, deckY / 2, s * (stairW / 2 + 0.03)]}
                  rotation={[0, 0, -Math.atan2(deckY, stairRun)]}
                  scale={[Math.hypot(deckY, stairRun), 0.1, 0.05]}
                  geometry={BOX_GEO}
                  material={MAT_MINT_DARK}
                />
                <mesh
                  position={[0.12 + stairRun / 2, deckY / 2 + 0.95, s * (stairW / 2 + 0.03)]}
                  rotation={[0, 0, -Math.atan2(deckY, stairRun)]}
                  scale={[Math.hypot(deckY, stairRun), 0.05, 0.05]}
                  geometry={BOX_GEO}
                  material={MAT_YELLOW}
                />
              </group>
            ))}
          </group>
        </group>
      </group>
    </group>
  );
});

/* ── PLC values from the line's miniPC (ioT/trw_ocr → Kurachi /api/psa-line/live, every 60 s) ── */
const fmt1 = (v) => (typeof v === "number" && Number.isFinite(v) ? v.toFixed(1) : "—");

const PSA_PLC_ROWS = [
  { ja: "ラインスピード", en: "Line speed", keys: ["lineSpeed"], unit: "m/min" },
  { ja: "ラミネート1 L / R", en: "Gap 1 L / R", keys: ["gapLami1L", "gapLami1R"], unit: "mm" },
  { ja: "ラミネート2 L / R", en: "Gap 2 L / R", keys: ["gapLami2L", "gapLami2R"], unit: "mm" },
  { ja: "ラミネート3 L / R", en: "Gap 3 L / R", keys: ["gapLami3L", "gapLami3R"], unit: "mm" },
  { ja: "コンベアギャップ", en: "Conveyor gap", keys: ["gapConveyor"], unit: "mm" },
  { ja: "巻取張力", en: "Tension", keys: ["windTension"], unit: "%" },
  { ja: "巻取長さ", en: "Wound length", keys: ["windLength"], unit: "m" },
  { ja: "ロール温度 / 目標", en: "Roll temp / target", keys: ["rollTemp", "rollTempTarget"], unit: "°C" },
  { ja: "室温 / 湿度", en: "Room / humidity", keys: ["ambientTemp", "ambientHumidity"], unit: "°C / %" },
];

function PsaLinePlcLabels({ plc, isJa, zSign, ovenXs, ovenY, ovenZ, panelPos }) {
  const v = plc.values || {};
  const stale = Boolean(plc.stale);
  const at = plc.lastSuccessfulRead || plc.receivedAt;
  const time = at ? new Date(at).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" }) : "";
  // zone 0 is at the laminate end = OVEN 3
  const ovens = [
    { n: 3, value: v.ovenTemp3 },
    { n: 2, value: v.ovenTemp2 },
    { n: 1, value: v.ovenTemp1 },
  ];
  return (
    <>
      {ovens.map((o, i) => (
        <Html key={`oven-${o.n}`} position={[ovenXs[i], ovenY, ovenZ * zSign]} center zIndexRange={[25, 10]} style={{ pointerEvents: "none" }}>
          <div className={`psa-plc-oven${stale ? " is-stale" : ""}`}>
            <span>{isJa ? `炉 ${o.n}` : `Oven ${o.n}`}</span>
            <b>{fmt1(o.value)}</b>
            <small>°C</small>
          </div>
        </Html>
      ))}
      <Html position={[panelPos[0], panelPos[1], panelPos[2] * zSign]} center zIndexRange={[25, 10]} style={{ pointerEvents: "none" }}>
        <div className={`psa-plc-panel${stale ? " is-stale" : ""}`}>
          <div className="psa-plc-panel__head">
            <span>{isJa ? "PSA2 ライン (PLC)" : "PSA2 line (PLC)"}</span>
            <small>{stale ? (isJa ? "オフライン" : "Offline") : time}</small>
          </div>
          {PSA_PLC_ROWS.map((r) => (
            <div key={r.en} className="psa-plc-panel__row">
              <span>{isJa ? r.ja : r.en}</span>
              <b>
                {r.keys.map((k) => fmt1(v[k])).join(" / ")}
                <small>{r.unit}</small>
              </b>
            </div>
          ))}
        </div>
      </Html>
    </>
  );
}
