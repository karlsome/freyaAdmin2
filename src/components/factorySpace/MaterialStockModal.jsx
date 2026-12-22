import { useMemo, useState } from "react";
import ModalShell from "../ModalShell";

// 材料在庫: the brand-new rolls of one material (printed by the 第一工場 label printer in
// the last N days, not scanned in any DCP record yet). Data comes with the row; no fetch.

const pad = (n) => String(n).padStart(2, "0");
const dateTime = (v) => {
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "—";
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const ageDays = (v) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : Math.floor((Date.now() - d.getTime()) / 86400000);
};
// 作業日 is stored as YYMMDD
const workDay = (s) => (/^\d{6}$/.test(s || "") ? `${Number(s.slice(2, 4))}/${Number(s.slice(4, 6))}` : s || "—");

const timeOf = (v) => {
  const t = new Date(v).getTime();
  return Number.isNaN(t) ? 0 : t;
};
const byText = (a, b) => String(a ?? "").localeCompare(String(b ?? ""), "ja", { numeric: true });
// sortable columns; ties fall back to the lot number (natural order: 261125-2 before 261125-10)
const COLUMNS = [
  { key: "lot", en: "Lot", ja: "ロット", cmp: (a, b) => byText(a.lot, b.lot) },
  { key: "printed", en: "Printed", ja: "印刷日時", cmp: (a, b) => timeOf(a.printedAt) - timeOf(b.printedAt) },
  { key: "workDay", en: "Work day", ja: "作業日", cmp: (a, b) => byText(a.workDay, b.workDay) },
  { key: "hinban", en: "Product", ja: "品番", cmp: (a, b) => byText(a.hinban, b.hinban) },
  { key: "meters", en: "Meters", ja: "メートル", right: true, cmp: (a, b) => (a.meters ?? -1) - (b.meters ?? -1) },
  { key: "age", en: "Age", ja: "経過", right: true, cmp: (a, b) => timeOf(b.printedAt) - timeOf(a.printedAt) },
];

// target: { row: { seiban, materialHinban, rolls: [...] }, days, factory, processLabel }
export default function MaterialStockModal({ target, isJa, onClose }) {
  const L = (en, ja) => (isJa ? ja : en);
  const { row, days } = target;
  const rolls = useMemo(() => row.rolls || [], [row.rolls]);
  const oldestAge = rolls.length ? ageDays(rolls[0].printedAt) : null;
  const cell = "px-2.5 py-2 border-b border-[var(--border)] whitespace-nowrap";
  // click a header to sort by it; click again to flip the direction
  const [sort, setSort] = useState({ key: "printed", dir: "asc" });
  const sorted = useMemo(() => {
    const col = COLUMNS.find((c) => c.key === sort.key) || COLUMNS[1];
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...rolls].sort((a, b) => (col.cmp(a, b) || byText(a.lot, b.lot)) * dir);
  }, [rolls, sort]);
  const onSort = (key) => setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));

  const totalMeters = Math.round(rolls.reduce((s, r) => s + (r.meters || 0), 0) * 10) / 10;
  const tiles = [
    [L("Rolls in stock", "在庫ロール"), `${rolls.length.toLocaleString()} · ${totalMeters.toLocaleString()} m`],
    [L("Oldest", "最古"), oldestAge == null ? "—" : L(`${oldestAge} days`, `${oldestAge} 日`)],
    [L("Newest", "最新"), rolls.length ? dateTime(rolls[rolls.length - 1].printedAt) : "—"],
  ];

  return (
    <ModalShell
      open
      onClose={onClose}
      eyebrow={`${target.factory} · ${target.processLabel}`}
      title={`${row.seiban}${row.materialHinban ? ` · ${row.materialHinban}` : ""}`}
      subtitle={[
        L(`Rolls printed in the last ${days} days that no DCP record has scanned yet`, `過去 ${days} 日に印刷され、まだ DCP でスキャンされていないロール`),
        row.noFactory ? L("No product in masterDB uses this material yet", "この材料を使う製品がマスターにありません") : "",
        row.otherFactories?.length ? L(`Also used in ${row.otherFactories.join(", ")}`, `${row.otherFactories.join("・")} でも使用`) : "",
      ].filter(Boolean).join(" · ")}
      maxWidth="max-w-3xl"
      zIndex="z-[60]"
    >
      <div className="max-h-[75vh] overflow-y-auto px-6 py-5 space-y-5">
        <div className="grid grid-cols-3 gap-3">
          {tiles.map(([label, value]) => (
            <div key={label} className="freya-card p-4">
              <div className="freya-label">{label}</div>
              <div className="freya-tabular mt-1.5 text-[22px] font-bold text-[var(--text-primary)]">{value}</div>
            </div>
          ))}
        </div>

        <section className="freya-card p-4 space-y-2 min-w-0">
          <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">{L("Lots", "ロット一覧")}</h3>
          {rolls.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--text-muted)]">{L("No rolls", "ロールはありません")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr>
                    {COLUMNS.map((c) => {
                      const active = sort.key === c.key;
                      return (
                        <th
                          key={c.key}
                          scope="col"
                          aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
                          className={`p-0 border-b border-[var(--border)] ${c.right ? "text-right" : "text-left"}`}
                        >
                          <button
                            type="button"
                            onClick={() => onSort(c.key)}
                            title={L("Sort", "並べ替え")}
                            className={`inline-flex w-full items-center gap-1 px-2.5 py-2 text-[11px] font-semibold uppercase tracking-[0.04em] whitespace-nowrap cursor-pointer hover:text-[var(--text-primary)] ${
                              c.right ? "justify-end" : ""
                            } ${active ? "text-[var(--text-primary)]" : "text-[var(--text-muted)]"}`}
                          >
                            {L(c.en, c.ja)}
                            <span className={`material-symbols-outlined ${active ? "" : "opacity-0"}`} style={{ fontSize: 14 }}>
                              {active && sort.dir === "desc" ? "arrow_downward" : "arrow_upward"}
                            </span>
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((r) => {
                    const age = ageDays(r.printedAt);
                    return (
                      <tr key={`${r.lot}|${r.orderId}`}>
                        <td className={`${cell} freya-tabular font-bold text-[var(--text-primary)]`}>{r.lot}</td>
                        <td className={`${cell} freya-tabular`}>{dateTime(r.printedAt)}</td>
                        <td className={`${cell} freya-tabular`}>{workDay(r.workDay)}</td>
                        <td className={`${cell} text-[var(--text-muted)]`} title={r.hinban}>{r.hinban || "—"}</td>
                        <td className={`${cell} freya-tabular text-right text-[var(--text-primary)]`}>{r.meters == null ? "—" : `${r.meters.toLocaleString()} m`}</td>
                        <td className={`${cell} freya-tabular text-right ${age != null && age >= 14 ? "text-amber-600 font-semibold" : "text-[var(--text-muted)]"}`}>
                          {age == null ? "—" : L(`${age} d`, `${age} 日`)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </ModalShell>
  );
}
