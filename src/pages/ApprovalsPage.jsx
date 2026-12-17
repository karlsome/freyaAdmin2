import { useCallback, useDeferredValue, useEffect, useRef, useState } from "react";
import DataTable from "../components/DataTable";
import LiquidSegmentedControl from "../components/LiquidSegmentedControl";
import ApprovalsDetailModal from "../components/ApprovalsDetailModal";
import RecordEditModal from "../components/RecordEditModal";
import ApprovalsStatsStrip from "../components/ApprovalsStatsStrip";
import ApprovalsFilterPanel from "../components/ApprovalsFilterPanel";
import PageHeader from "../components/PageHeader";
import { useLanguage } from "../contexts/LanguageContext";
import { fetchDistinctValues } from "../services/api";
import {
  approveApprovalDeleteRequest,
  approveApprovalRecord,
  cancelApprovalDeleteRequest,
  fetchApprovalDistinctValues,
  editApprovalDocument,
  fetchApprovalFactories,
  fetchApprovalPage,
  fetchApprovalRecord,
  fetchApprovalRecycleBin,
  fetchApprovalSerialNumbersForModel,
  fetchApprovalStats,
  permanentlyDeleteApprovalFromRecycleBin,
  rejectApprovalDeleteRequest,
  requestApprovalCorrection,
  requestApprovalDeletion,
  resolveApprovalActorName,
  restoreApprovalFromRecycleBin,
  searchApprovalMasterProducts,
  softDeleteApproval,
} from "../services/approvalsApi";
import { getAuthUser } from "../utils/masterDB";
import {
  APPROVAL_EDIT_HIDDEN_FIELDS,
  buildApprovalEditSections,
  computeApprovalDerivedFields,
  prepareApprovalEditDraft,
  resolveApprovalEditFieldKind,
} from "../utils/approvalEdit";
import {
  APPROVAL_RANGE_MODES,
  APPROVAL_TABS,
  APPROVAL_VIEW_MODES,
  buildApprovalAdvancedFilterClauses,
  buildApprovalQueryFilters,
  buildApprovalStatsFilters,
  canAccessRecycleBin,
  canSoftDeleteApproval,
  createApprovalFilterRow,
  getApprovalDateTimeMismatch,
  getApprovalTimeZoneLabel,
  getApprovalAdvancedFieldDefinitions,
  getApprovalDefectRate,
  getApprovalFactoryAccess,
  getApprovalNGValue,
  getApprovalPrimaryApprover,
  getApprovalQuantityValue,
  getApprovalRecordId,
  getApprovalRecordSubtitle,
  getApprovalRecordTitle,
  getApprovalStatusMeta,
  getApproveActionLabel,
  getTodayDateString,
  hasApprovalAccess,
  isBatchSelectable,
  sortApprovalRows,
} from "../utils/approvals";

const PAGE_SIZE_OPTIONS = [10, 15, 25, 50, 100];
const EMPTY_STATS = {
  pending: 0,
  hanchoApproved: 0,
  fullyApproved: 0,
  correctionNeeded: 0,
  correctionNeededFromKacho: 0,
  todayTotal: 0,
  overallTotal: 0,
};

function joinClasses(...classes) {
  return classes.filter(Boolean).join(" ");
}

function FlashBanner({ flash, onClose }) {
  if (!flash) return null;

  const tone = flash.type === "error"
    ? "border-[var(--status-danger)]/30 bg-[var(--status-danger)]/10 text-[var(--status-danger)]"
    : flash.type === "warning"
      ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
      : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";

  return (
    <div className={joinClasses("rounded-[8px] border px-4 py-3 shadow-2xs", tone)}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-[10px] font-mono font-bold uppercase tracking-[0.18em]">Status</div>
          <p className="mt-0.5 text-xs font-medium">{flash.message}</p>
        </div>
        <button type="button" onClick={onClose} className="text-current/70 transition hover:text-current">
          <span className="material-symbols-outlined" style={{ fontSize: 16 }}>close</span>
        </button>
      </div>
    </div>
  );
}

function buildInitialTab() {
  const saved = localStorage.getItem("approvals_active_tab");
  return saved || APPROVAL_TABS[0].key;
}

function buildInitialViewMode() {
  const saved = localStorage.getItem("approvals_view_mode");
  return APPROVAL_VIEW_MODES.some((item) => item.key === saved) ? saved : "review";
}

function buildInitialRangeMode() {
  const saved = localStorage.getItem("approvals_range_mode");
  return APPROVAL_RANGE_MODES.some((item) => item.key === saved) ? saved : "current";
}

export default function ApprovalsPage() {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const authUser = getAuthUser();
  const requestIdRef = useRef(0);
  const actorNameRef = useRef("");
  const editFieldOptionsCacheRef = useRef(new Map());
  const advancedFieldOptionsCacheRef = useRef(new Map());
  const authRole = authUser?.role || "";
  const authUsername = authUser?.username || "";
  const authFirstName = authUser?.firstName || "";
  const authLastName = authUser?.lastName || "";
  const hasAccess = hasApprovalAccess(authUser);
  const canUseRecycleBin = canAccessRecycleBin(authUser);
  const factoryAccess = getApprovalFactoryAccess(authUser);
  const factoryAccessKey = factoryAccess.join("||");
  const today = getTodayDateString();

  const [activeTab, setActiveTab] = useState(buildInitialTab);
  const [viewMode, setViewMode] = useState(buildInitialViewMode);
  const [rangeMode, setRangeMode] = useState(buildInitialRangeMode);
  const [filters, setFilters] = useState({ factory: "", status: "", date: today });
  const [searchInput, setSearchInput] = useState("");
  const [advancedRows, setAdvancedRows] = useState([createApprovalFilterRow()]);
  const [advancedQueryFilters, setAdvancedQueryFilters] = useState([]);
  const deferredSearch = useDeferredValue(searchInput);
  const [binSearchInput, setBinSearchInput] = useState("");
  const deferredBinSearch = useDeferredValue(binSearchInput);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [sort, setSort] = useState({ column: "", direction: 1 });
  const [stats, setStats] = useState(EMPTY_STATS);
  const [factories, setFactories] = useState([]);
  const [records, setRecords] = useState([]);
  const [pagination, setPagination] = useState({ currentPage: 1, totalPages: 0, totalRecords: 0 });
  const [recycleItems, setRecycleItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [advancedApplying, setAdvancedApplying] = useState(false);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState(null);
  const [detailState, setDetailState] = useState({ open: false, record: null, mode: "live" });
  const [editState, setEditState] = useState({ open: false, record: null, collectionName: "" });
  const [selectedIds, setSelectedIds] = useState([]);
  const [actionBusy, setActionBusy] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const modelSerialsCacheRef = useRef(new Map());

  const advancedFieldDefinitions = getApprovalAdvancedFieldDefinitions(activeTab);

  const tableTabs = canUseRecycleBin
    ? [...APPROVAL_TABS, { key: "recycleBin", label: "Recycle Bin", labelJa: "ゴミ箱" }]
    : APPROVAL_TABS;

  useEffect(() => {
    if (!hasAccess) return undefined;
    const initialName = [authLastName, authFirstName].filter(Boolean).join(" ").trim();
    if (initialName) {
      actorNameRef.current = initialName;
      return undefined;
    }

    let cancelled = false;
    resolveApprovalActorName(authUser).then((name) => {
      if (!cancelled) {
        actorNameRef.current = name;
      }
    });

    return () => {
      cancelled = true;
    };
  }, [authFirstName, authLastName, authUsername, hasAccess]);

  useEffect(() => {
    if (!flash) return undefined;
    const timer = window.setTimeout(() => setFlash(null), 4500);
    return () => window.clearTimeout(timer);
  }, [flash]);

  useEffect(() => {
    const allowedKeys = tableTabs.map((item) => item.key);
    if (!allowedKeys.includes(activeTab)) {
      setActiveTab(APPROVAL_TABS[0].key);
    }
  }, [activeTab, tableTabs]);

  useEffect(() => {
    localStorage.setItem("approvals_active_tab", activeTab);
  }, [activeTab]);

  useEffect(() => {
    localStorage.setItem("approvals_view_mode", viewMode);
  }, [viewMode]);

  useEffect(() => {
    localStorage.setItem("approvals_range_mode", rangeMode);
  }, [rangeMode]);

  useEffect(() => {
    if (rangeMode === "current" && !filters.date) {
      setFilters((current) => ({ ...current, date: today }));
    }
  }, [filters.date, rangeMode, today]);

  useEffect(() => {
    setSelectedIds([]);
  }, [activeTab, viewMode, page, pageSize, deferredSearch, deferredBinSearch, filters.factory, filters.status, filters.date, rangeMode, advancedQueryFilters]);

  useEffect(() => {
    if (!hasAccess) return undefined;

    let cancelled = false;

    async function loadRecycleBin() {
      if (activeTab !== "recycleBin") return;
      setLoading(true);
      setError("");

      try {
        const nextItems = await fetchApprovalRecycleBin();
        if (cancelled) return;
        setRecycleItems(nextItems);
      } catch (loadError) {
        if (cancelled) return;
        setRecycleItems([]);
        setError(loadError.message || "Failed to load recycle bin records.");
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadRecycleBin();

    return () => {
      cancelled = true;
    };
  }, [activeTab, hasAccess, refreshNonce]);

  useEffect(() => {
    if (!hasAccess || activeTab === "recycleBin") return undefined;

    let cancelled = false;
    const requestId = ++requestIdRef.current;
    const queryFilters = buildApprovalQueryFilters({
      factory: filters.factory,
      status: filters.status,
      date: filters.date,
      search: deferredSearch,
      advancedFilters: advancedQueryFilters,
      rangeMode,
    });
    const statsFilters = buildApprovalStatsFilters({
      factory: filters.factory,
      date: filters.date,
      search: deferredSearch,
      advancedFilters: advancedQueryFilters,
      rangeMode,
    });

    async function loadApprovals() {
      setLoading(true);
      setError("");

      try {
        const [nextFactories, pageResult, nextStats] = await Promise.all([
          fetchApprovalFactories({ collectionName: activeTab, userRole: authRole, factoryAccess }),
          fetchApprovalPage({
            collectionName: activeTab,
            page,
            limit: pageSize,
            filters: queryFilters,
            userRole: authRole,
            factoryAccess,
          }),
          fetchApprovalStats({
            collectionName: activeTab,
            filters: statsFilters,
            userRole: authRole,
            factoryAccess,
          }),
        ]);

        if (cancelled || requestId !== requestIdRef.current) return;

        setFactories(nextFactories);
        setRecords(Array.isArray(pageResult?.data) ? pageResult.data : []);
        setPagination(pageResult?.pagination || { currentPage: page, totalPages: 0, totalRecords: 0 });
        setStats(nextStats || EMPTY_STATS);

        if (filters.factory && nextFactories.length > 0 && !nextFactories.includes(filters.factory)) {
          setFilters((current) => ({ ...current, factory: "" }));
        }
      } catch (loadError) {
        if (cancelled || requestId !== requestIdRef.current) return;
        setError(loadError.message || "Failed to load approval records.");
        setRecords([]);
        setPagination({ currentPage: page, totalPages: 0, totalRecords: 0 });
        setStats(EMPTY_STATS);
      } finally {
        if (!cancelled && requestId === requestIdRef.current) {
          setLoading(false);
        }
      }
    }

    loadApprovals();

    return () => {
      cancelled = true;
    };
  }, [activeTab, advancedQueryFilters, authRole, deferredSearch, factoryAccessKey, filters.date, filters.factory, filters.status, hasAccess, page, pageSize, rangeMode, refreshNonce]);

  const liveRows = sortApprovalRows(records, sort, activeTab);
  const binRows = sortApprovalRows(
    recycleItems.filter((item) => {
      const query = deferredBinSearch.trim().toLowerCase();
      if (!query) return true;
      const original = item?.originalDoc || {};
      return [
        item?.originalCollection,
        item?.deleteReason,
        item?.deletedBy,
        original?.工場,
        original?.品番,
        original?.背番号,
        original?.Worker_Name,
      ].some((value) => String(value || "").toLowerCase().includes(query));
    }),
    sort,
    activeTab
  );

  const binTotalPages = Math.max(1, Math.ceil(binRows.length / pageSize));
  const effectiveBinPage = Math.min(page, binTotalPages);
  const binPageRows = binRows.slice((effectiveBinPage - 1) * pageSize, effectiveBinPage * pageSize);

  useEffect(() => {
    const visibleIds = new Set((activeTab === "recycleBin" ? binPageRows : liveRows).map((row) => getApprovalRecordId(row)));
    setSelectedIds((current) => {
      const next = current.filter((id) => visibleIds.has(id));
      if (next.length === current.length && next.every((id, index) => id === current[index])) {
        return current;
      }
      return next;
    });
  }, [activeTab, binPageRows, liveRows]);

  useEffect(() => {
    if (activeTab === "recycleBin") {
      if (page > binTotalPages) {
        setPage(binTotalPages);
      }
      return;
    }

    if (pagination.totalPages > 0 && page > pagination.totalPages) {
      setPage(pagination.totalPages);
    }
  }, [activeTab, binTotalPages, page, pagination.totalPages]);

  async function ensureActorName() {
    if (actorNameRef.current) return actorNameRef.current;
    const resolved = await resolveApprovalActorName(authUser);
    actorNameRef.current = resolved;
    return resolved;
  }

  async function loadApprovalFieldPickerOptions(path, draft) {
    const currentValue = String(draft?.[path] || "").trim();

    if (path === "工場") {
      const baseOptions = factories.length ? factories : await fetchApprovalFactories({
        collectionName: activeTab,
        userRole: authRole,
        factoryAccess,
      });

      return [...new Set([...baseOptions, currentValue].filter(Boolean))]
        .sort((left, right) => String(left).localeCompare(String(right), "ja"));
    }

    if (!["設備", "Worker_Name"].includes(path)) {
      return currentValue ? [currentValue] : [];
    }

    const selectedFactory = String(draft?.工場 || "").trim();
    const cacheKey = `${path}::${selectedFactory}`;

    if (editFieldOptionsCacheRef.current.has(cacheKey)) {
      const cachedOptions = editFieldOptionsCacheRef.current.get(cacheKey);
      return [...new Set([...cachedOptions, currentValue].filter(Boolean))]
        .sort((left, right) => String(left).localeCompare(String(right), "ja"));
    }

    const values = await fetchDistinctValues(selectedFactory, path);
    editFieldOptionsCacheRef.current.set(cacheKey, values);

    return [...new Set([...values, currentValue].filter(Boolean))]
      .sort((left, right) => String(left).localeCompare(String(right), "ja"));
  }

  const loadAdvancedDistinctOptions = useCallback(async (field) => {
    const cacheKey = `${activeTab}:${factoryAccessKey}:${field}`;
    if (advancedFieldOptionsCacheRef.current.has(cacheKey)) {
      return advancedFieldOptionsCacheRef.current.get(cacheKey);
    }

    const scopedAccess = factoryAccessKey ? factoryAccessKey.split("||").filter(Boolean) : [];
    const values = await fetchApprovalDistinctValues({
      collectionName: activeTab,
      field,
      factoryAccess: scopedAccess,
    });

    advancedFieldOptionsCacheRef.current.set(cacheKey, values);
    return values;
  }, [activeTab, factoryAccessKey]);

  function setFilterPatch(patch) {
    setPage(1);
    setFilters((current) => ({ ...current, ...patch }));
  }

  function handleAddAdvancedRow() {
    setAdvancedRows((current) => [...current, createApprovalFilterRow()]);
  }

  function handleUpdateAdvancedRow(rowId, patch) {
    setAdvancedRows((current) => current.map((row) => {
      if (row.id !== rowId) return row;
      return { ...row, ...patch };
    }));
  }

  function handleRemoveAdvancedRow(rowId) {
    setAdvancedRows((current) => {
      const next = current.filter((row) => row.id !== rowId);
      return next.length ? next : [createApprovalFilterRow()];
    });
  }

  async function handleApplyAdvancedFilters() {
    setAdvancedApplying(true);

    try {
      const nextClauses = buildApprovalAdvancedFilterClauses(
        advancedRows.filter((row) => row.field !== "モデル"),
        advancedFieldDefinitions
      );

      const modelValues = [...new Set(advancedRows
        .filter((row) => row.field === "モデル" && row.operator)
        .flatMap((row) => (Array.isArray(row.value)
          ? row.value
          : String(row.value || "").split(",")))
        .map((value) => String(value || "").trim())
        .filter(Boolean))];

      let modelClause = null;
      if (modelValues.length) {
        const serialLists = await Promise.all(modelValues.map(async (modelValue) => {
          if (modelSerialsCacheRef.current.has(modelValue)) {
            return modelSerialsCacheRef.current.get(modelValue);
          }

          const serials = await fetchApprovalSerialNumbersForModel(modelValue);
          modelSerialsCacheRef.current.set(modelValue, serials);
          return serials;
        }));

        modelClause = {
          背番号: {
            $in: [...new Set(serialLists.flat().filter(Boolean))],
          },
        };
      }

      setPage(1);
      setAdvancedQueryFilters(modelClause ? [...nextClauses, modelClause] : nextClauses);
    } catch (applyError) {
      setFlash({ type: "error", message: applyError.message || "Failed to apply advanced filters." });
    } finally {
      setAdvancedApplying(false);
    }
  }

  function handleClearAdvancedFilters() {
    setPage(1);
    setAdvancedRows([createApprovalFilterRow()]);
    setAdvancedQueryFilters([]);
  }

  function handleTabChange(nextTab) {
    setActiveTab(nextTab);
    setPage(1);
    setSort({ column: "", direction: 1 });
    setAdvancedRows([createApprovalFilterRow()]);
    setAdvancedQueryFilters([]);
    setError("");
    setDetailState({ open: false, record: null, mode: "live" });
    setEditState({ open: false, record: null, collectionName: "" });
    advancedFieldOptionsCacheRef.current.clear();
    if (nextTab === "recycleBin") {
      setViewMode("review");
    }
  }

  function handleSortChange(column) {
    setSort((current) => {
      if (current.column === column) {
        return { column, direction: current.direction * -1 };
      }

      return { column, direction: 1 };
    });
  }

  function handleStatSelect(key) {
    if (key === "todayTotal") {
      setPage(1);
      setRangeMode("current");
      setFilters((current) => ({ ...current, status: "", date: today }));
      return;
    }

    setFilterPatch({ status: key });
  }

  function clearLiveFilters() {
    setPage(1);
    setSearchInput("");
    setFilters({ factory: "", status: "", date: rangeMode === "current" ? today : "" });
    setAdvancedRows([createApprovalFilterRow()]);
    setAdvancedQueryFilters([]);
    advancedFieldOptionsCacheRef.current.clear();
  }

  function openDetail(record, mode = "live") {
    setDetailState({ open: true, record, mode });

    if (mode === "recycleBin") return;

    const recordId = getApprovalRecordId(record);
    fetchApprovalRecord(activeTab, recordId)
      .then((fullRecord) => {
        if (!fullRecord) return;
        setDetailState((current) => {
          if (!current.open || getApprovalRecordId(current.record || {}) !== recordId) {
            return current;
          }

          return { ...current, record: fullRecord };
        });
      })
      .catch(() => {});
  }

  async function runAction(executor, successMessage, { closeDetail = true, keepSelection = false } = {}) {
    setActionBusy(true);

    try {
      const actorName = await ensureActorName();
      await executor(actorName);
      setFlash({ type: "success", message: successMessage });

      if (closeDetail) {
        setDetailState({ open: false, record: null, mode: "live" });
      }

      if (!keepSelection) {
        setSelectedIds([]);
      }

      setRefreshNonce((current) => current + 1);
    } catch (actionError) {
      setFlash({ type: "error", message: actionError.message || "Action failed." });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleApprove(record) {
    await runAction(
      async (actorName) => approveApprovalRecord({ collectionName: activeTab, record, authUser, actorName }),
      `${getApproveActionLabel(record, authUser)} completed.`
    );
  }

  async function handleRequestCorrection(record) {
    const comment = window.prompt("Enter the correction reason.");
    if (!comment || !comment.trim()) return;

    await runAction(
      async (actorName) => requestApprovalCorrection({
        collectionName: activeTab,
        record,
        authUser,
        actorName,
        comment: comment.trim(),
      }),
      "Correction request sent."
    );
  }

  async function performSoftDelete(record, reason, { closeEdit = false } = {}) {
    const trimmedReason = String(reason || "").trim();
    if (!trimmedReason) return;

    setActionBusy(true);

    try {
      const actorName = await ensureActorName();
      await softDeleteApproval({
        collectionName: activeTab,
        itemId: getApprovalRecordId(record),
        actorName,
        username: authUser?.username,
        reason: trimmedReason,
      });

      if (closeEdit) {
        setEditState({ open: false, record: null, collectionName: "" });
      }

      setDetailState({ open: false, record: null, mode: "live" });
      setSelectedIds([]);
      setFlash({ type: "success", message: "Record moved to recycle bin." });
      setRefreshNonce((current) => current + 1);
    } catch (actionError) {
      setFlash({ type: "error", message: actionError.message || "Action failed." });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSoftDelete(record) {
    const reason = window.prompt("Enter the reason for soft deleting this record.");
    if (!reason || !reason.trim()) return;

    await performSoftDelete(record, reason);
  }

  async function handleRequestDelete(record) {
    const reason = window.prompt("Enter the reason for the delete request.");
    if (!reason || !reason.trim()) return;

    await runAction(
      async (actorName) => requestApprovalDeletion({
        collectionName: activeTab,
        itemId: getApprovalRecordId(record),
        actorName,
        username: authUser?.username,
        reason: reason.trim(),
      }),
      "Delete request submitted."
    );
  }

  async function handleApproveDeleteRequest(record) {
    const confirmed = window.confirm("Approve this delete request?");
    if (!confirmed) return;

    await runAction(
      async (actorName) => approveApprovalDeleteRequest({
        collectionName: activeTab,
        itemId: getApprovalRecordId(record),
        actorName,
        username: authUser?.username,
      }),
      "Delete request approved."
    );
  }

  async function handleRejectDeleteRequest(record) {
    const reason = window.prompt("Optional: enter a rejection reason.") || "";

    await runAction(
      async (actorName) => rejectApprovalDeleteRequest({
        collectionName: activeTab,
        itemId: getApprovalRecordId(record),
        actorName,
        username: authUser?.username,
        rejectReason: reason.trim(),
      }),
      "Delete request rejected."
    );
  }

  async function handleCancelDeleteRequest(record) {
    const confirmed = window.confirm("Cancel this delete request?");
    if (!confirmed) return;

    await runAction(
      async (actorName) => cancelApprovalDeleteRequest({
        collectionName: activeTab,
        itemId: getApprovalRecordId(record),
        actorName,
        username: authUser?.username,
      }),
      "Delete request canceled."
    );
  }

  async function handleRestore(record) {
    const confirmed = window.confirm("Restore this record from the recycle bin?");
    if (!confirmed) return;

    await runAction(
      async (actorName) => restoreApprovalFromRecycleBin({
        binDocId: getApprovalRecordId(record),
        actorName,
        username: authUser?.username,
      }),
      "Record restored from recycle bin."
    );
  }

  async function handlePermanentDelete(record) {
    const confirmed = window.confirm("Permanently delete this recycle-bin record? This cannot be undone.");
    if (!confirmed) return;

    await runAction(
      async (actorName) => permanentlyDeleteApprovalFromRecycleBin({
        binDocId: getApprovalRecordId(record),
        actorName,
      }),
      "Recycle-bin record permanently deleted."
    );
  }

  function openEditModal(record) {
    if (!record) return;

    setEditState({
      open: true,
      record,
      collectionName: activeTab,
    });
  }

  async function handleSaveEdit({ draft, note }) {
    if (!editState.record || !editState.collectionName) return;

    setActionBusy(true);

    try {
      const actorName = await ensureActorName();
      const itemId = getApprovalRecordId(editState.record);

      await editApprovalDocument({
        collectionName: editState.collectionName,
        itemId,
        draft,
        actorName,
        username: authUser?.username,
        note: String(note || "").trim(),
      });

      const refreshedRecord = await fetchApprovalRecord(editState.collectionName, itemId);
      const nextRecord = refreshedRecord || draft;

      setEditState({ open: false, record: null, collectionName: "" });
      setDetailState((current) => {
        if (!current.open) return current;
        if (getApprovalRecordId(current.record || {}) !== itemId) return current;
        return { ...current, record: nextRecord };
      });
      setFlash({ type: "success", message: "Record updated successfully." });
      setRefreshNonce((current) => current + 1);
    } catch (actionError) {
      setFlash({ type: "error", message: actionError.message || "Failed to save record edits." });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSoftDeleteFromEdit({ note }) {
    if (!editState.record) return;

    const reasonFromNote = String(note || "").trim();
    const resolvedReason = reasonFromNote || window.prompt("Enter the reason for soft deleting this record.") || "";
    if (!resolvedReason.trim()) return;

    await performSoftDelete(editState.record, resolvedReason, { closeEdit: true });
  }

  function getSelectedLiveRows() {
    return liveRows.filter((row) => selectedIds.includes(getApprovalRecordId(row)));
  }

  async function handleBatchApprove() {
    const targetRows = getSelectedLiveRows();
    if (!targetRows.length) return;

    setActionBusy(true);

    try {
      const actorName = await ensureActorName();
      const results = await Promise.allSettled(
        targetRows.map((record) => approveApprovalRecord({ collectionName: activeTab, record, authUser, actorName }))
      );
      const successCount = results.filter((result) => result.status === "fulfilled").length;
      const failureCount = results.length - successCount;

      setFlash({
        type: failureCount ? "warning" : "success",
        message: failureCount
          ? `${successCount} records approved, ${failureCount} failed.`
          : `${successCount} records approved.`,
      });
      setSelectedIds([]);
      setRefreshNonce((current) => current + 1);
    } catch (actionError) {
      setFlash({ type: "error", message: actionError.message || "Batch approval failed." });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleBatchCorrection() {
    const targetRows = getSelectedLiveRows();
    if (!targetRows.length) return;

    const comment = window.prompt("Enter the correction reason for all selected records.");
    if (!comment || !comment.trim()) return;

    setActionBusy(true);

    try {
      const actorName = await ensureActorName();
      const results = await Promise.allSettled(
        targetRows.map((record) => requestApprovalCorrection({
          collectionName: activeTab,
          record,
          authUser,
          actorName,
          comment: comment.trim(),
        }))
      );
      const successCount = results.filter((result) => result.status === "fulfilled").length;
      const failureCount = results.length - successCount;

      setFlash({
        type: failureCount ? "warning" : "success",
        message: failureCount
          ? `${successCount} correction requests sent, ${failureCount} failed.`
          : `${successCount} correction requests sent.`,
      });
      setSelectedIds([]);
      setRefreshNonce((current) => current + 1);
    } catch (actionError) {
      setFlash({ type: "error", message: actionError.message || "Batch correction failed." });
    } finally {
      setActionBusy(false);
    }
  }

  function toggleSelection(recordId) {
    setSelectedIds((current) => (
      current.includes(recordId)
        ? current.filter((id) => id !== recordId)
        : [...current, recordId]
    ));
  }

  function selectVisibleRows() {
    const nextIds = liveRows
      .filter((record) => isBatchSelectable(record, authUser))
      .map((record) => getApprovalRecordId(record));
    setSelectedIds(nextIds);
  }

  const batchSelectedCount = selectedIds.length;
  const activeStatsKey = filters.status || "";

  const liveColumns = [
    ...(viewMode === "batch"
      ? [{
          key: "select",
          label: isJa ? "選択" : "Sel",
          sortable: false,
          width: 66,
          disableCellWrapper: true,
          align: "center",
          renderCell: (row) => {
            const recordId = getApprovalRecordId(row);
            const selectable = isBatchSelectable(row, authUser);

            return (
              <input
                type="checkbox"
                checked={selectedIds.includes(recordId)}
                disabled={!selectable || actionBusy}
                onClick={(event) => event.stopPropagation()}
                onChange={() => toggleSelection(recordId)}
                className="h-4 w-4 rounded border-outline-variant/40"
              />
            );
          },
        }]
      : []),
    {
      key: "approvalStatus",
      label: isJa ? "ステータス" : "Status",
      width: 148,
      disableCellWrapper: true,
      renderCell: (row) => {
        const meta = getApprovalStatusMeta(row, isJa);
        return (
          <span className={joinClasses("inline-flex items-center gap-1.5 rounded-[4px] px-2.5 py-0.5 text-xs font-mono font-bold uppercase tracking-wider", meta.badgeClassName)}>
            <span className="material-symbols-outlined" style={{ fontSize: 14, fontVariationSettings: "'FILL' 1" }}>{meta.icon}</span>
            {meta.label}
          </span>
        );
      },
    },
    {
      key: "Date",
      label: isJa ? "提出日時" : "Submitted",
      width: 158,
      disableCellWrapper: true,
      renderCell: (row) => {
        const mismatch = getApprovalDateTimeMismatch(row);
        // SCNA's save time is shown in its own clock (Indiana), the same clock its Date/Time were typed in
        const zoneNote = mismatch.timeZone ? (isJa ? ` (${row.工場 || ""} 現地時間)` : ` (${row.工場 || ""} local time)`) : "";
        const zoneLabel = getApprovalTimeZoneLabel(mismatch.timeZone, row.Date ? new Date(`${row.Date}T12:00:00Z`) : new Date());

        return (
          <div>
            <div className={joinClasses("planner-data-text flex items-center gap-1 text-sm font-semibold", mismatch.dateMismatch ? "text-error" : "text-[var(--text-primary)]")}>
              <span>{row.Date || "—"}</span>
              {mismatch.dateMismatch ? (
                <span
                  className="material-symbols-outlined text-error"
                  style={{ fontSize: 16 }}
                  title={isJa ? `日付不一致。実際の提出日: ${mismatch.objectIdDate || "不明"}${zoneNote}` : `Date mismatch. Actual submission date: ${mismatch.objectIdDate || "unknown"}${zoneNote}`}
                >
                  warning
                </span>
              ) : null}
            </div>
            <div className={joinClasses("planner-data-text flex items-center gap-1 text-xs font-mono", mismatch.timeMismatch ? "font-semibold text-amber-700 dark:text-amber-300" : "text-[var(--text-muted)]")}>
              <span>{[row.Time_start, row.Time_end].filter(Boolean).join(" - ") || "—"}</span>
              {mismatch.timeMismatch ? (
                <span
                  className="material-symbols-outlined text-amber-600 dark:text-amber-300"
                  style={{ fontSize: 16 }}
                  title={isJa ? `時間乖離。実際の提出時間: ${mismatch.objectIdTime || "不明"}${zoneNote}` : `Time mismatch. Actual submission time: ${mismatch.objectIdTime || "unknown"}${zoneNote}`}
                >
                  schedule
                </span>
              ) : null}
            </div>
            {zoneLabel ? (
              <div
                className="mt-1 inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-px text-[10px] font-semibold text-sky-700 dark:text-sky-300"
                title={isJa ? `日時は${zoneLabel.city}現地時間 (${zoneLabel.abbr}) です` : `Date and time are ${zoneLabel.city} local time (${zoneLabel.abbr})`}
              >
                <span className="material-symbols-outlined" style={{ fontSize: 12 }}>public</span>
                {zoneLabel.city}{zoneLabel.abbr ? ` · ${zoneLabel.abbr}` : ""}
              </div>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "工場",
      label: isJa ? "工場" : "Factory",
      width: 130,
      contentClassName: "planner-data-text text-sm font-semibold",
    },
    {
      key: "品番",
      label: isJa ? "品番" : "Part No.",
      width: 176,
      contentClassName: "planner-data-text text-sm font-semibold font-mono",
    },
    {
      key: "背番号",
      label: isJa ? "背番号" : "Serial No.",
      width: 142,
      contentClassName: "planner-data-text text-sm font-semibold font-mono",
    },
    {
      key: "Worker_Name",
      label: isJa ? "作業者" : "Worker",
      width: 144,
      contentClassName: "planner-data-text text-sm font-semibold",
    },
    {
      key: "quantity",
      label: isJa ? "数量" : "Qty",
      width: 112,
      align: "right",
      disableCellWrapper: true,
      renderCell: (row) => (
        <span className="planner-data-text text-sm font-semibold tabular-nums text-[var(--text-primary)] font-mono">
          {getApprovalQuantityValue(row, activeTab).toLocaleString()}
        </span>
      ),
    },
    {
      key: "ng",
      label: "NG",
      width: 98,
      align: "right",
      disableCellWrapper: true,
      renderCell: (row) => {
        const ngValue = getApprovalNGValue(row, activeTab);
        return (
          <span className={joinClasses("planner-data-text text-sm font-semibold tabular-nums font-mono", ngValue > 0 ? "text-error" : "text-[var(--text-primary)]")}>{ngValue.toLocaleString()}</span>
        );
      },
    },
    {
      key: "defectRate",
      label: isJa ? "不良率" : "Defect",
      width: 112,
      align: "right",
      disableCellWrapper: true,
      renderCell: (row) => {
        const defectRate = getApprovalDefectRate(row, activeTab);
        return (
          <span className={joinClasses("planner-data-text text-sm font-semibold tabular-nums font-mono", defectRate > 0 ? "text-error" : "text-emerald-600 dark:text-emerald-300")}>
            {defectRate.toFixed(2)}%
          </span>
        );
      },
    },
    {
      key: "approvedBy",
      label: isJa ? "承認者" : "Approver",
      width: 160,
      disableCellWrapper: true,
      renderCell: (row) => (
        <span className="planner-data-text text-sm font-semibold text-[var(--text-primary)]">{getApprovalPrimaryApprover(row) || "—"}</span>
      ),
    },
    {
      key: "actions",
      label: isJa ? "操作" : "Action",
      sortable: false,
      width: 112,
      disableCellWrapper: true,
      align: "center",
      renderCell: (row) => (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            openDetail(row, "live");
          }}
          className="rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors shadow-2xs"
        >
          {isJa ? "確認" : "Review"}
        </button>
      ),
    },
  ];

  const recycleColumns = [
    {
      key: "deletedAt",
      label: isJa ? "削除日時" : "Deleted",
      width: 168,
      disableCellWrapper: true,
      renderCell: (row) => (
        <div>
          <div className="planner-data-text text-sm font-semibold text-[var(--text-primary)]">{row.deletedAt ? new Date(row.deletedAt).toLocaleDateString("ja-JP") : "—"}</div>
          <div className="planner-data-text text-xs text-[var(--text-muted)] font-mono">{row.deletedAt ? new Date(row.deletedAt).toLocaleTimeString("ja-JP") : "—"}</div>
        </div>
      ),
    },
    {
      key: "collection",
      label: isJa ? "コレクション" : "Collection",
      width: 128,
      disableCellWrapper: true,
      renderCell: (row) => (
        <span className="planner-data-text text-sm font-semibold text-[var(--text-primary)] font-mono">{row.originalCollection || "—"}</span>
      ),
    },
    {
      key: "工場",
      label: isJa ? "工場" : "Factory",
      width: 126,
      disableCellWrapper: true,
      renderCell: (row) => <span className="planner-data-text text-sm font-semibold text-[var(--text-primary)]">{row.originalDoc?.工場 || "—"}</span>,
    },
    {
      key: "品番",
      label: isJa ? "品番" : "Part No.",
      width: 176,
      disableCellWrapper: true,
      renderCell: (row) => <span className="planner-data-text text-sm font-semibold text-[var(--text-primary)] font-mono">{row.originalDoc?.品番 || "—"}</span>,
    },
    {
      key: "背番号",
      label: isJa ? "背番号" : "Serial No.",
      width: 140,
      disableCellWrapper: true,
      renderCell: (row) => <span className="planner-data-text text-sm font-semibold text-[var(--text-primary)] font-mono">{row.originalDoc?.背番号 || "—"}</span>,
    },
    {
      key: "deletedBy",
      label: isJa ? "削除者" : "Deleted By",
      width: 160,
      contentClassName: "planner-data-text text-sm font-semibold",
    },
    {
      key: "deleteReason",
      label: isJa ? "理由" : "Reason",
      width: 240,
      wrap: true,
      contentClassName: "planner-data-text text-sm",
    },
    {
      key: "actions",
      label: isJa ? "操作" : "Action",
      sortable: false,
      width: 110,
      disableCellWrapper: true,
      align: "center",
      renderCell: (row) => (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            openDetail(row, "recycle");
          }}
          className="rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors shadow-2xs"
        >
          {isJa ? "詳細" : "Inspect"}
        </button>
      ),
    },
  ];

  if (!hasAccess) {
    return (
      <section className="w-full h-screen overflow-y-auto space-y-6 pt-20 px-4 sm:px-6 md:px-8 pb-16">
        <div className="freya-card rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm">
          <div className="text-[10px] font-mono font-bold uppercase tracking-[0.18em] text-[var(--text-muted)]">
            {isJa ? "承認管理" : "Approvals"}
          </div>
          <h1 className="mt-2 text-xl font-bold text-[var(--text-primary)]">
            {isJa ? "アクセス権限がありません" : "Access Required"}
          </h1>
          <p className="mt-2 max-w-2xl text-xs text-[var(--text-muted)]">
            {isJa
              ? "承認ワークフローは、管理者、部長、課長、係長、班長のみ利用可能です。"
              : "The approval workflow is available only to admin, 部長, 課長, 係長, and 班長 roles."}
          </p>
        </div>
      </section>
    );
  }

  const dataTableRows = activeTab === "recycleBin" ? binPageRows : liveRows;
  const dataTableColumns = activeTab === "recycleBin" ? recycleColumns : liveColumns;
  const dataTableTotalPages = activeTab === "recycleBin" ? binTotalPages : pagination.totalPages || 1;
  const dataTableTotalRecords = activeTab === "recycleBin" ? binRows.length : pagination.totalRecords || 0;
  const currentPage = activeTab === "recycleBin" ? effectiveBinPage : pagination.currentPage || page;

  return (
    <section className="w-full h-screen overflow-y-auto space-y-6 pt-20 px-4 sm:px-6 md:px-8 pb-16">
      <FlashBanner flash={flash} onClose={() => setFlash(null)} />
      <PageHeader
        eyebrow={isJa ? "承認管理" : "Approvals"}
        eyebrowClassName="text-[10px]"
        title={isJa ? "製造実績承認デスク" : "Production Approval Desk"}
        actions={(
          <>
            {activeTab !== "recycleBin" ? (
              <LiquidSegmentedControl items={APPROVAL_VIEW_MODES} activeKey={viewMode} onChange={(next) => setViewMode(next)} />
            ) : null}
            <button
              type="button"
              onClick={() => setRefreshNonce((current) => current + 1)}
              className="inline-flex items-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors shadow-2xs"
            >
              <span className="material-symbols-outlined text-[var(--text-muted)]" style={{ fontSize: 16 }}>refresh</span>
              {isJa ? "更新" : "Refresh"}
            </button>
          </>
        )}
      />

      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="max-w-full overflow-x-auto scrollbar-hide">
          <LiquidSegmentedControl items={tableTabs} activeKey={activeTab} onChange={handleTabChange} className="min-w-max" />
        </div>

        {activeTab !== "recycleBin" ? (
          <LiquidSegmentedControl
            items={APPROVAL_RANGE_MODES}
            activeKey={rangeMode}
            onChange={(next) => {
              setPage(1);
              setRangeMode(next);
              if (next === "all") {
                setFilters((current) => ({ ...current, date: "" }));
              } else {
                setFilters((current) => ({ ...current, date: current.date || today }));
              }
            }}
          />
        ) : null}
      </div>

      {activeTab !== "recycleBin" ? (
        <ApprovalsStatsStrip stats={stats} authUser={authUser} activeKey={activeStatsKey} onSelect={handleStatSelect} />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="freya-card rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
            <div className="text-[10px] font-mono font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
              {isJa ? "ゴミ箱" : "Recycle Bin"}
            </div>
            <div className="mt-1 text-2xl font-bold text-[var(--text-primary)] font-mono tabular-nums">{binRows.length.toLocaleString()}</div>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {isJa ? "削除された承認データ" : "Soft-deleted approval records"}
            </p>
          </div>
          <div className="freya-card rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
            <div className="text-[10px] font-mono font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
              {isJa ? "復元可能" : "Restorable"}
            </div>
            <div className="mt-1 text-2xl font-bold text-[var(--text-primary)] font-mono tabular-nums">
              {binRows.length.toLocaleString()}
            </div>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {isJa ? "元のコレクションへ復元可能" : "Available for restore using original collection metadata"}
            </p>
          </div>
          <div className="freya-card rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
            <div className="text-[10px] font-mono font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
              {isJa ? "権限" : "Role"}
            </div>
            <div className="mt-1 text-base font-bold text-[var(--text-primary)]">{authUser?.role || "Unknown"}</div>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {isJa ? "役職ごとの制限に準拠します" : "Recycle bin tools follow original role restrictions"}
            </p>
          </div>
        </div>
      )}

      {activeTab === "recycleBin" ? (
        <div className="freya-card rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
            <div className="flex flex-col gap-1.5">
              <label className="text-[10px] font-mono font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
                {isJa ? "ゴミ箱内を検索" : "Search Recycle Bin"}
              </label>
              <input
                type="text"
                value={binSearchInput}
                onChange={(event) => {
                  setPage(1);
                  setBinSearchInput(event.target.value);
                }}
                placeholder={isJa ? "工場、品番、背番号、削除者、理由..." : "Factory, part no., serial no., deleted by, reason..."}
                className="h-9 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-colors focus:border-[var(--freya-blue)]"
              />
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={() => {
                  setPage(1);
                  setBinSearchInput("");
                }}
                className="h-9 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3.5 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors shadow-2xs"
              >
                {isJa ? "検索クリア" : "Clear Search"}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <ApprovalsFilterPanel
          filters={filters}
          factories={factories}
          searchInput={searchInput}
          fieldDefinitions={advancedFieldDefinitions}
          advancedRows={advancedRows}
          advancedApplying={advancedApplying}
          optionsCacheKey={activeTab}
          onFilterChange={(key, value) => setFilterPatch({ [key]: value })}
          onSearchChange={(value) => {
            setPage(1);
            setSearchInput(value);
          }}
          onClearFilters={clearLiveFilters}
          onAddAdvancedRow={handleAddAdvancedRow}
          onUpdateAdvancedRow={handleUpdateAdvancedRow}
          onRemoveAdvancedRow={handleRemoveAdvancedRow}
          onApplyAdvancedFilters={handleApplyAdvancedFilters}
          onClearAdvancedFilters={handleClearAdvancedFilters}
          loadDistinctOptions={loadAdvancedDistinctOptions}
        />
      )}

      {activeTab !== "recycleBin" && viewMode === "batch" ? (
        <div className="freya-card rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div>
              <div className="text-[10px] font-mono font-bold uppercase tracking-[0.18em] text-[var(--text-muted)]">
                {isJa ? "一括承認モード" : "Batch Mode"}
              </div>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                {isJa
                  ? "現在のページで処理可能な行を選択し、一括で承認または修正依頼を実行します。"
                  : "Select actionable rows on the current page and run the same approval or correction workflow in one pass."}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={selectVisibleRows}
                disabled={actionBusy || !liveRows.some((record) => isBatchSelectable(record, authUser))}
                className="rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors shadow-2xs disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isJa ? "表示中を全選択" : "Select Visible"}
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                disabled={actionBusy || !batchSelectedCount}
                className="rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors shadow-2xs disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isJa ? "選択解除" : "Clear Selection"}
              </button>
              <button
                type="button"
                onClick={handleBatchApprove}
                disabled={actionBusy || !batchSelectedCount}
                className="rounded-[6px] bg-[var(--freya-blue)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--freya-blue-hover)] transition-colors shadow-xs disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isJa ? `選択項目を承認 (${batchSelectedCount})` : `Approve Selected (${batchSelectedCount})`}
              </button>
              <button
                type="button"
                onClick={handleBatchCorrection}
                disabled={actionBusy || !batchSelectedCount}
                className="rounded-[6px] border border-amber-500/30 bg-amber-500/10 px-3.5 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition-colors shadow-2xs disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isJa ? `修正依頼 (${batchSelectedCount})` : `Request Correction (${batchSelectedCount})`}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <DataTable
        columns={dataTableColumns}
        rows={dataTableRows}
        loading={loading}
        error={error}
        sort={sort}
        page={currentPage}
        pageSize={pageSize}
        filteredCount={dataTableTotalRecords}
        totalPages={dataTableTotalPages}
        onSort={handleSortChange}
        onPageChange={(nextPage) => setPage(nextPage)}
        onPageSizeChange={(nextSize) => {
          setPage(1);
          setPageSize(nextSize);
        }}
        pageSizeOptions={PAGE_SIZE_OPTIONS}
        rowKey={(row) => getApprovalRecordId(row)}
        onRowClick={(row) => openDetail(row, activeTab === "recycleBin" ? "recycle" : "live")}
        getRowClassName={(row) => {
          const recordId = getApprovalRecordId(row);
          const selected = selectedIds.includes(recordId);

          if (activeTab === "recycleBin") {
            return selected ? "bg-primary/5" : "bg-error/5";
          }

          const mismatch = getApprovalDateTimeMismatch(row);

          return joinClasses(
            getApprovalStatusMeta(row, isJa).rowClassName,
            mismatch.dateMismatch ? "bg-error/5 shadow-[inset_4px_0_0_rgba(239,68,68,0.65)]" : "",
            selected ? "bg-primary/5" : ""
          );
        }}
        renderPageInfo={({ filteredCount, page: current, pageSize: currentPageSize }) => {
          if (!filteredCount) return <span>{isJa ? "0 件のレコード" : "0 records shown"}</span>;
          const start = (current - 1) * currentPageSize + 1;
          const end = Math.min(current * currentPageSize, filteredCount);
          const totalPages = activeTab === "recycleBin" ? binTotalPages : (pagination.totalPages || 1);
          return (
            <span>
              {isJa
                ? `${filteredCount.toLocaleString()} 件中 ${start}-${end} 件を表示 · ${current}/${totalPages} ページ`
                : `${filteredCount.toLocaleString()} records, showing ${start}-${end} · page ${current}/${totalPages}`}
            </span>
          );
        }}
        loadingMessage={activeTab === "recycleBin" ? (isJa ? "ゴミ箱を読み込み中…" : "Loading recycle bin…") : (isJa ? "承認データを読み込み中…" : "Loading approvals…")}
        errorTitle={activeTab === "recycleBin" ? (isJa ? "ゴミ箱の読み込みに失敗しました" : "Could not load recycle bin") : (isJa ? "承認データの読み込みに失敗しました" : "Could not load approvals")}
        emptyTitle={activeTab === "recycleBin" ? (isJa ? "ゴミ箱は空です" : "Recycle bin is empty") : (isJa ? "該当する承認データがありません" : "No matching approvals")}
        emptyMessage={activeTab === "recycleBin" ? (isJa ? "検索条件に一致する削除レコードはありません。" : "No deleted approval records matched the current search.") : (isJa ? "フィルター条件を変更してお試しください。" : "Adjust the filters and try again.")}
        enableColumnResize
        enableColumnReorder
        stickyHeader
        stickyHeaderOffset={0}
        stickyHeaderCellClassName="bg-[var(--surface-subtle)] border-b border-[var(--border)] text-[var(--text-muted)] font-semibold text-xs tracking-[0.04em] uppercase"
        layoutStorageKey={activeTab === "recycleBin" ? "approvals_bin_table" : `approvals_${activeTab}_${viewMode}`}
        className="freya-card overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--surface)] shadow-sm"
        topBarClassName="flex flex-col gap-4 border-b border-[var(--border)] bg-[var(--surface-subtle)] px-5 py-3 md:flex-row md:items-center md:justify-between"
        bottomBarClassName="flex flex-col gap-4 border-t border-[var(--border)] bg-[var(--surface-subtle)] px-5 py-3 md:flex-row md:items-center md:justify-between"
        tableClassName="ui-table-data w-full border-separate border-spacing-0"
        tableViewportClassName="max-h-[68vh] overflow-auto"
      />

      <ApprovalsDetailModal
        open={detailState.open}
        record={detailState.record}
        tabKey={detailState.mode === "recycle" ? detailState.record?.originalCollection || activeTab : activeTab}
        authUser={authUser}
        busy={actionBusy}
        mode={detailState.mode}
        onClose={() => setDetailState({ open: false, record: null, mode: "live" })}
        onApprove={handleApprove}
        onRequestCorrection={handleRequestCorrection}
        onRequestDeletion={handleRequestDelete}
        onOpenEdit={openEditModal}
        onApproveDeleteRequest={handleApproveDeleteRequest}
        onRejectDeleteRequest={handleRejectDeleteRequest}
        onCancelDeleteRequest={handleCancelDeleteRequest}
        onRestore={handleRestore}
        onPermanentDelete={handlePermanentDelete}
      />

      <RecordEditModal
        open={editState.open}
        title={getApprovalRecordTitle(editState.record || {})}
        subtitle={[editState.collectionName, editState.record?.品番, editState.record?.背番号, editState.record?.Date].filter(Boolean).join(" / ") || getApprovalRecordSubtitle(editState.record || {})}
        record={editState.record}
        busy={actionBusy}
        onClose={() => setEditState({ open: false, record: null, collectionName: "" })}
        onSave={handleSaveEdit}
        onSoftDelete={handleSoftDeleteFromEdit}
        canSoftDelete={canSoftDeleteApproval(editState.record || {}, authUser)}
        saveLabel={isJa ? "変更を保存" : "Save Changes"}
        softDeleteLabel={isJa ? "ゴミ箱へ移動" : "Move To Recycle Bin"}
        notePlaceholder="変更理由または削除理由を入力..."
        buildSections={buildApprovalEditSections}
        resolveFieldKind={resolveApprovalEditFieldKind}
        computeDraft={computeApprovalDerivedFields}
        prepareDraft={prepareApprovalEditDraft}
        schemaContext={editState.collectionName}
        hiddenFields={APPROVAL_EDIT_HIDDEN_FIELDS}
        linkedProductPaths={{ partNumberPath: "品番", serialNumberPath: "背番号" }}
        loadLinkedProductOptions={searchApprovalMasterProducts}
        loadFieldPickerOptions={loadApprovalFieldPickerOptions}
      />
    </section>
  );
}