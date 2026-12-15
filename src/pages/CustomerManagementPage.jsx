import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import PageHeader from "../components/PageHeader";
import DataTable from "../components/DataTable";
import ModalShell from "../components/ModalShell";
import SoftwareCatalogModal from "../components/customers/SoftwareCatalogModal";
import DeviceIdEditor from "../components/customers/DeviceIdEditor";
import { Badge, ExpiryBadge, Field, Icon, Notice } from "../components/customers/customerUi";
import { useLanguage } from "../contexts/LanguageContext";
import { readStoredAuthUser } from "../utils/auth";
import { createMasterUser, deleteMasterUser, fetchCustomers } from "../services/customerManagementApi";
import { CUSTOMER_PAGE_ROLES, cleanDevices, dangerButtonClass, dateOnly, duplicateDeviceId, expiryState, inputClass, linkButtonClass, primaryButtonClass, secondaryButtonClass } from "../components/customers/customerHelpers";

const PAGE_SIZE_OPTIONS = [25, 50, 100];
const SEARCH_DELAY_MS = 300;

const EMPTY_CREATE_FORM = { username: "", password: "", company: "", email: "", validUntil: "", dbName: "", devices: [] };

function SearchBox({ value, onChange, placeholder }) {
  return (
    <div className="flex flex-1 items-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5 transition-colors focus-within:border-[var(--freya-blue)] focus-within:ring-1 focus-within:ring-[var(--freya-blue)]">
      <Icon name="search" className="text-[var(--text-muted)]" />
      <input
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="flex-1 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
      />
      {value ? (
        <button type="button" onClick={() => onChange("")} className="text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]">
          <Icon name="close" size={15} />
        </button>
      ) : null}
    </div>
  );
}

export default function CustomerManagementPage() {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const tr = useCallback((en, ja) => (isJa ? ja : en), [isJa]);
  const navigate = useNavigate();

  const authUser = useMemo(() => readStoredAuthUser(), []);
  const canAccess = CUSTOMER_PAGE_ROLES.includes(authUser?.role || "");

  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(null);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState({ column: "company", direction: 1 });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE_OPTIONS[0]);
  const [reloadKey, setReloadKey] = useState(0);

  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_CREATE_FORM);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [showCatalog, setShowCatalog] = useState(false);
  const [saving, setSaving] = useState(false);

  // Debounced search; the server does search, sort and paging (scales to 1000+ customers)
  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchInput.trim()); setPage(1); }, SEARCH_DELAY_MS);
    return () => clearTimeout(t);
  }, [searchInput]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    if (!canAccess) return undefined;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError("");
      try {
        const data = await fetchCustomers({
          q: search, page, limit: pageSize, sort: sort.column || "company", dir: sort.direction === -1 ? "desc" : "asc",
        });
        if (cancelled) return;
        setRows(data.rows || []);
        setTotal(data.total || 0);
      } catch (err) {
        if (!cancelled) setError(err.message || "Failed to load customers");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [canAccess, search, page, pageSize, sort, reloadKey]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const toggleSort = (columnKey) => {
    setSort((current) => (current.column === columnKey
      ? { column: columnKey, direction: current.direction * -1 }
      : { column: columnKey, direction: 1 }));
    setPage(1);
  };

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
      reload();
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
      reload();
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
      {
        key: "company",
        label: tr("Company", "会社名"),
        sortKey: "company",
        width: 200,
        renderCell: (row) => <span className="text-xs font-semibold text-[var(--freya-blue)]">{row.company || "—"}</span>,
        disableCellWrapper: true,
      },
      textColumn("username", tr("Username", "ユーザー名"), 140),
      textColumn("email", tr("Email", "メール"), 220),
      {
        key: "validUntil",
        label: tr("Valid Until", "有効期限"),
        sortKey: "validUntil",
        width: 160,
        renderCell: (row) => (
          <div className="flex items-center gap-1.5">
            <span className={`text-xs ${expiryState(row.validUntil) ? "font-semibold text-[var(--status-critical)]" : "text-[var(--text-primary)]"}`}>
              {dateOnly(row.validUntil) || "—"}
            </span>
            <ExpiryBadge value={row.validUntil} tr={tr} />
          </div>
        ),
        disableCellWrapper: true,
      },
      textColumn("dbName", tr("Database", "データベース"), 150, true),
      {
        key: "devices",
        label: tr("Devices", "デバイス"),
        width: 220,
        renderCell: (row) => {
          const devices = row.devices || [];
          if (!devices.length) return <span className="text-xs text-[var(--text-muted)]">—</span>;
          return (
            <div className="flex flex-wrap gap-1" title={devices.map((d) => `${d.name || "?"} (${d.uniqueId})`).join("\n")}>
              {devices.slice(0, 6).map((d, i) => <Badge key={`${d.uniqueId}-${i}`} tone="blue" mono>{d.uniqueId}</Badge>)}
              {devices.length > 6 ? <Badge>+{devices.length - 6}</Badge> : null}
            </div>
          );
        },
        disableCellWrapper: true,
      },
      {
        key: "actions",
        label: "",
        width: 70,
        renderCell: (row) => (
          <button
            type="button"
            className={`${linkButtonClass} text-[var(--status-critical)]`}
            onClick={(e) => { e.stopPropagation(); setDeleteTarget(row); }}
          >
            {tr("Delete", "削除")}
          </button>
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
            <Icon name="hub" size={24} className="text-[var(--freya-blue)]" />
            <span>{tr("Customer Management", "顧客管理")}</span>
          </div>
        )}
        subtitle={tr("Customers, their devices, software versions and history. Click a customer to open it.", "顧客・デバイス・ソフトウェアのバージョン・履歴。顧客をクリックで詳細を開きます。")}
        className="mb-6 md:flex-row md:items-center md:justify-between"
        actions={(
          <div className="flex items-center gap-2">
            <button type="button" className={secondaryButtonClass} onClick={() => setShowCatalog(true)}>
              <Icon name="deployed_code" />
              {tr("Software Catalog", "ソフトウェアカタログ")}
            </button>
            <button type="button" className={primaryButtonClass} onClick={() => { setCreateForm(EMPTY_CREATE_FORM); setShowCreate(true); }}>
              <Icon name="person_add" />
              {tr("Create Customer", "顧客作成")}
            </button>
          </div>
        )}
      />

      <Notice notice={notice} onClose={() => setNotice(null)} />

      <div className="freya-card rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm space-y-3">
        <SearchBox
          value={searchInput}
          onChange={setSearchInput}
          placeholder={tr("Search by company, username, email, database or device ID...", "会社名・ユーザー名・メール・データベース・デバイスIDで検索...")}
        />
        <DataTable
          columns={columns}
          rows={rows}
          loading={loading}
          error={error}
          sort={sort}
          page={page}
          pageSize={pageSize}
          filteredCount={total}
          totalPages={totalPages}
          onSort={toggleSort}
          onPageChange={setPage}
          onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
          pageSizeOptions={PAGE_SIZE_OPTIONS}
          pageSizeLabel={tr("Rows", "件数")}
          rowKey={(row) => row._id}
          onRowClick={(row) => navigate(`/customerManagement/${row._id}`)}
          emptyTitle={tr("No customers found", "顧客が見つかりません")}
          emptyMessage=""
          className="overflow-hidden rounded-[8px] border border-[var(--border)]"
          topBarClassName="mb-3 flex flex-wrap items-center justify-end gap-3 px-1"
          bottomBarClassName="flex flex-col gap-3 border-t border-[var(--border)] px-2 pt-3 md:flex-row md:items-center md:justify-between text-xs text-[var(--text-muted)]"
          rowClassName="border-b border-[var(--border)] transition hover:bg-[var(--surface-hover)]"
          rowsSelectClassName="h-8 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--freya-blue)]"
        />
      </div>

      <SoftwareCatalogModal open={showCatalog} onClose={() => setShowCatalog(false)} tr={tr} />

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
            <Field label={tr("Database Name", "データベース名")} hint={tr("Cannot be changed later", "後から変更できません")}>
              <input required className={`${inputClass} font-mono`} value={createForm.dbName} onChange={(e) => setCreateForm((f) => ({ ...f, dbName: e.target.value }))} />
            </Field>
          </div>
          <DeviceIdEditor devices={createForm.devices} onChange={(devices) => setCreateForm((f) => ({ ...f, devices }))} tr={tr} />
        </form>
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
                `Only the login record is removed. The database "${deleteTarget.dbName}" and its data (including history) are kept.`,
                `削除されるのはログイン情報のみです。データベース「${deleteTarget.dbName}」とそのデータ（履歴を含む）は残ります。`,
              )}
            </p>
          </div>
        ) : null}
      </ModalShell>
    </section>
  );
}
