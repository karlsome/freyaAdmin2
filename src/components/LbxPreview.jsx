// Picture of a .lbx label template from the server (drawn in the browser by utils/lbxPreview.js).
import { useEffect, useState } from "react";
import { BASE_URL } from "../services/api";
import { loadLbxPreview } from "../utils/lbxPreview";
import { useLanguage } from "../contexts/LanguageContext";

// thumb: fixed-size frame (gallery cards), the label fitted inside it
export default function LbxPreview({ name, sha, values, className = "", showIssues = false, thumb = false, onInfo }) {
  const { language } = useLanguage();
  const isJa = language === "ja";
  const [state, setState] = useState({ loading: true });
  const valuesKey = JSON.stringify(values || {});

  useEffect(() => {
    let alive = true;
    if (!name) { setState({ loading: false }); return undefined; }
    setState({ loading: true });
    loadLbxPreview(BASE_URL, name, sha, JSON.parse(valuesKey))
      .then((r) => { if (alive) { setState({ loading: false, ...r }); onInfo?.(r); } })
      .catch((e) => { if (alive) setState({ loading: false, error: e.message }); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, sha, valuesKey]);

  if (state.loading) {
    return <div className={`animate-pulse rounded-md bg-surface-variant/40 aspect-[2.2/1] ${className}`} />;
  }
  if (state.error || !state.url) {
    return (
      <div className={`flex items-center justify-center rounded-md border border-dashed border-outline-variant/50 aspect-[2.2/1] text-[11px] text-outline p-2 text-center ${className}`}>
        {state.error ? (isJa ? `プレビューできません (${state.error})` : `No preview (${state.error})`) : "—"}
      </div>
    );
  }
  return (
    <div className={className}>
      {thumb ? (
        <div className="flex items-center justify-center aspect-[2.2/1] rounded-md bg-surface-variant/30 p-1">
          <img src={state.url} alt={name} draggable={false} className="max-w-full max-h-full object-contain border border-outline-variant/40 bg-white" />
        </div>
      ) : (
        <img
          src={state.url}
          alt={name}
          draggable={false}
          className="block max-w-full w-auto h-auto max-h-[340px] rounded-md border border-outline-variant/40 bg-white shadow-sm"
          style={{ aspectRatio: `${state.width} / ${state.height}`, width: state.width >= state.height ? "100%" : "auto" }}
        />
      )}
      {showIssues && (
        state.issues?.length ? (
          <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
            {isJa ? "miniPCでは印刷できません → Smooth Print: " : "miniPC can't print it → Smooth Print: "}{state.issues.join(", ")}
          </p>
        ) : (
          <p className="mt-1 text-[11px] text-emerald-600">{isJa ? "miniPCで印刷できます" : "The miniPC can print it"}</p>
        )
      )}
    </div>
  );
}
