import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { query } from "../services/api";
import { useLanguage } from "../contexts/LanguageContext";
import MaterialDetailModal from "./MaterialDetailModal";
import MasterProductEditModal from "./MasterProductEditModal";
import SensorDevicePhotoPreviewModal from "./SensorDevicePhotoPreviewModal";
import { BladeInfoModal } from "./BladesWorkspace";
import MasterNcProgramsSection from "./MasterNcProgramsSection";
import MasterLabelTemplateSection from "./MasterLabelTemplateSection";
import useEscapeClose from "../hooks/useEscapeClose";

export default function MasterProductDetailModal({
  record,
  open,
  saving = false,
  uploading = false,
  onClose,
  onSave,
  onUploadImage,
  // readOnly: a peek from another screen (no Edit / upload). layered: opened on top of another modal (record details).
  readOnly = false,
  layered = false,
}) {
  // Escape closes the top-most modal
  useEscapeClose(onClose, Boolean(open && record));
  const { t, language } = useLanguage();
  const isJa = language === "ja";
  const navigate = useNavigate();
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [previewImage, setPreviewImage] = useState(null);
  const [bomNotFoundHinban, setBomNotFoundHinban] = useState(null);
  // Escape closes the top-most modal
  useEscapeClose(() => setBomNotFoundHinban(null), Boolean(bomNotFoundHinban));
  const [isCheckingBom, setIsCheckingBom] = useState(false);
  const fileInputRef = useRef(null);

  const handleShowBom = async (hinban) => {
    if (!hinban) return;
    setIsCheckingBom(true);
    try {
      const res = await query("Sasaki_Coating_MasterDB", "bomMasterDB", { "品番": hinban });
      const list = Array.isArray(res) ? res : res?.data || [];
      if (list.length > 0) {
        navigate(`/masterDB?tab=bomDB&search=${encodeURIComponent(hinban)}`);
      } else {
        setBomNotFoundHinban(hinban);
      }
    } catch (err) {
      console.error("Failed to check BOM existence:", err);
      navigate(`/masterDB?tab=bomDB&search=${encodeURIComponent(hinban)}`);
    } finally {
      setIsCheckingBom(false);
    }
  };

  const handleConfirmCreateBom = () => {
    const target = bomNotFoundHinban;
    setBomNotFoundHinban(null);
    navigate(`/masterDB?tab=bomDB&search=${encodeURIComponent(target)}&createHinban=${encodeURIComponent(target)}`);
  };

  // Linked Material State
  const [linkedMaterials, setLinkedMaterials] = useState([]);
  const [loadingLinked, setLoadingLinked] = useState(false);
  const [activeMaterialModal, setActiveMaterialModal] = useState(null);

  const parseKeys = (str) => {
    if (!str) return [];
    return String(str)
      .split(/[,、\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
  };

  const rawMaterialBackNo = record?.["材料背番号"] || "";
  const rawMaterialHinban = record?.["材料品番"] || "";
  const backNoKeys = parseKeys(rawMaterialBackNo);
  const hinbanKeys = parseKeys(rawMaterialHinban);

  useEffect(() => {
    if (!open || !record) {
      setLinkedMaterials([]);
      return;
    }

    const keysToSearch = backNoKeys.length > 0 ? backNoKeys : hinbanKeys;
    if (keysToSearch.length === 0) {
      setLinkedMaterials([]);
      return;
    }

    let cancelled = false;
    setLoadingLinked(true);

    Promise.all(
      keysToSearch.map(async (key) => {
        const queryFilter = {
          $or: [
            { "品目マスタ.ラベル品番": key },
            { "ラベル品番": key },
            { "品番": key },
            { "品目マスタ.品番": key },
          ],
        };
        try {
          const res = await query("Sasaki_Coating_MasterDB", "materialMasterDB3", queryFilter);
          const data = Array.isArray(res) ? res[0] : res?.data?.[0];
          return { key, material: data || null };
        } catch (err) {
          console.error("Failed to query linked material for key:", key, err);
          return { key, material: null };
        }
      })
    )
      .then((results) => {
        if (cancelled) return;
        setLinkedMaterials(results);
      })
      .finally(() => {
        if (!cancelled) setLoadingLinked(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, record, rawMaterialBackNo, rawMaterialHinban]);

  const [bladeInfo, setBladeInfo] = useState(null);
  const [bladeModalOpen, setBladeModalOpen] = useState(false);

  useEffect(() => {
    if (open && record?.["刃物"]) {
      query("Sasaki_Coating_MasterDB", "NCBladeDB", { name: record["刃物"] })
        .then((res) => {
          const item = Array.isArray(res) ? res[0] : res?.data?.[0];
          setBladeInfo(item || null);
        })
        .catch(() => setBladeInfo(null));
    } else {
      setBladeInfo(null);
    }
    setBladeModalOpen(false);
  }, [open, record]);

  if (!open || !record) return null;

  const resolvedHinbans = linkedMaterials
    .map((item) => item.material?.["品番"] || item.material?.["品目マスタ"]?.["品番"])
    .filter(Boolean);

  const effectiveMaterialHinbanList = hinbanKeys.length > 0
    ? hinbanKeys
    : resolvedHinbans;

  const effectiveMaterialHinbanString = rawMaterialHinban.trim()
    ? rawMaterialHinban
    : resolvedHinbans.join(", ");

  const renderValue = (val) => {
    if (val === null || val === undefined || val === "") return "—";
    return String(val);
  };

  return (
    <>
      {createPortal(
        <div className={`fixed inset-0 ${layered ? "z-[10050]" : "z-[100]"} flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-[fadeIn_0.15s_ease-out]`}>
          <div
            className="bg-surface border border-outline-variant/30 rounded-2xl shadow-2xl w-full max-w-5xl overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-start justify-between p-5 md:p-6 border-b border-outline-variant/30 bg-surface-variant/20">
              <div className="flex-1 pr-4">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[10px] font-bold text-primary bg-primary/10 px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                    {isJa ? "内装品 DB" : "Product Record"}
                  </span>
                  {record["工場"] && (
                    <span className="text-[10px] font-semibold text-on-surface-variant bg-surface-variant/60 border border-outline-variant/30 px-2 py-0.5 rounded-md">
                      {record["工場"]}
                    </span>
                  )}
                  {record["pickingIOT"] && (
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                        String(record["pickingIOT"]).toLowerCase() === "yes"
                          ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/30"
                          : "bg-surface-variant/40 text-outline border-outline-variant/30"
                      }`}
                    >
                      IoT: {String(record["pickingIOT"]).toUpperCase()}
                    </span>
                  )}
                </div>
                <h2 className="text-xl md:text-2xl font-bold text-on-surface tracking-tight">
                  {record["品番"]}
                </h2>
                <p className="text-sm md:text-base text-outline mt-1 flex flex-wrap items-baseline gap-x-2">
                  {record["モデル"] && <span className="font-semibold text-on-surface/80">{record["モデル"]}</span>}
                  {record["背番号"] && <span className="text-primary font-mono font-bold text-base md:text-lg">[{record["背番号"]}]</span>}
                  {record["品名"] && <span>{record["品名"]}</span>}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleShowBom(record["品番"])}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-primary/40 bg-primary/10 px-3.5 py-1.5 text-xs font-bold text-primary hover:bg-primary hover:text-on-primary transition-all active:scale-95 cursor-pointer shadow-xs"
                  title={isJa ? "BOM DBでこの品番を表示" : "Show BOM in BOM DB tab"}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: 16 }}>account_tree</span>
                  <span>{isJa ? "BOMを表示" : "Show BOM"}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-surface-variant/50 text-outline transition-colors cursor-pointer"
                  title={t("ff_close")}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: 24 }}>close</span>
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="p-5 md:p-6 overflow-y-auto flex-1 flex flex-col gap-6">

              {/* Product Image Banner */}
              <div className="relative shrink-0 overflow-hidden rounded-2xl border border-outline-variant/30 bg-surface-variant/15 flex flex-col items-center justify-center min-h-[160px] p-3 group">
                {record.imageURL ? (
                  <div className="relative w-full min-w-0 flex items-center justify-center">
                    <img
                      src={record.imageURL}
                      alt={record["品番"]}
                      className="block w-auto h-auto max-w-full max-h-[200px] object-contain rounded-xl cursor-zoom-in shadow-sm hover:scale-[1.02] transition-transform duration-200"
                      onClick={() =>
                        setPreviewImage({
                          displayName: record["品番"] || "Product Image",
                          eyebrow: "Product Reference Image",
                          subtitle: `${record["モデル"] ? record["モデル"] + " • " : ""}${record["品名"] || ""}`,
                          images: [{ url: record.imageURL, label: record["品番"] || "Product Image" }],
                          activeIndex: 0,
                        })
                      }
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewImage({
                          displayName: record["品番"] || "Product Image",
                          eyebrow: "Product Reference Image",
                          subtitle: `${record["モデル"] ? record["モデル"] + " • " : ""}${record["品名"] || ""}`,
                          images: [{ url: record.imageURL, label: record["品番"] || "Product Image" }],
                          activeIndex: 0,
                        })
                      }
                      className="absolute bottom-2 right-2 flex items-center gap-1 rounded-lg bg-black/60 backdrop-blur-md px-2.5 py-1 text-[11px] font-medium text-white opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: 14 }}>zoom_in</span>
                      <span>{isJa ? "拡大" : "Zoom"}</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-2 text-outline py-8">
                    <span className="material-symbols-outlined opacity-40" style={{ fontSize: 40 }}>image_not_supported</span>
                    <span className="text-xs font-medium">{isJa ? "画像が登録されていません" : "No image uploaded"}</span>
                  </div>
                )}

                {/* Upload Button */}
                {onUploadImage && (
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          onUploadImage(file);
                          e.target.value = "";
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploading}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-outline-variant/40 bg-surface/80 backdrop-blur-md px-3 py-1 text-xs font-semibold text-on-surface hover:bg-surface transition-colors cursor-pointer shadow-xs disabled:opacity-50"
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: 14 }}>
                        {uploading ? "progress_activity" : "upload"}
                      </span>
                      <span>
                        {uploading
                          ? isJa ? "アップロード中…" : "Uploading…"
                          : record.imageURL
                          ? isJa ? "画像を変更" : "Change Image"
                          : isJa ? "画像をアップロード" : "Upload Image"}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {/* 1. Basic Vehicle & Product Identity */}
              <div>
                <div className="text-xs font-bold text-outline mb-3 uppercase tracking-wider flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-primary" style={{ fontSize: 16 }}>directions_car</span>
                  <span>{isJa ? "車両・製品基本情報" : "Vehicle & Product Identity"}</span>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3">
                    <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "品番" : "Part Number"}</span>
                    <span className="font-bold text-sm text-on-surface mt-0.5">{renderValue(record["品番"])}</span>
                  </div>
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3">
                    <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "モデル" : "Car Model"}</span>
                    <span className="font-bold text-sm text-on-surface mt-0.5">{renderValue(record["モデル"])}</span>
                  </div>
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3">
                    <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "背番号" : "Back Number"}</span>
                    <span className="font-bold text-sm text-primary mt-0.5">{renderValue(record["背番号"])}</span>
                  </div>
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3">
                    <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "形状" : "Shape"}</span>
                    <span className="font-medium text-sm text-on-surface mt-0.5">{renderValue(record["形状"])}</span>
                  </div>
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3">
                    <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "R/L" : "Side (R/L)"}</span>
                    <span className="font-bold text-sm text-on-surface mt-0.5">{renderValue(record["R/L"])}</span>
                  </div>
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3">
                    <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "色" : "Color"}</span>
                    <span className="font-medium text-sm text-on-surface mt-0.5">{renderValue(record["色"])}</span>
                  </div>
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3 md:col-span-2">
                    <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "品名" : "Product Name"}</span>
                    <span className="font-medium text-sm text-on-surface mt-0.5">{renderValue(record["品名"])}</span>
                  </div>
                </div>
              </div>

              {/* 2. Manufacturing & Equipment */}
              <div>
                <div className="text-xs font-bold text-outline mb-3 uppercase tracking-wider flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-primary" style={{ fontSize: 16 }}>precision_manufacturing</span>
                  <span>{isJa ? "製造・設備仕様" : "Manufacturing & Equipment"}</span>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3 min-w-0">
                    <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "工場" : "Factory"}</span>
                    <span className="font-semibold text-sm text-on-surface mt-0.5 truncate">{renderValue(record["工場"])}</span>
                  </div>
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3 min-w-0">
                    <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "加工設備" : "Equipment"}</span>
                    <span className="font-semibold text-sm text-primary mt-0.5 truncate">{renderValue(record["加工設備"])}</span>
                  </div>
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3 min-w-0">
                    <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "型番" : "Model No."}</span>
                    <span className="font-semibold text-sm text-on-surface mt-0.5 truncate">{renderValue(record["型番"])}</span>
                  </div>
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3 min-w-0">
                    <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "収容数" : "Pack Qty"}</span>
                    <span className="font-bold text-sm text-on-surface mt-0.5 truncate">{renderValue(record["収容数"])}</span>
                  </div>

                  {/* Feed Pitch (Standard numeric single-slot if not special) */}
                  {(() => {
                    const rawPitch = record["送りピッチ"];
                    const mConfig = record["machineConfig"];
                    const pitchStr = typeof rawPitch === "string" ? rawPitch.trim() : (rawPitch != null ? String(rawPitch) : "");
                    const isSpecial = /([A-Za-z]+)\(([^)]+)\):(\d+)/.test(pitchStr) || (mConfig && typeof mConfig === "object" && Object.keys(mConfig).length > 0);

                    if (!isSpecial) {
                      return (
                        <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3 min-w-0">
                          <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "送りピッチ" : "Feed Pitch"}</span>
                          <span className="font-medium text-sm text-on-surface mt-0.5 break-words">
                            {pitchStr ? `${pitchStr} mm` : "—"}
                          </span>
                        </div>
                      );
                    }
                    return null;
                  })()}

                  <div
                    className={`flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3 min-w-0 ${
                      bladeInfo ? "cursor-pointer text-left transition hover:border-[var(--freya-blue)]/50 hover:bg-[var(--freya-blue)]/5" : ""
                    }`}
                    {...(bladeInfo ? {
                      role: "button",
                      tabIndex: 0,
                      title: isJa ? "刃物情報を表示" : "View blade info",
                      onClick: () => setBladeModalOpen(true),
                      onKeyDown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setBladeModalOpen(true); } },
                    } : {})}
                  >
                    <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "刃物" : "Cutter / Tooling"}</span>
                    <div className="flex items-center gap-2 mt-0.5 min-w-0">
                      {bladeInfo?.imageURL && (
                        <img
                          src={bladeInfo.imageURL}
                          alt={record["刃物"] || ""}
                          className="w-5 h-5 object-contain rounded border border-outline-variant/30 bg-surface shrink-0"
                        />
                      )}
                      <span className={`font-medium text-sm truncate ${bladeInfo ? "text-[var(--freya-blue)]" : "text-on-surface"}`}>{renderValue(record["刃物"])}</span>
                      {bladeInfo && (
                        <span className="material-symbols-outlined ml-auto shrink-0 text-[var(--text-muted)]" style={{ fontSize: 16 }}>open_in_new</span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3 min-w-0">
                    <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "離型紙上/下" : "Release Paper"}</span>
                    <span className="font-medium text-sm text-on-surface mt-0.5 truncate">{renderValue(record["離型紙上/下"])}</span>
                  </div>
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3 min-w-0">
                    <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "秒数 (1pcs何秒)" : "Cycle Sec/pc"}</span>
                    <span className="font-medium text-sm text-on-surface mt-0.5 truncate">{renderValue(record["秒数(1pcs何秒)"])}</span>
                  </div>
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3 min-w-0">
                    <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "取数 (pcPerCycle)" : "Pcs / Cycle"}</span>
                    <span className="font-bold text-sm text-on-surface mt-0.5 truncate">{renderValue(record["pcPerCycle"])}</span>
                  </div>
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3 min-w-0">
                    <span className="text-[10px] font-semibold text-outline uppercase">SRS</span>
                    <span className="font-medium text-sm text-on-surface mt-0.5 truncate">{renderValue(record["SRS"])}</span>
                  </div>
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3 min-w-0">
                    <span className="text-[10px] font-semibold text-outline uppercase">SLIT</span>
                    <span className="font-medium text-sm text-on-surface mt-0.5 truncate">{renderValue(record["SLIT"])}</span>
                  </div>
                </div>

                {/* Special Multi-Machine Feed Pitch Breakdown Card */}
                {(() => {
                  const rawPitch = record["送りピッチ"];
                  const mConfig = record["machineConfig"];
                  const pitchStr = typeof rawPitch === "string" ? rawPitch.trim() : (rawPitch != null ? String(rawPitch) : "");
                  const isSpecial = /([A-Za-z]+)\(([^)]+)\):(\d+)/.test(pitchStr) || (mConfig && typeof mConfig === "object" && Object.keys(mConfig).length > 0);

                  if (!isSpecial) return null;

                  // Parse groups from string or machineConfig
                  const groupRegex = /([A-Za-z]+)\(([^)]+)\):(\d+)/g;
                  let match;
                  const groups = [];
                  while ((match = groupRegex.exec(pitchStr)) !== null) {
                    const prefix = match[1];
                    const nums = match[2].split(",").map((s) => s.trim().padStart(2, "0")).filter(Boolean);
                    const pitch = parseInt(match[3], 10);
                    const firstKey = `${prefix}${nums[0]}`;
                    const pc = mConfig?.[firstKey]?.pcPerCycle ?? record["pcPerCycle"] ?? null;
                    groups.push({ prefix, nums, pitch, pc });
                  }

                  if (groups.length === 0 && mConfig && typeof mConfig === "object") {
                    const map = new Map();
                    for (const [mKey, val] of Object.entries(mConfig)) {
                      const mMatch = mKey.match(/^([A-Za-z]+)(\d+)$/);
                      const prefix = mMatch ? mMatch[1] : "OZNC";
                      const num = mMatch ? mMatch[2].padStart(2, "0") : mKey;
                      const pitch = val?.["送りピッチ"] ?? "";
                      const pc = val?.pcPerCycle ?? record["pcPerCycle"] ?? null;
                      const key = `${prefix}__${pitch}__${pc}`;
                      if (!map.has(key)) map.set(key, { prefix, pitch, pc, nums: [] });
                      map.get(key).nums.push(num);
                    }
                    for (const item of map.values()) groups.push(item);
                  }

                  const totalMachines = groups.reduce((acc, g) => acc + g.nums.length, 0);

                  return (
                    <div className="mt-3 bg-surface-variant/15 border border-outline-variant/30 rounded-2xl p-3.5 flex flex-col gap-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-primary" style={{ fontSize: 16 }}>
                            tune
                          </span>
                          <span className="text-xs font-bold text-on-surface">
                            {isJa ? "送りピッチ・設備個別設定 (Multi-Machine Feed Pitch)" : "Feed Pitch & Equipment Allocation"}
                          </span>
                        </div>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary/10 text-primary font-bold">
                          {totalMachines} {isJa ? "台設定済" : "machines configured"}
                        </span>
                      </div>

                      {/* Groups list */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {groups.map((g, gIdx) => (
                          <div
                            key={gIdx}
                            className="bg-surface border border-outline-variant/30 rounded-xl p-3 flex flex-col gap-2 shadow-2xs"
                          >
                            <div className="flex items-center justify-between border-b border-outline-variant/15 pb-1.5">
                              <div className="flex items-center gap-1.5">
                                <span className="w-4 h-4 rounded-full bg-primary/10 text-primary text-[10px] font-black flex items-center justify-center">
                                  {gIdx + 1}
                                </span>
                                <span className="text-xs font-bold text-on-surface">
                                  {g.prefix} ({g.nums.length} {isJa ? "台" : "units"})
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs font-extrabold text-primary font-mono bg-primary/5 px-2 py-0.5 rounded border border-primary/20">
                                  {g.pitch} mm
                                </span>
                                {g.pc != null && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-variant/30 text-outline font-semibold">
                                    {g.pc} pcs/cyc
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {g.nums.map((num) => (
                                <span
                                  key={num}
                                  className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-primary/10 text-primary"
                                >
                                  {g.prefix}{num}
                                </span>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* 3. Material Specifications with LINK to 材料DB */}
              <div>
                <div className="text-xs font-bold text-outline mb-3 uppercase tracking-wider flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-primary" style={{ fontSize: 16 }}>layers</span>
                    <span>{isJa ? "使用材料情報 (材料DB連携)" : "Material Specs & DB Link"}</span>
                  </div>
                  {(rawMaterialBackNo || rawMaterialHinban) && (
                    <span className="text-[10px] text-primary/80 font-normal">
                      {isJa ? "材料背番号 = 材料DB「ラベル品番」" : "Linked via ラベル品番"}
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-3">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="flex flex-col bg-primary/5 border border-primary/20 rounded-xl p-3">
                      <span className="text-[10px] font-bold text-primary uppercase">{isJa ? "材料名" : "Material"}</span>
                      <span className="font-bold text-sm text-on-surface mt-0.5">{renderValue(record["材料"])}</span>
                    </div>
                    <div className="flex flex-col bg-primary/5 border border-primary/20 rounded-xl p-3">
                      <span className="text-[10px] font-bold text-primary uppercase">{isJa ? "材料背番号 (ラベル品番)" : "Material Back No."}</span>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {backNoKeys.length > 0 ? (
                          backNoKeys.map((k, i) => (
                            <span
                              key={i}
                              className="inline-flex items-center rounded-lg bg-primary/15 border border-primary/30 px-2 py-0.5 font-mono text-xs font-bold text-primary"
                            >
                              {k}
                            </span>
                          ))
                        ) : (
                          <span className="font-mono font-bold text-sm text-primary">
                            {renderValue(record["材料背番号"])}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-col bg-primary/5 border border-primary/20 rounded-xl p-3">
                      <span className="text-[10px] font-bold text-primary uppercase">{isJa ? "材料品番 (構成品番)" : "Material Hinban"}</span>
                      <div className="mt-1 flex flex-col gap-1.5">
                        {effectiveMaterialHinbanList.length > 0 ? (
                          effectiveMaterialHinbanList.map((h, i) => {
                            const matchedBackNo = backNoKeys[i];
                            return (
                              <div
                                key={i}
                                className="flex items-center gap-1.5 bg-surface/90 border border-outline-variant/30 rounded-lg px-2 py-1 shadow-2xs overflow-hidden"
                              >
                                {matchedBackNo && backNoKeys.length > 1 && (
                                  <span className="inline-flex items-center rounded bg-primary/15 border border-primary/30 px-1.5 py-0.2 font-mono text-[10px] font-bold text-primary shrink-0">
                                    {matchedBackNo}
                                  </span>
                                )}
                                <span className="font-mono font-bold text-xs text-on-surface truncate select-all">
                                  {h}
                                </span>
                              </div>
                            );
                          })
                        ) : (
                          <span className="font-mono font-semibold text-sm text-on-surface">
                            {renderValue(record["材料品番"])}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Connected Material DB Action Cards (Single or Multiple) */}
                  {linkedMaterials.length > 0 && (
                    <div className="flex flex-col gap-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-primary uppercase tracking-wide flex items-center gap-1.5">
                          <span className="material-symbols-outlined" style={{ fontSize: 16 }}>inventory_2</span>
                          <span>
                            {isJa
                              ? `連携材料 (材料DB${linkedMaterials.length > 1 ? `・${linkedMaterials.length}件` : ""})`
                              : `Linked Material Records (${linkedMaterials.length})`}
                          </span>
                        </span>
                        {loadingLinked && (
                          <span className="text-[10px] text-primary/70 animate-pulse">
                            {isJa ? "読込中…" : "Loading…"}
                          </span>
                        )}
                      </div>

                      <div className={`grid gap-2.5 ${linkedMaterials.length > 1 ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1"}`}>
                        {linkedMaterials.map((item, idx) => {
                          const mat = item.material;
                          const matImage = mat?.["品目マスタ"]?.["imageURL"] || mat?.["imageURL"];
                          const matHinban = mat?.["品番"] || mat?.["品目マスタ"]?.["品番"] || (isJa ? "未登録" : "Not Found");
                          const matName = mat?.["品目マスタ"]?.["品名"] || mat?.["品名"] || "";
                          const matSpec = mat?.["品目マスタ"]?.["仕様"] || mat?.["仕様"] || "";

                          return (
                            <div
                              key={idx}
                              onClick={() => {
                                if (mat) setActiveMaterialModal(mat);
                              }}
                              className={`group rounded-xl border border-primary/30 bg-primary/10 hover:bg-primary/15 transition-all p-3 flex items-center justify-between shadow-xs active:scale-[0.99] ${
                                mat ? "cursor-pointer" : "cursor-default opacity-80"
                              }`}
                            >
                              <div className="flex items-center gap-3 min-w-0 flex-1 pr-2">
                                {matImage ? (
                                  <div className="h-10 w-10 rounded-lg border border-primary/30 bg-surface/80 flex items-center justify-center p-1 overflow-hidden shrink-0">
                                    <img src={matImage} alt={matHinban} className="h-full w-full object-contain" />
                                  </div>
                                ) : (
                                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary text-on-primary shadow-xs">
                                    <span className="material-symbols-outlined" style={{ fontSize: 20 }}>
                                      inventory_2
                                    </span>
                                  </div>
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="inline-flex items-center rounded-md bg-primary/20 border border-primary/40 px-1.5 py-0.2 font-mono text-[10px] font-bold text-primary">
                                      {item.key}
                                    </span>
                                    <span className="font-mono font-bold text-xs text-on-surface truncate">
                                      {matHinban}
                                    </span>
                                  </div>
                                  {(matName || matSpec) && (
                                    <div className="text-xs text-outline mt-0.5 truncate">
                                      {matName} {matSpec ? `(${matSpec})` : ""}
                                    </div>
                                  )}
                                </div>
                              </div>

                              {mat && (
                                <div className="flex items-center gap-1 text-primary font-bold text-xs group-hover:translate-x-0.5 transition-transform shrink-0">
                                  <span className="hidden sm:inline">{isJa ? "詳細" : "View"}</span>
                                  <span className="material-symbols-outlined" style={{ fontSize: 18 }}>
                                    arrow_forward
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* 4. Pricing, Logistics & Operations */}
              <div>
                <div className="text-xs font-bold text-outline mb-3 uppercase tracking-wider flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-primary" style={{ fontSize: 16 }}>payments</span>
                  <span>{isJa ? "価格・運用・IoT情報" : "Pricing, Logistics & Operations"}</span>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3 md:col-span-2">
                    <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "顧客/納入先" : "Customer / Destination"}</span>
                    <span className="font-semibold text-sm text-on-surface mt-0.5">{renderValue(record["顧客/納入先"])}</span>
                  </div>
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3">
                    <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "個単価 (pricePerPc)" : "Price / Pc"}</span>
                    <span className="font-mono font-bold text-sm text-emerald-600 dark:text-emerald-400 mt-0.5">
                      {record["pricePerPc"] != null && record["pricePerPc"] !== "" ? `¥${record["pricePerPc"]}` : "—"}
                    </span>
                  </div>
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3">
                    <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "箱単価 (pricePerBox)" : "Price / Box"}</span>
                    <span className="font-mono font-bold text-sm text-emerald-600 dark:text-emerald-400 mt-0.5">
                      {record["pricePerBox"] != null && record["pricePerBox"] !== "" ? `¥${record["pricePerBox"]}` : "—"}
                    </span>
                  </div>
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3">
                    <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "カンバン (boardData)" : "Board Data"}</span>
                    <span className="font-mono font-medium text-xs text-on-surface mt-0.5 truncate">{renderValue(record["boardData"])}</span>
                  </div>
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3">
                    <span className="text-[10px] font-semibold text-outline uppercase">{isJa ? "ラベル刻印 (labelMarking)" : "Label Marking"}</span>
                    <span className="font-bold text-sm text-on-surface mt-0.5">{renderValue(record["labelMarking"])}</span>
                  </div>
                  <div className="flex flex-col bg-surface-variant/15 border border-outline-variant/25 rounded-xl p-3 md:col-span-2">
                    <span className="text-[10px] font-semibold text-outline uppercase">QR CODE</span>
                    <span className="font-mono text-xs text-on-surface mt-0.5 truncate">{renderValue(record["QR CODE"])}</span>
                  </div>
                </div>
              </div>

              {/* NC programs for the AOL cutters (non-SCNA items; SCNA has its own NC programs tab) */}
              {record["工場"] !== "SCNA" && record["背番号"] && <MasterNcProgramsSection record={record} onLeave={onClose} />}

              {/* Label template printed by the 小瀬 tablet print button (SCNA uses its own label designer) */}
              {record["工場"] !== "SCNA" && <MasterLabelTemplateSection key={record?._id?.$oid ?? record?._id} record={record} readOnly={readOnly} />}

              {/* 5. Remarks */}
              {record["備考"] && (
                <div className="bg-amber-500/5 border border-amber-500/20 rounded-xl p-4">
                  <div className="text-[10px] font-bold text-amber-700 dark:text-amber-300 uppercase tracking-wider mb-1">
                    {isJa ? "備考 (Remarks)" : "Remarks"}
                  </div>
                  <p className="text-sm text-on-surface whitespace-pre-wrap">{record["備考"]}</p>
                </div>
              )}

            </div>

            {/* Footer */}
            <div className="flex items-center justify-between p-4 border-t border-outline-variant/30 bg-surface-variant/10 text-xs text-outline">
              <span>{isJa ? "表示専用モード" : "Read-only mode."}</span>
              <div className="flex items-center gap-2">
                {readOnly ? (
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-xl border border-outline-variant/50 px-5 py-2 text-xs font-bold text-on-surface hover:bg-surface-variant/40 transition-all cursor-pointer"
                  >
                    {isJa ? "閉じる" : "Close"}
                  </button>
                ) : (
                <button
                  type="button"
                  onClick={() => setEditModalOpen(true)}
                  className="rounded-xl bg-primary px-5 py-2 text-xs font-bold text-on-primary hover:bg-primary/90 transition-all shadow-sm cursor-pointer"
                >
                  {isJa ? "レコードを編集" : "Edit Record"}
                </button>
                )}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Dedicated Edit Modal */}
      {editModalOpen && !readOnly && (
        <MasterProductEditModal
          open={editModalOpen}
          record={{
            ...record,
            材料品番: effectiveMaterialHinbanString || record?.["材料品番"] || ""
          }}
          isNew={false}
          submitting={saving}
          onClose={() => setEditModalOpen(false)}
          onSubmit={(draft) => {
            if (onSave) {
              onSave(draft);
            }
            setEditModalOpen(false);
          }}
          onUploadImage={onUploadImage}
        />
      )}

      {/* Linked Material Detail Modal (nested popup) */}
      {activeMaterialModal && (
        <MaterialDetailModal
          raised={layered}
          modalData={activeMaterialModal}
          onClose={() => setActiveMaterialModal(null)}
        />
      )}

      {/* Blade info popup (from Cutter / Tooling) */}
      {bladeModalOpen && bladeInfo && (
        <BladeInfoModal blade={bladeInfo} onClose={() => setBladeModalOpen(false)} zIndex={layered ? "z-[10060]" : "z-[110]"} />
      )}

      {/* Photo Preview Lightbox */}
      {previewImage && (
        <SensorDevicePhotoPreviewModal
          preview={previewImage}
          onClose={() => setPreviewImage(null)}
          zIndex={layered ? "z-[10070]" : "z-[9999]"}
        />
      )}

      {/* BOM Not Found Confirmation Modal */}
      {bomNotFoundHinban && createPortal(
        <div
          className={`fixed inset-0 ${layered ? "z-[10070]" : "z-[9999]"} flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-[fadeIn_0.15s_ease-out]`}
          onClick={() => setBomNotFoundHinban(null)}
        >
          <div
            className="bg-surface border border-outline-variant/30 rounded-2xl shadow-2xl w-full max-w-md p-6 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
                <span className="material-symbols-outlined" style={{ fontSize: 26 }}>account_tree</span>
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-base font-bold text-on-surface">
                  {isJa ? "BOMデータが見つかりません" : "BOM Not Found"}
                </h3>
                <p className="text-xs text-outline mt-0.5 truncate font-mono font-semibold">
                  {bomNotFoundHinban}
                </p>
              </div>
            </div>

            <p className="text-xs text-on-surface-variant leading-relaxed">
              {isJa
                ? `「${bomNotFoundHinban}」のBOMマスターデータが登録されていません。新しくBOMを作成しますか？`
                : `BOM master data for "${bomNotFoundHinban}" does not exist. Would you like to create a new BOM?`}
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-outline-variant/30">
              <button
                type="button"
                onClick={() => setBomNotFoundHinban(null)}
                className="rounded-xl border border-outline-variant/40 bg-surface px-4 py-2 text-xs font-semibold text-on-surface hover:bg-surface-variant/40 transition-colors cursor-pointer"
              >
                {isJa ? "キャンセル" : "Cancel"}
              </button>
              <button
                type="button"
                onClick={handleConfirmCreateBom}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-on-primary hover:bg-primary/90 transition-all shadow-xs cursor-pointer"
              >
                <span className="material-symbols-outlined" style={{ fontSize: 16 }}>add</span>
                <span>{isJa ? "新規作成" : "Create New"}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
