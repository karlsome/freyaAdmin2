/**
 * 第一工場 floor map (PSA laminating).
 * Coordinates come from the floor-plan sketch (px, room 148..1055 × 52..1111) and are converted
 * to Three.js world units (1 unit = 57.5 px, so a PSA line ≈ 9 units long). X = right, Z = down.
 *
 *   PSA 2 (long top→bottom)        PSA 1 (long top→bottom)
 *
 * The line model is built along local X; rotationY π/2 turns it so it runs along Z with the
 * unwinder at the bottom (+Z) and the stair at the top end. Operator side (monitors,
 * controllers, walkway) faces the middle aisle: PSA2 faces +X, PSA1 is mirrored to face -X.
 * Status comes from the tablets (pressDB) for now: PSA data lives in the 第一工場 production
 * records, not the live feed, so both lines show idle until they get live data.
 */
const SCALE = 57.5;
const ROOM = { x0: 148, x1: 1055, z0: 52, z1: 1111 };
const CENTER_X = (ROOM.x0 + ROOM.x1) / 2;
const CENTER_Z = (ROOM.z0 + ROOM.z1) / 2;
const toWorld = (x, z) => [(x - CENTER_X) / SCALE, (z - CENTER_Z) / SCALE];

// Drawn longer than the sketch (user: the 9-unit version looked too short); centre moved
// down so the stair at the top end stays inside the room
const PSA_LENGTH = 12.6;
const PSA_DEPTH = (435 - 205) / SCALE;  // ≈ 4.0

const FLOOR_W = (ROOM.x1 - ROOM.x0) / SCALE; // ≈ 15.8
const FLOOR_D = (ROOM.z1 - ROOM.z0) / SCALE; // ≈ 18.4

// Curing room right next to the main room on the left (from the user's sketch), sharing its wall
const CURING = { w: 8.5, d: 6.5, z: -2.4 };
const CURING_X = -FLOOR_W / 2 - CURING.w / 2;

export const FIRST_FACTORY_LAYOUT = {
  factory: "第一工場",
  floor: {
    width: FLOOR_W,
    depth: FLOOR_D,
    // sensors / cameras can be dragged into the curing room too
    bounds: { x0: -FLOOR_W / 2 - CURING.w, x1: FLOOR_W / 2, z0: -FLOOR_D / 2, z1: FLOOR_D / 2 },
  },
  // Frame the main room + curing room together
  cameraView: {
    target: [-CURING.w / 2, 0, 0.25],
    span: { width: FLOOR_W + CURING.w, depth: FLOOR_D },
  },
  ncMachines: [],
  otherMachines: [
    { id: "PSA2", kind: "psaLine", title: "PSA 2", pos: toWorld(320, 625), length: PSA_LENGTH, depth: PSA_DEPTH, rotationY: Math.PI / 2, badgeHeight: 4.3 },
    { id: "PSA1", kind: "psaLine", title: "PSA 1", pos: toWorld(909, 625), length: PSA_LENGTH, depth: PSA_DEPTH, rotationY: Math.PI / 2, mirror: true, badgeHeight: 4.3 },
  ],
  props: [],
  zones: {
    // Pallets of standing rolls, same as the SCNA roll storage
    curingRoom: {
      pos: [CURING_X, CURING.z],
      size: [CURING.w, CURING.d],
      cols: 3,
      rows: 3,
      pitch: [2.1, 1.75],
      palletOffset: [-0.6, 0.35],
      labelEn: "Curing Room",
      labelJa: "養生室",
    },
  },
  defaultSpecs: {},
  pairs: [],
  sensors: [],
  cameras: [],
  callMonitor: null,
};

export const FIRST_FACTORY_MACHINE_IDS = FIRST_FACTORY_LAYOUT.otherMachines.map((m) => m.id);

/** Floor position [x, z] of a machine on the 第一工場 map, or null. */
export function getFirstFactoryMachinePosition(id) {
  return FIRST_FACTORY_LAYOUT.otherMachines.find((m) => m.id === id)?.pos || null;
}
