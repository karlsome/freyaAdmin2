import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import PageHeader from "../components/PageHeader";
import CustomerSummaryTab from "../components/customers/CustomerSummaryTab";
import CustomerDevicesTab from "../components/customers/CustomerDevicesTab";
import CustomerHistoryTab from "../components/customers/CustomerHistoryTab";
import { Badge, ExpiryBadge, ExternalLink, Icon, Notice } from "../components/customers/customerUi";
import { useLanguage } from "../contexts/LanguageContext";
import { readStoredAuthUser } from "../utils/auth";
import { fetchCustomerDetail, fetchHistory, fetchVersions, freyaAccessUrl } from "../services/customerManagementApi";
import { CUSTOMER_PAGE_ROLES } from "../components/customers/customerHelpers";

const TABS = ["summary", "devices", "history"];

export default function CustomerDetailPage() {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const tr = useCallback((en, ja) => (isJa ? ja : en), [isJa]);
  const navigate = useNavigate();
  const { customerId, tab: tabParam } = useParams();
  const tab = TABS.includes(tabParam) ? tabParam : "summary";

  const authUser = useMemo(() => readStoredAuthUser(), []);
  const canAccess = CUSTOMER_PAGE_ROLES.includes(authUser?.role || "");

  const [detail, setDetail] = useState(null);
  const [error, setError] = useState("");
  const [versions, setVersions] = useState(null);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [recentHistory, setRecentHistory] = useState(null);
  const [historyReload, setHistoryReload] = useState(0);
  const [notice, setNotice] = useState(null);

  const loadDetail = useCallback(async () => {
    try {
      setDetail(await fetchCustomerDetail(customerId));
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }, [customerId]);

  const loadVersions = useCallback(async () => {
    setVersionsLoading(true);
    try {
      setVersions(await fetchVersions(customerId));
    } catch (err) {
      setVersions({ results: [], error: err.message });
    } finally {
      setVersionsLoading(false);
    }
  }, [customerId]);

  const loadRecent = useCallback(async () => {
    try {
      const data = await fetchHistory(customerId, { limit: 5 });
      setRecentHistory(data.rows || []);
    } catch {
      setRecentHistory([]);
    }
  }, [customerId]);

  useEffect(() => {
    if (!canAccess) return;
    loadDetail();
    loadVersions();
    loadRecent();
  }, [canAccess, loadDetail, loadVersions, loadRecent]);

  const onSaved = useCallback((opts = {}) => {
    loadDetail();
    loadRecent();
    setHistoryReload((k) => k + 1);
    if (opts.versions) loadVersions();
  }, [loadDetail, loadRecent, loadVersions]);

  const openTab = useCallback((next) => navigate(`/customerManagement/${customerId}${next === "summary" ? "" : `/${next}`}`), [navigate, customerId]);

  if (!canAccess) {
    return (
      <section className="w-full h-screen overflow-y-auto pt-20 px-4 sm:px-6 md:px-8">
        <p className="text-sm font-semibold text-[var(--status-critical)]">{tr("Access Denied", "アクセスが拒否されました")}</p>
      </section>
    );
  }

  const customer = detail?.customer;
  const tabButtonClass = (active) => `inline-flex items-center gap-1.5 border-b-2 px-5 py-2.5 text-xs font-semibold transition-colors ${active
    ? "border-[var(--freya-blue)] text-[var(--freya-blue)]"
    : "border-transparent text-[var(--text-muted)] hover:border-[var(--border)] hover:text-[var(--text-primary)]"}`;

  return (
    <section className="w-full h-screen overflow-y-auto space-y-5 pt-20 px-4 sm:px-6 md:px-8 pb-16">
      <button type="button" onClick={() => navigate("/customerManagement")} className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)]">
        <Icon name="arrow_back" size={15} />{tr("All customers", "顧客一覧")}
      </button>

      {error ? (
        <p className="text-sm font-semibold text-[var(--status-critical)]">{error}</p>
      ) : !detail ? (
        <p className="text-xs text-[var(--text-muted)]">{tr("Loading...", "読み込み中...")}</p>
      ) : (
        <>
          <PageHeader
            className="mb-0"
            title={(
              <div className="flex items-center gap-2.5">
                <Icon name="apartment" size={24} className="text-[var(--freya-blue)]" />
                <span>{detail.profile?.companyName || customer.company}</span>
              </div>
            )}
            titleMeta={(
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge mono>{customer.dbName}</Badge>
                <ExpiryBadge value={customer.validUntil} tr={tr} />
              </div>
            )}
            subtitle={(
              <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>{customer.username}</span>
                {freyaAccessUrl(customer.company) ? <ExternalLink href={freyaAccessUrl(customer.company)} /> : null}
              </span>
            )}
          />

          <Notice notice={notice} onClose={() => setNotice(null)} />

          <nav className="flex border-b border-[var(--border)]">
            <button type="button" className={tabButtonClass(tab === "summary")} onClick={() => openTab("summary")}>
              <Icon name="dashboard" size={15} />{tr("Summary", "概要")}
            </button>
            <button type="button" className={tabButtonClass(tab === "devices")} onClick={() => openTab("devices")}>
              <Icon name="memory" size={15} />{tr("Devices & Software", "デバイス・ソフトウェア")}
            </button>
            <button type="button" className={tabButtonClass(tab === "history")} onClick={() => openTab("history")}>
              <Icon name="history" size={15} />{tr("History", "履歴")}
            </button>
          </nav>

          {tab === "summary" ? (
            <CustomerSummaryTab
              detail={detail}
              versions={versions}
              recentHistory={recentHistory}
              onSaved={onSaved}
              onNotice={setNotice}
              onOpenTab={openTab}
              tr={tr}
            />
          ) : null}
          {tab === "devices" ? (
            <CustomerDevicesTab
              detail={detail}
              versions={versions}
              versionsLoading={versionsLoading}
              onRefreshVersions={loadVersions}
              onSaved={onSaved}
              onNotice={setNotice}
              tr={tr}
            />
          ) : null}
          {tab === "history" ? (
            <CustomerHistoryTab customerId={customerId} onNotice={setNotice} reloadKey={historyReload} tr={tr} />
          ) : null}
        </>
      )}
    </section>
  );
}
