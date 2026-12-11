import { useEffect, useState } from "react";
import { useLanguage } from "../contexts/LanguageContext";

const COLLAPSE_KEY = "masterSideNavCollapsed";

// Grouped vertical menu for the Master DB page. Desktop: sticky left column,
// collapsible to icons only. Below lg: one grouped dropdown above the content.
export default function MasterSideNav({ tabs = [], groups = [], activeTab, onSelect }) {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(COLLAPSE_KEY) === "1"; } catch { return false; }
  });

  const [wide, setWide] = useState(() => typeof window === "undefined" || window.matchMedia("(min-width: 1024px)").matches);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const onChange = () => setWide(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  const labelOf = (tab) => (isJa ? (tab.labelJa || tab.label) : (tab.labelEn || tab.label));
  const groupLabel = (group) => (isJa ? group.labelJa : group.labelEn);
  const sections = groups
    .map((group) => ({ group, items: tabs.filter((tab) => tab.group === group.key) }))
    .filter((section) => section.items.length);
  const ungrouped = tabs.filter((tab) => !groups.some((group) => group.key === tab.group));
  if (ungrouped.length) sections.push({ group: { key: "_other", labelJa: "その他", labelEn: "Other" }, items: ungrouped });

  const select = (tab) => {
    if (!tab || tab.ready === false || tab.disabled) return;
    onSelect?.(tab);
  };
  const toggle = () => {
    setCollapsed((value) => {
      try { localStorage.setItem(COLLAPSE_KEY, value ? "0" : "1"); } catch { /* ignore */ }
      return !value;
    });
  };

  return (
    <>
      {/* Small screens: grouped dropdown */}
      {!wide && (
      <label className="block">
        <span className="sr-only">{isJa ? "マスターデータ" : "Master data"}</span>
        <select
          value={activeTab}
          onChange={(event) => select(tabs.find((tab) => tab.key === event.target.value))}
          className="w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold text-[var(--text-primary)]"
        >
          {sections.map(({ group, items }) => (
            <optgroup key={group.key} label={groupLabel(group)}>
              {items.map((tab) => (
                <option key={tab.key} value={tab.key} disabled={tab.ready === false || tab.disabled}>
                  {labelOf(tab)}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      )}

      {/* Desktop: sticky side menu */}
      {wide && (
      <nav
        aria-label={isJa ? "マスターデータ" : "Master data"}
        className={`sticky top-0 shrink-0 self-start ${collapsed ? "w-14" : "w-56"} transition-[width] duration-150`}
      >
        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] py-2 shadow-xs">
          {sections.map(({ group, items }, index) => (
            <div key={group.key} className={index > 0 ? "mt-1 border-t border-[var(--border)] pt-1" : ""}>
              {!collapsed && (
                <div className="px-4 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  {groupLabel(group)}
                </div>
              )}
              <ul className="px-2">
                {items.map((tab) => {
                  const active = tab.key === activeTab;
                  const isDisabled = tab.ready === false || tab.disabled;
                  return (
                    <li key={tab.key}>
                      <button
                        type="button"
                        aria-current={active ? "page" : undefined}
                        disabled={isDisabled}
                        title={collapsed ? labelOf(tab) : (isJa ? (tab.descriptionJa || tab.description) : tab.description)}
                        onClick={() => select(tab)}
                        className={[
                          "relative flex w-full items-center gap-2.5 rounded-[6px] py-2 text-left text-[13px] font-semibold transition-colors duration-150",
                          collapsed ? "justify-center px-0" : "px-2.5",
                          active
                            ? "bg-[var(--freya-blue-subtle)] text-[var(--freya-blue)]"
                            : !isDisabled
                              ? "text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                              : "cursor-not-allowed text-[var(--text-muted)] opacity-40",
                        ].join(" ")}
                      >
                        {active && <span className="absolute -left-2 top-1.5 bottom-1.5 w-[3px] rounded-r bg-[var(--freya-blue)]" />}
                        {tab.icon && (
                          <span
                            className="material-symbols-outlined shrink-0"
                            style={{ fontSize: 18, ...(active ? { fontVariationSettings: "'FILL' 1" } : {}) }}
                          >
                            {tab.icon}
                          </span>
                        )}
                        {!collapsed && <span className="truncate">{labelOf(tab)}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <div className="mt-1 border-t border-[var(--border)] px-2 pt-1">
            <button
              type="button"
              onClick={toggle}
              title={collapsed ? (isJa ? "メニューを広げる" : "Expand menu") : (isJa ? "メニューをたたむ" : "Collapse menu")}
              className={`flex w-full items-center gap-2.5 rounded-[6px] py-2 text-xs font-semibold text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] ${collapsed ? "justify-center" : "px-2.5"}`}
            >
              <span className="material-symbols-outlined" style={{ fontSize: 18 }}>
                {collapsed ? "left_panel_open" : "left_panel_close"}
              </span>
              {!collapsed && <span>{isJa ? "たたむ" : "Collapse"}</span>}
            </button>
          </div>
        </div>
      </nav>
      )}
    </>
  );
}
