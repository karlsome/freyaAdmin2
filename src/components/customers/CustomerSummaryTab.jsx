import { useState } from "react";
import ModalShell from "../ModalShell";
import DeviceIdEditor from "./DeviceIdEditor";
import { updateAccount, updateProfile, freyaAccessUrl } from "../../services/customerManagementApi";
import { Card, EmptyNote, ExpiryBadge, ExternalLink, Field, Icon, InfoRow } from "./customerUi";
import { HistoryEntrySummary } from "./CustomerHistoryTab";
import { cleanDevices, dateOnly, duplicateDeviceId, formatDateTime, inputClass, isOnline, linkButtonClass, primaryButtonClass, secondaryButtonClass } from "./customerHelpers";

const EMPTY_CONTACT = { name: "", role: "", phone: "", email: "", notes: "" };

function Stat({ label, value, tone = "default", onClick }) {
  const color = tone === "warn" ? "text-[var(--status-warning)]" : tone === "bad" ? "text-[var(--status-critical)]" : tone === "good" ? "text-[var(--status-complete)]" : "text-[var(--text-primary)]";
  const Tag = onClick ? "button" : "div";
  return (
    <Tag type={onClick ? "button" : undefined} onClick={onClick} className={`rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5 text-left ${onClick ? "transition hover:border-[var(--freya-blue)]" : ""}`}>
      <div className={`text-lg font-semibold leading-tight ${color}`}>{value}</div>
      <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">{label}</div>
    </Tag>
  );
}

export default function CustomerSummaryTab({ detail, versions, recentHistory, onSaved, onNotice, onOpenTab, tr }) {
  const { customer, profile, devices, software } = detail;
  const [profileForm, setProfileForm] = useState(null);
  const [accountForm, setAccountForm] = useState(null);
  const [saving, setSaving] = useState(false);

  const p = profile || {};
  const accessUrl = freyaAccessUrl(customer.company);

  // At a glance
  const reportingIds = new Set();
  let online = 0;
  for (const d of devices) {
    const last = (d.status || []).map((s) => s.lastSeen).sort().pop();
    if (last) reportingIds.add(d.uniqueId);
    if (isOnline(last)) online += 1;
  }
  let outdated = 0;
  let unknown = 0;
  for (const r of versions?.results || []) {
    for (const d of r.devices || []) {
      if (d.state === "behind") outdated += 1;
      if (d.state === "unknown-version") unknown += 1;
    }
    if (r.server?.state === "behind") outdated += 1;
    if (r.server?.state === "unknown-version") unknown += 1;
  }

  function openProfile() {
    setProfileForm({
      companyName: p.companyName || customer.company || "",
      address: p.address || "",
      phone: p.phone || "",
      website: p.website || "",
      contacts: (p.contacts || []).map((c) => ({ ...EMPTY_CONTACT, ...c })),
      adminLinks: (p.adminLinks || []).map((l) => ({ label: l.label || "", url: l.url || "" })),
      notes: p.notes || "",
    });
  }

  async function saveProfile(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const r = await updateProfile(customer._id, profileForm);
      onNotice({ tone: "success", message: r.changed ? tr("Profile saved", "プロフィールを保存しました") : tr("No changes", "変更なし") });
      setProfileForm(null);
      onSaved();
    } catch (err) {
      onNotice({ tone: "error", message: err.message });
    } finally {
      setSaving(false);
    }
  }

  function openAccount() {
    setAccountForm({
      company: customer.company || "",
      email: customer.email || "",
      validUntil: dateOnly(customer.validUntil),
      devices: (customer.devices || []).map((d) => ({ name: d.name || "", uniqueId: d.uniqueId, brand: d.brand || "" })),
    });
  }

  async function saveAccount(event) {
    event.preventDefault();
    const devicesClean = cleanDevices(accountForm.devices);
    const dup = duplicateDeviceId(devicesClean);
    if (dup) {
      onNotice({ tone: "error", message: tr(`Duplicate device ID: ${dup}`, `デバイスIDが重複しています: ${dup}`) });
      return;
    }
    setSaving(true);
    try {
      const r = await updateAccount(customer._id, { ...accountForm, devices: devicesClean });
      onNotice({ tone: "success", message: r.changed ? tr("Account saved", "アカウントを保存しました") : tr("No changes", "変更なし") });
      setAccountForm(null);
      onSaved();
    } catch (err) {
      onNotice({ tone: "error", message: err.message });
    } finally {
      setSaving(false);
    }
  }

  const setP = (field) => (e) => setProfileForm((f) => ({ ...f, [field]: e.target.value }));
  const setContact = (i, field, value) => setProfileForm((f) => ({ ...f, contacts: f.contacts.map((c, j) => (j === i ? { ...c, [field]: value } : c)) }));
  const setLink = (i, field, value) => setProfileForm((f) => ({ ...f, adminLinks: f.adminLinks.map((l, j) => (j === i ? { ...l, [field]: value } : l)) }));

  return (
    <div className="space-y-5">
      {/* At a glance */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label={tr("Devices", "デバイス")} value={devices.length} onClick={() => onOpenTab("devices")} />
        <Stat label={tr("Online now", "オンライン")} value={`${online} / ${devices.length}`} tone={devices.length && online === devices.length ? "good" : online ? "default" : devices.length ? "bad" : "default"} onClick={() => onOpenTab("devices")} />
        <Stat label={tr("Reporting a version", "バージョン報告あり")} value={`${reportingIds.size} / ${devices.length}`} onClick={() => onOpenTab("devices")} />
        <Stat label={tr("Software", "ソフトウェア")} value={software.length} onClick={() => onOpenTab("devices")} />
        <Stat label={tr("Out of date", "更新が必要")} value={versions ? outdated : "…"} tone={outdated ? "warn" : "good"} onClick={() => onOpenTab("devices")} />
        <Stat label={tr("Unknown version", "不明なバージョン")} value={versions ? unknown : "…"} tone={unknown ? "bad" : "default"} onClick={() => onOpenTab("devices")} />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {/* Company */}
        <Card
          title={tr("Company", "会社情報")}
          icon="apartment"
          actions={<button type="button" className={`${linkButtonClass} text-[var(--freya-blue)]`} onClick={openProfile}>{tr("Edit", "編集")}</button>}
        >
          <InfoRow label={tr("Name", "会社名")}>{p.companyName || customer.company}</InfoRow>
          <InfoRow label={tr("Address", "住所")}>
            {p.address ? (
              <span className="inline-flex items-start gap-1">
                <span className="whitespace-pre-line">{p.address}</span>
                <a className="text-[var(--freya-blue)]" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.address)}`} target="_blank" rel="noreferrer" title={tr("Open in Google Maps", "Googleマップで開く")}>
                  <Icon name="map" size={14} />
                </a>
              </span>
            ) : null}
          </InfoRow>
          <InfoRow label={tr("Phone", "電話")}>{p.phone ? <a className="text-[var(--freya-blue)] hover:underline" href={`tel:${p.phone}`}>{p.phone}</a> : null}</InfoRow>
          <InfoRow label={tr("Website", "Webサイト")}>{p.website ? <ExternalLink href={p.website} /> : null}</InfoRow>
          {p.notes ? (
            <div className="mt-2 whitespace-pre-line rounded-[6px] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]">{p.notes}</div>
          ) : null}
        </Card>

        {/* Contacts */}
        <Card
          title={tr("Who to call", "連絡先・担当者")}
          icon="contact_phone"
          actions={<button type="button" className={`${linkButtonClass} text-[var(--freya-blue)]`} onClick={openProfile}>{tr("Edit", "編集")}</button>}
        >
          {(p.contacts || []).length === 0 ? (
            <EmptyNote>{tr("No contacts yet", "担当者が未登録です")}</EmptyNote>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {p.contacts.map((c, i) => (
                <div key={i} className="flex flex-wrap items-start justify-between gap-2 py-2 text-xs">
                  <div>
                    <div className="font-semibold text-[var(--text-primary)]">{c.name}</div>
                    {c.role ? <div className="text-[var(--text-muted)]">{c.role}</div> : null}
                    {c.notes ? <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">{c.notes}</div> : null}
                  </div>
                  <div className="flex flex-col items-end gap-0.5">
                    {c.phone ? <a className="inline-flex items-center gap-1 text-[var(--freya-blue)] hover:underline" href={`tel:${c.phone}`}><Icon name="call" size={13} />{c.phone}</a> : null}
                    {c.email ? <a className="inline-flex items-center gap-1 text-[var(--freya-blue)] hover:underline" href={`mailto:${c.email}`}><Icon name="mail" size={13} />{c.email}</a> : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Account */}
        <Card
          title={tr("Account", "アカウント")}
          icon="badge"
          actions={<button type="button" className={`${linkButtonClass} text-[var(--freya-blue)]`} onClick={openAccount}>{tr("Edit", "編集")}</button>}
        >
          <InfoRow label={tr("Username", "ユーザー名")}><span className="font-mono">{customer.username}</span></InfoRow>
          <InfoRow label={tr("Email", "メール")}>{customer.email ? <a className="text-[var(--freya-blue)] hover:underline" href={`mailto:${customer.email}`}>{customer.email}</a> : null}</InfoRow>
          <InfoRow label={tr("Valid until", "有効期限")}>
            <span className="inline-flex items-center gap-1.5">{dateOnly(customer.validUntil) || "—"}<ExpiryBadge value={customer.validUntil} tr={tr} /></span>
          </InfoRow>
          <InfoRow label={tr("Database", "データベース")}><span className="font-mono">{customer.dbName}</span></InfoRow>
          <InfoRow label={tr("Created", "作成日")}>{customer.createdAt ? formatDateTime(customer.createdAt) : null}</InfoRow>
        </Card>

        {/* Links */}
        <Card
          title={tr("Admin pages & links", "管理画面・リンク")}
          icon="link"
          actions={<button type="button" className={`${linkButtonClass} text-[var(--freya-blue)]`} onClick={openProfile}>{tr("Edit", "編集")}</button>}
        >
          <InfoRow label="FreyaAccess"><ExternalLink href={accessUrl} /></InfoRow>
          {(p.adminLinks || []).map((l, i) => (
            <InfoRow key={i} label={l.label || tr("Link", "リンク")}><ExternalLink href={l.url} /></InfoRow>
          ))}
          {software.filter((s) => s.url).map((s) => (
            <InfoRow key={s._id} label={s.catalogKey}><ExternalLink href={s.url} /></InfoRow>
          ))}
        </Card>
      </div>

      {/* Recent changes */}
      <Card
        title={tr("Recent changes", "最近の変更")}
        icon="history"
        actions={<button type="button" className={`${linkButtonClass} text-[var(--freya-blue)]`} onClick={() => onOpenTab("history")}>{tr("Open history", "履歴を開く")}</button>}
        bodyClassName="px-4 py-2"
      >
        {recentHistory === null ? (
          <p className="py-2 text-xs text-[var(--text-muted)]">{tr("Loading...", "読み込み中...")}</p>
        ) : recentHistory.length === 0 ? (
          <p className="py-2 text-xs text-[var(--text-muted)]">{tr("No changes recorded yet", "変更履歴はまだありません")}</p>
        ) : (
          <div className="divide-y divide-[var(--border)]">
            {recentHistory.map((entry) => <HistoryEntrySummary key={entry._id} entry={entry} tr={tr} />)}
          </div>
        )}
      </Card>

      {/* Profile modal */}
      <ModalShell
        open={Boolean(profileForm)}
        onClose={() => setProfileForm(null)}
        title={tr("Edit Company & Contacts", "会社情報・担当者の編集")}
        maxWidth="max-w-3xl"
        footer={(
          <div className="flex justify-end gap-2">
            <button type="button" className={secondaryButtonClass} onClick={() => setProfileForm(null)}>{tr("Cancel", "キャンセル")}</button>
            <button type="submit" form="profileForm" disabled={saving} className={primaryButtonClass}>{tr("Save", "保存")}</button>
          </div>
        )}
      >
        {profileForm ? (
          <form id="profileForm" onSubmit={saveProfile} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <div className="grid grid-cols-1 gap-x-4 gap-y-4 md:grid-cols-2">
              <Field label={tr("Company name (full)", "会社名（正式）")}><input className={inputClass} value={profileForm.companyName} onChange={setP("companyName")} /></Field>
              <Field label={tr("Phone", "電話")}><input className={inputClass} value={profileForm.phone} onChange={setP("phone")} /></Field>
              <Field label={tr("Address", "住所")} className="md:col-span-2"><textarea rows={2} className={inputClass} value={profileForm.address} onChange={setP("address")} /></Field>
              <Field label={tr("Website", "Webサイト")} className="md:col-span-2"><input className={inputClass} value={profileForm.website} onChange={setP("website")} placeholder="https://" /></Field>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{tr("Contacts (who to call)", "担当者（連絡先）")}</span>
                <button type="button" className={`${linkButtonClass} text-[var(--freya-blue)]`} onClick={() => setProfileForm((f) => ({ ...f, contacts: [...f.contacts, { ...EMPTY_CONTACT }] }))}>{tr("+ Add Contact", "+ 担当者追加")}</button>
              </div>
              {profileForm.contacts.length === 0 ? <EmptyNote>{tr("No contacts", "担当者なし")}</EmptyNote> : null}
              {profileForm.contacts.map((c, i) => (
                <div key={i} className="grid grid-cols-2 gap-2 rounded-[6px] border border-[var(--border)] p-2 md:grid-cols-[1fr_1fr_1fr_1.3fr_28px]">
                  <input className={inputClass} placeholder={tr("Name", "氏名")} value={c.name} onChange={(e) => setContact(i, "name", e.target.value)} />
                  <input className={inputClass} placeholder={tr("Role", "役職・担当")} value={c.role} onChange={(e) => setContact(i, "role", e.target.value)} />
                  <input className={inputClass} placeholder={tr("Phone", "電話")} value={c.phone} onChange={(e) => setContact(i, "phone", e.target.value)} />
                  <input className={inputClass} placeholder={tr("Email", "メール")} value={c.email} onChange={(e) => setContact(i, "email", e.target.value)} />
                  <button type="button" aria-label={tr("Remove contact", "担当者を削除")} className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--status-critical)]/10 hover:text-[var(--status-critical)]" onClick={() => setProfileForm((f) => ({ ...f, contacts: f.contacts.filter((_, j) => j !== i) }))}>
                    <Icon name="close" />
                  </button>
                  <input className={`${inputClass} col-span-2 md:col-span-4`} placeholder={tr("Notes (hours, language, …)", "メモ（対応時間など）")} value={c.notes} onChange={(e) => setContact(i, "notes", e.target.value)} />
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{tr("Admin pages & links", "管理画面・リンク")}</span>
                <button type="button" className={`${linkButtonClass} text-[var(--freya-blue)]`} onClick={() => setProfileForm((f) => ({ ...f, adminLinks: [...f.adminLinks, { label: "", url: "" }] }))}>{tr("+ Add Link", "+ リンク追加")}</button>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">{tr(`FreyaAccess (${accessUrl || "—"}) is shown automatically.`, `FreyaAccess（${accessUrl || "—"}）は自動で表示されます。`)}</p>
              {profileForm.adminLinks.map((l, i) => (
                <div key={i} className="grid grid-cols-[1fr_2fr_28px] items-center gap-2">
                  <input className={inputClass} placeholder={tr("Label", "名前")} value={l.label} onChange={(e) => setLink(i, "label", e.target.value)} />
                  <input className={inputClass} placeholder="https://" value={l.url} onChange={(e) => setLink(i, "url", e.target.value)} />
                  <button type="button" aria-label={tr("Remove link", "リンクを削除")} className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--status-critical)]/10 hover:text-[var(--status-critical)]" onClick={() => setProfileForm((f) => ({ ...f, adminLinks: f.adminLinks.filter((_, j) => j !== i) }))}>
                    <Icon name="close" />
                  </button>
                </div>
              ))}
            </div>

            <Field label={tr("Notes", "メモ")}><textarea rows={4} className={inputClass} value={profileForm.notes} onChange={setP("notes")} /></Field>
          </form>
        ) : null}
      </ModalShell>

      {/* Account modal */}
      <ModalShell
        open={Boolean(accountForm)}
        onClose={() => setAccountForm(null)}
        title={tr("Edit Account", "アカウント編集")}
        subtitle={customer.username}
        maxWidth="max-w-2xl"
        footer={(
          <div className="flex justify-end gap-2">
            <button type="button" className={secondaryButtonClass} onClick={() => setAccountForm(null)}>{tr("Cancel", "キャンセル")}</button>
            <button type="submit" form="accountForm" disabled={saving} className={primaryButtonClass}>{tr("Save", "保存")}</button>
          </div>
        )}
      >
        {accountForm ? (
          <form id="accountForm" onSubmit={saveAccount} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <div className="grid grid-cols-1 gap-x-4 gap-y-4 md:grid-cols-2">
              <Field label={tr("Company Name", "会社名")}><input className={inputClass} value={accountForm.company} onChange={(e) => setAccountForm((f) => ({ ...f, company: e.target.value }))} /></Field>
              <Field label={tr("Email", "メール")}><input type="email" className={inputClass} value={accountForm.email} onChange={(e) => setAccountForm((f) => ({ ...f, email: e.target.value }))} /></Field>
              <Field label={tr("Valid Until", "有効期限")}><input type="date" className={inputClass} value={accountForm.validUntil} onChange={(e) => setAccountForm((f) => ({ ...f, validUntil: e.target.value }))} /></Field>
              <Field label={tr("Database Name", "データベース名")} hint={tr("Cannot be changed", "変更できません")}><input readOnly className={`${inputClass} font-mono`} value={customer.dbName} /></Field>
            </div>
            <p className="rounded-[6px] border border-[var(--status-warning)]/30 bg-[var(--status-warning)]/10 px-3 py-2 text-[11px] text-[var(--text-primary)]">
              {tr("Removing a device here stops that device from logging in (its ID is checked against this list).", "ここでデバイスを削除すると、そのデバイスはログインできなくなります（IDはこの一覧で確認されます）。")}
            </p>
            <DeviceIdEditor devices={accountForm.devices} onChange={(d) => setAccountForm((f) => ({ ...f, devices: d }))} tr={tr} />
          </form>
        ) : null}
      </ModalShell>
    </div>
  );
}
