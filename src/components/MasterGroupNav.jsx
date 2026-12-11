import { useEffect, useRef } from "react";
import { useLanguage } from "../contexts/LanguageContext";

// Master DB navigation: a row of group buttons, and under it the tabs of the
// selected group as an underline row. Clicking a group opens the tab last
// used in that group (or its first tab).
export default function MasterGroupNav({ tabs = [], groups = [], activeTab, onSelect, className = "mb-6" }) {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const lastByGroup = useRef({});

  const labelOf = (tab) => (isJa ? (tab.labelJa || tab.label) : (tab.labelEn || tab.label));
  const sections = groups
    .map((group) => ({ group, items: tabs.filter((tab) => tab.group === group.key) }))
    .filter((section) => section.items.length);
  const ungrouped = tabs.filter((tab) => !groups.some((group) => group.key === tab.group));
  if (ungrouped.length) sections.push({ group: { key: "_other", labelJa: "その他", labelEn: "Other" }, items: ungrouped });

  const current = sections.find((section) => section.items.some((tab) => tab.key === activeTab)) || sections[0];

  useEffect(() => {
    if (current) lastByGroup.current[current.group.key] = activeTab;
  }, [current, activeTab]);

  const usable = (tab) => tab && tab.ready !== false && !tab.disabled;
  const select = (tab) => { if (usable(tab) && tab.key !== activeTab) onSelect?.(tab); };
  const openGroup = (section) => {
    const remembered = section.items.find((tab) => tab.key === lastByGroup.current[section.group.key]);
    select(usable(remembered) ? remembered : section.items.find(usable));
  };

  if (!current) return null;

  return (
    <div className={className}>
      <div role="tablist" aria-label={isJa ? "分類" : "Sections"} className="flex flex-wrap gap-1">
        {sections.map((section) => {
          const active = section === current;
          return (
            <button
              key={section.group.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => openGroup(section)}
              className={[
                "inline-flex items-center gap-2 whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-semibold transition-colors duration-150",
                active
                  ? "bg-[var(--text-primary)] text-[var(--surface)]"
                  : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]",
              ].join(" ")}
            >
              {isJa ? section.group.labelJa : section.group.labelEn}
              <span className={`text-xs font-bold ${active ? "opacity-60" : "opacity-50"}`}>{section.items.length}</span>
            </button>
          );
        })}
      </div>

      <div role="tablist" aria-label={isJa ? "マスターデータ" : "Master data"} className="mt-3 flex gap-6 overflow-x-auto border-b border-[var(--border)]">
        {current.items.map((tab) => {
          const active = tab.key === activeTab;
          const isDisabled = !usable(tab);
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              disabled={isDisabled}
              title={isJa ? (tab.descriptionJa || tab.description) : tab.description}
              onClick={() => select(tab)}
              className={[
                "-mb-px inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-1 pb-2.5 pt-1 text-sm font-semibold transition-colors duration-150",
                active
                  ? "border-[var(--freya-blue)] text-[var(--freya-blue)]"
                  : !isDisabled
                    ? "border-transparent text-[var(--text-muted)] hover:border-[var(--border)] hover:text-[var(--text-primary)]"
                    : "cursor-not-allowed border-transparent text-[var(--text-muted)] opacity-40",
              ].join(" ")}
            >
              {tab.icon && (
                <span className="material-symbols-outlined" style={{ fontSize: 18, ...(active ? { fontVariationSettings: "'FILL' 1" } : {}) }}>
                  {tab.icon}
                </span>
              )}
              {labelOf(tab)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
