"""Narration per scene with word timings (edge-tts WordBoundary).

Usage: ~/.venvs/whisper/bin/python voice.py [scene-id ...]   (run prep.mjs first: {fact} placeholders are filled from rec/facts.json)
Output: rec/voice-<id>.mp3 and rec/words-<id>.json ([{"t": start_s, "d": dur_s, "w": word}]).
"""
import asyncio
import json
import sys
from pathlib import Path

import edge_tts

HERE = Path(__file__).resolve().parent
OUT = HERE / "rec"
CFG = json.loads((HERE / "video.config.json").read_text())


def fmt(v):
    return f"{v:,}" if isinstance(v, int) else str(v)


async def one(scene: dict, facts: dict) -> None:
    text = scene["narration"].format_map({k: fmt(v) for k, v in facts.items()})  # KeyError = unknown fact, on purpose
    com = edge_tts.Communicate(text, CFG.get("voice", "en-US-AndrewNeural"), boundary="WordBoundary")
    audio, words = bytearray(), []
    async for chunk in com.stream():
        if chunk["type"] == "audio":
            audio += chunk["data"]
        elif chunk["type"] == "WordBoundary":
            words.append({"t": chunk["offset"] / 1e7, "d": chunk["duration"] / 1e7, "w": chunk["text"]})
    assert words, f"scene {scene['id']}: no word boundaries"
    (OUT / f"voice-{scene['id']}.mp3").write_bytes(audio)
    (OUT / f"words-{scene['id']}.json").write_text(json.dumps(words))
    print(scene["id"], f"{words[-1]['t'] + words[-1]['d']:.1f}s", len(words), "words")


async def main() -> None:
    OUT.mkdir(exist_ok=True)
    facts_file = OUT / "facts.json"
    facts = json.loads(facts_file.read_text()) if facts_file.exists() else {}
    want = set(sys.argv[1:])
    for scene in CFG["scenes"]:
        if not want or scene["id"] in want:
            await one(scene, facts)


asyncio.run(main())
