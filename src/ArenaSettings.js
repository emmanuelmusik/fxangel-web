import React, { useState, useEffect, useCallback } from "react";
import AngelIcon from "./AngelIcon";

// ─── ARENA SETTINGS ───────────────────────────────────────────────────────────
// Locked panel on the Settings screen. Changes are sent to /api/arena/settings;
// the backend checks the password, enforces hard limits and saves the values.
// New values apply to the NEXT trade, never to trades that are already open.

const MONO = "'Space Mono', monospace";
const GREEN = "#00e5a0";
const RED = "#ff4757";
const AMBER = "#ffa502";
const PURPLE = "#a371f7";
const PW_KEY = "fxangel_settings_pw";

const MODEL_ORDER = ["claude", "grok", "gemini", "openai", "eljireh", "emmanuel", "enoch"];
const MODEL_COLORS = { claude: "#e8a05a", grok: "#c9d1d9", gemini: "#6ea8ff", openai: "#b583ff", eljireh: "#ff7eb6", emmanuel: "#f5c542", enoch: "#58d68d" };
const MODEL_SUGGESTIONS = {
  anthropic: ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5", "claude-fable-5-1", "claude-fable-5-2"],
  xai: ["grok-4-fast"],
  gemini: ["gemini-2.5-flash", "gemini-3.8-flash"],
  openai: ["gpt-5-mini"],
};
const NUM_FIELDS = [
  ["marginUsd", "Margin ($)"],
  ["leverage", "Leverage (x)"],
  ["slMinPct", "SL min (%)"],
  ["slMaxPct", "SL max (%)"],
  ["tpMinPct", "TP min (%)"],
  ["tpMaxPct", "TP max (%)"],
  ["pairLossPct", "Pair daily loss stop (% of margin)"],
  ["accountLossPct", "Account daily loss stop (% of balance, 0 = off)"],
];

const BASE_ORDER = ["BTCUSDT", "ETHUSDT", "DOGEUSDT", "BNBUSDT", "ADAUSDT", "SOLUSDT", "XRPUSDT", "LTCUSDT", "AVAXUSDT"];
const BASE_FIELDS = [
  ["tradeUsd", "Margin ($)"],
  ["leverage", "Leverage (x)"],
  ["slUsd", "SL ($)"],
  ["tpUsd", "TP ($)"],
];
const FEE_SIDE = 0.0005;   // Binance taker fee per side, same figure the bot uses for break-even

const card = { background: "#0d1117", border: "1px solid #21262d", borderRadius: 12, padding: 14, marginBottom: 12 };
const label = { color: "#8b949e", fontSize: 9, fontFamily: MONO, marginBottom: 4 };
const input = {
  width: "100%", padding: "8px 10px", background: "#010409", border: "1px solid #21262d",
  borderRadius: 8, color: "#fff", fontFamily: MONO, fontSize: 12, boxSizing: "border-box", colorScheme: "dark",
};
const btn = (color, solid) => ({
  padding: "9px 14px", borderRadius: 10, cursor: "pointer", fontFamily: MONO, fontSize: 11, fontWeight: 700,
  background: solid ? color : `${color}15`, border: `1px solid ${solid ? color : color + "50"}`, color: solid ? "#010409" : color,
});

// minutes after 00:00 UTC <-> "HH:MM" in GMT+1
const utcMinToG = (m) => { const x = (m + 60) % 1440; return String(Math.floor(x / 60)).padStart(2, "0") + ":" + String(x % 60).padStart(2, "0"); };
const gToUtcMin = (t) => { const [h, m] = String(t).split(":").map(Number); return Number.isFinite(h) && Number.isFinite(m) ? ((h * 60 + m - 60) % 1440 + 1440) % 1440 : NaN; };
const hh = (h) => String(((h % 24) + 24) % 24).padStart(2, "0") + ":00";

function toForm(d) {
  const models = {};
  for (const k of MODEL_ORDER) {
    const m = d.models[k];
    if (!m) continue;
    models[k] = {
      enabled: !!m.enabled, modelId: m.modelId || "", pairs: [...(m.pairs || [])],
      marginUsd: String(m.marginUsd), leverage: String(m.leverage),
      slMinPct: String(m.slMinPct), slMaxPct: String(m.slMaxPct),
      tpMinPct: String(m.tpMinPct), tpMaxPct: String(m.tpMaxPct),
      pairLossPct: String(m.pairLossPct ?? 100), accountLossPct: String(m.accountLossPct ?? 0),
      copySource: m.copySource || "", copyStartUsd: String(m.copyStartUsd ?? 25), copyMarginUsd: String(m.copyMarginUsd ?? 2.5),
      copyLeverage: String(m.copyLeverage ?? 75), copyMaxOpen: String(m.copyMaxOpen ?? 0),
    };
  }
  const baseline = {};
  for (const sym of BASE_ORDER) {
    const b = (d.baseline || {})[sym];
    if (!b) continue;
    const nom = b.tradeUsd * b.leverage;
    const r2 = (n) => String(Math.round(n * 100) / 100);
    baseline[sym] = {
      trading: !b.paused, tradeUsd: String(b.tradeUsd), leverage: String(b.leverage),
      pctMode: b.slPct != null,
      slUsd: r2(b.slUsd), tpUsd: r2(b.tpUsd),
      slPct: b.slPct != null ? String(b.slPct) : r2(b.slUsd / nom * 100),
      tpPct: b.tpPct != null ? String(b.tpPct) : r2(b.tpUsd / nom * 100),
    };
  }
  const g = d.global;
  const allDay = g.entryFromUtc === 0 && g.entryUntilUtc === 24;
  return {
    models,
    baseline,
    allDay,
    fromG: (g.entryFromUtc + 1) % 24,                 // GMT+1 hour entries start
    untilG: ((g.entryUntilUtc + 1 - 1) % 24) + 1,     // GMT+1 hour entries stop (1-24)
    sunday: !!g.sundayBlock,
    compact: !!g.compactSnapshot,
    baseLossPair: String(g.baselinePairLossPct ?? 100), baseLossAcct: String(g.baselineAccountLossPct ?? 0),
    closeOn: g.autoCloseUtcMin != null, closeAt: utcMinToG(g.autoCloseUtcMin ?? 840),   // default shown: 15:00 GMT+1
    emailAt: utcMinToG(g.dailyEmailUtcMin ?? 1320),
    pairs: [...g.arenaPairs],
  };
}

export default function ArenaSettings({ apiBase, onUnlockChange }) {
  const [pw, setPw] = useState(() => { try { return sessionStorage.getItem(PW_KEY) || ""; } catch { return ""; } });
  const [unlocked, setUnlocked] = useState(false);
  useEffect(() => {
    if (onUnlockChange) onUnlockChange(unlocked);
    return () => { if (onUnlockChange) onUnlockChange(false); };
  }, [unlocked, onUnlockChange]);
  const [typed, setTyped] = useState("");
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState(null);       // { ok, text }
  const [busy, setBusy] = useState(false);
  const [baseOpen, setBaseOpen] = useState(false);   // Baseline card folded by default

  const post = useCallback(async (path, body) => {
    const r = await fetch(`${apiBase}/api/arena${path}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    let j = {};
    try { j = await r.json(); } catch { /* keep {} */ }
    return { status: r.status, body: j };
  }, [apiBase]);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`${apiBase}/api/arena/settings`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      setData(d); setForm(toForm(d));
    } catch (e) { setMsg({ ok: false, text: `Could not load settings (${e.message})` }); }
  }, [apiBase]);

  // a saved password from this browser session unlocks automatically
  useEffect(() => {
    if (!pw) return;
    (async () => {
      const r = await post("/settings/login", { password: pw });
      if (r.status === 200) { setUnlocked(true); load(); }
      else { try { sessionStorage.removeItem(PW_KEY); } catch { /* ignore */ } setPw(""); }
    })();
  }, []);

  const unlock = async () => {
    setBusy(true); setMsg(null);
    const r = await post("/settings/login", { password: typed });
    setBusy(false);
    if (r.status === 200) {
      try { sessionStorage.setItem(PW_KEY, typed); } catch { /* ignore */ }
      setPw(typed); setTyped(""); setUnlocked(true); load();
    } else {
      setMsg({ ok: false, text: r.body.error || "Could not unlock" });
    }
  };

  const lock = () => {
    try { sessionStorage.removeItem(PW_KEY); } catch { /* ignore */ }
    setPw(""); setUnlocked(false); setData(null); setForm(null); setMsg(null);
  };

  const setModel = (k, f, v) => setForm((s) => ({ ...s, models: { ...s.models, [k]: { ...s.models[k], [f]: v } } }));

  // switch a coin between fixed dollars and fixed percent, carrying the current numbers across
  const setBaseMode = (sym, pctMode) => setForm((s) => {
    const f = s.baseline[sym];
    if (!!f.pctMode === pctMode) return s;
    const nom = parseFloat(f.tradeUsd) * parseFloat(f.leverage);
    const r2 = (n) => String(Math.round(n * 100) / 100);
    const next = { ...f, pctMode };
    if (Number.isFinite(nom) && nom > 0) {
      if (pctMode) { next.slPct = r2(parseFloat(f.slUsd) / nom * 100); next.tpPct = r2(parseFloat(f.tpUsd) / nom * 100); }
      else { next.slUsd = r2(parseFloat(f.slPct) * nom / 100); next.tpUsd = r2(parseFloat(f.tpPct) * nom / 100); }
    }
    return { ...s, baseline: { ...s.baseline, [sym]: next } };
  });
  const setBase = (sym, f, v) => setForm((s) => ({ ...s, baseline: { ...s.baseline, [sym]: { ...s.baseline[sym], [f]: v } } }));

  // only what the user actually changed
  const buildPatch = () => {
    const patch = { models: {}, global: {}, baseline: {} };
    for (const sym of BASE_ORDER) {
      const cur = (data.baseline || {})[sym], f = form.baseline[sym];
      if (!cur || !f) continue;
      const p = {};
      if (f.trading !== !cur.paused) p.paused = !f.trading;
      const pctNow = cur.slPct != null;
      for (const [name] of BASE_FIELDS) {
        if (f.pctMode && (name === "slUsd" || name === "tpUsd")) continue;   // percent mode: dollars follow the size
        if (!f.pctMode && pctNow && (name === "slUsd" || name === "tpUsd")) continue;   // set explicitly below
        const n = parseFloat(f[name]);
        if (n !== cur[name]) p[name] = Number.isFinite(n) ? n : f[name];
      }
      if (f.pctMode) {
        for (const name of ["slPct", "tpPct"]) {
          const n = parseFloat(f[name]);
          if (!pctNow || n !== cur[name]) p[name] = Number.isFinite(n) ? n : f[name];
        }
      } else if (pctNow) {
        p.slPct = null; p.tpPct = null;                                      // back to fixed dollars
        for (const name of ["slUsd", "tpUsd"]) { const n = parseFloat(f[name]); p[name] = Number.isFinite(n) ? n : f[name]; }
      }
      if (Object.keys(p).length) patch.baseline[sym] = p;
    }
    for (const k of MODEL_ORDER) {
      const cur = data.models[k], f = form.models[k];
      if (!cur || !f) continue;
      const p = {};
      if (f.enabled !== !!cur.enabled) p.enabled = f.enabled;
      if (f.modelId.trim() && f.modelId.trim() !== cur.modelId) p.modelId = f.modelId.trim();
      for (const [name] of NUM_FIELDS) {
        const n = parseFloat(f[name]);
        if (n !== cur[name]) p[name] = Number.isFinite(n) ? n : f[name];
      }
      if (k === "eljireh") {                                                    // copier settings
        if ((f.copySource || "") !== (cur.copySource || "")) p.copySource = f.copySource || "";
        for (const name of ["copyStartUsd", "copyMarginUsd", "copyLeverage", "copyMaxOpen"]) {
          const n = parseFloat(f[name]);
          if (n !== cur[name]) p[name] = Number.isFinite(n) ? n : f[name];
        }
      }
      const curP = [...(cur.pairs || [])].sort().join(","), selP = [...f.pairs].sort().join(",");
      if (curP !== selP) {
        const globP = [...data.global.arenaPairs].sort().join(",");
        p.pairs = selP === globP ? null : f.pairs;      // same as the global list = follow it again
      }
      if (Object.keys(p).length) patch.models[k] = p;
    }
    const g = data.global;
    let from, until;
    if (form.allDay) { from = 0; until = 24; }
    else { from = (form.fromG + 23) % 24; until = (form.untilG + 23) % 24 }
    if (from !== g.entryFromUtc) patch.global.entryFromUtc = from;
    if (until !== g.entryUntilUtc) patch.global.entryUntilUtc = until;
    if (form.sunday !== g.sundayBlock) patch.global.sundayBlock = form.sunday;
    if (form.compact !== !!g.compactSnapshot) patch.global.compactSnapshot = form.compact;
    for (const [fk, gk, dflt] of [["baseLossPair", "baselinePairLossPct", 100], ["baseLossAcct", "baselineAccountLossPct", 0]]) {
      const n = parseFloat(form[fk]);
      if (n !== (g[gk] ?? dflt)) patch.global[gk] = Number.isFinite(n) ? n : form[fk];
    }
    const curClose = g.autoCloseUtcMin ?? null, newClose = form.closeOn ? gToUtcMin(form.closeAt) : null;
    if (form.closeOn && !Number.isFinite(newClose)) throw new Error("Choose a valid close time");
    if (newClose !== curClose) patch.global.autoCloseUtcMin = newClose;
    const newEmail = gToUtcMin(form.emailAt);
    if (!Number.isFinite(newEmail)) throw new Error("Choose a valid email time");
    if (newEmail !== (g.dailyEmailUtcMin ?? 1320)) patch.global.dailyEmailUtcMin = newEmail;
    const a = [...form.pairs].sort().join(","), b = [...g.arenaPairs].sort().join(",");
    if (a !== b) patch.global.arenaPairs = form.pairs;
    return patch;
  };

  const save = async (patchOverride) => {
    setMsg(null);
    if (!patchOverride && !form.allDay && form.fromG === form.untilG) {
      setMsg({ ok: false, text: "Start and end hour are the same. Tick 'Allow all day' or pick different hours." });
      return;
    }
    let patch;
    try { patch = patchOverride || buildPatch(); } catch (e) { setMsg({ ok: false, text: e.message }); return; }
    if (!Object.keys(patch.models || {}).length && !Object.keys(patch.global || {}).length && !Object.keys(patch.baseline || {}).length) {
      setMsg({ ok: true, text: "Nothing changed." }); return;
    }
    setBusy(true);
    const r = await post("/settings", { password: pw, patch });
    setBusy(false);
    if (r.status === 200) {
      setData(r.body); setForm(toForm(r.body));
      setMsg({ ok: true, text: "Saved. New values apply from the next trade; open trades are not touched." });
    } else if (r.status === 403) {
      lock(); setMsg({ ok: false, text: "Password no longer accepted — unlock again." });
    } else {
      setMsg({ ok: false, text: r.body.error || `Save failed (HTTP ${r.status})` });
    }
  };

  const resetModel = (k) => {
    if (!window.confirm(`Reset ${data.models[k].label} to its default settings?`)) return;
    save({ models: { [k]: { enabled: null, modelId: null, marginUsd: null, leverage: null, slMinPct: null, slMaxPct: null, tpMinPct: null, tpMaxPct: null, pairLossPct: null, accountLossPct: null, pairs: null, ...(k === "eljireh" ? { copySource: null, copyStartUsd: null, copyMarginUsd: null, copyLeverage: null, copyMaxOpen: null } : {}) } }, global: {} });
  };

  const resetBase = (sym) => {
    if (!window.confirm(`Reset ${data.baseline[sym].pair} baseline rules to the defaults?`)) return;
    save({ models: {}, global: {}, baseline: { [sym]: { tradeUsd: null, leverage: null, slUsd: null, tpUsd: null, paused: null } } });
  };

  // ─── locked ───
  if (!unlocked) {
    return (
      <div style={card}>
        <div style={{ color: "#fff", fontSize: 13, fontWeight: 600, marginBottom: 4 }}>🔒 Trading Settings</div>
        <div style={{ color: "#8b949e", fontSize: 10, fontFamily: MONO, marginBottom: 10 }}>
          Margin, leverage, SL/TP limits, models, trading hours. Enter the password to open.
        </div>
        <input
          type="password" value={typed} placeholder="Password" autoComplete="current-password"
          onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === "Enter" && unlock()}
          style={{ ...input, marginBottom: 10 }}
        />
        <button onClick={unlock} disabled={busy || !typed} style={{ ...btn(GREEN, true), opacity: busy || !typed ? 0.5 : 1 }}>
          {busy ? "Checking…" : "Unlock"}
        </button>
        {msg && <div style={{ color: msg.ok ? GREEN : RED, fontSize: 10, fontFamily: MONO, marginTop: 10 }}>{msg.text}</div>}
      </div>
    );
  }

  if (!form || !data) {
    return <div style={card}><div style={{ color: "#8b949e", fontSize: 11, fontFamily: MONO }}>Loading settings…{msg ? ` ${msg.text}` : ""}</div></div>;
  }

  const levMax = data.bounds.leverage[1];
  const gate = data.gateNow;

  return (
    <div>
      <div style={{ ...card, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <div style={{ color: "#fff", fontSize: 13, fontWeight: 600 }}>🔓 Trading Settings</div>
          <div style={{ color: gate?.blocked ? AMBER : GREEN, fontSize: 10, fontFamily: MONO, marginTop: 4 }}>
            {gate?.blocked ? `Entries paused now: ${gate.reason}` : "Entries allowed right now"}
          </div>
        </div>
        <button onClick={lock} style={btn("#8b949e")}>Lock</button>
      </div>

      {!data.freeRisk && (
        <div style={{ ...card, borderColor: AMBER, color: AMBER, fontSize: 10, fontFamily: MONO }}>
          ARENA_FREE_RISK is switched off on the server, so the models use the fixed per-pair rules and the margin, leverage and SL/TP boxes below have no effect.
        </div>
      )}

      <div className="fx-masonry">
      {/* per model */}
      {MODEL_ORDER.map((k) => {
        const m = data.models[k], f = form.models[k];
        if (!m || !f) return null;
        const c = MODEL_COLORS[k];
        const margin = parseFloat(f.marginUsd), lev = parseFloat(f.leverage);
        const notional = Number.isFinite(margin) && Number.isFinite(lev) ? margin * lev : null;
        const btcMargin = Number.isFinite(lev) && lev > 0 ? Math.max(margin || 0, Math.ceil((105 / lev) * 100) / 100) : null;
        const listId = `models-${k}`;
        return (
          <div key={k} style={{ ...card, borderLeft: `3px solid ${c}`, background: `linear-gradient(90deg, #0d1117f2 0%, #0d1117e6 45%, #0d111799 100%), url(/angels/${k}-bg.png) right center / auto 100% no-repeat, #0d1117` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <AngelIcon k={k} size={30} />
                <span style={{ color: c, fontFamily: MONO, fontSize: 13, fontWeight: 700 }}>{m.label}</span>
                {!m.keyPresent && <span style={{ color: AMBER, fontSize: 9, fontFamily: MONO, marginLeft: 8 }}>no API key on server</span>}
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 6, color: f.enabled ? GREEN : "#8b949e", fontFamily: MONO, fontSize: 10, cursor: "pointer" }}>
                <input type="checkbox" checked={f.enabled} onChange={(e) => setModel(k, "enabled", e.target.checked)} />
                {f.enabled ? "Trading" : "Paused"}
              </label>
            </div>

            <div style={label}>MODEL ID</div>
            <input
              style={{ ...input, marginBottom: 10, ...(k === "emmanuel" ? { opacity: 0.6 } : {}) }} value={f.modelId} list={listId}
              disabled={k === "emmanuel"} title={k === "emmanuel" ? "Emmanuel uses Gemini to scout and Fable to judge; set via Railway variables" : undefined}
              onChange={(e) => setModel(k, "modelId", e.target.value)}
            />
            <datalist id={listId}>{(MODEL_SUGGESTIONS[m.provider] || []).map((s) => <option key={s} value={s} />)}</datalist>

            {k === "eljireh" && (() => {
              const cs = m.copier || {};
              const srcName = { claude: "Michael", grok: "Gabriel", openai: "Uriel", emmanuel: "Emmanuel" };
              const mg = parseFloat(f.copyMarginUsd), cl = parseFloat(f.copyLeverage);
              const on = !!f.copySource;
              return (
                <div style={{ border: `1px solid ${on ? c : "#21262d"}`, borderRadius: 10, padding: 10, marginBottom: 10, background: on ? "#ff7eb610" : "transparent" }}>
                  <div style={{ color: c, fontFamily: MONO, fontSize: 11, fontWeight: 700, marginBottom: 6 }}>COPY AN ANGEL</div>
                  <div style={label}>COPY WHICH ANGEL</div>
                  <select style={{ ...input, marginBottom: 8 }} value={f.copySource} onChange={(e) => setModel(k, "copySource", e.target.value)}>
                    <option value="">Off — Eljireh judges signals himself</option>
                    {Object.entries(srcName).map(([key, nm]) => <option key={key} value={key}>Copy {nm}</option>)}
                  </select>
                  {on && (
                    <>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 6 }}>
                        <div>
                          <div style={label}>START BALANCE ($)</div>
                          <input style={input} inputMode="decimal" value={f.copyStartUsd} onChange={(e) => setModel(k, "copyStartUsd", e.target.value)} />
                        </div>
                        <div>
                          <div style={label}>START MARGIN ($)</div>
                          <input style={input} inputMode="decimal" value={f.copyMarginUsd} onChange={(e) => setModel(k, "copyMarginUsd", e.target.value)} />
                        </div>
                        <div>
                          <div style={label}>COPY LEVERAGE (x)</div>
                          <input style={input} inputMode="numeric" value={f.copyLeverage} onChange={(e) => setModel(k, "copyLeverage", e.target.value)} />
                        </div>
                        <div>
                          <div style={label}>MOST OPEN COPIES</div>
                          <select style={input} value={String(parseFloat(f.copyMaxOpen) || 0)} onChange={(e) => setModel(k, "copyMaxOpen", e.target.value)}>
                            <option value="0">All (no limit)</option>
                            {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => <option key={n} value={String(n)}>{n}</option>)}
                          </select>
                        </div>
                      </div>
                      <div style={{ color: "#8b949e", fontSize: 10, fontFamily: MONO, lineHeight: 1.5 }}>
                        Copies {srcName[f.copySource]}'s trades with the same stop and target prices. Starts at ${f.copyStartUsd} with a fixed margin of ${f.copyMarginUsd} × {f.copyLeverage}x
                        {Number.isFinite(mg) && Number.isFinite(cl) ? ` = about $${Math.round(mg * cl)} per trade` : ""}. The margin doubles each time the balance plus profit doubles, and steps back down after losses.
                        Binance may cap some coins below {f.copyLeverage}x; the bot then uses the coin's real cap.
                      </div>
                      {cs.active != null && (
                        <div style={{ color: cs.active ? GREEN : AMBER, fontSize: 10, fontFamily: MONO, marginTop: 6 }}>
                          {cs.active ? "Copying" : "Saved, not active yet"} · balance ${cs.equity} (P&L {cs.pnl >= 0 ? "+" : ""}${cs.pnl}) · step ${cs.stepUsd} · next margin ${cs.nextMarginUsd} · {cs.copiedTrades} copied trades{cs.open?.length ? ` · open: ${cs.open.join(", ")}` : ""}
                        </div>
                      )}
                    </>
                  )}
                  {!on && <div style={{ color: "#8b949e", fontSize: 10, fontFamily: MONO }}>Off. Pick an Angel to turn Eljireh into its copier. Eljireh then stops using his own model (no API cost).</div>}
                </div>
              );
            })()}

            <div style={label}>COINS {m.label.toUpperCase()} TRADES</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
              {data.allowedPairs.map((p) => {
                const on = f.pairs.includes(p);
                return (
                  <button key={p} onClick={() => setModel(k, "pairs", on ? f.pairs.filter((x) => x !== p) : [...f.pairs, p])}
                    style={{
                      padding: "6px 9px", borderRadius: 10, cursor: "pointer", fontFamily: MONO, fontSize: 10, fontWeight: 700,
                      background: on ? `${c}20` : "#010409", border: `1px solid ${on ? c : "#21262d"}`, color: on ? c : "#8b949e",
                    }}>{p.replace("/USD", "")}</button>
                );
              })}
            </div>
            <div style={{ color: "#8b949e", fontSize: 9, fontFamily: MONO, marginBottom: 10, lineHeight: 1.5 }}>
              {[...f.pairs].sort().join(",") === [...form.pairs].sort().join(",")
                ? "Same as the global list below."
                : <>Own list.{" "}
                    <span role="button" style={{ color: c, cursor: "pointer", textDecoration: "underline" }}
                      onClick={() => setModel(k, "pairs", [...form.pairs])}>Use the global list</span></>}
              {" "}Fewer coins means fewer calls.
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {NUM_FIELDS.map(([name, text]) => {
                const isSl = name.startsWith("sl"), isTp = name.startsWith("tp");
                const pct = parseFloat(f[name]);
                const usd = (isSl || isTp) && notional != null && Number.isFinite(pct) ? notional * pct / 100 : null;
                const pairStop = name === "pairLossPct" && Number.isFinite(margin) && Number.isFinite(pct) ? margin * pct / 100 : null;
                return (
                  <div key={name}>
                    <div style={label}>{text.toUpperCase()}{name === "leverage" ? ` · MAX ${levMax}` : ""}</div>
                    <input
                      style={input} inputMode="decimal" value={f[name]}
                      onChange={(e) => setModel(k, name, e.target.value)}
                    />
                    {usd != null && (
                      <div style={{ color: isSl ? "#f85149" : GREEN, fontSize: 10, fontFamily: MONO, marginTop: 4 }}>
                        {isSl ? "≈ -" : "≈ +"}${usd.toFixed(usd < 0.1 ? 3 : 2)}
                      </div>
                    )}
                    {pairStop != null && (
                      <div style={{ color: "#f85149", fontSize: 10, fontFamily: MONO, marginTop: 4 }}>
                        a pair stops for the day after -${pairStop.toFixed(2)} net
                      </div>
                    )}
                    {name === "accountLossPct" && (
                      <div style={{ color: "#8b949e", fontSize: 10, fontFamily: MONO, marginTop: 4 }}>
                        {parseFloat(f[name]) > 0 ? "all pairs stop for the day at this share of the start-of-day balance" : "off"}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div style={{ color: "#8b949e", fontSize: 9, fontFamily: MONO, marginTop: 10, lineHeight: 1.6 }}>
              {notional != null && <>Position ≈ ${notional.toFixed(0)} · fees ≈ ${(notional * 0.001).toFixed(2)} per round trip<br /></>}
              {notional != null && <>SL/TP dollar amounts are before fees (a win nets TP minus fees, a loss is SL plus fees)<br /></>}
              {btcMargin != null && <>BTC has a ~$100 minimum order, so it uses about ${btcMargin.toFixed(2)} margin<br /></>}
              Default: ${m.defaults.marginUsd} at {m.defaults.leverage}x
            </div>

            <div style={{ marginTop: 10 }}>
              <button onClick={() => resetModel(k)} style={{ ...btn("#8b949e"), padding: "6px 10px", fontSize: 9 }}>Reset {m.label} to defaults</button>
            </div>
          </div>
        );
      })}

      {/* baseline */}
      <div style={card}>
        <div
          onClick={() => setBaseOpen((o) => !o)} role="button" aria-expanded={baseOpen}
          style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer" }}
        >
          <div>
            <div style={{ color: "#fff", fontSize: 13, fontWeight: 600 }}>📊 Baseline (main account)</div>
            {!baseOpen && (
              <div style={{ color: "#8b949e", fontSize: 9, fontFamily: MONO, marginTop: 4 }}>
                {BASE_ORDER.filter((sym) => form.baseline[sym]?.trading).length} of {Object.keys(form.baseline).length} coins trading · tap to open
              </div>
            )}
          </div>
          <span style={{ color: "#8b949e", fontSize: 14, fontFamily: MONO }}>{baseOpen ? "▲" : "▼"}</span>
        </div>
        {baseOpen && (
          <div style={{ color: "#8b949e", fontSize: 9, fontFamily: MONO, margin: "8px 0 4px", lineHeight: 1.6 }}>
            Rules for the main-account bot, per coin. SL and TP are either fixed dollars on the position or a fixed % of price (then the dollars grow with the size, like the AI models). New values apply from the next baseline trade; open trades keep the stop and target already on Binance.
          </div>
        )}
        {baseOpen && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, margin: "8px 0 4px" }}>
            <div>
              <div style={label}>PAIR DAILY LOSS STOP (% OF MARGIN)</div>
              <input style={input} inputMode="decimal" value={form.baseLossPair} onChange={(e) => setForm((s) => ({ ...s, baseLossPair: e.target.value }))} />
              <div style={{ color: "#8b949e", fontSize: 10, fontFamily: MONO, marginTop: 4 }}>a coin stops for the day after losing this share of its margin (100 = the full margin)</div>
            </div>
            <div>
              <div style={label}>ACCOUNT DAILY LOSS STOP (% OF BALANCE, 0 = OFF)</div>
              <input style={input} inputMode="decimal" value={form.baseLossAcct} onChange={(e) => setForm((s) => ({ ...s, baseLossAcct: e.target.value }))} />
              <div style={{ color: "#8b949e", fontSize: 10, fontFamily: MONO, marginTop: 4 }}>
                {parseFloat(form.baseLossAcct) > 0 ? "Sentinel stops all coins for the day at this share of the start-of-day balance" : "off"}
              </div>
            </div>
          </div>
        )}
        {baseOpen && BASE_ORDER.map((sym) => {
          const b = (data.baseline || {})[sym], f = form.baseline[sym];
          if (!b || !f) return null;
          const margin = parseFloat(f.tradeUsd), lev = parseFloat(f.leverage);
          const inPct = !!f.pctMode;
          const slIn = parseFloat(inPct ? f.slPct : f.slUsd), tpIn = parseFloat(inPct ? f.tpPct : f.tpUsd);
          const ok = [margin, lev, slIn, tpIn].every(Number.isFinite) && margin > 0 && lev > 0;
          const notional = ok ? margin * lev : null;
          const sl = ok ? (inPct ? notional * slIn / 100 : slIn) : null, tp = ok ? (inPct ? notional * tpIn / 100 : tpIn) : null;
          const slPct = ok ? sl / notional * 100 : null, tpPct = ok ? tp / notional * 100 : null;
          const cost = ok ? 2 * FEE_SIDE * notional : null;
          const be = ok && tp - cost > 0 ? (sl + cost) / ((tp - cost) + (sl + cost)) * 100 : null;
          return (
            <div key={sym} style={{ borderTop: "1px solid #21262d", paddingTop: 10, marginTop: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <span style={{ color: "#fff", fontFamily: MONO, fontSize: 12, fontWeight: 700 }}>{b.pair}</span>
                <label style={{ display: "flex", alignItems: "center", gap: 6, color: f.trading ? GREEN : "#8b949e", fontFamily: MONO, fontSize: 10, cursor: "pointer" }}>
                  <input type="checkbox" checked={f.trading} onChange={(e) => setBase(sym, "trading", e.target.checked)} />
                  {f.trading ? "Trading" : "Paused"}
                </label>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
                <span style={{ ...label, marginBottom: 0 }}>STOP / TARGET IN</span>
                {[[false, "Dollars $"], [true, "Percent %"]].map(([m, text]) => (
                  <button key={text} onClick={() => setBaseMode(sym, m)} aria-pressed={inPct === m} style={{
                    cursor: "pointer", fontFamily: MONO, fontSize: 10, padding: "5px 10px", borderRadius: 8,
                    background: inPct === m ? "#21262d" : "transparent", color: inPct === m ? "#fff" : "#8b949e",
                    border: `1px solid ${inPct === m ? "#8b949e" : "#30363d"}`, fontWeight: inPct === m ? 700 : 400,
                  }}>{text}</button>
                ))}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                {BASE_FIELDS.map(([name, text]) => {
                  const pctName = name === "slUsd" ? "slPct" : name === "tpUsd" ? "tpPct" : null;
                  if (pctName && inPct) {
                    const isSl = name === "slUsd";
                    return (
                      <div key={pctName}>
                        <div style={label}>{isSl ? "SL (% OF PRICE)" : "TP (% OF PRICE)"}</div>
                        <input style={input} inputMode="decimal" value={f[pctName]} onChange={(e) => setBase(sym, pctName, e.target.value)} />
                        {ok && <div style={{ color: isSl ? RED : GREEN, fontSize: 10, fontFamily: MONO, marginTop: 4 }}>≈ ${(isSl ? sl : tp).toFixed(2)} on this position</div>}
                      </div>
                    );
                  }
                  return (
                  <div key={name}>
                    <div style={label}>{text.toUpperCase()}{name === "leverage" ? ` · MAX ${data.baselineBounds?.leverage?.[1] ?? 125}` : ""}</div>
                    <input style={input} inputMode="decimal" value={f[name]} onChange={(e) => setBase(sym, name, e.target.value)} />
                    {ok && name === "slUsd" && <div style={{ color: RED, fontSize: 10, fontFamily: MONO, marginTop: 4 }}>≈ {slPct.toFixed(2)}% price move</div>}
                    {ok && name === "tpUsd" && <div style={{ color: GREEN, fontSize: 10, fontFamily: MONO, marginTop: 4 }}>≈ {tpPct.toFixed(2)}% price move</div>}
                  </div>
                  );
                })}
              </div>
              <div style={{ color: "#8b949e", fontSize: 9, fontFamily: MONO, marginTop: 8, lineHeight: 1.6 }}>
                {ok && <>Position ≈ ${notional.toFixed(0)} · fees ≈ ${cost.toFixed(2)} per round trip · reward:risk 1:{(tp / sl).toFixed(2)}{be != null ? ` · break-even win rate ≈ ${be.toFixed(0)}%` : " · TP is smaller than the fees, so every win loses money"}<br /></>}
                Default: ${b.defaults.tradeUsd} at {b.defaults.leverage}x, SL ${b.defaults.slUsd} / TP ${b.defaults.tpUsd}, {b.defaults.paused ? "paused" : "trading"}
              </div>
              <div style={{ marginTop: 8 }}>
                <button onClick={() => resetBase(sym)} style={{ ...btn("#8b949e"), padding: "6px 10px", fontSize: 9 }}>Reset {b.pair} to defaults</button>
              </div>
            </div>
          );
        })}
      </div>

      {/* trading window */}
      <div style={card}>
        <div style={{ color: "#fff", fontSize: 13, fontWeight: 600, marginBottom: 4 }}>🕒 Trading window</div>
        <div style={{ color: AMBER, fontSize: 9, fontFamily: MONO, marginBottom: 10 }}>
          Applies to the baseline bot and all models. All times are GMT+1.
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, color: "#fff", fontFamily: MONO, fontSize: 11, marginBottom: 10, cursor: "pointer" }}>
          <input type="checkbox" checked={form.allDay} onChange={(e) => setForm((s) => ({ ...s, allDay: e.target.checked }))} />
          Allow entries all day
        </label>
        {!form.allDay && (
          <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
            <div style={{ flex: 1 }}>
              <div style={label}>ENTRIES FROM</div>
              <select style={input} value={form.fromG} onChange={(e) => setForm((s) => ({ ...s, fromG: parseInt(e.target.value, 10) }))}>
                {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hh(h)}</option>)}
              </select>
            </div>
            <div style={{ flex: 1 }}>
              <div style={label}>ENTRIES UNTIL</div>
              <select style={input} value={form.untilG} onChange={(e) => setForm((s) => ({ ...s, untilG: parseInt(e.target.value, 10) }))}>
                {Array.from({ length: 24 }, (_, i) => i + 1).map((h) => <option key={h} value={h}>{h === 24 ? "24:00" : hh(h)}</option>)}
              </select>
            </div>
          </div>
        )}
        <label style={{ display: "flex", alignItems: "center", gap: 8, color: "#fff", fontFamily: MONO, fontSize: 11, cursor: "pointer" }}>
          <input type="checkbox" checked={form.sunday} onChange={(e) => setForm((s) => ({ ...s, sunday: e.target.checked }))} />
          Block Sundays
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 8, color: "#fff", fontFamily: MONO, fontSize: 11, margin: "14px 0 8px", cursor: "pointer" }}>
          <input type="checkbox" checked={form.closeOn} onChange={(e) => setForm((s) => ({ ...s, closeOn: e.target.checked }))} />
          Close ALL open trades every day (Angels and Sentinel)
        </label>
        {form.closeOn && (
          <div style={{ marginBottom: 6 }}>
            <div style={label}>CLOSE ALL AT (GMT+1)</div>
            <input type="time" style={input} value={form.closeAt} onChange={(e) => setForm((s) => ({ ...s, closeAt: e.target.value }))} />
            <div style={{ color: AMBER, fontSize: 9, fontFamily: MONO, marginTop: 4, lineHeight: 1.6 }}>
              Everything open is closed at market at this time. If the time is inside the entry window, new trades can still open afterwards.
            </div>
          </div>
        )}
        <div style={{ marginTop: 10 }}>
          <div style={label}>DAILY EMAIL SENT AT (GMT+1)</div>
          <input type="time" style={input} value={form.emailAt} onChange={(e) => setForm((s) => ({ ...s, emailAt: e.target.value }))} />
        </div>
        <div style={{ color: "#5a6573", fontSize: 9, fontFamily: MONO, marginTop: 8 }}>
          High-impact news pauses (±60 min) are fixed. Open trades are not closed by the entry window (only by the close-all time above, if on).
        </div>
      </div>

      {/* compact report */}
      <div style={card}>
        <div style={{ color: "#fff", fontSize: 13, fontWeight: 600, marginBottom: 4 }}>🗜️ Compact market report</div>
        <div style={{ color: AMBER, fontSize: 9, fontFamily: MONO, marginBottom: 10 }}>
          Applies to every model at once, so the comparison stays fair.
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, color: form.compact ? GREEN : "#fff", fontFamily: MONO, fontSize: 11, cursor: "pointer" }}>
          <input type="checkbox" checked={form.compact} onChange={(e) => setForm((s) => ({ ...s, compact: e.target.checked }))} />
          {form.compact ? "Compact report is ON" : "Compact report is off (full report)"}
        </label>
        <div style={{ color: "#8b949e", fontSize: 10, fontFamily: MONO, marginTop: 8, lineHeight: 1.6 }}>
          Sends fewer candles with each question: 5m 6 (full 12), 15m 16 (full 32), 1h 24 (full 36), 4h 12 (full 24). The news part is short unless an event is within 3 hours. Daily candles, levels, flow and derivatives are unchanged. Cheaper per call; the models see a shorter history.
        </div>
        <div style={{ color: "#5a6573", fontSize: 9, fontFamily: MONO, marginTop: 8 }}>
          Changes apply from the next 15-minute round.
        </div>
      </div>

      {/* pairs */}
      <div style={card}>
        <div style={{ color: "#fff", fontSize: 13, fontWeight: 600, marginBottom: 4 }}>🪙 Default pairs (models without their own list)</div>
        <div style={{ color: "#8b949e", fontSize: 9, fontFamily: MONO, marginBottom: 10 }}>
          Fewer pairs means fewer model calls (lower cost).
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {data.allowedPairs.map((p) => {
            const on = form.pairs.includes(p);
            return (
              <button key={p} onClick={() => setForm((s) => ({ ...s, pairs: on ? s.pairs.filter((x) => x !== p) : [...s.pairs, p] }))}
                style={{
                  padding: "7px 10px", borderRadius: 10, cursor: "pointer", fontFamily: MONO, fontSize: 10, fontWeight: 700,
                  background: on ? `${PURPLE}20` : "#010409", border: `1px solid ${on ? PURPLE : "#21262d"}`, color: on ? PURPLE : "#8b949e",
                }}>{p.replace("/USD", "")}</button>
            );
          })}
        </div>
      </div>
      </div>

      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}>
        <button onClick={() => save()} disabled={busy} style={{ ...btn(GREEN, true), opacity: busy ? 0.6 : 1 }}>{busy ? "Saving…" : "Save changes"}</button>
        <button onClick={() => { setForm(toForm(data)); setMsg(null); }} style={btn("#8b949e")}>Undo edits</button>
      </div>
      {msg && <div style={{ color: msg.ok ? GREEN : RED, fontSize: 10, fontFamily: MONO, marginTop: 6, lineHeight: 1.5 }}>{msg.text}</div>}
      <div style={{ color: "#5a6573", fontSize: 9, fontFamily: MONO, marginTop: 10, lineHeight: 1.6 }}>
        Changes apply to the next trade only. A wrong model ID makes that model skip every round until fixed.
        Settings accept up to {levMax}x, but Binance itself caps sub-accounts at 5x and each coin has its own maximum. Each pair also has a minimum order size, which can raise the margin a little.
      </div>
    </div>
  );
}
