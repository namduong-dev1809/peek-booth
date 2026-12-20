// Config-driven composition: scenes come from rec/config.json (copy of video.config.json), numbers from rec/facts.json.
import React from "react";
import { Audio, Composition, Sequence, staticFile } from "remotion";
import { BarItem, Bars, Block, BigNumber, DiagramBlocks, FPS, LiveClip, Outro, Rec, Shell, Word, color, fmt, useT, wend, wt } from "./kit";

type Scene = {
  id: string; type: "LIVE" | "GRAPHIC" | "DIAGRAM"; chapter: string; tail?: number;
  zoom?: { rect: string; word: string; label?: string; hold?: number; max?: number };
  bars?: { label: string; fact: string; word: string; color?: string; unit?: string }[];
  big?: { fact: string; word: string; label?: string; prefix?: string; suffix?: string };
  blocks?: (Omit<Block, "t0"> & { word: string })[];
};
type Config = { tail?: number; scenes: Scene[]; outro: { title: string; tagline?: string; links: string[]; credits?: string } };
type Facts = Record<string, number | string | Record<string, string>>;
type Loaded = { s: Scene; words: Word[]; rec?: Rec; frames: number };
export type DemoProps = { cfg: Config; facts: Facts; scenes: Loaded[] };

const OUTRO = 4.5;
const get = <T,>(f: string) => fetch(staticFile(f)).then((r) => r.json() as Promise<T>);
const fact = (facts: Facts, k: string) => {
  const v = facts[k];
  if (typeof v !== "number" && typeof v !== "string") throw new Error(`fact "${k}" missing from facts.json`);
  return v;
};

const SceneView: React.FC<{ l: Loaded; facts: Facts }> = ({ l, facts }) => {
  const t = useT(), { s, words } = l;
  return (
    <Shell chapter={s.chapter} words={words}>
      {s.type === "LIVE" && <LiveClip id={s.id} rec={l.rec!} t={t} zoom={s.zoom && { ...s.zoom, t0: wt(words, s.zoom.word) }} />}
      {s.type === "GRAPHIC" && (
        <>
          <Bars t={t} items={(s.bars ?? []).map((b): BarItem => ({ label: b.label, value: +fact(facts, b.fact), color: color(b.color), t0: wt(words, b.word), unit: b.unit }))} />
          {s.big && <BigNumber t={t} t0={wt(words, s.big.word)} x={150} y={600} label={s.big.label} value={`${s.big.prefix ?? ""}${fmt(fact(facts, s.big.fact))}${s.big.suffix ?? ""}`} />}
        </>
      )}
      {s.type === "DIAGRAM" && <DiagramBlocks t={t} blocks={(s.blocks ?? []).map((b) => ({ ...b, t0: wt(words, b.word) }))} />}
    </Shell>
  );
};

export const Demo: React.FC<DemoProps> = ({ cfg, facts, scenes }) => {
  let at = 0;
  return (
    <>
      {scenes.map((l) => {
        const from = at;
        at += l.frames;
        return (
          <Sequence key={l.s.id} from={from} durationInFrames={l.frames}>
            <SceneView l={l} facts={facts} />
            <Audio src={staticFile(`voice-${l.s.id}.mp3`)} />
          </Sequence>
        );
      })}
      <Sequence from={at} durationInFrames={Math.round(OUTRO * FPS)}><Outro {...cfg.outro} /></Sequence>
    </>
  );
};

export const DemoComposition: React.FC = () => (
  <Composition
    id="Demo" component={Demo} fps={FPS} width={1920} height={1080} durationInFrames={1}
    defaultProps={{ cfg: { scenes: [], outro: { title: "", links: [] } }, facts: {}, scenes: [] } as DemoProps}
    calculateMetadata={async () => {
      const [cfg, facts] = await Promise.all([get<Config>("config.json"), get<Facts>("facts.json")]);
      const scenes = await Promise.all(cfg.scenes.map(async (s): Promise<Loaded> => {
        const words = await get<Word[]>(`words-${s.id}.json`);
        const rec = s.type === "LIVE" ? await get<Rec>(`events-${s.id}.json`) : undefined;
        return { s, words, rec, frames: Math.ceil((wend(words) + (s.tail ?? cfg.tail ?? 0.6)) * FPS) };
      }));
      return { props: { cfg, facts, scenes } as DemoProps, durationInFrames: scenes.reduce((a, l) => a + l.frames, 0) + Math.round(OUTRO * FPS) };
    }}
  />
);
