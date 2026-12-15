import { generateDeviceId } from "../../services/customerManagementApi";
import { EmptyNote, Icon } from "./customerUi";
import { inputClass, linkButtonClass } from "./customerHelpers";

/**
 * Edits masterUsers.devices: name, unique ID (generated, read-only), brand.
 * The unique ID is what the device itself uses to log in (e.g. Pi RASPBERRY_ID).
 */
export default function DeviceIdEditor({ devices, onChange, tr }) {
  const update = (index, field, value) => onChange(devices.map((d, i) => (i === index ? { ...d, [field]: value } : d)));
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-muted)]">
          {tr("Devices", "デバイス")}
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
        <EmptyNote>{tr("No devices", "デバイスなし")}</EmptyNote>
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
                <Icon name="close" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
