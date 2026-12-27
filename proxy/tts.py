"""Pluggable text-to-speech for the AI Buddy proxy.

synthesize_tts(text, lang) returns (audio_bytes, mime_type).
Default provider: edge-tts. Other engines (Piper, XTTS, ...) can be added by
registering a function in PROVIDERS and selecting it with TTS_PROVIDER.
"""
import asyncio
import os
import re
import time
from typing import Callable, Dict, Tuple


class TTSError(Exception):
    """Raised when speech cannot be synthesized (offline, provider missing, ...)."""


def _lang(lang) -> str:
    return "uk" if str(lang or "").lower().startswith("uk") else "ru"


def edge_voice(lang: str) -> str:
    if _lang(lang) == "uk":
        return os.environ.get("EDGE_VOICE_UK", "uk-UA-PolinaNeural")
    return os.environ.get("EDGE_VOICE_RU", "ru-RU-SvetlanaNeural")


async def _edge_async(text: str, lang: str, voice: str = "") -> bytes:
    import edge_tts  # imported lazily so the proxy still starts without it

    communicate = edge_tts.Communicate(
        text,
        voice or edge_voice(lang),
        pitch=os.environ.get("EDGE_PITCH", "+12Hz"),
        rate=os.environ.get("EDGE_RATE", "+5%"),
    )
    chunks = []
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio" and chunk.get("data"):
            chunks.append(chunk["data"])
    return b"".join(chunks)


def split_sentences(text: str, max_len: int = 160) -> list:
    """Split into sentence-sized pieces. The Edge service is much more reliable on short pieces."""
    parts = [p.strip() for p in re.split(r"(?<=[.!?…])\s+|\n+", text) if p.strip()]
    out = []
    for p in parts:
        while len(p) > max_len:
            cut = p.rfind(", ", 0, max_len)
            if cut < max_len // 3:
                cut = p.rfind(" ", 0, max_len)
            if cut <= 0:
                cut = max_len
            out.append(p[:cut + 1].strip())
            p = p[cut + 1:].strip()
        if p:
            out.append(p)
    # Merge tiny fragments with the previous piece to avoid choppy audio.
    merged = []
    for p in out:
        if merged and (len(p) < 12 or len(merged[-1]) < 12) and len(merged[-1]) + len(p) + 1 <= max_len:
            merged[-1] = merged[-1] + " " + p
        else:
            merged.append(p)
    return merged or [text]


def fallback_voice(lang: str) -> str:
    """Voice used only if the preferred voice keeps failing (the Edge service is sometimes flaky per voice).
    Set to empty to disable."""
    if _lang(lang) == "uk":
        return os.environ.get("EDGE_FALLBACK_VOICE_UK", "uk-UA-OstapNeural")
    return os.environ.get("EDGE_FALLBACK_VOICE_RU", "uk-UA-PolinaNeural")


async def _edge_piece(piece: str, lang: str, timeout: float, attempts: int) -> bytes:
    last = "no audio"
    voices = [edge_voice(lang)] * attempts
    fb = fallback_voice(lang).strip()
    if fb and fb != edge_voice(lang):
        voices += [fb] * max(1, int(os.environ.get("TTS_FALLBACK_RETRIES", "2")))
    for attempt, voice in enumerate(voices):
        try:
            audio = await asyncio.wait_for(_edge_async(piece, lang, voice), timeout)
            if audio:
                return audio
        except ImportError:
            raise
        except Exception as exc:  # network errors, timeouts, service hiccups
            last = type(exc).__name__
        if attempt + 1 < len(voices):
            await asyncio.sleep(0.3)
    raise TTSError("edge-tts failed: %s" % last)


async def _edge_all(text: str, lang: str) -> bytes:
    timeout = float(os.environ.get("TTS_TIMEOUT", "12"))
    attempts = max(1, int(os.environ.get("TTS_RETRIES", "2")))
    pieces = split_sentences(text)
    results = []
    try:
        # Sequential on purpose: parallel requests to Edge fail far more often.
        for p in pieces:
            results.append(await _edge_piece(p, lang, timeout, attempts))
        return b"".join(results)
    except TTSError:
        if len(pieces) == 1:
            raise
    # Last resort: the whole text in one request.
    return await _edge_piece(text, lang, timeout * 2, 2)


def edge_synthesize(text: str, lang: str = "ru") -> Tuple[bytes, str]:
    budget = float(os.environ.get("TTS_TOTAL_TIMEOUT", "45"))
    try:
        audio = asyncio.run(asyncio.wait_for(_edge_all(text, lang), budget))
    except ImportError as exc:
        raise TTSError("edge-tts is not installed") from exc
    except TTSError:
        raise
    except Exception as exc:
        raise TTSError("edge-tts failed: %s" % type(exc).__name__) from exc
    if not audio:
        raise TTSError("edge-tts returned no audio")
    return audio, "audio/mpeg"


PROVIDERS: Dict[str, Callable[[str, str], Tuple[bytes, str]]] = {
    "edge": edge_synthesize,
    # "piper": piper_synthesize,  # future offline custom voice
    # "xtts": xtts_synthesize,    # future custom cloned voice
}


def provider_name() -> str:
    return (os.environ.get("TTS_PROVIDER") or "edge").strip().lower()


def synthesize_tts(text: str, lang: str = "ru") -> Tuple[bytes, str]:
    text = str(text or "").strip()
    if not text:
        raise TTSError("empty text")
    provider = PROVIDERS.get(provider_name())
    if provider is None:
        raise TTSError("unknown TTS provider")
    return provider(text, _lang(lang))
