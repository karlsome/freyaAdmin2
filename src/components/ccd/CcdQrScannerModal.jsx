import { useEffect, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";

const VIDEO_ID = "ccd-qr-scanner-video";

// Camera QR reader for the sheet label (QR = sheet ID "CCD-yymmdd-nnn"). Calls onCode once and the page closes it.
// Mount only while open: the camera starts on mount and stops on unmount.
export default function CcdQrScannerModal({ ja, onCode, onClose }) {
  const [status, setStatus] = useState({ text: ja ? "カメラを起動中…" : "Starting camera…", error: false });
  const done = useRef(false);
  const onCodeRef = useRef(onCode);
  useEffect(() => { onCodeRef.current = onCode; }, [onCode]);

  useEffect(() => {
    let cancelled = false;
    let scanner = null;
    (async () => {
      try {
        const devices = await Html5Qrcode.getCameras();
        if (cancelled) return;
        if (!devices.length) throw new Error("No camera found");
        const back = devices.find((d) => /back|rear|environment/i.test(d.label || ""));
        scanner = new Html5Qrcode(VIDEO_ID);
        await scanner.start((back || devices[0]).id, { fps: 10, qrbox: { width: 230, height: 230 } }, (text) => {
          if (done.current) return;
          done.current = true;
          onCodeRef.current(String(text || "").trim());
        }, () => {});
        if (cancelled) { await scanner.stop().catch(() => {}); return; }
        setStatus({ text: ja ? "ラベルの QR コードをかざしてください" : "Hold the label's QR code in front of the camera", error: false });
      } catch (e) {
        console.error("CCD QR scanner:", e);
        if (!cancelled) setStatus({ text: ja ? "カメラを使用できません。権限を確認するか、ID を入力してください。" : "Camera unavailable. Check permissions, or type the ID.", error: true });
      }
    })();
    const k = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => {
      cancelled = true;
      window.removeEventListener("keydown", k);
      if (scanner) {
        Promise.resolve(scanner.isScanning ? scanner.stop() : null).catch(() => {})
          .finally(() => { try { scanner.clear(); } catch { /* already cleared */ } });
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="fixed inset-0 z-[210] flex items-center justify-center bg-black/60 p-4" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="freya-card w-full max-w-sm rounded-[12px] border border-[var(--border)] bg-[var(--surface)] shadow-xl">
        <div className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-3">
          <span className="material-symbols-outlined text-[var(--freya-blue)]">qr_code_scanner</span>
          <span className="flex-1 text-sm font-semibold">{ja ? "ラベルの QR を読む" : "Scan sheet label QR"}</span>
          <button type="button" onClick={onClose} className="rounded-[6px] border border-[var(--border)] px-2 py-1 hover:bg-[var(--surface-hover)]">
            <span className="material-symbols-outlined" style={{ fontSize: 16 }}>close</span>
          </button>
        </div>
        <div className="p-4">
          <div id={VIDEO_ID} className="overflow-hidden rounded-[8px] bg-black" style={{ minHeight: 240 }} />
          <p className={`mt-2 text-xs ${status.error ? "text-red-500" : "text-[var(--text-muted)]"}`}>{status.text}</p>
        </div>
      </div>
    </div>
  );
}
