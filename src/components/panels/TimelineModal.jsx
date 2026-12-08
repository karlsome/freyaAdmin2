import ModalShell from "../ModalShell";
import TimelinePanel from "./TimelinePanel";
import "./panels.css";

/**
 * "Machines running" card -> every machine's timeline for this factory today (the dashboard Timeline widget, larger).
 * Clicking a machine closes the pop-up and opens its drawer.
 */
export default function TimelineModal({ open, onClose, machines = [], running, total, factory, date, selectedId, onSelectMachine, isJa }) {
  if (!open) return null;
  return (
    <ModalShell
      open
      onClose={onClose}
      maxWidth="max-w-6xl"
      eyebrow={isJa ? "稼働中の設備" : "Machines running"}
      title={isJa ? `${factory || ""} 設備ごとのタイムライン` : `${factory || ""} timeline by machine`}
      subtitle={
        isJa
          ? `${date ? `${date} · ` : ""}稼働中 ${running} / ${total}台 · 設備をクリックすると詳細を表示`
          : `${date ? `${date} · ` : ""}${running} of ${total} running · click a machine for its details`
      }
    >
      <div className="px-5 py-4" style={{ height: "min(72vh, 760px)" }}>
        <TimelinePanel
          machines={machines}
          selectedMachineId={selectedId}
          onSelectMachine={(id) => {
            onClose();
            onSelectMachine?.(id);
          }}
          isJa={isJa}
        />
      </div>
    </ModalShell>
  );
}
