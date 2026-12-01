import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { query } from "../services/api";
import { useLanguage } from '../contexts/LanguageContext';
import SensorDevicePhotoPreviewModal from './SensorDevicePhotoPreviewModal';
import useEscapeClose from "../hooks/useEscapeClose";

export default function MaterialDetailModal({ modalData, onClose, raised = false }) {
  // Escape closes the top-most modal
  useEscapeClose(onClose, Boolean(modalData));
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const [nestedMaterialData, setNestedMaterialData] = useState(null);
  // Escape closes the top-most modal
  useEscapeClose(() => setNestedMaterialData(null), Boolean(nestedMaterialData));
  const [loadingNested, setLoadingNested] = useState(false);
  const [bomData, setBomData] = useState(modalData?.['BOM'] || null);
  const [previewImage, setPreviewImage] = useState(null);
  const [bomNotFoundHinban, setBomNotFoundHinban] = useState(null);
  // Escape closes the top-most modal
  useEscapeClose(() => setBomNotFoundHinban(null), Boolean(bomNotFoundHinban));

  const mainImageUrl = modalData?.['品目マスタ']?.['imageURL'] || modalData?.['imageURL'] || modalData?.imageURL;

  const handleShowBom = async (hinban) => {
    if (!hinban) return;
    try {
      const res = await query("Sasaki_Coating_MasterDB", "bomMasterDB", { "品番": hinban });
      const list = Array.isArray(res) ? res : res?.data || [];
      if (list.length > 0) {
        navigate(`/masterDB?tab=bomDB&search=${encodeURIComponent(hinban)}`);
      } else {
        setBomNotFoundHinban(hinban);
      }
    } catch (err) {
      console.error("Failed to check BOM:", err);
      navigate(`/masterDB?tab=bomDB&search=${encodeURIComponent(hinban)}`);
    }
  };

  const handleConfirmCreateBom = () => {
    const target = bomNotFoundHinban;
    setBomNotFoundHinban(null);
    navigate(`/masterDB?tab=bomDB&search=${encodeURIComponent(target)}&createHinban=${encodeURIComponent(target)}`);
  };

  useEffect(() => {
    if (modalData && !modalData['BOM'] && modalData['品番']) {
      query("Sasaki_Coating_MasterDB", "bomMasterDB", { "品番": modalData['品番'] })
        .then(res => {
          if (Array.isArray(res) && res.length > 0) {
            setBomData(res[0].BOM);
          } else if (res && res.data && res.data.length > 0) {
            setBomData(res.data[0].BOM);
          }
        })
        .catch(console.error);
    } else if (modalData?.['BOM']) {
      setBomData(modalData['BOM']);
    }
  }, [modalData]);

  async function handleMaterialClick(materialHinban) {
    if (!materialHinban || materialHinban === 'N/A') return;
    setLoadingNested(true);
    try {
      const res = await query("Sasaki_Coating_MasterDB", "materialMasterDB3", { "品番": materialHinban });
      if (Array.isArray(res) && res.length > 0) {
        setNestedMaterialData(res[0]);
      } else if (res && res.data && res.data.length > 0) {
        setNestedMaterialData(res.data[0]);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingNested(false);
    }
  }

  if (!modalData) return null;

  return (
    <>
      {createPortal(
        <div className={`fixed inset-0 ${raised ? "z-[10060]" : "z-[110]"} flex items-center justify-center bg-black/50 backdrop-blur-sm p-4`}>
          <div className="bg-[var(--surface-raised)] border border-[var(--border)] rounded-[12px] shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between p-5 border-b border-[var(--border)] bg-[var(--surface)]">
              <div>
                <h2 className="text-lg font-semibold text-[var(--text-primary)]">{modalData['品番']}</h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">{modalData['品目マスタ']?.['品名'] || modalData['品名']}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleShowBom(modalData['品番'])}
                  className="inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-raised)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--freya-blue)] hover:text-[var(--freya-blue)] transition-colors cursor-pointer"
                  title={language === 'ja' ? 'BOM DBでこの品番を表示' : 'Show BOM in BOM DB tab'}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: 16 }}>account_tree</span>
                  <span>{language === 'ja' ? 'BOMを表示' : 'Show BOM'}</span>
                </button>
                <button 
                  onClick={onClose}
                  className="flex h-7 w-7 items-center justify-center rounded-[6px] hover:bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  title={t('ff_close')}
                >
                  <span className="material-symbols-outlined" style={{fontSize: 20}}>close</span>
                </button>
              </div>
            </div>
            <div className="p-5 overflow-y-auto flex-1 flex flex-col gap-5">
              
              {/* Image Preview if available */}
              {mainImageUrl && (
                <div 
                  onClick={() =>
                    setPreviewImage({
                      displayName: modalData['品番'] || (language === 'ja' ? '材料画像' : 'Material Image'),
                      eyebrow: language === 'ja' ? '材料参考画像' : 'Material Reference Image',
                      subtitle: `${modalData['ラベル品番'] ? modalData['ラベル品番'] + ' • ' : ''}${modalData['品目マスタ']?.['品名'] || modalData['品名'] || ''}`,
                      images: [{ url: mainImageUrl, label: modalData['品番'] || (language === 'ja' ? '材料画像' : 'Material Image') }],
                      activeIndex: 0,
                    })
                  }
                  className="group relative overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--surface)] flex items-center justify-center p-3 cursor-zoom-in hover:border-[var(--border-strong)] transition-all"
                >
                  <img 
                    src={mainImageUrl} 
                    alt={modalData['品番']} 
                    className="max-h-56 w-auto object-contain rounded-[6px] transition-transform duration-200 group-hover:scale-[1.01]" 
                  />
                  <div className="absolute bottom-3 right-3 opacity-0 group-hover:opacity-100 transition-opacity bg-black/70 backdrop-blur-xs text-white rounded-[4px] px-2 py-0.5 text-[11px] font-medium flex items-center gap-1">
                    <span className="material-symbols-outlined" style={{ fontSize: 15 }}>zoom_in</span>
                    <span>{language === 'ja' ? '拡大表示' : 'Zoom'}</span>
                  </div>
                </div>
              )}

              {/* Bom Info - clickable to open material sub-modal */}
              {(() => {
                const bomEntry = bomData?.find(b => b['工程コード'] === 1010);
                const materialHinban = bomEntry?.['構成品番'] || 'N/A';
                const isClickable = materialHinban !== 'N/A';
                return (
                  <button 
                    onClick={() => isClickable && handleMaterialClick(materialHinban)}
                    disabled={!isClickable || loadingNested}
                    className={`w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-3.5 flex items-center justify-between text-left transition-colors ${isClickable ? 'hover:border-[var(--freya-blue)] cursor-pointer' : 'cursor-default'} ${loadingNested ? 'opacity-70' : ''}`}
                  >
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)] mb-0.5">
                        {language === 'ja' ? '構成品番 (原材料)' : 'Material Hinban (BOM)'}
                      </div>
                      <div className="font-semibold text-sm text-[var(--text-primary)]">{materialHinban}</div>
                    </div>
                    {isClickable && (
                      <div className="flex items-center gap-1.5 text-[var(--freya-blue)]">
                        <span className="text-[11px] font-medium bg-[var(--surface-raised)] border border-[var(--border)] px-2 py-0.5 rounded-[4px]">
                          {loadingNested ? t('ff_loading') : t('ff_viewDetails')}
                        </span>
                        <span className="material-symbols-outlined" style={{fontSize: 18}}>
                          {loadingNested ? "hourglass_empty" : "open_in_new"}
                        </span>
                      </div>
                    )}
                  </button>
                );
              })()}

              {/* Resolved Master Codes */}
              {modalData['resolved'] && Object.keys(modalData['resolved']).length > 0 && (
                <div>
                  <div className="text-xs font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)] mb-2.5">
                    {language === 'ja' ? 'マスター解決情報 (Resolved Codes)' : 'Resolved Master Codes'}
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                    {Object.entries(modalData['resolved']).map(([key, val]) => {
                      const displayVal = typeof val === 'object' && val !== null 
                        ? (val.name ? `${val.code != null ? `${val.code} - ` : ''}${val.name}` : (val.code ?? JSON.stringify(val)))
                        : String(val ?? '');
                      return (
                        <div key={key} className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                          <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{key}</span>
                          <span className="font-medium text-xs text-[var(--text-primary)] mt-0.5">{displayVal}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Segments Info */}
              {modalData['品番構造']?.segments && (
                <div>
                  <div className="text-xs font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)] mb-2.5">{t('ff_materialHinbanStructure')}</div>
                  <div className="flex flex-wrap gap-2">
                    {modalData['品番構造'].segments.map((s, i) => {
                       const name = s.name || s['得意先'] || s['入出荷先'];
                       if (!name) return null;
                       return (
                         <div key={i} className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 text-xs">
                           <span className="text-[10px] uppercase tracking-[0.04em] text-[var(--text-muted)]">{s.segment}</span>
                           <span className="font-semibold text-[var(--text-primary)] mt-0.5">{name}</span>
                         </div>
                       );
                    })}
                  </div>
                </div>
              )}

              {/* Process Data */}
              {(() => {
                const process2010 = bomData?.find(b => b['工程コード'] === 2010);
                if (!process2010) return null;
                return (
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)] mb-2.5">{t('ff_processData')} (2010)</div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                      <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                        <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_workTime')}</span>
                        <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{process2010['作業時間'] ?? 'N/A'}</span>
                      </div>
                      <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                        <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_setupTime')}</span>
                        <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{process2010['段取時間'] ?? 'N/A'}</span>
                      </div>
                      <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                        <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_modelNumber')}</span>
                        <span className="font-medium text-xs text-[var(--text-primary)] mt-0.5">{process2010['型番'] ?? 'N/A'}</span>
                      </div>
                      <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                        <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_timeOption')}</span>
                        <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{process2010['時間オプション'] ?? 'N/A'}</span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Master Data Grid */}
              <div>
                <div className="text-xs font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)] mb-2.5">{t('ff_materialMasterInfo')}</div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_labelHinban')}</span>
                    <span className="font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['ラベル品番'] || 'N/A'}</span>
                  </div>
                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_packQty')}</span>
                    <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['梱包数'] || 'N/A'}</span>
                  </div>
                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_prodUnit')}</span>
                    <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['生産単位数'] || 'N/A'}</span>
                  </div>
                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_orderLot')}</span>
                    <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['発注ロット数'] || 'N/A'}</span>
                  </div>
                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_category')}</span>
                    <span className="font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['品目区分'] || 'N/A'}</span>
                  </div>

                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_shippingDest')}</span>
                    <span className="font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['出荷先名'] || 'N/A'}</span>
                  </div>
                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_customerCode')}</span>
                    <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['受注先コード'] || 'N/A'}</span>
                  </div>
                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_drawingNo')}</span>
                    <span className="font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['図番'] || 'N/A'}</span>
                  </div>
                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_specs')}</span>
                    <span className="font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['仕様'] || 'N/A'}</span>
                  </div>

                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_modelNumber')}</span>
                    <span className="font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['型番'] || 'N/A'}</span>
                  </div>
                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_speed')}</span>
                    <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['速度'] || 'N/A'}</span>
                  </div>
                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_lineForm')}</span>
                    <span className="font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['ライン形態'] || 'N/A'}</span>
                  </div>
                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_unwinder')}</span>
                    <span className="font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['繰出機'] || 'N/A'}</span>
                  </div>

                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_adhesive')}</span>
                    <span className="font-medium text-xs text-[var(--text-primary)] mt-0.5">
                      {modalData['品目マスタ']?.['接着剤有無'] === 1 ? t('ff_yes') : modalData['品目マスタ']?.['接着剤有無'] === 2 ? t('ff_no') : modalData['品目マスタ']?.['接着剤有無'] ?? 'N/A'}
                    </span>
                  </div>
                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_cleanliness')}</span>
                    <span className="font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['クリーン度'] || 'N/A'}</span>
                  </div>
                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_dryTemp')}</span>
                    <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['乾燥温度'] || 'N/A'}</span>
                  </div>
                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_rollTemp')}</span>
                    <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['ロール温度'] || 'N/A'}</span>
                  </div>

                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_baseThick')}</span>
                    <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['基材厚'] ?? 'N/A'}</span>
                  </div>
                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_baseWidth')}</span>
                    <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['基材幅'] ?? 'N/A'}</span>
                  </div>
                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_baseLength')}</span>
                    <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['基材長'] ?? 'N/A'}</span>
                  </div>
                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_adhesiveThick')}</span>
                    <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['粘着剤厚'] ?? 'N/A'}</span>
                  </div>
                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_adhesiveWidth')}</span>
                    <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['粘着剤幅'] ?? 'N/A'}</span>
                  </div>
                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_adhesiveLength')}</span>
                    <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['粘着剤長'] ?? 'N/A'}</span>
                  </div>
                  <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_adhesiveRatio')}</span>
                    <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{modalData['品目マスタ']?.['粘着倍率'] || 'N/A'}</span>
                  </div>
                </div>
              </div>

            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Material Sub-Modal (on top of main modal) */}
      {nestedMaterialData && (() => {
        const materialDetail = nestedMaterialData;
        const bomEntry = bomData?.find(b => b['工程コード'] === 1010);
        
        return createPortal(
          <div className={`fixed inset-0 ${raised ? "z-[10065]" : "z-[120]"} flex items-center justify-center bg-black/50 backdrop-blur-sm p-4`} onClick={() => setNestedMaterialData(null)}>
            <div className="bg-[var(--surface-raised)] border border-[var(--border)] rounded-[12px] shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[85vh] animate-[fadeIn_0.15s_ease-out]" onClick={e => e.stopPropagation()}>
              {/* Header */}
              <div className="flex items-center justify-between p-5 border-b border-[var(--border)] bg-[var(--surface)]">
                <div className="flex items-center gap-3">
                  <span className="material-symbols-outlined text-[var(--freya-blue)]" style={{fontSize: 22}}>inventory_2</span>
                  <div>
                    <h3 className="text-lg font-semibold text-[var(--text-primary)]">{materialDetail['品番']}</h3>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">{materialDetail['品目マスタ']?.['品名'] || materialDetail['品名']} — {materialDetail['品目マスタ']?.['仕様'] || materialDetail['仕様']}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleShowBom(materialDetail['品番'])}
                    className="inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-raised)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--freya-blue)] hover:text-[var(--freya-blue)] transition-colors cursor-pointer"
                    title={language === 'ja' ? 'BOM DBでこの品番を表示' : 'Show BOM in BOM DB tab'}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 16 }}>account_tree</span>
                    <span>{language === 'ja' ? 'BOMを表示' : 'Show BOM'}</span>
                  </button>
                  <button 
                    onClick={() => setNestedMaterialData(null)}
                    className="flex h-7 w-7 items-center justify-center rounded-[6px] hover:bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    title={t('ff_close')}
                  >
                    <span className="material-symbols-outlined" style={{fontSize: 20}}>close</span>
                  </button>
                </div>
              </div>
              
              {/* Body */}
              <div className="p-5 overflow-y-auto flex-1 flex flex-col gap-5">
                {/* Nested Material Image */}
                {(() => {
                  const nestedImageUrl = materialDetail?.['品目マスタ']?.['imageURL'] || materialDetail?.['imageURL'] || materialDetail?.imageURL;
                  if (!nestedImageUrl) return null;
                  return (
                    <div 
                      onClick={() =>
                        setPreviewImage({
                          displayName: materialDetail['品番'] || (language === 'ja' ? '材料画像' : 'Material Image'),
                          eyebrow: language === 'ja' ? '材料サブコンポーネント画像' : 'Material Sub-Component Image',
                          subtitle: `${materialDetail['ラベル品番'] ? materialDetail['ラベル品番'] + ' • ' : ''}${materialDetail['品目マスタ']?.['品名'] || materialDetail['品名'] || ''}`,
                          images: [{ url: nestedImageUrl, label: materialDetail['品番'] || (language === 'ja' ? '材料画像' : 'Material Image') }],
                          activeIndex: 0,
                        })
                      }
                      className="group relative overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--surface)] flex items-center justify-center p-3 cursor-zoom-in hover:border-[var(--border-strong)] transition-all"
                    >
                      <img 
                        src={nestedImageUrl} 
                        alt={materialDetail['品番']} 
                        className="max-h-48 w-auto object-contain rounded-[6px] transition-transform duration-200 group-hover:scale-[1.01]" 
                      />
                      <div className="absolute bottom-3 right-3 opacity-0 group-hover:opacity-100 transition-opacity bg-black/70 backdrop-blur-xs text-white rounded-[4px] px-2 py-0.5 text-[11px] font-medium flex items-center gap-1">
                        <span className="material-symbols-outlined" style={{ fontSize: 15 }}>zoom_in</span>
                        <span>{language === 'ja' ? '拡大表示' : 'Zoom'}</span>
                      </div>
                    </div>
                  );
                })()}

                {/* Material Structure */}
                {materialDetail['品番構造']?.segments && (
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)] mb-2.5">{t('ff_materialHinbanStructure')}</div>
                    <div className="flex flex-wrap gap-2">
                      {materialDetail['品番構造'].segments.map((s, i) => {
                        const name = s.name || s['得意先'] || s['入出荷先'];
                        if (!name) return null;
                        return (
                          <div key={i} className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] px-2.5 py-1.5 text-xs">
                            <span className="text-[10px] uppercase tracking-[0.04em] text-[var(--text-muted)]">{s.segment}</span>
                            <span className="font-semibold text-[var(--text-primary)] mt-0.5">{name}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Material Master Data */}
                <div>
                  <div className="text-xs font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)] mb-2.5">{t('ff_materialMaster')}</div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_category')}</span>
                      <span className="font-medium text-xs text-[var(--text-primary)] mt-0.5">{materialDetail['品目マスタ']?.['品目区分'] || 'N/A'}</span>
                    </div>
                    <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_supplier')}</span>
                      <span className="font-medium text-xs text-[var(--text-primary)] mt-0.5">{materialDetail['品目マスタ']?.['手配先コード'] || 'N/A'}</span>
                    </div>
                    <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_prodUnit')}</span>
                      <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{materialDetail['品目マスタ']?.['生産単位数'] || 'N/A'}</span>
                    </div>
                    <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_orderLot')}</span>
                      <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{materialDetail['品目マスタ']?.['発注ロット数'] || 'N/A'}</span>
                    </div>

                    <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_shippingDest')}</span>
                      <span className="font-medium text-xs text-[var(--text-primary)] mt-0.5">{materialDetail['品目マスタ']?.['出荷先名'] || 'N/A'}</span>
                    </div>
                    <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_specs')}</span>
                      <span className="font-medium text-xs text-[var(--text-primary)] mt-0.5">{materialDetail['品目マスタ']?.['仕様'] || 'N/A'}</span>
                    </div>
                    <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_modelNumber')}</span>
                      <span className="font-medium text-xs text-[var(--text-primary)] mt-0.5">{materialDetail['品目マスタ']?.['型番'] || 'N/A'}</span>
                    </div>
                    <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_adhesive')}</span>
                      <span className="font-medium text-xs text-[var(--text-primary)] mt-0.5">
                        {materialDetail['品目マスタ']?.['接着剤有無'] === 1 ? t('ff_yes') : materialDetail['品目マスタ']?.['接着剤有無'] === 2 ? t('ff_no') : materialDetail['品目マスタ']?.['接着剤有無'] ?? 'N/A'}
                      </span>
                    </div>

                    <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_baseThick')}</span>
                      <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{materialDetail['品目マスタ']?.['基材厚'] ?? 'N/A'}</span>
                    </div>
                    <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_baseWidth')}</span>
                      <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{materialDetail['品目マスタ']?.['基材幅'] ?? 'N/A'}</span>
                    </div>
                    <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_baseLength')}</span>
                      <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{materialDetail['品目マスタ']?.['基材長'] ?? 'N/A'}</span>
                    </div>
                    <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_adhesiveThick')}</span>
                      <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{materialDetail['品目マスタ']?.['粘着剤厚'] ?? 'N/A'}</span>
                    </div>
                    <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_adhesiveWidth')}</span>
                      <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{materialDetail['品目マスタ']?.['粘着剤幅'] ?? 'N/A'}</span>
                    </div>
                    <div className="flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-2.5">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_adhesiveLength')}</span>
                      <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{materialDetail['品目マスタ']?.['粘着剤長'] ?? 'N/A'}</span>
                    </div>
                  </div>
                </div>

                {/* BOM Process Info */}
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[6px] p-3">
                  <div className="text-xs font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)] mb-2.5">{t('ff_processData')} (1010)</div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    <div className="flex flex-col">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_processName')}</span>
                      <span className="font-medium text-xs text-[var(--text-primary)] mt-0.5">{bomEntry?.['工程名'] || 'N/A'}</span>
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_setupTime')}</span>
                      <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{bomEntry?.['段取時間'] || 0} {t('ff_minutesShort')}</span>
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_workTime')}</span>
                      <span className="font-mono freya-tabular font-medium text-xs text-[var(--text-primary)] mt-0.5">{bomEntry?.['作業時間'] || 0} sec/cm</span>
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">{t('ff_baseUnit')}</span>
                      <span className="font-medium text-xs text-[var(--text-primary)] mt-0.5">{bomEntry?.['原単位'] || 'N/A'}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body
        );
      })()}

      {/* Reusable Photo Preview Lightbox */}
      {previewImage && (
        <SensorDevicePhotoPreviewModal
          preview={previewImage}
          onClose={() => setPreviewImage(null)}
        />
      )}

      {/* BOM Not Found Confirmation Modal */}
      {bomNotFoundHinban && createPortal(
        <div
          className={`fixed inset-0 ${raised ? "z-[10070]" : "z-[9999]"} flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-[fadeIn_0.15s_ease-out]`}
          onClick={() => setBomNotFoundHinban(null)}
        >
          <div
            className="bg-[var(--surface-raised)] border border-[var(--border)] rounded-[12px] shadow-2xl w-full max-w-md p-5 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-[6px] bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
                <span className="material-symbols-outlined" style={{ fontSize: 22 }}>account_tree</span>
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  {language === 'ja' ? "BOMデータが見つかりません" : "BOM Not Found"}
                </h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5 truncate font-mono">
                  {bomNotFoundHinban}
                </p>
              </div>
            </div>

            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {language === 'ja'
                ? `「${bomNotFoundHinban}」のBOMマスターデータが登録されていません。新しくBOMを作成しますか？`
                : `BOM master data for "${bomNotFoundHinban}" does not exist. Would you like to create a new BOM?`}
            </p>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() => setBomNotFoundHinban(null)}
                className="rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-raised)] transition-colors cursor-pointer"
              >
                {language === 'ja' ? "キャンセル" : "Cancel"}
              </button>
              <button
                type="button"
                onClick={handleConfirmCreateBom}
                className="inline-flex items-center gap-1.5 rounded-[6px] bg-[var(--freya-blue)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--freya-blue-hover)] transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined" style={{ fontSize: 15 }}>add</span>
                <span>{language === 'ja' ? "新規作成" : "Create New"}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}

