import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../contexts/LanguageContext";
import DefectPicker from "./DefectPicker";
import { saveHinbanDefectOverrides, saveModelDefectOverride, saveProcessDefectDefinition } from "../services/api";
import { DEFECT_BASE_SOURCE, DEFECT_OTHER_ID, FURYO_SECTIONS, overrideSources, resolveDefectIds, sourceDefectIds, withOtherLast } from "../utils/furyoKanri";

const inputClass =
  "w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none transition focus:border-[var(--freya-blue)] placeholder:text-[var(--text-muted)]";
const buttonBase =
  "inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50";
const iconButton =
  "rounded-[6px] p-1 text-[var(--text-muted)] transition hover:bg-error/10 hover:text-error";

function sameList(a = [], b = []) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function formatUpdated(updatedAt, updatedBy, isJa) {
  if (!updatedAt && !updatedBy) return "";
  const date = updatedAt ? new Date(updatedAt) : null;
  const when = date && !Number.isNaN(date.getTime()) ? date.toLocaleString(isJa ? "ja-JP" : "en-US") : "";
  return `${isJa ? "最終更新:" : "Last updated"} ${when}${updatedBy ? ` (${updatedBy})` : ""}`;
}

function SectionHeader({ icon, title, subtitle, children }) {
  return (
    <div className="flex flex-col gap-3 border-b border-[var(--border)] bg-[var(--surface-subtle)] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-[6px] bg-primary/12 text-primary">
          <span className="material-symbols-outlined" style={{ fontSize: 18 }}>{icon}</span>
        </div>
        <div>
          <h3 className="text-sm font-bold text-[var(--text-primary)]">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{subtitle}</p>}
        </div>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

// ── Base list ────────────────────────────────────────────────────────────────
function BaseListCard({ processKey, catalogById, catalog, baseIds, baseMeta, canEdit, username, onSaved, onDirtyChange, onFlash }) {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const process = FURYO_SECTIONS[processKey];

  const [editMode, setEditMode] = useState(false);
  const [draft, setDraft] = useState(baseIds);
  const [saving, setSaving] = useState(false);
  const [dragIndex, setDragIndex] = useState(null);
  const [overIndex, setOverIndex] = useState(null);
  const rowRefs = useRef({});

  const visibleIds = (editMode ? draft : baseIds).filter((id) => id === DEFECT_OTHER_ID || (catalogById.get(id) && !catalogById.get(id).deleted));
  const rows = withOtherLast(visibleIds.filter((id) => id !== DEFECT_OTHER_ID));
  const dirty = editMode && !sameList(withOtherLast(draft), withOtherLast(baseIds));

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  function startEdit() {
    setDraft(withOtherLast(baseIds.filter((id) => id === DEFECT_OTHER_ID || (catalogById.get(id) && !catalogById.get(id).deleted))));
    setEditMode(true);
  }

  function move(from, to) {
    if (from === null || to === null || from === to) return;
    // その他 is pinned last: never move it or drop onto/after it
    const lastMovable = draft.filter((id) => id !== DEFECT_OTHER_ID).length - 1;
    if (draft[from] === DEFECT_OTHER_ID) return;
    const target = Math.min(to, lastMovable);
    setDraft((current) => {
      const next = current.filter((id) => id !== DEFECT_OTHER_ID);
      const [moved] = next.splice(from, 1);
      next.splice(target, 0, moved);
      return withOtherLast(next);
    });
  }

  async function save() {
    setSaving(true);
    try {
      const result = await saveProcessDefectDefinition({ process: processKey, items: withOtherLast(draft), username });
      onSaved(result?.items || withOtherLast(draft), { updatedAt: result?.updatedAt || new Date().toISOString(), updatedBy: result?.updatedBy || username });
      setEditMode(false);
      onFlash({ type: "success", message: isJa ? `${process.labelJa}の基本リストを保存しました。` : `${process.labelEn} base list saved.` });
    } catch (error) {
      onFlash({ type: "error", message: error.message || (isJa ? "保存に失敗しました。" : "Save failed.") });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="freya-card overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--surface)] shadow-sm">
      <SectionHeader
        icon={process.icon}
        title={`${isJa ? process.labelJa : process.labelEn} — ${isJa ? "基本リスト" : "Base list"}`}
        subtitle={(isJa ? "全モデル共通の不良項目。モデル別の違いは下で設定します。" : "Defects shown for every model. Per-model differences are set below.")
          + (formatUpdated(baseMeta?.updatedAt, baseMeta?.updatedBy, isJa) ? ` · ${formatUpdated(baseMeta?.updatedAt, baseMeta?.updatedBy, isJa)}` : "")}
      >
        <span className="rounded-[4px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-mono font-medium text-[var(--text-secondary)]">
          {rows.length} {isJa ? "項目" : "items"}
        </span>
      </SectionHeader>

      <table className="w-full text-left text-xs">
        <thead className="border-b border-[var(--border)] text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
          <tr>
            {editMode && <th className="w-10 py-2.5 pl-4 pr-0" />}
            <th className="w-16 px-5 py-2.5">#</th>
            <th className="px-5 py-2.5">{isJa ? "日本語" : "Japanese"}</th>
            <th className="px-5 py-2.5">{isJa ? "英語" : "English"}</th>
            <th className="px-5 py-2.5">{isJa ? "ポルトガル語" : "Portuguese"}</th>
            {editMode && <th className="w-14 px-3 py-2.5" />}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)]">
          {rows.map((id, index) => {
            const item = catalogById.get(id);
            const isOther = id === DEFECT_OTHER_ID;
            return (
              <tr
                key={id}
                ref={(el) => { rowRefs.current[id] = el; }}
                onDragOver={editMode ? (event) => { event.preventDefault(); if (overIndex !== index) setOverIndex(index); } : undefined}
                onDrop={editMode ? (event) => { event.preventDefault(); move(dragIndex, index); setDragIndex(null); setOverIndex(null); } : undefined}
                className={`hover:bg-[var(--surface-subtle)] ${dragIndex === index ? "opacity-40" : ""} ${
                  editMode && dragIndex !== null && overIndex === index && dragIndex !== index && !isOther
                    ? (dragIndex < index ? "shadow-[inset_0_-2px_0_var(--freya-blue)]" : "shadow-[inset_0_2px_0_var(--freya-blue)]")
                    : ""
                }`}
              >
                {editMode && (
                  <td className="w-10 py-2.5 pl-4 pr-0">
                    {isOther ? (
                      <span className="material-symbols-outlined text-[var(--text-muted)]" style={{ fontSize: 16 }} title={isJa ? "その他は常に最後" : "その他 is always last"}>lock</span>
                    ) : (
                      <span
                        draggable
                        onDragStart={(event) => {
                          setDragIndex(index);
                          event.dataTransfer.effectAllowed = "move";
                          event.dataTransfer.setData("text/plain", String(index));
                          const row = rowRefs.current[id];
                          if (row && event.dataTransfer.setDragImage) event.dataTransfer.setDragImage(row, 16, 16);
                        }}
                        onDragEnd={() => { setDragIndex(null); setOverIndex(null); }}
                        title={isJa ? "ドラッグして並べ替え" : "Drag to reorder"}
                        className="inline-flex cursor-grab items-center text-[var(--text-muted)] hover:text-[var(--text-primary)] active:cursor-grabbing"
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: 18 }}>menu</span>
                      </span>
                    )}
                  </td>
                )}
                <td className="px-5 py-2.5">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-primary/12 font-mono text-[11px] font-bold text-primary">{index + 1}</span>
                </td>
                <td className="px-5 py-2.5 font-medium text-[var(--text-primary)]">{item?.jp || id}</td>
                <td className="px-5 py-2.5 text-[var(--text-secondary)]">{item?.en || ""}</td>
                <td className="px-5 py-2.5 text-[var(--text-secondary)]">{item?.pt || ""}</td>
                {editMode && (
                  <td className="px-3 py-2.5 text-right">
                    {!isOther && (
                      <button type="button" onClick={() => setDraft((current) => current.filter((value) => value !== id))} className={iconButton} title={isJa ? "リストから外す" : "Remove from list"}>
                        <span className="material-symbols-outlined" style={{ fontSize: 18 }}>delete</span>
                      </button>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>

      {canEdit && (
        <div className="flex flex-col gap-2 border-t border-[var(--border)] px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex-1">
            {editMode && (
              <DefectPicker
                catalog={catalog}
                excludeIds={draft}
                isJa={isJa}
                onPick={(id) => setDraft((current) => withOtherLast([...current.filter((value) => value !== DEFECT_OTHER_ID), id]))}
              />
            )}
          </div>
          <div className="flex items-center justify-end gap-2">
            {editMode ? (
              <>
                <button type="button" onClick={() => setEditMode(false)} disabled={saving} className={`${buttonBase} border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]`}>
                  {isJa ? "キャンセル" : "Cancel"}
                </button>
                <button type="button" onClick={save} disabled={!dirty || saving} className={`${buttonBase} bg-[var(--freya-blue)] text-white hover:opacity-90`}>
                  <span className={`material-symbols-outlined ${saving ? "animate-spin" : ""}`} style={{ fontSize: 16 }}>{saving ? "progress_activity" : "save"}</span>
                  {saving ? (isJa ? "保存中..." : "Saving...") : (isJa ? "保存" : "Save")}
                </button>
              </>
            ) : (
              <button type="button" onClick={startEdit} className={`${buttonBase} border border-[var(--freya-blue)] text-[var(--freya-blue)] hover:bg-primary/10`}>
                <span className="material-symbols-outlined" style={{ fontSize: 16 }}>edit</span>
                {isJa ? "編集" : "Edit"}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Per-model differences ────────────────────────────────────────────────────
// Ordered source chips (基本リスト / sets): drag to reorder, × to remove, dropdown to add
function SourceEditor({ sources, setSources, sets, isJa }) {
  const [dragIndex, setDragIndex] = useState(null);
  const setsById = new Map(sets.map((set) => [set.id, set]));
  const nameOf = (source) => (source === DEFECT_BASE_SOURCE ? (isJa ? "基本リスト" : "Base list") : setsById.get(source)?.name || source);
  const available = [DEFECT_BASE_SOURCE, ...sets.map((set) => set.id)].filter((source) => !sources.includes(source));

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {sources.map((source, index) => (
        <span
          key={source}
          draggable
          onDragStart={(event) => { setDragIndex(index); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", String(index)); }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            if (dragIndex === null || dragIndex === index) return;
            const next = [...sources];
            const [moved] = next.splice(dragIndex, 1);
            next.splice(index, 0, moved);
            setSources(next);
            setDragIndex(null);
          }}
          onDragEnd={() => setDragIndex(null)}
          className={`inline-flex cursor-grab items-center gap-1 rounded-[6px] border border-[var(--freya-blue)]/40 bg-primary/10 py-1 pl-1.5 pr-1 text-xs font-semibold text-primary active:cursor-grabbing ${dragIndex === index ? "opacity-40" : ""}`}
          title={isJa ? "ドラッグして順番を変更" : "Drag to reorder"}
        >
          <span className="material-symbols-outlined" style={{ fontSize: 14 }}>drag_indicator</span>
          <span className="font-mono text-[10px] opacity-70">{index + 1}</span>
          {nameOf(source)}
          <button
            type="button"
            onClick={() => setSources(sources.filter((value) => value !== source))}
            disabled={sources.length === 1}
            className="rounded p-0.5 hover:bg-error/10 hover:text-error disabled:opacity-30"
            title={sources.length === 1 ? (isJa ? "ソースは最低1つ必要です" : "At least one source is required") : (isJa ? "外す" : "Remove")}
          >
            <span className="material-symbols-outlined" style={{ fontSize: 14 }}>close</span>
          </button>
        </span>
      ))}
      {available.length > 0 && (
        <select
          value=""
          onChange={(event) => { if (event.target.value) setSources([...sources, event.target.value]); }}
          className="cursor-pointer rounded-[6px] border border-dashed border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--text-secondary)] outline-none"
        >
          <option value="">{isJa ? "＋ ソースを追加..." : "+ Add source..."}</option>
          {available.map((source) => <option key={source} value={source}>{nameOf(source)}</option>)}
        </select>
      )}
    </div>
  );
}

function ModelOverridesCard({ processKey, catalogById, catalog, baseIds, overrides, sets, models, canEdit, username, onSaved, onDirtyChange, onFlash }) {
  const { language } = useLanguage();
  const isJa = language === "ja";

  const [search, setSearch] = useState("");
  const [onlyCustom, setOnlyCustom] = useState(false);
  const [selectedModel, setSelectedModel] = useState("");
  const [editMode, setEditMode] = useState(false);
  const [hidden, setHidden] = useState([]);
  const [extras, setExtras] = useState([]);
  const [sources, setSources] = useState([DEFECT_BASE_SOURCE]);
  const [saving, setSaving] = useState(false);
  const setsById = new Map(sets.map((set) => [set.id, set]));

  const overrideByModel = new Map(overrides.map((doc) => [doc.model, doc]));
  const current = overrideByModel.get(selectedModel) || null;
  const viewSources = editMode ? sources : overrideSources(current);
  // Items contributed by the sources (before hide/extras)
  const baseList = sourceDefectIds(viewSources, baseIds, setsById).filter((id) => catalogById.get(id) && !catalogById.get(id).deleted);
  const dirty = editMode && (
    !sameList([...hidden].sort(), [...(current?.hidden || [])].sort())
    || !sameList(extras, current?.extras || [])
    || !sameList(sources, overrideSources(current))
  );

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  const query = search.trim().toLowerCase();
  const modelRows = models
    .filter((model) => !query || model.toLowerCase().includes(query))
    .filter((model) => !onlyCustom || overrideByModel.has(model));

  function selectModel(model) {
    if (dirty && !window.confirm(isJa ? "保存されていない変更は破棄されます。続行しますか？" : "Unsaved changes will be lost. Continue?")) return;
    setSelectedModel(model);
    setEditMode(false);
  }

  function startEdit() {
    setHidden(current?.hidden || []);
    setExtras((current?.extras || []).filter((id) => catalogById.get(id) && !catalogById.get(id).deleted));
    setSources(overrideSources(current).filter((source) => source === DEFECT_BASE_SOURCE || setsById.has(source)));
    setEditMode(true);
  }

  async function persist(nextHidden, nextExtras, nextSources, successMessage) {
    setSaving(true);
    try {
      const result = await saveModelDefectOverride({ process: processKey, model: selectedModel, sources: nextSources, hidden: nextHidden, extras: nextExtras, username });
      onSaved(selectedModel, result?.removed ? null : {
        process: processKey,
        model: selectedModel,
        sources: result?.sources || nextSources,
        hidden: result?.hidden || nextHidden,
        extras: result?.extras || nextExtras,
        updatedAt: result?.updatedAt || new Date().toISOString(),
        updatedBy: result?.updatedBy || username,
      });
      setEditMode(false);
      onFlash({ type: "success", message: successMessage });
    } catch (error) {
      onFlash({ type: "error", message: error.message || (isJa ? "保存に失敗しました。" : "Save failed.") });
    } finally {
      setSaving(false);
    }
  }

  const viewOverride = editMode ? { sources, hidden, extras } : current;
  const resolved = resolveDefectIds(baseIds, viewOverride, catalogById, setsById);
  const hiddenSet = new Set(viewOverride?.hidden || []);
  const extraIds = (viewOverride?.extras || []).filter((id) => catalogById.get(id) && !catalogById.get(id).deleted && !baseList.includes(id));

  return (
    <div className="freya-card overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--surface)] shadow-sm">
      <SectionHeader
        icon="tune"
        title={isJa ? "モデル別設定" : "Per-model settings"}
        subtitle={isJa ? "モデルごとに基本リスト・不良セットを組み合わせ、項目の非表示や専用の不良を追加できます（差分のみ保存）。" : "Combine the base list and defect sets per model, hide items or add model-specific defects (only the differences are stored)."}
      >
        <span className="rounded-[4px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-mono font-medium text-[var(--text-secondary)]">
          {overrides.length} {isJa ? "モデル設定済" : "customized"}
        </span>
      </SectionHeader>

      <div className="grid grid-cols-1 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="flex max-h-[min(60vh,640px)] flex-col border-b border-[var(--border)] lg:border-b-0 lg:border-r">
          <div className="space-y-2 border-b border-[var(--border)] p-3">
            <input type="text" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={isJa ? "モデルを検索..." : "Search models..."} className={inputClass} />
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <input type="checkbox" checked={onlyCustom} onChange={(event) => setOnlyCustom(event.target.checked)} />
              {isJa ? "設定済みのみ" : "Customized only"}
            </label>
          </div>
          <ul className="flex-1 divide-y divide-[var(--border)] overflow-y-auto">
            {modelRows.length === 0 && <li className="px-4 py-6 text-center text-xs text-[var(--text-muted)]">{isJa ? "モデルが見つかりません" : "No models"}</li>}
            {modelRows.map((model) => {
              const doc = overrideByModel.get(model);
              const active = model === selectedModel;
              return (
                <li key={model}>
                  <button
                    type="button"
                    onClick={() => selectModel(model)}
                    className={`flex w-full items-center gap-2 border-l-4 px-3 py-2 text-left text-xs transition ${
                      active ? "border-[var(--freya-blue)] bg-primary/10" : "border-transparent hover:bg-[var(--surface-subtle)]"
                    }`}
                  >
                    <span className="flex-1 truncate font-mono font-medium text-[var(--text-primary)]">{model}</span>
                    {overrideSources(doc).some((source) => source !== DEFECT_BASE_SOURCE) && (
                      <span className="material-symbols-outlined text-[var(--freya-blue)]" style={{ fontSize: 14 }} title={isJa ? "セット使用" : "Uses sets"}>category</span>
                    )}
                    {doc?.hidden?.length > 0 && <span className="font-mono text-[11px] text-error">−{doc.hidden.length}</span>}
                    {doc?.extras?.length > 0 && <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400">+{doc.extras.length}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="min-h-[18rem]">
          {!selectedModel ? (
            <div className="flex h-full min-h-[18rem] items-center justify-center px-6 text-center text-xs text-[var(--text-muted)]">
              {isJa ? "左からモデルを選択してください" : "Select a model on the left"}
            </div>
          ) : (
            <div className="flex h-full flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-3">
                <div>
                  <div className="font-mono text-base font-bold text-[var(--text-primary)]">{selectedModel}</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {current ? formatUpdated(current.updatedAt, current.updatedBy, isJa) : (isJa ? "基本リストのまま" : "Uses the base list")}
                  </div>
                </div>
                {canEdit && (
                  <div className="flex items-center gap-2">
                    {editMode ? (
                      <>
                        <button type="button" onClick={() => setEditMode(false)} disabled={saving} className={`${buttonBase} border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]`}>
                          {isJa ? "キャンセル" : "Cancel"}
                        </button>
                        <button
                          type="button"
                          onClick={() => persist(hidden, extras, sources, isJa ? `${selectedModel} の設定を保存しました。` : `${selectedModel} saved.`)}
                          disabled={!dirty || saving}
                          className={`${buttonBase} bg-[var(--freya-blue)] text-white hover:opacity-90`}
                        >
                          <span className={`material-symbols-outlined ${saving ? "animate-spin" : ""}`} style={{ fontSize: 16 }}>{saving ? "progress_activity" : "save"}</span>
                          {isJa ? "保存" : "Save"}
                        </button>
                      </>
                    ) : (
                      <>
                        {current && (
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm(isJa ? `${selectedModel} を基本リストに戻しますか？` : `Reset ${selectedModel} to the base list?`)) {
                                persist([], [], [DEFECT_BASE_SOURCE], isJa ? `${selectedModel} を基本リストに戻しました。` : `${selectedModel} reset to base list.`);
                              }
                            }}
                            disabled={saving}
                            className={`${buttonBase} border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]`}
                          >
                            <span className="material-symbols-outlined" style={{ fontSize: 16 }}>restart_alt</span>
                            {isJa ? "基本に戻す" : "Reset"}
                          </button>
                        )}
                        <button type="button" onClick={startEdit} className={`${buttonBase} border border-[var(--freya-blue)] text-[var(--freya-blue)] hover:bg-primary/10`}>
                          <span className="material-symbols-outlined" style={{ fontSize: 16 }}>edit</span>
                          {isJa ? "編集" : "Edit"}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="grid flex-1 gap-5 p-5 xl:grid-cols-2">
                <div>
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
                    {isJa ? "ソース（上から順に表示）" : "Sources (shown in this order)"}
                  </div>
                  <div className="mb-5">
                    {editMode ? (
                      <SourceEditor sources={sources} setSources={setSources} sets={sets} isJa={isJa} />
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {viewSources.map((source, index) => (
                          <span key={source} className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1 text-xs font-semibold text-[var(--text-secondary)]">
                            <span className="font-mono text-[10px] opacity-70">{index + 1}</span>
                            {source === DEFECT_BASE_SOURCE ? (isJa ? "基本リスト" : "Base list") : setsById.get(source)?.name || (isJa ? "（削除済みセット）" : "(deleted set)")}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
                    {isJa ? "ソースの項目（チェックを外すと非表示）" : "Items from sources (uncheck to hide)"}
                  </div>
                  <ul className="space-y-1.5">
                    {baseList.map((id) => {
                      const item = catalogById.get(id);
                      const isHidden = hiddenSet.has(id);
                      return (
                        <li key={id} className="flex items-center gap-2 rounded-[6px] border border-[var(--border)] px-3 py-1.5 text-xs">
                          {editMode ? (
                            <input
                              type="checkbox"
                              checked={!isHidden}
                              onChange={(event) => setHidden((value) => (event.target.checked ? value.filter((x) => x !== id) : [...value, id]))}
                              title={isJa ? "このモデルで表示" : "Show for this model"}
                            />
                          ) : (
                            <span className={`material-symbols-outlined ${isHidden ? "text-[var(--text-muted)]" : "text-emerald-600 dark:text-emerald-400"}`} style={{ fontSize: 16 }}>
                              {isHidden ? "visibility_off" : "check"}
                            </span>
                          )}
                          <span className={`flex-1 ${isHidden ? "text-[var(--text-muted)] line-through" : "text-[var(--text-primary)]"}`}>{item?.jp}</span>
                          <span className="text-[var(--text-muted)]">{item?.en}</span>
                        </li>
                      );
                    })}
                    {baseList.length === 0 && <li className="text-xs text-[var(--text-muted)]">{isJa ? "ソースに項目がありません" : "Sources have no items"}</li>}
                  </ul>

                  <div className="mb-2 mt-5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
                    {isJa ? "このモデルの追加項目" : "Extra defects for this model"}
                  </div>
                  <ul className="space-y-1.5">
                    {extraIds.map((id) => {
                      const item = catalogById.get(id);
                      return (
                        <li key={id} className="flex items-center gap-2 rounded-[6px] border border-[var(--border)] px-3 py-1.5 text-xs">
                          <span className="material-symbols-outlined text-[var(--freya-blue)]" style={{ fontSize: 16 }}>add</span>
                          <span className="flex-1 text-[var(--text-primary)]">{item?.jp}</span>
                          <span className="text-[var(--text-muted)]">{item?.en}</span>
                          {editMode && (
                            <button type="button" onClick={() => setExtras((value) => value.filter((x) => x !== id))} className={iconButton} title={isJa ? "削除" : "Remove"}>
                              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>close</span>
                            </button>
                          )}
                        </li>
                      );
                    })}
                    {extraIds.length === 0 && !editMode && <li className="text-xs text-[var(--text-muted)]">{isJa ? "なし" : "None"}</li>}
                  </ul>
                  {editMode && (
                    <div className="mt-2">
                      <DefectPicker catalog={catalog} excludeIds={[...baseList, ...extras]} isJa={isJa} onPick={(id) => setExtras((value) => [...value, id])} />
                    </div>
                  )}
                </div>

                <div>
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
                    {isJa ? `タブレット表示（${resolved.length}項目）` : `Shown on tablet (${resolved.length})`}
                  </div>
                  <ol className="space-y-1.5">
                    {resolved.map((id, index) => (
                      <li key={id} className="flex items-center gap-2 rounded-[6px] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs">
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary/12 font-mono text-[10px] font-bold text-primary">{index + 1}</span>
                        <span className="flex-1 text-[var(--text-primary)]">{catalogById.get(id)?.jp}</span>
                        <span className="text-[var(--text-muted)]">{catalogById.get(id)?.en}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Per-factory settings (saved per 品番) ────────────────────────────────────
function settingSignature(doc) {
  if (!doc) return "base";
  return JSON.stringify({ sources: overrideSources(doc), hidden: [...(doc.hidden || [])].sort(), extras: doc.extras || [] });
}

// Pick a factory → all its 品番 are checked (uncheck to leave some out) → one defect setting is
// saved for every checked 品番. A 品番 setting replaces the model setting on the tablet.
function FactoryOverridesCard({ processKey, catalogById, catalog, baseIds, hinbanOverrides, sets, products, canEdit, username, onSaved, onDirtyChange, onFlash }) {
  const { language } = useLanguage();
  const isJa = language === "ja";

  const [factory, setFactory] = useState("");
  const [search, setSearch] = useState("");
  const [checked, setChecked] = useState(() => new Set());
  const [initial, setInitial] = useState({ sources: [DEFECT_BASE_SOURCE], hidden: [], extras: [] });
  const [sources, setSources] = useState([DEFECT_BASE_SOURCE]);
  const [hidden, setHidden] = useState([]);
  const [extras, setExtras] = useState([]);
  const [saving, setSaving] = useState(false);
  const setsById = new Map(sets.map((set) => [set.id, set]));
  const overrideByHinban = new Map(hinbanOverrides.map((doc) => [doc.品番, doc]));

  // One row per 品番 (masterDB can repeat a 品番)
  const factoryOptions = [...new Set(products.map((product) => String(product?.工場 || "").trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "ja"));
  const factoryRows = [];
  const seen = new Set();
  products.forEach((product) => {
    const hinban = String(product?.品番 || "").trim();
    if (!hinban || seen.has(hinban) || String(product?.工場 || "").trim() !== factory) return;
    seen.add(hinban);
    factoryRows.push({ hinban, serial: String(product?.背番号 || "").trim(), model: String(product?.モデル || "").trim() });
  });
  factoryRows.sort((a, b) => (a.model || "~").localeCompare(b.model || "~", "ja") || a.hinban.localeCompare(b.hinban, "ja"));

  const query = search.trim().toLowerCase();
  const visibleRows = factoryRows.filter((row) => !query || [row.hinban, row.serial, row.model].join(" ").toLowerCase().includes(query));
  const checkedHinbans = factoryRows.map((row) => row.hinban).filter((hinban) => checked.has(hinban));
  const checkedWithSetting = checkedHinbans.filter((hinban) => overrideByHinban.has(hinban));
  const mixed = new Set(checkedHinbans.map((hinban) => settingSignature(overrideByHinban.get(hinban)))).size > 1;

  const dirty = Boolean(factory) && (
    !sameList([...hidden].sort(), [...initial.hidden].sort())
    || !sameList(extras, initial.extras)
    || !sameList(sources, initial.sources)
  );

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  function loadEditor(doc) {
    const next = {
      sources: overrideSources(doc).filter((source) => source === DEFECT_BASE_SOURCE || setsById.has(source)),
      hidden: doc?.hidden || [],
      extras: (doc?.extras || []).filter((id) => catalogById.get(id) && !catalogById.get(id).deleted),
    };
    if (!next.sources.length) next.sources = [DEFECT_BASE_SOURCE];
    setInitial(next);
    setSources(next.sources);
    setHidden(next.hidden);
    setExtras(next.extras);
  }

  function selectFactory(nextFactory) {
    if (dirty && !window.confirm(isJa ? "保存されていない変更は破棄されます。続行しますか？" : "Unsaved changes will be lost. Continue?")) return;
    setFactory(nextFactory);
    setSearch("");
    const hinbans = [...new Set(products
      .filter((product) => String(product?.工場 || "").trim() === nextFactory)
      .map((product) => String(product?.品番 || "").trim())
      .filter(Boolean))];
    setChecked(new Set(hinbans)); // every 品番 checked by default
    // Start from the checked 品番's setting when they all share one, else from the base list
    const signatures = new Set(hinbans.map((hinban) => settingSignature(overrideByHinban.get(hinban))));
    loadEditor(signatures.size === 1 ? overrideByHinban.get(hinbans[0]) || null : null);
  }

  function toggle(hinban) {
    setChecked((current) => {
      const next = new Set(current);
      if (next.has(hinban)) next.delete(hinban);
      else next.add(hinban);
      return next;
    });
  }

  function setVisibleChecked(value) {
    setChecked((current) => {
      const next = new Set(current);
      visibleRows.forEach((row) => (value ? next.add(row.hinban) : next.delete(row.hinban)));
      return next;
    });
  }

  async function persist(remove) {
    const targets = remove ? checkedWithSetting : checkedHinbans;
    if (!targets.length) return;
    const question = remove
      ? (isJa ? `${targets.length}件の品番の設定を削除しますか？（モデル別設定・基本リストに戻ります）` : `Remove the setting of ${targets.length} 品番? They go back to the model setting / base list.`)
      : (isJa ? `${targets.length}件の品番にこの設定を保存しますか？（モデル別設定より優先されます）` : `Save this setting for ${targets.length} 品番? It replaces their model setting.`);
    if (!window.confirm(question)) return;
    setSaving(true);
    try {
      const result = await saveHinbanDefectOverrides({
        process: processKey, hinbans: targets, factory, sources, hidden, extras, remove, username,
      });
      onSaved(targets, result?.removed ? null : {
        process: processKey,
        工場: factory,
        sources: result?.sources || sources,
        hidden: result?.hidden || hidden,
        extras: result?.extras || extras,
        updatedAt: result?.updatedAt || new Date().toISOString(),
        updatedBy: result?.updatedBy || username,
      });
      if (result?.removed) loadEditor(null);
      else setInitial({ sources, hidden, extras });
      onFlash({
        type: "success",
        message: result?.removed
          ? (isJa ? `${targets.length}件の品番の設定を削除しました。` : `Removed the setting of ${targets.length} 品番.`)
          : (isJa ? `${targets.length}件の品番に保存しました。` : `Saved for ${targets.length} 品番.`),
      });
    } catch (error) {
      onFlash({ type: "error", message: error.message || (isJa ? "保存に失敗しました。" : "Save failed.") });
    } finally {
      setSaving(false);
    }
  }

  const baseList = sourceDefectIds(sources, baseIds, setsById).filter((id) => catalogById.get(id) && !catalogById.get(id).deleted);
  const hiddenSet = new Set(hidden);
  const extraIds = extras.filter((id) => catalogById.get(id) && !catalogById.get(id).deleted && !baseList.includes(id));
  const resolved = resolveDefectIds(baseIds, { sources, hidden, extras }, catalogById, setsById);
  const editable = canEdit && !saving;

  return (
    <div className="freya-card overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--surface)] shadow-sm">
      <SectionHeader
        icon="factory"
        title={isJa ? "工場別設定（品番ごと）" : "Per-factory settings (per 品番)"}
        subtitle={isJa
          ? "工場を選ぶとその工場の品番がすべてチェックされます。不要な品番のチェックを外し、不良を設定して保存します。品番の設定はモデル別設定より優先されます。"
          : "Pick a factory: all its 品番 are checked. Uncheck the ones you don't want, set the defects and save. A 品番 setting replaces its model setting."}
      >
        <span className="rounded-[4px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-mono font-medium text-[var(--text-secondary)]">
          {hinbanOverrides.length} {isJa ? "品番設定済" : "品番 customized"}
        </span>
      </SectionHeader>

      <div className="grid grid-cols-1 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <div className="flex max-h-[min(70vh,720px)] flex-col border-b border-[var(--border)] lg:border-b-0 lg:border-r">
          <div className="space-y-2 border-b border-[var(--border)] p-3">
            <select value={factory} onChange={(event) => selectFactory(event.target.value)} className={`${inputClass} cursor-pointer`}>
              <option value="">{isJa ? "工場を選択..." : "Select factory..."}</option>
              {factoryOptions.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
            {factory && (
              <>
                <input type="text" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={isJa ? "品番・背番号・モデルで検索..." : "Search 品番, 背番号, モデル..."} className={inputClass} />
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono text-[var(--text-secondary)]">{checkedHinbans.length} / {factoryRows.length} {isJa ? "選択" : "checked"}</span>
                  <div className="flex gap-1.5">
                    <button type="button" onClick={() => setVisibleChecked(true)} className={`${buttonBase} border border-[var(--border)] px-2 py-1 text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]`}>
                      {isJa ? (query ? "表示分を選択" : "すべて選択") : (query ? "Check visible" : "Check all")}
                    </button>
                    <button type="button" onClick={() => setVisibleChecked(false)} className={`${buttonBase} border border-[var(--border)] px-2 py-1 text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]`}>
                      {isJa ? (query ? "表示分を解除" : "すべて解除") : (query ? "Uncheck visible" : "Uncheck all")}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
          <ul className="flex-1 divide-y divide-[var(--border)] overflow-y-auto">
            {!factory && <li className="px-4 py-6 text-center text-xs text-[var(--text-muted)]">{isJa ? "工場を選択してください" : "Select a factory"}</li>}
            {factory && visibleRows.length === 0 && <li className="px-4 py-6 text-center text-xs text-[var(--text-muted)]">{isJa ? "品番が見つかりません" : "No 品番"}</li>}
            {visibleRows.map((row) => {
              const doc = overrideByHinban.get(row.hinban);
              const isChecked = checked.has(row.hinban);
              return (
                <li key={row.hinban}>
                  <label className={`flex cursor-pointer items-center gap-2 px-3 py-1.5 text-xs transition hover:bg-[var(--surface-subtle)] ${isChecked ? "" : "opacity-60"}`}>
                    <input type="checkbox" checked={isChecked} onChange={() => toggle(row.hinban)} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono font-medium text-[var(--text-primary)]">{row.hinban}</span>
                      <span className="block truncate text-[11px] text-[var(--text-muted)]">
                        {[row.serial || (isJa ? "背番号なし" : "no 背番号"), row.model || (isJa ? "モデル未設定" : "no model")].join(" · ")}
                      </span>
                    </span>
                    {doc && (
                      <span className="shrink-0 rounded-[4px] bg-primary/10 px-1.5 py-px text-[10px] font-semibold text-primary" title={formatUpdated(doc.updatedAt, doc.updatedBy, isJa)}>
                        {isJa ? "品番設定" : "own"}
                        {doc.hidden?.length > 0 && <span className="ml-1 font-mono text-error">−{doc.hidden.length}</span>}
                        {doc.extras?.length > 0 && <span className="ml-1 font-mono text-emerald-600 dark:text-emerald-400">+{doc.extras.length}</span>}
                      </span>
                    )}
                  </label>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="min-h-[18rem]">
          {!factory ? (
            <div className="flex h-full min-h-[18rem] items-center justify-center px-6 text-center text-xs text-[var(--text-muted)]">
              {isJa ? "左から工場を選択してください" : "Select a factory on the left"}
            </div>
          ) : (
            <div className="flex h-full flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-3">
                <div>
                  <div className="text-base font-bold text-[var(--text-primary)]">{factory}</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {isJa ? `${checkedHinbans.length}件の品番に適用` : `Applies to ${checkedHinbans.length} 品番`}
                    {checkedWithSetting.length > 0 && (isJa ? `（うち${checkedWithSetting.length}件は設定済み）` : ` (${checkedWithSetting.length} already have a setting)`)}
                  </div>
                </div>
                {canEdit && (
                  <div className="flex items-center gap-2">
                    {checkedWithSetting.length > 0 && (
                      <button type="button" onClick={() => persist(true)} disabled={!editable} className={`${buttonBase} border border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]`}>
                        <span className="material-symbols-outlined" style={{ fontSize: 16 }}>restart_alt</span>
                        {isJa ? `設定を削除 (${checkedWithSetting.length})` : `Remove setting (${checkedWithSetting.length})`}
                      </button>
                    )}
                    <button type="button" onClick={() => persist(false)} disabled={!editable || !checkedHinbans.length} className={`${buttonBase} bg-[var(--freya-blue)] text-white hover:opacity-90`}>
                      <span className={`material-symbols-outlined ${saving ? "animate-spin" : ""}`} style={{ fontSize: 16 }}>{saving ? "progress_activity" : "save"}</span>
                      {isJa ? `${checkedHinbans.length}件に保存` : `Save for ${checkedHinbans.length}`}
                    </button>
                  </div>
                )}
              </div>

              {mixed && (
                <div className="mx-5 mt-4 rounded-[6px] border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                  {isJa
                    ? "チェックした品番の設定がそれぞれ異なります。保存するとすべてこの設定になります。"
                    : "The checked 品番 have different settings. Saving gives them all this setting."}
                </div>
              )}

              <div className="grid flex-1 gap-5 p-5 xl:grid-cols-2">
                <div>
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
                    {isJa ? "ソース（上から順に表示）" : "Sources (shown in this order)"}
                  </div>
                  <div className="mb-5">
                    {canEdit ? (
                      <SourceEditor sources={sources} setSources={setSources} sets={sets} isJa={isJa} />
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {sources.map((source, index) => (
                          <span key={source} className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1 text-xs font-semibold text-[var(--text-secondary)]">
                            <span className="font-mono text-[10px] opacity-70">{index + 1}</span>
                            {source === DEFECT_BASE_SOURCE ? (isJa ? "基本リスト" : "Base list") : setsById.get(source)?.name || source}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
                    {isJa ? "ソースの項目（チェックを外すと非表示）" : "Items from sources (uncheck to hide)"}
                  </div>
                  <ul className="space-y-1.5">
                    {baseList.map((id) => {
                      const item = catalogById.get(id);
                      const isHidden = hiddenSet.has(id);
                      return (
                        <li key={id} className="flex items-center gap-2 rounded-[6px] border border-[var(--border)] px-3 py-1.5 text-xs">
                          <input
                            type="checkbox"
                            checked={!isHidden}
                            disabled={!canEdit}
                            onChange={(event) => setHidden((value) => (event.target.checked ? value.filter((x) => x !== id) : [...value, id]))}
                          />
                          <span className={`flex-1 ${isHidden ? "text-[var(--text-muted)] line-through" : "text-[var(--text-primary)]"}`}>{item?.jp}</span>
                          <span className="text-[var(--text-muted)]">{item?.en}</span>
                        </li>
                      );
                    })}
                    {baseList.length === 0 && <li className="text-xs text-[var(--text-muted)]">{isJa ? "ソースに項目がありません" : "Sources have no items"}</li>}
                  </ul>

                  <div className="mb-2 mt-5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
                    {isJa ? "追加項目" : "Extra defects"}
                  </div>
                  <ul className="space-y-1.5">
                    {extraIds.map((id) => {
                      const item = catalogById.get(id);
                      return (
                        <li key={id} className="flex items-center gap-2 rounded-[6px] border border-[var(--border)] px-3 py-1.5 text-xs">
                          <span className="material-symbols-outlined text-[var(--freya-blue)]" style={{ fontSize: 16 }}>add</span>
                          <span className="flex-1 text-[var(--text-primary)]">{item?.jp}</span>
                          <span className="text-[var(--text-muted)]">{item?.en}</span>
                          {canEdit && (
                            <button type="button" onClick={() => setExtras((value) => value.filter((x) => x !== id))} className={iconButton} title={isJa ? "削除" : "Remove"}>
                              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>close</span>
                            </button>
                          )}
                        </li>
                      );
                    })}
                    {extraIds.length === 0 && !canEdit && <li className="text-xs text-[var(--text-muted)]">{isJa ? "なし" : "None"}</li>}
                  </ul>
                  {canEdit && (
                    <div className="mt-2">
                      <DefectPicker catalog={catalog} excludeIds={[...baseList, ...extras]} isJa={isJa} onPick={(id) => setExtras((value) => [...value, id])} />
                    </div>
                  )}
                </div>

                <div>
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
                    {isJa ? `タブレット表示（${resolved.length}項目）` : `Shown on tablet (${resolved.length})`}
                  </div>
                  <ol className="space-y-1.5">
                    {resolved.map((id, index) => (
                      <li key={id} className="flex items-center gap-2 rounded-[6px] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs">
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary/12 font-mono text-[10px] font-bold text-primary">{index + 1}</span>
                        <span className="flex-1 text-[var(--text-primary)]">{catalogById.get(id)?.jp}</span>
                        <span className="text-[var(--text-muted)]">{catalogById.get(id)?.en}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Process view: base list + per-model differences, both picked from the defect master
export default function ProcessDefectPanel({
  processKey, catalog, catalogById, baseIds, baseMeta, overrides, hinbanOverrides = [], sets = [], models, products = [], canEdit, username,
  onBaseSaved, onOverrideSaved, onHinbanOverridesSaved, onDirtyChange, onFlash,
}) {
  const [baseDirty, setBaseDirty] = useState(false);
  const [modelDirty, setModelDirty] = useState(false);
  const [factoryDirty, setFactoryDirty] = useState(false);

  useEffect(() => {
    if (typeof onDirtyChange === "function") onDirtyChange(baseDirty || modelDirty || factoryDirty);
  }, [baseDirty, modelDirty, factoryDirty, onDirtyChange]);

  const flash = (payload) => { if (typeof onFlash === "function") onFlash(payload); };

  return (
    <div className="space-y-6">
      <BaseListCard
        processKey={processKey}
        catalog={catalog}
        catalogById={catalogById}
        baseIds={baseIds}
        baseMeta={baseMeta}
        canEdit={canEdit}
        username={username}
        onSaved={onBaseSaved}
        onDirtyChange={setBaseDirty}
        onFlash={flash}
      />
      <ModelOverridesCard
        processKey={processKey}
        catalog={catalog}
        catalogById={catalogById}
        baseIds={baseIds}
        overrides={overrides}
        sets={sets}
        models={models}
        canEdit={canEdit}
        username={username}
        onSaved={onOverrideSaved}
        onDirtyChange={setModelDirty}
        onFlash={flash}
      />
      <FactoryOverridesCard
        processKey={processKey}
        catalog={catalog}
        catalogById={catalogById}
        baseIds={baseIds}
        hinbanOverrides={hinbanOverrides}
        sets={sets}
        products={products}
        canEdit={canEdit}
        username={username}
        onSaved={onHinbanOverridesSaved}
        onDirtyChange={setFactoryDirty}
        onFlash={flash}
      />
    </div>
  );
}
