import { useCallback, useEffect, useMemo, useState } from "react";
import PageHeader from "../components/PageHeader";
import DataTable from "../components/DataTable";
import ModalShell from "../components/ModalShell";
import { useLanguage } from "../contexts/LanguageContext";
import { readStoredAuthUser } from "../utils/auth";
import {
  createMasterUser,
  deleteMasterUser,
  fetchMasterUsers,
  generateDeviceId,
  updateMasterUser,
} from "../services/customerManagementApi";

// Same rule as legacy FreyaAdmin: only admin may open this page.
const PAGE_ACCESS_ROLES = ["admin"];
const PAGE_SIZE_OPTIONS = [25, 50, 100];

const inputClass =
  "w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-all duration-150 focus:border-[var(--freya-blue)] focus:ring-1 focus:ring-[var(--freya-blue)] read-only:opacity-70";
const primaryButtonClass =
  "inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--freya-blue)] px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:opacity-90 disabled:opacity-50";
const secondaryButtonClass =
  "inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] shadow-2xs transition hover:bg-[var(--surface-hover)] disabled:opacity-50";
const dangerButtonClass =
  "inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--status-critical)] px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:opacity-90 disabled:opacity-50";
const linkButtonClass = "text-xs font-semibold hover:underline disabled:opacity-50";

const EMPTY_CREATE_FORM = { username: "", password: "", company: "", email: "", validUntil: "", dbName: "", devices: [] };

function dateOnly(value) {
  if (!value) return "";
  return String(value).split("T")[0];
}

/** Valid-until falls in the current month (legacy highlighted these rows). */
function isExpiringThisMonth(value) {
  if (!value) return false;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
}

function isExpired(value) {
  if (!value) return false;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return d < today;
}

function cleanDevices(devices) {
  return devices.map((d) => ({
    name: String(d.name || "").trim(),
    uniqueId: String(d.uniqueId || "").trim(),
    brand: String(d.brand || "").trim(),
  }));
}

function duplicateDeviceId(devices) {
  const seen = new Set();
  for (const d of devices) {
    if (seen.has(d.uniqueId)) return d.uniqueId;
    seen.add(d.uniqueId);
  }
  return null;
}

function Field({ label, children, className = "" }) {
  return (
    <label className={`flex flex-col gap-1 ${className}`}>
      <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{label}</span>
      {children}
    </label>
  );
}

function SearchBox({ value, onChange, placeholder }) {
  return (
    <div className="flex flex-1 items-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5 transition-colors focus-within:border-[var(--freya-blue)] focus-within:ring-1 focus-within:ring-[var(--freya-blue)]">
      <span className="material-symbols-outlined text-[var(--text-muted)]" style={{ fontSize: 16 }}>search</span>
      <input
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="flex-1 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
      />
      {value ? (
        <button type="button" onClick={() => onChange("")} className="text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]">
          <span className="material-symbols-outlined" style={{ fontSize: 15 }}>close</span>
        </button>
      ) : null}
    </div>
  );
}

/** Device rows: name, unique ID (generated, read-only), brand. */
function DeviceEditor({ devices, onChange, tr }) {
  const update = (index, field, value) => onChange(devices.map((d, i) => (i === index ? { ...d, [field]: value } : d)));
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
          {tr("Devices (optional)", "デバイス（任意）")}
        </span>
        <button
          type="button"
          className={`${linkButtonClass} text-[var(--freya-blue)]`}
          onClick={() => onChange([...devices, { name: "", uniqueId: generateDeviceId(), brand: "" }])}
        >
          {tr("+ Add Device", "+ デバイス追加")}
        </button>
      </div>
      {devices.length === 0 ? (
        <p className="rounded-[6px] border border-dashed border-[var(--border)] px-3 py-3 text-center text-xs text-[var(--text-muted)]">
          {tr("No devices", "デバイスなし")}
        </p>
      ) : (
        <div className="space-y-2">
          <div className="grid grid-cols-[1fr_110px_1fr_28px] gap-2 px-0.5 text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
            <span>{tr("Device Name", "デバイス名")}</span>
            <span>{tr("Unique ID", "固有ID")}</span>
            <span>{tr("Brand", "ブランド")}</span>
            <span />
          </div>
          {devices.map((device, index) => (
            <div key={`${device.uniqueId}-${index}`} className="grid grid-cols-[1fr_110px_1fr_28px] items-center gap-2">
              <input className={inputClass} value={device.name} placeholder={tr("Device Name", "デバイス名")} onChange={(e) => update(index, "name", e.target.value)} />
              <input className={`${inputClass} font-mono`} value={device.uniqueId} readOnly title={tr("Generated automatically", "自動生成")} />
              <input className={inputClass} value={device.brand} placeholder={tr("Brand", "ブランド")} onChange={(e) => update(index, "brand", e.target.value)} />
              <button
                type="button"
                aria-label={tr("Remove device", "デバイスを削除")}
                className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] transition hover:bg-[var(--status-critical)]/10 hover:text-[var(--status-critical)]"
                onClick={() => onChange(devices.filter((_, i) => i !== index))}
              >
                <span className="material-symbols-outlined" style={{ fontSize: 16 }}>close</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function CustomerManagementPage() {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const tr = useCallback((en, ja) => (isJa ? ja : en), [isJa]);

  const authUser = useMemo(() => readStoredAuthUser(), []);
  const canAccess = PAGE_ACCESS_ROLES.includes(authUser?.role || "");

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(null); // { tone: "success" | "error", message }
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState({ column: null, direction: 1 });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE_OPTIONS[0]);

  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_CREATE_FORM);
  const [editForm, setEditForm] = useState(null); // { id, username, company, email, validUntil, dbName, devices }
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRows(await fetchMasterUsers());
    } catch (err) {
      setError(err.message || "Failed to load customers");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (canAccess) load(); }, [canAccess, load]);

  const sortedRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    const filtered = term
      ? rows.filter((u) => [u.username, u.company, u.email, u.dbName].some((v) => String(v || "").toLowerCase().includes(term)))
      : rows;
    if (!sort.column) return filtered;
    const accessor = (u) => (sort.column === "devices"
      ? (u.devices || []).length
      : String(u[sort.column] || "").toLowerCase());
    return [...filtered].sort((a, b) => {
      const l = accessor(a);
      const r = accessor(b);
      if (l < r) return -1 * sort.direction;
      if (l > r) return 1 * sort.direction;
      return 0;
    });
  }, [rows, search, sort]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const pagedRows = useMemo(
    () => sortedRows.slice((page - 1) * pageSize, page * pageSize),
    [sortedRows, page, pageSize],
  );
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [page, totalPages]);

  const toggleSort = (columnKey) => setSort((current) => (
    current.column === columnKey
      ? { column: columnKey, direction: current.direction * -1 }
      : { column: columnKey, direction: 1 }
  ));

  async function submitCreate(event) {
    event.preventDefault();
    const devices = cleanDevices(createForm.devices);
    const dup = duplicateDeviceId(devices);
    if (dup) {
      setNotice({ tone: "error", message: tr(`Duplicate device ID: ${dup}`, `デバイスIDが重複しています: ${dup}`) });
      return;
    }
    setSaving(true);
    try {
      await createMasterUser({ ...createForm, devices });
      setNotice({ tone: "success", message: tr("Customer created", "顧客を作成しました") });
      setShowCreate(false);
      setCreateForm(EMPTY_CREATE_FORM);
      await load();
    } catch (err) {
      setNotice({ tone: "error", message: err.message });
    } finally {
      setSaving(false);
    }
  }

  function openEdit(row) {
    setEditForm({
      id: row._id,
      username: row.username,
      company: row.company || "",
      email: row.email || "",
      validUntil: dateOnly(row.validUntil),
      dbName: row.dbName || "",
      devices: (row.devices || []).map((d) => ({ name: d.name || "", uniqueId: d.uniqueId || generateDeviceId(), brand: d.brand || "" })),
    });
  }

  async function submitEdit(event) {
    event.preventDefault();
    const devices = cleanDevices(editForm.devices);
    const dup = duplicateDeviceId(devices);
    if (dup) {
      setNotice({ tone: "error", message: tr(`Duplicate device ID: ${dup}`, `デバイスIDが重複しています: ${dup}`) });
      return;
    }
    setSaving(true);
    try {
      const { id, company, email, validUntil, dbName } = editForm;
      await updateMasterUser({ id, company, email, validUntil, dbName, devices });
      setNotice({ tone: "success", message: tr("Customer updated", "顧客を更新しました") });
      setEditForm(null);
      await load();
    } catch (err) {
      setNotice({ tone: "error", message: err.message });
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await deleteMasterUser(deleteTarget._id);
      setNotice({ tone: "success", message: tr("Customer deleted", "顧客を削除しました") });
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setNotice({ tone: "error", message: err.message });
    } finally {
      setSaving(false);
    }
  }

  const columns = useMemo(() => {
    const textColumn = (key, label, width, mono = false) => ({
      key,
      label,
      sortKey: key,
      width,
      renderCell: (row) => (
        <span className={`text-xs text-[var(--text-primary)] ${mono ? "font-mono" : ""}`}>{row[key] || "—"}</span>
      ),
      disableCellWrapper: true,
    });
    return [
      textColumn("username", tr("Username", "ユーザー名"), 150),
      textColumn("company", tr("Company", "会社名"), 180),
      textColumn("email", tr("Email", "メール"), 220),
      {
        key: "validUntil",
        label: tr("Valid Until", "有効期限"),
        sortKey: "validUntil",
        width: 150,
        renderCell: (row) => {
          const expired = isExpired(row.validUntil);
          const expiring = !expired && isExpiringThisMonth(row.validUntil);
          return (
            <div className="flex items-center gap-1.5">
              <span className={`text-xs ${expired || expiring ? "font-semibold text-[var(--status-critical)]" : "text-[var(--text-primary)]"}`}>
                {dateOnly(row.validUntil) || "—"}
              </span>
              {expired ? (
                <span className="rounded-[4px] border border-[var(--status-critical)]/30 bg-[var(--status-critical)]/10 px-1.5 py-0.5 text-[10px] font-medium text-[var(--status-critical)]">
                  {tr("Expired", "期限切れ")}
                </span>
              ) : expiring ? (
                <span className="rounded-[4px] border border-[var(--status-warning)]/30 bg-[var(--status-warning)]/10 px-1.5 py-0.5 text-[10px] font-medium text-[var(--status-warning)]">
                  {tr("This month", "今月まで")}
                </span>
              ) : null}
            </div>
          );
        },
        disableCellWrapper: true,
      },
      textColumn("dbName", tr("Database", "データベース"), 170, true),
      {
        key: "devices",
        label: tr("Devices", "デバイス"),
        sortKey: "devices",
        width: 200,
        renderCell: (row) => {
          const devices = row.devices || [];
          if (!devices.length) return <span className="text-xs text-[var(--text-muted)]">—</span>;
          return (
            <div className="flex flex-wrap gap-1" title={devices.map((d) => `${d.name || "?"} (${d.uniqueId})`).join("\n")}>
              {devices.map((d, i) => (
                <span key={`${d.uniqueId}-${i}`} className="inline-flex rounded-[4px] border border-[var(--freya-blue)]/30 bg-[var(--freya-blue)]/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--freya-blue)]">
                  {d.uniqueId}
                </span>
              ))}
            </div>
          );
        },
        disableCellWrapper: true,
      },
      {
        key: "actions",
        label: tr("Actions", "操作"),
        width: 130,
        renderCell: (row) => (
          <div className="flex items-center gap-3">
            <button type="button" className={`${linkButtonClass} text-[var(--freya-blue)]`} onClick={() => openEdit(row)}>
              {tr("Edit", "編集")}
            </button>
            <button type="button" className={`${linkButtonClass} text-[var(--status-critical)]`} onClick={() => setDeleteTarget(row)}>
              {tr("Delete", "削除")}
            </button>
          </div>
        ),
        disableCellWrapper: true,
      },
    ];
  }, [tr]);

  if (!canAccess) {
    return (
      <section className="w-full h-screen overflow-y-auto pt-20 px-4 sm:px-6 md:px-8">
        <p className="text-sm font-semibold text-[var(--status-critical)]">{tr("Access Denied", "アクセスが拒否されました")}</p>
      </section>
    );
  }

  return (
    <section className="w-full h-screen overflow-y-auto space-y-6 pt-20 px-4 sm:px-6 md:px-8 pb-16">
      <PageHeader
        title={(
          <div className="flex items-center gap-2.5">
            <span className="material-symbols-outlined text-[var(--freya-blue)]">hub</span>
            <span>{tr("Customer Management", "顧客管理")}</span>
          </div>
        )}
        subtitle={tr("Customer master users, their databases and devices", "顧客のマスターユーザー・データベース・デバイスを管理します")}
        className="mb-6 md:flex-row md:items-center md:justify-between"
        actions={(
          <button type="button" className={primaryButtonClass} onClick={() => { setCreateForm(EMPTY_CREATE_FORM); setShowCreate(true); }}>
            <span className="material-symbols-outlined" style={{ fontSize: 16 }}>person_add</span>
            {tr("Create Customer", "顧客作成")}
          </button>
        )}
      />

      {notice ? (
        <div
          role="status"
          className={`flex items-start justify-between gap-3 rounded-[6px] border px-4 py-3 text-xs font-semibold ${notice.tone === "success"
            ? "border-[var(--status-complete)]/30 bg-[var(--status-complete)]/10 text-[var(--text-primary)]"
            : "border-[var(--status-critical)]/30 bg-[var(--status-critical)]/10 text-[var(--text-primary)]"}`}
        >
          <span>{notice.message}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)]">
            <span className="material-symbols-outlined" style={{ fontSize: 15 }}>close</span>
          </button>
        </div>
      ) : null}

      <div className="freya-card rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm space-y-3">
        <SearchBox
          value={search}
          onChange={(v) => { setSearch(v); setPage(1); }}
          placeholder={tr("Search by username, company, email or database...", "ユーザー名・会社名・メール・データベースで検索...")}
        />
        <DataTable
          columns={columns}
          rows={pagedRows}
          loading={loading}
          error={error}
          sort={sort}
          page={page}
          pageSize={pageSize}
          filteredCount={sortedRows.length}
          totalPages={totalPages}
          onSort={toggleSort}
          onPageChange={setPage}
          onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
          pageSizeOptions={PAGE_SIZE_OPTIONS}
          pageSizeLabel={tr("Rows", "件数")}
          rowKey={(row) => row._id}
          emptyTitle={tr("No customers found", "顧客が見つかりません")}
          emptyMessage=""
          className="overflow-hidden rounded-[8px] border border-[var(--border)]"
          topBarClassName="mb-3 flex flex-wrap items-center justify-end gap-3 px-1"
          bottomBarClassName="flex flex-col gap-3 border-t border-[var(--border)] px-2 pt-3 md:flex-row md:items-center md:justify-between text-xs text-[var(--text-muted)]"
          rowClassName="border-b border-[var(--border)] transition hover:bg-[var(--surface-hover)]"
          rowsSelectClassName="h-8 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--freya-blue)]"
        />
      </div>

      {/* Create */}
      <ModalShell
        open={showCreate}
        onClose={() => setShowCreate(false)}
        title={tr("Create Customer", "顧客作成")}
        subtitle={tr("Creates the master user and a new customer database", "マスターユーザーと新しい顧客データベースを作成します")}
        maxWidth="max-w-2xl"
        footer={(
          <div className="flex justify-end gap-2">
            <button type="button" className={secondaryButtonClass} onClick={() => setShowCreate(false)}>{tr("Cancel", "キャンセル")}</button>
            <button type="submit" form="createCustomerForm" disabled={saving} className={primaryButtonClass}>{tr("Create", "作成")}</button>
          </div>
        )}
      >
        <form id="createCustomerForm" onSubmit={submitCreate} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <div className="grid grid-cols-1 gap-x-4 gap-y-4 md:grid-cols-2">
            <Field label={tr("Username", "ユーザー名")}>
              <input required autoComplete="off" className={inputClass} value={createForm.username} onChange={(e) => setCreateForm((f) => ({ ...f, username: e.target.value }))} />
            </Field>
            <Field label={tr("Password", "パスワード")}>
              <input required type="password" autoComplete="new-password" className={inputClass} value={createForm.password} onChange={(e) => setCreateForm((f) => ({ ...f, password: e.target.value }))} />
            </Field>
            <Field label={tr("Company Name", "会社名")}>
              <input required className={inputClass} value={createForm.company} onChange={(e) => setCreateForm((f) => ({ ...f, company: e.target.value }))} />
            </Field>
            <Field label={tr("Email", "メール")}>
              <input required type="email" className={inputClass} value={createForm.email} onChange={(e) => setCreateForm((f) => ({ ...f, email: e.target.value }))} />
            </Field>
            <Field label={tr("Valid Until", "有効期限")}>
              <input required type="date" className={inputClass} value={createForm.validUntil} onChange={(e) => setCreateForm((f) => ({ ...f, validUntil: e.target.value }))} />
            </Field>
            <Field label={tr("Database Name", "データベース名")}>
              <input required className={`${inputClass} font-mono`} value={createForm.dbName} onChange={(e) => setCreateForm((f) => ({ ...f, dbName: e.target.value }))} />
            </Field>
          </div>
          <DeviceEditor devices={createForm.devices} onChange={(devices) => setCreateForm((f) => ({ ...f, devices }))} tr={tr} />
        </form>
      </ModalShell>

      {/* Edit */}
      <ModalShell
        open={Boolean(editForm)}
        onClose={() => setEditForm(null)}
        title={tr("Edit Customer", "顧客編集")}
        subtitle={editForm?.username}
        maxWidth="max-w-2xl"
        footer={(
          <div className="flex justify-end gap-2">
            <button type="button" className={secondaryButtonClass} onClick={() => setEditForm(null)}>{tr("Cancel", "キャンセル")}</button>
            <button type="submit" form="editCustomerForm" disabled={saving} className={primaryButtonClass}>{tr("Save", "保存")}</button>
          </div>
        )}
      >
        {editForm ? (
          <form id="editCustomerForm" onSubmit={submitEdit} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <div className="grid grid-cols-1 gap-x-4 gap-y-4 md:grid-cols-2">
              <Field label={tr("Company Name", "会社名")}>
                <input className={inputClass} value={editForm.company} onChange={(e) => setEditForm((f) => ({ ...f, company: e.target.value }))} />
              </Field>
              <Field label={tr("Email", "メール")}>
                <input type="email" className={inputClass} value={editForm.email} onChange={(e) => setEditForm((f) => ({ ...f, email: e.target.value }))} />
              </Field>
              <Field label={tr("Valid Until", "有効期限")}>
                <input type="date" className={inputClass} value={editForm.validUntil} onChange={(e) => setEditForm((f) => ({ ...f, validUntil: e.target.value }))} />
              </Field>
              <Field label={tr("Database Name", "データベース名")}>
                <input className={`${inputClass} font-mono`} value={editForm.dbName} onChange={(e) => setEditForm((f) => ({ ...f, dbName: e.target.value }))} />
              </Field>
            </div>
            <DeviceEditor devices={editForm.devices} onChange={(devices) => setEditForm((f) => ({ ...f, devices }))} tr={tr} />
          </form>
        ) : null}
      </ModalShell>

      {/* Delete confirm */}
      <ModalShell
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={tr("Delete Customer", "顧客削除")}
        maxWidth="max-w-md"
        footer={(
          <div className="flex justify-end gap-2">
            <button type="button" className={secondaryButtonClass} onClick={() => setDeleteTarget(null)}>{tr("Cancel", "キャンセル")}</button>
            <button type="button" disabled={saving} className={dangerButtonClass} onClick={confirmDelete}>{tr("Delete", "削除")}</button>
          </div>
        )}
      >
        {deleteTarget ? (
          <div className="space-y-3 px-6 py-5 text-xs text-[var(--text-primary)]">
            <p>
              {tr("Delete the master user", "マスターユーザー")}{" "}
              <span className="font-semibold">{deleteTarget.username}</span>
              {deleteTarget.company ? ` (${deleteTarget.company})` : ""}
              {tr("?", " を削除しますか？")}
            </p>
            <p className="rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-[var(--text-muted)]">
              {tr(
                `Only the login record is removed. The database "${deleteTarget.dbName}" and its data are kept.`,
                `削除されるのはログイン情報のみです。データベース「${deleteTarget.dbName}」とそのデータは残ります。`,
              )}
            </p>
          </div>
        ) : null}
      </ModalShell>
    </section>
  );
}
