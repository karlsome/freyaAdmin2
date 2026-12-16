/**
 * 倉知 factory floor map.
 * Coordinates come from the rough floor-plan sketch (px, room ≈ 60..1792 × 25..1957)
 * and are converted to Three.js world units (1 unit = 140 px). X = right, Z = down (toward viewer).
 *
 *   RPSW (sewing, long top→bottom)   ALC02 laser
 *                                     RPNC01 camera CNC
 *   NCC01 CNC cutter (long)          Clicker press (decor)
 *                                     Kensa table (decor)
 *
 * Only NCC01 has a live listener today. RPNC01 / RPSW / ALC02 show whatever the tablets
 * report through pressDB (idle until they get live data).
 */
const SCALE = 140;
const ROOM = { x0: 60, x1: 1792, z0: 25, z1: 1957 };
const CENTER_X = (ROOM.x0 + ROOM.x1) / 2;
const CENTER_Z = (ROOM.z0 + ROOM.z1) / 2;
const toWorld = (x, z) => [(x - CENTER_X) / SCALE, (z - CENTER_Z) / SCALE];

export const KURACHI_LAYOUT = {
  factory: "倉知",
  floor: { width: (ROOM.x1 - ROOM.x0) / SCALE, depth: (ROOM.z1 - ROOM.z0) / SCALE },
  // NC cutters (rendered with NcCutter). length/depth override the 小瀬 table sizes.
  ncMachines: [
    { id: "NCC01", pos: toWorld(588, 1558), length: 5.4, depth: 1.8 },
    // Turned 90°: feed end + control pedestal face south (toward NCC01)
    { id: "RPNC01", pos: toWorld(1244, 873), length: 3.2, depth: 2.0, rotationY: Math.PI / 2, beams: 2, cameraFrame: true, badgeHeight: 2.85 },
  ],
  // Other machines with an id (status from tablets / pressDB)
  otherMachines: [
    // Long along Z: model is built along X, rotated so the step side faces the aisle (+X)
    { id: "RPSW", kind: "sewing", title: "RPSW", pos: toWorld(416, 615), length: 6.8, depth: 2.5, rotationY: Math.PI / 2, badgeHeight: 2.3 },
    { id: "ALC02", kind: "laser", title: "ALC02", pos: toWorld(1244, 252), length: 2.5, depth: 1.5, rotationY: 0, badgeHeight: 1.45 },
  ],
  // Decorative props (no id, no status)
  props: [
    { kind: "clicker", pos: toWorld(1308, 1443), rotationY: 0, labelEn: "Clicker", labelJa: "クリッカー" },
  ],
  zones: {
    kensaTables: [
      // Same model as SCNA, shorter, turned so it runs along X. No tablet yet, so no machine id.
      { id: "kurachi_kensa_1", labelEn: "Inspection", labelJa: "検査台", pos: toWorld(1308, 1760), size: [0.9, 2.2], rotationY: -Math.PI / 2 },
    ],
  },
  defaultSpecs: {
    NCC01: { noOfHead: 1 },
    RPNC01: { noOfHead: 1 },
  },
  pairs: [],
  sensors: [],
  cameras: [],
  callMonitor: null,
};

export const KURACHI_MACHINE_IDS = [
  ...KURACHI_LAYOUT.ncMachines.map((m) => m.id),
  ...KURACHI_LAYOUT.otherMachines.map((m) => m.id),
];

/** Floor position [x, z] of a machine on the 倉知 map, or null. */
export function getKurachiMachinePosition(id) {
  return (
    KURACHI_LAYOUT.ncMachines.find((m) => m.id === id)?.pos ||
    KURACHI_LAYOUT.otherMachines.find((m) => m.id === id)?.pos ||
    null
  );
}
