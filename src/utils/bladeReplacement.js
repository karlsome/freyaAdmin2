// Blade replacement (刃物交換) detection for pressDB records.
//
// Today the tablet writes "刃物交換" into Maintenance_Data.records[].comment.
// Before that button existed, workers typed it themselves in the maintenance
// record ("Change blade SP4", "Changeblade", "Change bkade", "刃交換"...), so the
// matcher accepts those wordings too.
// Older records that had it only in the general Comment field were moved into
// Maintenance_Data.records as "刃物交換" on 2026-12-08 (those records carry
// migratedFrom: "Comment"), so only Maintenance_Data is read here.
// The same day every blade replacement record was standardized to
//   { comment: "刃物交換", type: "bladeReplacement",
//     blades: [{ head: "SP4"|"SP6"|"SP3", bladeId, bladeName }],   // CNC machines only
//     bladeAssumed?: true,        // nothing written about the head: SP4 / E21-1 assumed
//     originalComment?: "...",    // what the worker had typed
//     machines?: ["OZNC04"] }     // tablet records: the machine(s) of a paired tablet that got the blade
// Records without machines count for every machine in 設備.
// Maintenance saved with no production run lives in submittedDB.maintenanceSubmitted (same shape,
// no 品番); the tab reads it with $unionWith.

// Japanese: 刃物交換 / 刃の交換 / 刃交換 / 刃の調整交換 / 刃の掃除、交換 / ブレード交換 / 刃物交 (typo)
const JP_RE = /刃物?の?(?:調整|掃除)?[、・\s]*交換|刃物交|ブレード[、\s]*の?交換|チャンゲ\s*blade/i;
// Japanese text that mentions a replacement that did not happen
const JP_NOT_DONE_RE = /交換来てもらえず/;
// English (spaces removed, lower case), typos included: blde, bkade, glade, lade / chsnge, chenge
const EN_BLADE_RE = /(blade|blde|bkade|glade|lade)/;
const EN_CHANGE_RE = /(chan|chsn|chen|replac)/;
// Blade-related but not a blade replacement
const EN_EXCLUDE_RE = /(holder|setting|measurement|height)/;

export function isBladeReplacementText(text) {
  if (!text || typeof text !== "string") return false;
  if (JP_NOT_DONE_RE.test(text)) return false;
  if (JP_RE.test(text)) return true;
  const norm = text.toLowerCase().replace(/\s+/g, "");
  if (EN_EXCLUDE_RE.test(norm)) return false;
  return EN_BLADE_RE.test(norm) && EN_CHANGE_RE.test(norm);
}

// Server-side pre-filter on Maintenance_Data.records.comment (loose); isBladeReplacementText does the real check.
export const BLADE_PREFILTER_REGEX = "blade|blde|bkade|glade|lade|刃|ブレード|チャンゲ";

// "OZNC04,OZNC06" -> ["OZNC04","OZNC06"]; "AOL 4,5" -> ["AOL 4","AOL 5"]
export function splitMachines(value) {
  const parts = String(value || "")
    .split(/[,、，]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const out = [];
  let prefix = "";
  for (const part of parts) {
    if (/^\d+$/.test(part) && prefix) {
      out.push(prefix + part);
    } else {
      out.push(part);
      prefix = part.replace(/\d+$/, "");
    }
  }
  return out.length ? out : ["—"];
}

function minutesBetween(start, end) {
  const re = /^(\d{1,2}):(\d{2})$/;
  const a = re.exec(start || "");
  const b = re.exec(end || "");
  if (!a || !b) return null;
  let diff = (Number(b[1]) * 60 + Number(b[2])) - (Number(a[1]) * 60 + Number(a[2]));
  if (diff < 0) diff += 24 * 60;
  return diff;
}

// One pressDB doc -> blade replacement events, one per machine.
export function extractBladeEvents(doc) {
  const id = doc?._id?.$oid ?? String(doc?._id ?? "");
  const records = Array.isArray(doc?.Maintenance_Data?.records) ? doc.Maintenance_Data.records : [];
  const base = {
    docId: id,
    factory: doc["工場"] || "—",
    date: doc.Date || "",
    worker: doc.Worker_Name || "",
    partNo: doc["品番"] || "",
    backNo: doc["背番号"] || "",
    machineGroup: doc["設備"] || "",
    // submittedDB.maintenanceSubmitted: saved on the tablet with no production run (no product)
    maintenanceOnly: Boolean(doc.maintenanceOnly),
  };

  const found = [];
  records.forEach((r, idx) => {
    if (!isBladeReplacementText(r?.comment)) return;
    found.push({
      ...base,
      key: `${id}-m${idx}`,
      migrated: r.migratedFrom === "Comment",
      originalComment: r.originalComment || "",
      blades: Array.isArray(r.blades) ? r.blades.filter((b) => b && (b.bladeName || b.head)) : [],
      bladeAssumed: Boolean(r.bladeAssumed),
      recordMachines: Array.isArray(r.machines) ? r.machines.filter(Boolean) : [],
      start: r.startTime || "",
      end: r.endTime || "",
      minutes: minutesBetween(r.startTime, r.endTime),
      note: r.comment || "",
      photos: Array.isArray(r.photos) ? r.photos.filter(Boolean) : [],
      comment: doc.Comment || "",
    });
  });

  const docMachines = splitMachines(doc["設備"]);
  return found.flatMap((evt) => {
    const machines = evt.recordMachines.length ? evt.recordMachines : docMachines;
    return machines.map((machine) => ({ ...evt, key: `${evt.key}-${machine}`, machine }));
  });
}
