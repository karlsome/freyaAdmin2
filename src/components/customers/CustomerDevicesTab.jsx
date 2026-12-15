import { useMemo, useState } from "react";
import ModalShell from "../ModalShell";
import SoftwareCatalogModal from "./SoftwareCatalogModal";
import {
  addSoftware,
  githubFileUrl,
  removeSoftware,
  shortSha,
  updateDeviceDetails,
  updateSoftware,
} from "../../services/customerManagementApi";
import { Badge, Card, EmptyNote, ExternalLink, Field, Icon, VersionBadge } from "./customerUi";
import { dangerButtonClass, formatDateTime, inputClass, isOnline, kindLabel, linkButtonClass, primaryButtonClass, secondaryButtonClass, timeAgo } from "./customerHelpers";

const EMPTY_DEVICE = { type: "", serial: "", mac: "", hostname: "", ip: "", location: "", installedAt: "", notes: "" };

function CommitLine({ commit, tr }) {
  if (!commit) return <span className="text-[var(--text-muted)]">—</span>;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      {commit.url ? (
        <a href={commit.url} target="_blank" rel="noreferrer" className="font-mono text-[var(--freya-blue)] hover:underline">{shortSha(commit.sha)}</a>
      ) : <span className="font-mono">{shortSha(commit.sha)}</span>}
      {commit.message ? <span className="truncate text-[var(--text-primary)]" title={commit.message}>{commit.message}</span> : null}
      {commit.date ? <span className="whitespace-nowrap text-[var(--text-muted)]">· {formatDateTime(commit.date)}</span> : null}
      {!commit.message && !commit.date ? <span className="text-[var(--text-muted)]">{tr("(not in recent history)", "（最近の履歴にありません）")}</span> : null}
    </span>
  );
}

function OnlineDot({ lastSeen, tr }) {
  const online = isOnline(lastSeen);
  return (
    <span className="inline-flex items-center gap-1.5" title={lastSeen ? formatDateTime(lastSeen) : ""}>
      <span className={`h-2 w-2 rounded-full ${online ? "bg-[var(--status-complete)]" : lastSeen ? "bg-[var(--status-critical)]" : "bg-[var(--border)]"}`} />
      <span className="text-[11px] text-[var(--text-muted)]">{online ? tr("Online", "オンライン") : timeAgo(lastSeen, tr)}</span>
    </span>
  );
}

export default function CustomerDevicesTab({ detail, versions, versionsLoading, onRefreshVersions, onSaved, onNotice, tr }) {
  const { customer, devices, software, catalog } = detail;
  const [deviceForm, setDeviceForm] = useState(null); // { uniqueId, name, data }
  const [softwareForm, setSoftwareForm] = useState(null); // { mode, id?, item }
  const [removeTarget, setRemoveTarget] = useState(null);
  const [saving, setSaving] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);

  const catalogByKey = useMemo(() => new Map((catalog || []).map((c) => [c.key, c])), [catalog]);
  const versionBySoftware = useMemo(() => new Map((versions?.results || []).map((r) => [r.softwareId, r])), [versions]);
  const deviceName = useMemo(() => new Map(devices.map((d) => [d.uniqueId, d.name])), [devices]);

  // Per device: which software runs on it, and its state
  const softwareOnDevice = useMemo(() => {
    const map = new Map();
    for (const r of versions?.results || []) {
      for (const d of r.devices || []) {
        if (!map.has(d.uniqueId)) map.set(d.uniqueId, []);
        map.get(d.uniqueId).push({ catalogKey: r.catalogKey, ...d });
      }
    }
    return map;
  }, [versions]);

  async function saveDevice(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const r = await updateDeviceDetails(customer._id, deviceForm.uniqueId, deviceForm.data);
      onNotice({ tone: "success", message: r.changed ? tr("Device saved", "デバイスを保存しました") : tr("No changes", "変更なし") });
      setDeviceForm(null);
      onSaved();
    } catch (err) {
      onNotice({ tone: "error", message: err.message });
    } finally {
      setSaving(false);
    }
  }

  async function saveSoftware(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const item = { ...softwareForm.item, catalogKey: sfKey };
      if (softwareForm.mode === "create") await addSoftware(customer._id, item);
      else await updateSoftware(customer._id, softwareForm.id, item);
      onNotice({ tone: "success", message: tr("Software saved", "ソフトウェアを保存しました") });
      setSoftwareForm(null);
      onSaved({ versions: true });
    } catch (err) {
      onNotice({ tone: "error", message: err.message });
    } finally {
      setSaving(false);
    }
  }

  async function confirmRemove() {
    setSaving(true);
    try {
      await removeSoftware(customer._id, removeTarget._id);
      onNotice({ tone: "success", message: tr("Software removed", "ソフトウェアを削除しました") });
      setRemoveTarget(null);
      onSaved({ versions: true });
    } catch (err) {
      onNotice({ tone: "error", message: err.message });
    } finally {
      setSaving(false);
    }
  }

  // The form starts with the first catalog entry; if the catalog was empty when the form opened
  // and an entry is added from here, fall back to the first one so Save works without re-picking.
  const sfKey = softwareForm ? (softwareForm.item.catalogKey || catalog?.[0]?.key || "") : "";
  const sfEntry = softwareForm ? catalogByKey.get(sfKey) : null;
  const setSf = (field) => (e) => setSoftwareForm((f) => ({ ...f, item: { ...f.item, [field]: e.target.value } }));
  const toggleSfDevice = (uniqueId) => setSoftwareForm((f) => {
    const ids = new Set(f.item.deviceIds);
    if (ids.has(uniqueId)) ids.delete(uniqueId); else ids.add(uniqueId);
    return { ...f, item: { ...f.item, deviceIds: [...ids] } };
  });
  const setDf = (field) => (e) => setDeviceForm((f) => ({ ...f, data: { ...f.data, [field]: e.target.value } }));

  return (
    <div className="space-y-5">
      {/* Software */}
      <Card
        title={tr("Software", "ソフトウェア")}
        icon="terminal"
        bodyClassName="p-0"
        actions={(
          <>
            <button type="button" className={secondaryButtonClass} disabled={versionsLoading} onClick={onRefreshVersions}>
              <Icon name="refresh" size={14} />{versionsLoading ? tr("Checking GitHub...", "GitHub確認中...") : tr("Check versions", "バージョン確認")}
            </button>
            <button
              type="button"
              className={primaryButtonClass}
              onClick={() => setSoftwareForm({ mode: "create", item: { catalogKey: catalog?.[0]?.key || "", deviceIds: [], url: "", versionUrl: "", notes: "" } })}
            >
              <Icon name="add" size={14} />{tr("Add software", "ソフトウェア追加")}
            </button>
          </>
        )}
      >
        {software.length === 0 ? (
          <div className="p-4">
            <EmptyNote>
              {tr("No software recorded for this customer yet. Add it from the Software Catalog (e.g. Raspberry Pi script, server, tablet UI).", "この顧客のソフトウェアは未登録です。ソフトウェアカタログから追加してください（Raspberry Piスクリプト、サーバー、タブレットUIなど）。")}
            </EmptyNote>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border)]">
            {software.map((item) => {
              const entry = catalogByKey.get(item.catalogKey);
              const v = versionBySoftware.get(String(item._id));
              return (
                <div key={item._id} className="space-y-3 px-4 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[var(--text-primary)]">{entry?.name || item.catalogKey}</span>
                        <Badge tone="blue">{kindLabel(entry?.kind, tr)}</Badge>
                        {entry?.runsOn ? <Badge>{entry.runsOn}</Badge> : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
                        {entry ? <ExternalLink href={githubFileUrl(entry)} mono>{entry.repo}{entry.path ? ` / ${entry.path}` : ""} ({entry.branch || "main"})</ExternalLink> : <span className="text-[var(--status-critical)]">{tr("Not in catalog", "カタログにありません")}</span>}
                        {item.url ? <ExternalLink href={item.url} /> : null}
                      </div>
                      {item.notes ? <p className="whitespace-pre-line text-[11px] text-[var(--text-muted)]">{item.notes}</p> : null}
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        className={`${linkButtonClass} text-[var(--freya-blue)]`}
                        onClick={() => setSoftwareForm({ mode: "edit", id: item._id, item: { catalogKey: item.catalogKey, deviceIds: item.deviceIds || [], url: item.url || "", versionUrl: item.versionUrl || "", notes: item.notes || "" } })}
                      >{tr("Edit", "編集")}</button>
                      <button type="button" className={`${linkButtonClass} text-[var(--status-critical)]`} onClick={() => setRemoveTarget(item)}>{tr("Remove", "削除")}</button>
                    </div>
                  </div>

                  <div className="rounded-[6px] bg-[var(--surface-subtle)] px-3 py-2 text-[11px]">
                    <span className="mr-2 font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{tr("Latest on GitHub", "GitHub最新")}</span>
                    {versionsLoading && !v ? <span className="text-[var(--text-muted)]">{tr("Checking...", "確認中...")}</span>
                      : v?.error ? <span className="text-[var(--status-critical)]">{v.error}</span>
                        : <CommitLine commit={v?.latest?.head} tr={tr} />}
                  </div>

                  {entry?.kind === "device-script" && v?.devices?.length ? (
                    <div className="overflow-x-auto rounded-[6px] border border-[var(--border)]">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-[var(--surface-subtle)] text-[10px] uppercase tracking-[0.04em] text-[var(--text-muted)]">
                          <tr>
                            <th className="px-3 py-1.5 font-semibold">{tr("Device", "デバイス")}</th>
                            <th className="px-3 py-1.5 font-semibold">{tr("Status", "状態")}</th>
                            <th className="px-3 py-1.5 font-semibold">{tr("Running", "実行中")}</th>
                            <th className="px-3 py-1.5 font-semibold">{tr("Host / IP", "ホスト / IP")}</th>
                            <th className="px-3 py-1.5 font-semibold">{tr("Last report", "最終報告")}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border)]">
                          {v.devices.map((d) => (
                            <tr key={d.uniqueId}>
                              <td className="px-3 py-1.5"><span className="font-mono">{d.uniqueId}</span> <span className="text-[var(--text-muted)]">{deviceName.get(d.uniqueId) || ""}</span></td>
                              <td className="px-3 py-1.5"><VersionBadge state={d.state} behindBy={d.behindBy} tr={tr} /></td>
                              <td className="max-w-[340px] px-3 py-1.5">{d.running ? <CommitLine commit={d.running} tr={tr} /> : d.blobSha ? <span className="font-mono text-[var(--text-muted)]" title={tr("File fingerprint reported by the device", "デバイスが報告したファイルの指紋")}>{shortSha(d.blobSha)}</span> : "—"}</td>
                              <td className="px-3 py-1.5 font-mono">{[d.hostname, d.ip].filter(Boolean).join(" / ") || "—"}</td>
                              <td className="px-3 py-1.5"><OnlineDot lastSeen={d.lastSeen} tr={tr} /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}

                  {entry?.kind === "web-app" ? (
                    v?.server ? (
                      <div className="flex flex-wrap items-center gap-3 text-[11px]">
                        <VersionBadge state={v.server.state} behindBy={v.server.behindBy} tr={tr} />
                        <span className="text-[var(--text-muted)]">{tr("Running", "実行中")}:</span>
                        <CommitLine commit={v.server.running} tr={tr} />
                        {v.server.error ? <span className="text-[var(--status-critical)]">{v.server.error}</span> : null}
                      </div>
                    ) : !item.versionUrl ? (
                      <p className="text-[11px] text-[var(--text-muted)]">{tr("Add a version URL (e.g. https://ksg.freyaaccess.com/api/version) to see which commit is deployed.", "バージョンURL（例: https://ksg.freyaaccess.com/api/version）を設定すると、デプロイ中のコミットを確認できます。")}</p>
                    ) : null
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Devices */}
      <Card title={tr("Devices", "デバイス")} icon="memory" bodyClassName="p-0">
        {devices.length === 0 ? (
          <div className="p-4"><EmptyNote>{tr("No devices. Add device IDs in Summary › Account.", "デバイスがありません。概要 › アカウントでデバイスIDを追加してください。")}</EmptyNote></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--surface-subtle)] text-[10px] uppercase tracking-[0.04em] text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-2 font-semibold">{tr("Device", "デバイス")}</th>
                  <th className="px-4 py-2 font-semibold">{tr("Unique ID", "固有ID")}</th>
                  <th className="px-4 py-2 font-semibold">{tr("Type / Brand", "種類 / ブランド")}</th>
                  <th className="px-4 py-2 font-semibold">{tr("Serial", "シリアル")}</th>
                  <th className="px-4 py-2 font-semibold">{tr("Location", "設置場所")}</th>
                  <th className="px-4 py-2 font-semibold">{tr("Host / IP", "ホスト / IP")}</th>
                  <th className="px-4 py-2 font-semibold">{tr("Software", "ソフトウェア")}</th>
                  <th className="px-4 py-2 font-semibold">{tr("Last report", "最終報告")}</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {devices.map((d) => {
                  const det = d.details || {};
                  const lastStatus = (d.status || []).slice().sort((a, b) => String(b.lastSeen).localeCompare(String(a.lastSeen)))[0];
                  const host = lastStatus?.hostname || det.hostname;
                  const ip = lastStatus?.ip || det.ip;
                  const sw = softwareOnDevice.get(d.uniqueId) || [];
                  return (
                    <tr key={d.uniqueId} className="align-top hover:bg-[var(--surface-hover)]">
                      <td className="px-4 py-2 font-semibold text-[var(--text-primary)]">{d.name || "—"}</td>
                      <td className="px-4 py-2 font-mono">{d.uniqueId}</td>
                      <td className="px-4 py-2">{[det.type, d.brand].filter(Boolean).join(" / ") || "—"}</td>
                      <td className="px-4 py-2 font-mono">{det.serial || "—"}</td>
                      <td className="px-4 py-2">{det.location || "—"}</td>
                      <td className="px-4 py-2 font-mono text-[11px]">{[host, ip].filter(Boolean).join(" / ") || "—"}</td>
                      <td className="px-4 py-2">
                        <div className="flex flex-col gap-1">
                          {sw.length ? sw.map((s) => (
                            <span key={s.catalogKey} className="inline-flex items-center gap-1.5 text-[11px]">
                              <span className="text-[var(--text-muted)]">{catalogByKey.get(s.catalogKey)?.name || s.catalogKey}</span>
                              <VersionBadge state={s.state} behindBy={s.behindBy} tr={tr} />
                            </span>
                          )) : <span className="text-[var(--text-muted)]">—</span>}
                        </div>
                      </td>
                      <td className="px-4 py-2"><OnlineDot lastSeen={lastStatus?.lastSeen} tr={tr} /></td>
                      <td className="px-4 py-2 text-right">
                        <button
                          type="button"
                          className={`${linkButtonClass} text-[var(--freya-blue)]`}
                          onClick={() => setDeviceForm({ uniqueId: d.uniqueId, name: d.name, data: { ...EMPTY_DEVICE, ...Object.fromEntries(Object.keys(EMPTY_DEVICE).map((k) => [k, det[k] || ""])) } })}
                        >{tr("Details", "詳細")}</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Device details modal */}
      <ModalShell
        open={Boolean(deviceForm)}
        onClose={() => setDeviceForm(null)}
        title={tr("Device Details", "デバイス詳細")}
        subtitle={deviceForm ? `${deviceForm.name || ""} · ${deviceForm.uniqueId}` : ""}
        maxWidth="max-w-2xl"
        footer={(
          <div className="flex justify-end gap-2">
            <button type="button" className={secondaryButtonClass} onClick={() => setDeviceForm(null)}>{tr("Cancel", "キャンセル")}</button>
            <button type="submit" form="deviceForm" disabled={saving} className={primaryButtonClass}>{tr("Save", "保存")}</button>
          </div>
        )}
      >
        {deviceForm ? (
          <form id="deviceForm" onSubmit={saveDevice} className="grid min-h-0 flex-1 grid-cols-1 gap-x-4 gap-y-4 overflow-y-auto px-6 py-5 md:grid-cols-2">
            <Field label={tr("Type", "種類")}>
              <select className={inputClass} value={deviceForm.data.type} onChange={setDf("type")}>
                <option value="">—</option>
                {(detail.deviceTypes || []).map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </Field>
            <Field label={tr("Serial number", "シリアル番号")} hint={tr("Raspberry Pi: cat /proc/cpuinfo | grep Serial", "Raspberry Pi: cat /proc/cpuinfo | grep Serial")}>
              <input className={`${inputClass} font-mono`} value={deviceForm.data.serial} onChange={setDf("serial")} />
            </Field>
            <Field label={tr("MAC address", "MACアドレス")}><input className={`${inputClass} font-mono`} value={deviceForm.data.mac} onChange={setDf("mac")} /></Field>
            <Field label={tr("Installed on", "設置日")}><input type="date" className={inputClass} value={deviceForm.data.installedAt} onChange={setDf("installedAt")} /></Field>
            <Field label={tr("Hostname", "ホスト名")} hint={tr("Reported automatically when the device sends it", "デバイスから自動報告されます")}><input className={`${inputClass} font-mono`} value={deviceForm.data.hostname} onChange={setDf("hostname")} /></Field>
            <Field label={tr("IP address", "IPアドレス")}><input className={`${inputClass} font-mono`} value={deviceForm.data.ip} onChange={setDf("ip")} /></Field>
            <Field label={tr("Location", "設置場所")} className="md:col-span-2"><input className={inputClass} value={deviceForm.data.location} onChange={setDf("location")} placeholder={tr("Factory / line / machine", "工場 / ライン / 設備")} /></Field>
            <Field label={tr("Notes", "メモ")} className="md:col-span-2"><textarea rows={3} className={inputClass} value={deviceForm.data.notes} onChange={setDf("notes")} /></Field>
          </form>
        ) : null}
      </ModalShell>

      {/* Software modal */}
      <ModalShell
        open={Boolean(softwareForm)}
        onClose={() => setSoftwareForm(null)}
        title={softwareForm?.mode === "edit" ? tr("Edit Software", "ソフトウェア編集") : tr("Add Software", "ソフトウェア追加")}
        maxWidth="max-w-2xl"
        footer={(
          <div className="flex justify-end gap-2">
            <button type="button" className={secondaryButtonClass} onClick={() => setSoftwareForm(null)}>{tr("Cancel", "キャンセル")}</button>
            <button type="submit" form="softwareForm" disabled={saving || !sfKey} className={primaryButtonClass}>{tr("Save", "保存")}</button>
          </div>
        )}
      >
        {softwareForm ? (
          <form id="softwareForm" onSubmit={saveSoftware} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
            {(catalog || []).length === 0 ? (
              <EmptyNote>
                <span className="block">{tr("The Software Catalog is empty. Register the software once in the catalog (repo, branch, file), then pick it here.", "ソフトウェアカタログが空です。カタログに一度登録（リポジトリ、ブランチ、ファイル）してから、ここで選択してください。")}</span>
                <button type="button" className={`${primaryButtonClass} mt-3`} onClick={() => setCatalogOpen(true)}>
                  <Icon name="add" size={14} />{tr("Open Software Catalog", "ソフトウェアカタログを開く")}
                </button>
              </EmptyNote>
            ) : (
              <Field label={tr("Software", "ソフトウェア")}>
                <select disabled={softwareForm.mode === "edit"} className={inputClass} value={sfKey} onChange={setSf("catalogKey")}>
                  {catalog.map((c) => <option key={c.key} value={c.key}>{c.name} ({kindLabel(c.kind, tr)})</option>)}
                </select>
                {softwareForm.mode === "create" ? (
                  <button type="button" className={`${linkButtonClass} mt-1.5 text-[var(--freya-blue)]`} onClick={() => setCatalogOpen(true)}>
                    {tr("Not in the list? Open Software Catalog", "一覧にない場合：ソフトウェアカタログを開く")}
                  </button>
                ) : null}
              </Field>
            )}
            {sfEntry?.kind === "device-script" ? (
              <div className="space-y-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{tr("Runs on devices", "動作デバイス")}</span>
                <p className="text-[11px] text-[var(--text-muted)]">{tr("None selected = all of this customer's devices.", "未選択 = この顧客のすべてのデバイス")}</p>
                <div className="grid grid-cols-1 gap-1.5 md:grid-cols-2">
                  {devices.map((d) => (
                    <label key={d.uniqueId} className="flex items-center gap-2 rounded-[6px] border border-[var(--border)] px-3 py-1.5 text-xs">
                      <input type="checkbox" checked={softwareForm.item.deviceIds.includes(d.uniqueId)} onChange={() => toggleSfDevice(d.uniqueId)} />
                      <span className="font-mono">{d.uniqueId}</span>
                      <span className="text-[var(--text-muted)]">{d.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            ) : null}
            <Field label={tr("Link (admin page / app)", "リンク（管理画面・アプリ）")}>
              <input className={inputClass} value={softwareForm.item.url} onChange={setSf("url")} placeholder="https://ksg.freyaaccess.com" />
            </Field>
            {sfEntry?.kind === "web-app" ? (
              <Field label={tr("Version URL", "バージョンURL")} hint={tr("Returns {\"commit\": \"…\"} — e.g. https://ksg.freyaaccess.com/api/version", "{\"commit\": \"…\"} を返すURL（例: https://ksg.freyaaccess.com/api/version）")}>
                <input className={inputClass} value={softwareForm.item.versionUrl} onChange={setSf("versionUrl")} />
              </Field>
            ) : null}
            <Field label={tr("Notes", "メモ")}><textarea rows={3} className={inputClass} value={softwareForm.item.notes} onChange={setSf("notes")} /></Field>
          </form>
        ) : null}
      </ModalShell>

      {/* Remove software confirm */}
      <ModalShell
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        title={tr("Remove Software", "ソフトウェア削除")}
        maxWidth="max-w-md"
        footer={(
          <div className="flex justify-end gap-2">
            <button type="button" className={secondaryButtonClass} onClick={() => setRemoveTarget(null)}>{tr("Cancel", "キャンセル")}</button>
            <button type="button" disabled={saving} className={dangerButtonClass} onClick={confirmRemove}>{tr("Remove", "削除")}</button>
          </div>
        )}
      >
        {removeTarget ? (
          <p className="px-6 py-5 text-xs text-[var(--text-primary)]">
            {tr(
              `Remove "${catalogByKey.get(removeTarget.catalogKey)?.name || removeTarget.catalogKey}" from this customer? Nothing changes on the devices; the removal is recorded in History.`,
              `「${catalogByKey.get(removeTarget.catalogKey)?.name || removeTarget.catalogKey}」をこの顧客から削除しますか？デバイス上は何も変わりません。削除は履歴に記録されます。`,
            )}
          </p>
        ) : null}
      </ModalShell>
      <SoftwareCatalogModal open={catalogOpen} onClose={() => setCatalogOpen(false)} onChanged={() => onSaved()} tr={tr} />
    </div>
  );
}
