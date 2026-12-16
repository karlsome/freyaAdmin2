// Row whose NG has no production (Created) in the range to attach to: e.g. inspection NG
// whose lot date has no press record for that 背番号. It still counts as scrap loss.
export default function NoProductionTag({ isJa }) {
  return (
    <span
      className="ml-1.5 inline-flex items-center rounded-[4px] border border-amber-500/30 bg-amber-500/10 px-1.5 py-px text-[10px] font-semibold text-amber-700 dark:text-amber-400"
      title={isJa
        ? "この期間にこの背番号の生産(プレス)記録がないNG（例: ロット日に該当プレス記録がない検査NG）。スクラップ損失には含まれます。"
        : "NG with no production (press) record for this 背番号 in the period, e.g. inspection NG whose lot date has no press record. Still counted as scrap loss."}
    >
      {isJa ? "生産なし" : "no production"}
    </span>
  );
}
