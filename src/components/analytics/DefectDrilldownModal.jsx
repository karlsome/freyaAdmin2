import { useEffect, useMemo, useState } from "react";
import ModalShell from "../ModalShell";
import { fetchAnalyticsDefectRecords } from "../../services/api";

// Drill-down behind one bar / slice of the analytics defect charts: the records that make
// up the number, grouped several ways, with yen loss (pieces x masterDB pricePerPc, the
// same rule as the Financials page). A record row opens the full record.

const num = (v) => (Number(v) || 0).toLocaleString();
const yen = (v) => `¥${Math.round(Number(v) || 0).toLocaleString()}`;
const pct = (v) => (v == null || !Number.isFinite(v) ? "—" : `${v.toFixed(2)}%`);
const md = (d) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ""));
  return m ? `${Number(m[2])}/${Number(m[3])}` : String(d || "");
};

const csvCell = (v) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function downloadCsv(name, head, rows) {
  const text = [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
  const blob = new Blob([String.fromCharCode(0xfeff) + text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function DefectDrilldownModal({
  item,
  filter,
  processLabel,
  totalDefects = 0,
  isJa,
  onClose,
  onOpenRecord,
  reloadKey = 0,
}) {
  const L = (en, ja) => (isJa ? ja : en);
  const [state, setState] = useState({ loading: true, error: null, data: null });
  const [tab, setTab] = useState("records");
  const [sort, setSort] = useState({ key: "pieces", dir: -1 });

  const sourcesKey = JSON.stringify(item?.sources || []);
  const filterKey = JSON.stringify(filter || {});

  useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: null }));
    fetchAnalyticsDefectRecords({
      fromDate: filter.dateRange.from,
      toDate: filter.dateRange.to,
      collectionName: filter.collection,
      factoryFilter: filter.factory || undefined,
      bans: filter.bans,
      partNumbers: filter.partNumbers,
      advancedFilters: filter.advancedFilters,
      sources: item.sources || [],
    })
      .then((res) => {
        if (cancelled) return;
        if (res?.success) setState({ loading: false, error: null, data: res });
        else setState({ loading: false, error: res?.error || "Failed to load", data: null });
      })
      .catch((err) => {
        if (!cancelled) setState({ loading: false, error: err.message || "Failed to load", data: null });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourcesKey, filterKey, reloadKey]);

  const data = state.data;
  const groups = data?.groups || {};
  const showFactory = (groups.factory?.length || 0) > 1;

  const tabs = [
    ["records", L("Records", "レコード"), "list"],
    ["product", L("By product", "品番別"), "inventory_2"],
    ["day", L("By day", "日別"), "calendar_today"],
    ["worker", L("By worker", "作業者別"), "person"],
    ["machine", L("By machine", "設備別"), "precision_manufacturing"],
    ...(showFactory ? [["factory", L("By factory", "工場別"), "factory"]] : []),
  ];

  const changeTab = (key) => {
    setTab(key);
    setSort(key === "day" ? { key: "key", dir: 1 } : { key: "pieces", dir: -1 });
  };

  // ---- rows of the current tab -------------------------------------------------
  const recordRows = useMemo(
    () =>
      (data?.rows || []).map((r) => {
        const rec = r.record || {};
        const qty = Number(rec.Process_Quantity) || 0;
        return {
          id: String(rec._id),
          raw: rec,
          date: rec.Date || "",
          hinban: rec["品番"] || "",
          ban: rec["背番号"] || "",
          factory: rec["工場"] || "",
          machine: rec["設備"] || "",
          worker: rec.Worker_Name || "",
          time: rec.Time_start ? `${rec.Time_start}${rec.Time_end ? `–${rec.Time_end}` : ""}` : "",
          production: qty,
          pieces: r.count,
          rate: qty > 0 ? (r.count / qty) * 100 : null,
          pricePerPc: r.pricePerPc,
          loss: r.loss,
        };
      }),
    [data]
  );

  const rows = useMemo(() => {
    const list = tab === "records" ? recordRows : groups[tab] || [];
    const { key, dir } = sort;
    return [...list].sort((a, b) => {
      const av = a[key];
      const bv = b[key];
      if (typeof av === "number" || typeof bv === "number") return ((Number(av) || 0) - (Number(bv) || 0)) * dir;
      return String(av ?? "").localeCompare(String(bv ?? ""), "ja") * dir;
    });
  }, [tab, recordRows, groups, sort]);

  const columns =
    tab === "records"
      ? [
          { key: "date", label: L("Date", "日付"), render: (r) => md(r.date) },
          ...(showFactory ? [{ key: "factory", label: L("Factory", "工場") }] : []),
          { key: "hinban", label: "品番" },
          { key: "ban", label: "背番号" },
          { key: "machine", label: L("Machine", "設備") },
          { key: "worker", label: L("Worker", "作業者") },
          { key: "time", label: L("Time", "時間") },
          { key: "production", label: L("Qty", "数量"), num: true, render: (r) => num(r.production) },
          { key: "pieces", label: item.label, num: true, strong: true, render: (r) => num(r.pieces) },
          { key: "rate", label: L("Rate", "不良率"), num: true, render: (r) => pct(r.rate) },
          {
            key: "loss",
            label: L("Loss", "損失"),
            num: true,
            render: (r) => (r.loss == null ? <span className="text-[var(--text-muted)]">{L("no price", "単価なし")}</span> : yen(r.loss)),
          },
        ]
      : [
          ...(tab === "product"
            ? [
                { key: "hinban", label: "品番" },
                { key: "ban", label: "背番号" },
                { key: "model", label: L("Model", "モデル") },
              ]
            : [{ key: "key", label: tabs.find((t) => t[0] === tab)?.[1] || "", render: (r) => (tab === "day" ? md(r.key) : r.key || "—") }]),
          { key: "records", label: L("Records", "件数"), num: true, render: (r) => num(r.records) },
          { key: "production", label: L("Qty", "数量"), num: true, render: (r) => num(r.production) },
          { key: "pieces", label: item.label, num: true, strong: true, render: (r) => num(r.pieces) },
          { key: "share", label: L("Share", "構成比"), num: true, sortKey: "pieces", render: (r) => <ShareBar value={data?.pieces ? r.pieces / data.pieces : 0} color={item.color} /> },
          { key: "rate", label: L("Rate", "不良率"), num: true, render: (r) => pct(r.rate) },
          {
            key: "loss",
            label: L("Loss", "損失"),
            num: true,
            render: (r) => (
              <>
                {yen(r.loss)}
                {r.unpricedPieces > 0 && (
                  <span className="ml-1 text-[10px] text-[var(--text-muted)]" title={L("Pieces without a price in masterDB", "masterDB に単価がない数")}>
                    +{num(r.unpricedPieces)} {L("pcs no price", "個 単価なし")}
                  </span>
                )}
              </>
            ),
          },
        ];

  const exportCsv = () => {
    const plain = (c, r) => {
      if (c.key === "share") return data?.pieces ? ((r.pieces / data.pieces) * 100).toFixed(1) : "";
      if (c.key === "rate") return r.rate == null ? "" : Number(r.rate).toFixed(2);
      if (c.key === "loss") return r.loss == null ? "" : Math.round(r.loss);
      return r[c.key] ?? "";
    };
    downloadCsv(
      `${item.label}_${filter.dateRange.from}_${filter.dateRange.to}_${tab}.csv`,
      columns.map((c) => c.label),
      rows.map((r) => columns.map((c) => plain(c, r)))
    );
  };

  // ---- summary ------------------------------------------------------------------
  const share = totalDefects > 0 && data ? (data.pieces / totalDefects) * 100 : null;
  const lossShare = data?.allDefectLoss > 0 ? (data.loss / data.allDefectLoss) * 100 : null;
  const rateInRecords = data?.production > 0 ? (data.pieces / data.production) * 100 : null;
  const mismatch = data && Math.round(data.pieces) !== Math.round(item.count);

  const tiles = data
    ? [
        [L("Pieces", "個数"), num(data.pieces), share != null ? L(`${share.toFixed(1)}% of all ${num(totalDefects)} defects`, `全不良 ${num(totalDefects)} の ${share.toFixed(1)}%`) : ""],
        [L("Records", "レコード"), num(data.records), L(`${num(data.production)} pcs produced in them`, `その加工数 ${num(data.production)}`)],
        [L("Rate in these records", "該当レコードの不良率"), pct(rateInRecords), L("pieces / qty of these records", "個数 ÷ 該当レコードの数量")],
        [
          L("Estimated loss", "推定損失"),
          yen(data.loss),
          lossShare != null ? L(`${lossShare.toFixed(1)}% of all defect loss (${yen(data.allDefectLoss)})`, `全不良損失 ${yen(data.allDefectLoss)} の ${lossShare.toFixed(1)}%`) : "",
          true,
        ],
      ]
    : [];

  const range = filter.dateRange.from === filter.dateRange.to ? md(filter.dateRange.from) : `${md(filter.dateRange.from)}–${md(filter.dateRange.to)}`;

  return (
    <ModalShell
      open
      onClose={onClose}
      eyebrow={`${processLabel}${filter.factory ? ` · ${filter.factory}` : ""} · ${range}`}
      title={
        <span className="inline-flex items-center gap-2">
          <span className="inline-block h-3 w-3 rounded-full ring-1 ring-black/5" style={{ backgroundColor: item.color || "#94a3b8" }} />
          {item.label}
        </span>
      }
      subtitle={L("The records that make up this number", "この数字を構成するレコード")}
      maxWidth="max-w-6xl"
      zIndex="z-[60]"
    >
      <div className="max-h-[78vh] overflow-y-auto px-6 py-5 space-y-4">
        {state.error && !state.loading ? (
          <p className="text-sm text-[var(--status-defect)]">{state.error}</p>
        ) : state.loading && !data ? (
          <div className="space-y-3">
            <div className="h-20 rounded-[8px] bg-[var(--surface-subtle)] animate-pulse" />
            <div className="h-64 rounded-[8px] bg-[var(--surface-subtle)] animate-pulse" />
          </div>
        ) : data ? (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {tiles.map(([label, value, sub, money]) => (
                <div key={label} className={`freya-card p-4 ${money ? "border-rose-500/30 bg-rose-500/5" : ""}`}>
                  <div className="freya-label">{label}</div>
                  <div className={`freya-tabular mt-1.5 text-[22px] font-bold ${money ? "text-rose-600 dark:text-rose-400" : "text-[var(--text-primary)]"}`}>{value}</div>
                  {sub && <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">{sub}</div>}
                </div>
              ))}
            </div>

            <div className="space-y-1 text-[12px] text-[var(--text-muted)]">
              <p>
                {L(
                  "Loss = pieces × price per piece (masterDB pricePerPc by 品番), the same rule as the Financials page. Gross: before recovery.",
                  "損失 = 個数 × 単価（masterDB の pricePerPc、品番ごと）。財務ページと同じ計算。回収前の総額。"
                )}
              </p>
              {data.unpricedPieces > 0 && (
                <p className="text-amber-600 dark:text-amber-400">
                  {L(
                    `${num(data.unpricedPieces)} of ${num(data.pieces)} pcs have no price in masterDB and are not in the yen total.`,
                    `${num(data.pieces)} 個のうち ${num(data.unpricedPieces)} 個は masterDB に単価がないため、金額に含まれていません。`
                  )}
                </p>
              )}
              {data.recovery && data.recovery.pieces > 0 && (
                <p>
                  {L(
                    `Recovered in this period for these products (all defect types): ${num(data.recovery.pieces)} pcs, ${yen(data.recovery.yen)}. Recovery is not recorded per defect type.`,
                    `この期間に該当品番で回収された数（全不良種別）: ${num(data.recovery.pieces)} 個、${yen(data.recovery.yen)}。回収は不良種別ごとには記録されていません。`
                  )}
                </p>
              )}
              {mismatch && (
                <p className="text-amber-600 dark:text-amber-400">
                  {L(
                    `The chart shows ${num(item.count)}; these records add up to ${num(data.pieces)} (data changed since the chart loaded?).`,
                    `グラフは ${num(item.count)}、レコード合計は ${num(data.pieces)} です（グラフ読込後にデータが変わった可能性）。`
                  )}
                </p>
              )}
            </div>

            <section className="freya-card p-4 space-y-3 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex flex-wrap rounded-[6px] border border-[var(--border)] bg-[var(--surface-hover)] p-0.5 gap-0.5">
                  {tabs.map(([key, label, icon]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => changeTab(key)}
                      className={`inline-flex h-7 items-center gap-1 rounded-[4px] px-2.5 text-[11px] font-semibold transition-colors ${
                        tab === key ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-2xs" : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: 15 }}>{icon}</span>
                      {label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-3">
                  {state.loading && <span className="material-symbols-outlined animate-spin text-[16px] text-[var(--freya-blue)]">progress_activity</span>}
                  {tab === "records" && rows.length > 0 && (
                    <span className="text-[12px] text-[var(--text-muted)]">{L("Click a row to open the record", "行をクリックでレコードを表示")}</span>
                  )}
                  <button
                    type="button"
                    onClick={exportCsv}
                    disabled={rows.length === 0}
                    className="inline-flex h-7 items-center gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-40"
                  >
                    <span className="material-symbols-outlined text-[var(--text-muted)]" style={{ fontSize: 15 }}>download</span>
                    CSV
                  </button>
                </div>
              </div>

              {tab === "records" && data.truncated && (
                <p className="text-[12px] text-[var(--text-muted)]">
                  {L(
                    `Showing the ${num(rows.length)} records with the most pieces out of ${num(data.records)}. The other tabs and the totals cover all of them.`,
                    `${num(data.records)} 件のうち個数の多い ${num(rows.length)} 件を表示。他のタブと合計は全件を集計しています。`
                  )}
                </p>
              )}

              {rows.length === 0 ? (
                <p className="py-6 text-center text-sm text-[var(--text-muted)]">{L("No records", "レコードはありません")}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-[13px]">
                    <thead>
                      <tr>
                        {columns.map((c) => {
                          const sk = c.sortKey || c.key;
                          const active = sort.key === sk;
                          return (
                            <th
                              key={c.key}
                              scope="col"
                              onClick={() => setSort((s) => ({ key: sk, dir: s.key === sk ? -s.dir : c.num ? -1 : 1 }))}
                              className={`cursor-pointer select-none px-2.5 py-2 text-[11px] font-semibold uppercase tracking-[0.04em] border-b border-[var(--border)] whitespace-nowrap hover:text-[var(--text-primary)] ${
                                active ? "text-[var(--text-primary)]" : "text-[var(--text-muted)]"
                              } ${c.num ? "text-right" : "text-left"}`}
                            >
                              {c.label}
                              {active && <span className="ml-0.5">{sort.dir > 0 ? "▲" : "▼"}</span>}
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => {
                        const open = tab === "records" ? () => onOpenRecord(r.raw) : null;
                        return (
                          <tr
                            key={r.id || r.key}
                            tabIndex={open ? 0 : undefined}
                            onClick={open || undefined}
                            onKeyDown={open ? (e) => (e.key === "Enter" || e.key === " ") && open() : undefined}
                            className={open ? "cursor-pointer hover:bg-[var(--surface-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--freya-blue)]" : "hover:bg-[var(--surface-hover)]"}
                          >
                            {columns.map((c) => (
                              <td
                                key={c.key}
                                className={`px-2.5 py-2 border-b border-[var(--border)] whitespace-nowrap ${c.num ? "freya-tabular text-right" : ""} ${
                                  c.strong ? "font-bold text-error" : ""
                                } ${c.key === "loss" ? "font-semibold text-[var(--text-primary)]" : ""}`}
                              >
                                {c.render ? c.render(r) : r[c.key] || "—"}
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                    {tab !== "records" && (
                      <tfoot>
                        <tr className="font-bold text-[var(--text-primary)]">
                          {columns.map((c, i) => (
                            <td key={c.key} className={`px-2.5 py-2 ${c.num ? "freya-tabular text-right" : ""}`}>
                              {i === 0
                                ? L("Total", "合計")
                                : c.key === "records"
                                  ? num(data.records)
                                  : c.key === "production"
                                    ? num(data.production)
                                    : c.key === "pieces"
                                      ? num(data.pieces)
                                      : c.key === "rate"
                                        ? pct(rateInRecords)
                                        : c.key === "loss"
                                          ? yen(data.loss)
                                          : ""}
                            </td>
                          ))}
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              )}
            </section>
          </>
        ) : null}
      </div>
    </ModalShell>
  );
}

function ShareBar({ value, color }) {
  const w = Math.max(0, Math.min(1, value || 0)) * 100;
  return (
    <span className="inline-flex items-center justify-end gap-2">
      <span className="relative inline-block h-1.5 w-20 overflow-hidden rounded-full bg-[var(--surface-subtle)]">
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${w}%`, backgroundColor: color || "var(--freya-blue)" }} />
      </span>
      <span className="w-11 text-right">{w.toFixed(1)}%</span>
    </span>
  );
}
