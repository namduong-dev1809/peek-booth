// Generic building blocks. Every number arrives as a prop read from rec/facts.json; nothing here knows a project.
import React from "react";
import { Easing, OffthreadVideo, interpolate, staticFile, useCurrentFrame } from "remotion";
import { loadFont } from "@remotion/google-fonts/Inter";

export const { fontFamily } = loadFont("normal", { weights: ["500", "600", "800"], subsets: ["latin"] });
export const FPS = 30, W = 1920, H = 1080;
export const C = { bg: "#f7f4ee", ink: "#1c2733", muted: "#5a6672", accent: "#2e86c1", card: "#ffffff", line: "#ddd5c6", bad: "#c0392b", good: "#2e8b57", amber: "#e08e0b" } as Record<string, string>;
export const color = (c?: string) => C[c ?? "accent"] ?? c!;

// ---- timing from edge-tts word timestamps ----
export type Word = { t: number; d: number; w: string };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
// Start (s) of a narration word; "word#k" = k-th occurrence. Throws, so a changed narration fails the render instead of the video.
export const wt = (words: Word[], spec: string): number => {
  const [w, k = "0"] = spec.split("#");
  const hit = words.filter((x) => norm(x.w) === norm(w))[+k];
  if (!hit) throw new Error(`word "${spec}" not in narration`);
  return hit.t;
};
export const wend = (words: Word[]) => words[words.length - 1].t + words[words.length - 1].d;
export const useT = () => useCurrentFrame() / FPS;
export const prog = (t: number, t0: number, dur = 0.5) => Easing.bezier(0.33, 1, 0.68, 1)(Math.max(0, Math.min(1, (t - t0) / dur)));
export const fmt = (v: number | string) => (typeof v === "number" && Number.isInteger(v) ? v.toLocaleString("en-US") : String(v));

// ---- chrome ----
export const ChapterPill: React.FC<{ label: string }> = ({ label }) => (
  <div style={{ position: "absolute", left: 24, top: 22, fontFamily, fontWeight: 800, fontSize: 32, letterSpacing: 1, color: C.accent, background: "#fff", border: `2px solid ${C.accent}`, borderRadius: 999, padding: "4px 22px" }}>{label}</div>
);

// 2-4 word chunks. WordBoundary text has no punctuation, so a gap before the next word marks a clause end.
const chunks = (words: Word[]) => {
  const out: Word[][] = [];
  let cur: Word[] = [];
  words.forEach((w, i) => {
    cur.push(w);
    const next = words[i + 1];
    if (cur.length >= 4 || !next || next.t - (w.t + w.d) > 0.12) { out.push(cur); cur = []; }
  });
  return out;
};
export const Caption: React.FC<{ words: Word[]; t: number }> = ({ words, t }) => {
  const c = chunks(words).find((g) => t >= g[0].t && t < g[g.length - 1].t + g[g.length - 1].d + 0.25);
  if (!c) return null;
  return (
    <div style={{ position: "absolute", bottom: 80, left: 0, width: "100%", textAlign: "center" }}>
      <span style={{ fontFamily, fontWeight: 800, fontSize: 46, lineHeight: "58px", color: "#fff", background: "rgba(28,39,51,.92)", padding: "0 26px", borderRadius: 12, display: "inline-block" }}>{c.map((w) => w.w).join(" ")}</span>
    </div>
  );
};

// Scene frame: background, 200 ms fade-in (cut, not slide), chapter pill, caption.
export const Shell: React.FC<{ chapter: string; words: Word[]; children: React.ReactNode }> = ({ chapter, words, children }) => {
  const f = useCurrentFrame();
  return (
    <div style={{ position: "absolute", inset: 0, background: C.bg, fontFamily, color: C.ink }}>
      <div style={{ position: "absolute", inset: 0, opacity: interpolate(f, [0, 6], [0, 1], { extrapolateRight: "clamp" }) }}>{children}</div>
      <ChapterPill label={chapter} />
      <Caption words={words} t={f / FPS} />
    </div>
  );
};

// ---- GRAPHIC ----
// Headline number: final value from its first frame, 200 ms fade. No count-up.
export const BigNumber: React.FC<{ value: string; label?: string; t: number; t0: number; x: number; y: number; size?: number; col?: string }> = ({ value, label, t, t0, x, y, size = 220, col = C.good }) => {
  if (t < t0) return null;
  return (
    <div style={{ position: "absolute", left: x, top: y, opacity: prog(t, t0, 0.2) }}>
      <div style={{ fontSize: size, fontWeight: 800, color: col, lineHeight: 1 }}>{value}</div>
      {label && <div style={{ fontSize: 48, fontWeight: 600, color: C.muted, marginTop: 10 }}>{label}</div>}
    </div>
  );
};

export type BarItem = { label: string; value: number; color: string; t0: number; unit?: string };
// Comparison bars: label + empty track from the first frame; fill grows within 0.6 s, final value fades in over 200 ms.
export const Bars: React.FC<{ items: BarItem[]; t: number; x?: number; y?: number; width?: number; gap?: number }> = ({ items, t, x = 150, y = 200, width = 1000, gap = 190 }) => {
  const max = Math.max(...items.map((i) => i.value));
  return (
    <>
      {items.map((b, i) => {
        const p = t < b.t0 ? 0 : prog(t, b.t0, 0.6);
        return (
          <div key={i} style={{ position: "absolute", left: x, top: y + i * gap }}>
            <div style={{ fontSize: 40, fontWeight: 600, color: C.muted, marginBottom: 8 }}>{b.label}</div>
            <div style={{ display: "flex", alignItems: "center" }}>
              <div style={{ width, height: 84, background: "#ebe5d8", borderRadius: 10, flex: "none" }}>
                {p > 0 && <div style={{ width: Math.max(6, (b.value / max) * width * p), height: 84, background: b.color, borderRadius: 10 }} />}
              </div>
              <div style={{ marginLeft: 24, fontSize: 76, fontWeight: 800, color: b.color, lineHeight: 1, whiteSpace: "nowrap", opacity: t < b.t0 ? 0 : prog(t, b.t0, 0.2) }}>
                {fmt(b.value)}<span style={{ fontSize: 40, fontWeight: 600, marginLeft: 10 }}>{b.unit}</span>
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
};

// ---- DIAGRAM ----
export type Block = { id: string; title: string; sub?: string; x: number; y: number; w: number; h: number; t0: number; from?: string };
// Blocks (and the arrow into them) appear at t0 = the narration word that names them.
export const DiagramBlocks: React.FC<{ blocks: Block[]; t: number }> = ({ blocks, t }) => {
  const byId = Object.fromEntries(blocks.map((b) => [b.id, b]));
  return (
    <>
      <svg width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }}>
        <defs><marker id="ah" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto"><path d="M0 0 L10 5 L0 10 Z" fill={C.ink} /></marker></defs>
        {blocks.filter((b) => b.from && t >= b.t0).map((b) => {
          const a = byId[b.from!], horiz = b.x >= a.x + a.w;
          const [x1, y1, x2, y2] = horiz ? [a.x + a.w, a.y + a.h / 2, b.x, b.y + b.h / 2] : [a.x + a.w / 2, a.y + a.h, b.x + b.w / 2, b.y];
          return <line key={b.id} x1={x1} y1={y1} x2={x2} y2={y2} stroke={C.ink} strokeWidth={5} markerEnd="url(#ah)" opacity={prog(t, b.t0, 0.3)} />;
        })}
      </svg>
      {blocks.filter((b) => t >= b.t0).map((b) => (
        <div key={b.id} style={{ position: "absolute", left: b.x, top: b.y, width: b.w, height: b.h, background: C.card, border: `3px solid ${C.line}`, borderRadius: 18, boxSizing: "border-box", opacity: prog(t, b.t0, 0.3), display: "flex", flexDirection: "column", justifyContent: "center", padding: "0 30px", fontFamily }}>
          <div style={{ fontSize: 52, fontWeight: 800, lineHeight: 1.15 }}>{b.title}</div>
          {b.sub && <div style={{ fontSize: 36, fontWeight: 500, color: C.muted, marginTop: 8 }}>{b.sub}</div>}
        </div>
      ))}
    </>
  );
};

// ---- LIVE ----
export type Rec = { lag: number; length: number; width: number; height: number; events: { t: number; type: string; rects?: Record<string, number[]> }[] };
export type Zoom = { rect: string; t0: number; hold?: number; max?: number; label?: string };
// Full-bleed recording. Optional single block zoom: hard cut in, <= 1.8x, held >= 2 s (default 2.5), highlight box + label, hard cut out. No camera follows clicks.
export const LiveClip: React.FC<{ id: string; rec: Rec; t: number; zoom?: Zoom }> = ({ id, rec, t, zoom }) => {
  const K = W / rec.width;
  const q = [...rec.events].reverse().find((e) => e.type === "rects" && e.t <= t + 0.02)?.rects?.[zoom?.rect ?? ""];
  const on = !!(zoom && q && t >= zoom.t0 && t < zoom.t0 + Math.max(2, zoom.hold ?? 2.5));
  let z = 1, x0 = 0, y0 = 0, box = null as null | { x: number; y: number; w: number; h: number };
  if (on && q) {
    const r = { x: q[0] * K, y: q[1] * K, w: q[2] * K, h: q[3] * K }, pad = 24;
    z = Math.max(1, Math.min(W / (r.w + 2 * pad), H / (r.h + 2 * pad), Math.min(zoom!.max ?? 1.8, 1.8)));
    x0 = Math.max(0, Math.min(W - W / z, r.x + r.w / 2 - W / z / 2));
    y0 = Math.max(0, Math.min(H - H / z, r.y + r.h / 2 - H / z / 2));
    box = { x: (r.x - x0) * z, y: (r.y - y0) * z, w: r.w * z, h: r.h * z };
  }
  const label = zoom?.label;
  return (
    <div style={{ position: "absolute", inset: 0, overflow: "hidden", background: C.bg }}>
      <div style={{ position: "absolute", left: 0, top: 0, width: W, height: H, transformOrigin: "0 0", transform: `scale(${z}) translate(${-x0}px, ${-y0}px)` }}>
        <OffthreadVideo src={staticFile(`scene-${id}.mp4`)} muted startFrom={Math.round(rec.lag * FPS)} style={{ width: W, height: H }} />
      </div>
      {box && (
        <>
          {[[0, 0, W, box.y - 20], [0, box.y + box.h + 20, W, H], [0, box.y - 20, box.x - 20, box.h + 40], [box.x + box.w + 20, box.y - 20, W, box.h + 40]].map(([l, t, w, h], i) => (
            <div key={i} style={{ position: "absolute", left: l, top: t, width: Math.max(0, w), height: Math.max(0, h), background: C.bg }} />
          ))}
          <div style={{ position: "absolute", left: box.x - 8, top: box.y - 8, width: box.w + 16, height: box.h + 16, border: `6px solid ${C.accent}`, borderRadius: 12, boxSizing: "border-box" }} />
          {label && <div style={{ position: "absolute", left: box.x - 8, top: box.y > 90 ? box.y - 82 : box.y + box.h + 20, height: 58, lineHeight: "58px", padding: "0 20px", background: C.accent, color: "#fff", fontFamily, fontWeight: 800, fontSize: 36, borderRadius: 10, whiteSpace: "nowrap" }}>{label}</div>}
        </>
      )}
    </div>
  );
};

// ---- outro ----
export const Outro: React.FC<{ title: string; tagline?: string; links: string[]; credits?: string }> = ({ title, tagline, links, credits }) => (
  <div style={{ position: "absolute", inset: 0, background: C.bg, fontFamily, color: C.ink, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", opacity: prog(useT(), 0, 0.2) }}>
    <div style={{ fontSize: 150, fontWeight: 800, lineHeight: 1 }}>{title}</div>
    {tagline && <div style={{ fontSize: 52, fontWeight: 600, marginTop: 24, color: C.muted }}>{tagline}</div>}
    <div style={{ fontSize: 44, fontWeight: 600, marginTop: 70, lineHeight: 1.7, textAlign: "center" }}>{links.map((l) => <div key={l}>{l}</div>)}</div>
    {credits && <div style={{ fontSize: 32, marginTop: 56, color: C.muted }}>{credits}</div>}
  </div>
);
