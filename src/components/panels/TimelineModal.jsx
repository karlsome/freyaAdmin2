import { useState } from "react";
import ModalShell from "../ModalShell";
import RecordDetailModal from "../RecordDetailModal";
import MadeBreakdownModal from "../twin/MadeBreakdownModal";
import StopCallEventModal from "../twin/StopCallEventModal";
import TimelinePanel from "./TimelinePanel";
import { fetchRecordByKey } from "../../services/api";
import "./panels.css";

const toMin = (t) => {
  const m = String(t || "").match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const overlaps = (aStart, aEnd, bStart, bEnd) => aStart != null && bStart != null && aStart < bEnd + 1 && aEnd + 1 > bStart;

/**
 * "Machines running" card -> every machine's timeline for this factory today. Everything opens a pop-up here
 * (nothing jumps to the 3D view):
 *   green submitted run -> its pressDB record · running now / machine name -> submitted + in-progress breakdown
 *   red stop call -> who called, who came, how long · other segments -> the machine's breakdown
 */
export default function TimelineModal({ open, onClose, machines = [], units = [], running, total, factory, data, isJa }) {
  const [record, setRecord] = useState(null);
  const [madeRow, setMadeRow] = useState(null);
  const [stop, setStop] = useState(null); // { label, events, focusIds, together }
  const [notice, setNotice] = useState("");
  if (!open) return null;

  const byId = Object.fromEntries((data?.machines || machines).map((m) => [m.id, m]));
  // A–Z by machine name, numbers in order (OZNC02 before OZNC10)
  const sorted = [...machines].sort((a, b) => String(a.id).localeCompare(String(b.id), "en", { numeric: true }));
  const unitOf = (id) => units.find((u) => u.ids.includes(id)) || { id, ids: [id], label: id, fullLabel: id, together: false, pieces: byId[id]?.pieces };

  const openMachine = (id) => {
    setNotice("");
    setMadeRow(unitOf(id));
  };

  async function onSegment(m, seg) {
    setNotice("");
    const unit = unitOf(m.id);
    const sMin = Number.isFinite(seg.startMin) ? seg.startMin : toMin(seg.start);
    const eMin = Number.isFinite(seg.endMin) ? seg.endMin : toMin(seg.end);

    if (seg.type === "stopCall" || seg.type === "cncCancel") {
      const together = Boolean(m.pair?.together);
      const all = new Map();
      [...(m.stopEvents || []), ...(together ? byId[m.pair.partner]?.stopEvents || [] : [])].forEach((e) => { if (e?.id && !all.has(e.id)) all.set(e.id, e); });
      const events = [...all.values()].sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)));
      const nowMin = toMin(new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit" }));
      const focusIds = events.filter((e) => overlaps(toMin(e.start), e.open ? nowMin : toMin(e.end) ?? toMin(e.start), sMin, eMin)).map((e) => e.id);
      setStop({ label: unit.fullLabel || unit.label, events, focusIds, together });
      return;
    }

    if (seg.type === "running") {
      // A submitted run (pressDB) covering this segment -> its record; otherwise it is the run going on now
      const runs = (unit.together ? byId[unit.id]?.pair?.completedRuns : byId[unit.id]?.completedRuns) || m.completedRuns || [];
      const run = runs.find((r) => (!seg.sebanggo || r.sebanggo === seg.sebanggo) && overlaps(toMin(r.start), toMin(r.end), sMin, eMin - 1));
      if (run) {
        const rec = await fetchRecordByKey("Press", { 工場: data?.factory || factory, Date: data?.productionDate, Time_start: run.start, 品番: run.hinban });
        if (rec) setRecord(rec);
        else setNotice(isJa ? `${run.sebanggo} の提出記録が見つかりません` : `Could not find the submitted record for ${run.sebanggo}`);
        return;
      }
    }
    openMachine(m.id);
  }

  return (
    <ModalShell
      open
      onClose={onClose}
      maxWidth="max-w-6xl"
      eyebrow={isJa ? "稼働中の設備" : "Machines running"}
      title={isJa ? `${factory || ""} 設備ごとのタイムライン` : `${factory || ""} timeline by machine`}
      subtitle={
        isJa
          ? `${data?.productionDate ? `${data.productionDate} · ` : ""}稼働中 ${running} / ${total}台 · 緑の作業＝提出記録、赤＝呼出の詳細、設備名＝生産の内訳`
          : `${data?.productionDate ? `${data.productionDate} · ` : ""}${running} of ${total} running · green run = submitted record, red = stop call, machine name = what it made`
      }
    >
      {notice ? <p className="px-6 pt-3 text-xs text-[var(--status-danger)]">{notice}</p> : null}
      <div className="px-5 py-4" style={{ height: "min(72vh, 760px)" }}>
        <TimelinePanel machines={sorted} onSelectMachine={openMachine} onSegmentClick={onSegment} isJa={isJa} />
      </div>
      {madeRow ? <MadeBreakdownModal row={madeRow} data={data} isJa={isJa} onClose={() => setMadeRow(null)} /> : null}
      {stop ? (
        <StopCallEventModal
          open
          onClose={() => setStop(null)}
          machineLabel={stop.label}
          events={stop.events}
          focusIds={stop.focusIds}
          together={stop.together}
          date={data?.productionDate}
          isJa={isJa}
        />
      ) : null}
      {record ? <RecordDetailModal record={record} processName="Press" zIndex="z-[70]" onClose={() => setRecord(null)} /> : null}
    </ModalShell>
  );
}
