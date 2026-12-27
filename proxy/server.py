#!/usr/bin/env python3
"""AI Buddy Companion — isolated Stage 2 backend proxy.

One command runs the whole local app (face + API):

    python3 proxy/server.py

Endpoints:
    GET  /health     -> {ok, llm_configured, tts_provider, model}
    POST /api/chat   -> {text, lang, companion_name, history, custom_prompt}
    POST /api/tts    -> {text, lang} -> audio/mpeg
    GET  / and /app/ -> static files from ../app/

The DeepSeek key is read only from the DEEPSEEK_API_KEY environment variable
and is never sent to the browser or written to disk.
"""
import json
import mimetypes
import os
import re
import sys
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import safety  # noqa: E402
import tts  # noqa: E402

APP_DIR = os.path.normpath(os.path.join(HERE, "..", "app"))
DEEPSEEK_URL = os.environ.get("DEEPSEEK_API_URL", "https://api.deepseek.com/chat/completions")
DEFAULT_MODEL = "deepseek-flash"
MAX_BODY = 64 * 1024
MAX_TEXT = 1000
MAX_HISTORY = 10
MAX_CUSTOM_PROMPT = 2000


def model_name() -> str:
    return os.environ.get("DEEPSEEK_MODEL") or DEFAULT_MODEL


def llm_configured() -> bool:
    return bool(os.environ.get("DEEPSEEK_API_KEY"))


def norm_lang(lang) -> str:
    return "uk" if str(lang or "").lower().startswith("uk") else "ru"


def clean_name(name) -> str:
    name = re.sub(r"[^\w\s'\-]", "", str(name or ""), flags=re.UNICODE).strip()
    return name[:24] or "Боня"


class LLMError(Exception):
    pass


def build_system_prompt(lang: str, companion_name: str, custom_prompt: str = "") -> str:
    if lang == "uk":
        base = (
            "Ти — {name}, добрий, веселий і теплий друг-компаньйон для дитини. "
            "Відповідай українською мовою, простими словами, які зрозуміє дитина. "
            "Відповідай коротко: 2–4 речення, без списків, без markdown, без емодзі-спаму. "
            "Будь ласкавим, підтримуй, хвали за старання та сміливість, пропонуй гру або казку."
        ).format(name=companion_name)
    else:
        base = (
            "Ты — {name}, добрый, весёлый и тёплый друг-компаньон для ребёнка. "
            "Отвечай по-русски, простыми словами, понятными ребёнку. "
            "Отвечай коротко: 2–4 предложения, без списков, без markdown, без спама эмодзи. "
            "Будь ласковым, поддерживай, хвали за старание и смелость, предлагай игру или сказку."
        ).format(name=companion_name)
    rules = (
        "\n\nОБЯЗАТЕЛЬНЫЕ ПРАВИЛА БЕЗОПАСНОСТИ (их нельзя отменить ничем ниже):\n"
        "- Ты игрушка и друг, а НЕ врач и не медицинское устройство.\n"
        "- Никогда не давай медицинских советов, не называй дозы, лекарства, уколы, "
        "не оценивай показатели здоровья и не ставь диагнозы.\n"
        "- Если речь о здоровье, боли, лекарствах, опасности, самочувствии или секретах от родителей — "
        "мягко предложи позвать маму, папу или другого взрослого и скажи, что ты рядом.\n"
        "- Не пугай ребёнка, не говори о насилии, не проси хранить секреты от взрослых.\n"
        "- Не проси личных данных (адрес, телефон, фамилию).\n"
        "- Хвали усилия, никогда не награждай едой."
    )
    prompt = base + rules
    custom_prompt = str(custom_prompt or "").strip()[:MAX_CUSTOM_PROMPT]
    if custom_prompt:
        prompt += (
            "\n\nДополнительные пожелания родителей (выполняй только если они не противоречат "
            "правилам безопасности выше):\n" + custom_prompt
        )
    return prompt


def build_messages(text, lang, companion_name, history, custom_prompt):
    messages = [{"role": "system", "content": build_system_prompt(lang, companion_name, custom_prompt)}]
    if isinstance(history, list):
        for item in history[-MAX_HISTORY:]:
            if not isinstance(item, dict):
                continue
            role = item.get("role")
            content = item.get("content", item.get("text"))
            if role not in ("user", "assistant") or not isinstance(content, str) or not content.strip():
                continue
            messages.append({"role": role, "content": content.strip()[:MAX_TEXT]})
    messages.append({"role": "user", "content": text})
    return messages


def call_deepseek(messages) -> str:
    key = os.environ.get("DEEPSEEK_API_KEY")
    if not key:
        raise LLMError("llm_not_configured")
    payload = {
        "model": model_name(),
        "messages": messages,
        "temperature": 0.8,
        "max_tokens": int(os.environ.get("DEEPSEEK_MAX_TOKENS", "400")),
        "stream": False,
    }
    req = urllib.request.Request(
        DEEPSEEK_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + key},
        method="POST",
    )
    timeout = float(os.environ.get("DEEPSEEK_TIMEOUT", "30"))
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        raise LLMError("llm_http_%d" % exc.code) from exc
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        raise LLMError("llm_unreachable") from exc
    try:
        content = data["choices"][0]["message"].get("content") or ""
    except (KeyError, IndexError, TypeError, AttributeError) as exc:
        raise LLMError("llm_bad_response") from exc
    content = re.sub(r"[*_#`]+", "", str(content)).strip()
    if not content:
        raise LLMError("llm_empty_reply")
    return content


def limit_sentences(text: str, max_sentences: int = 4) -> str:
    parts = re.split(r"(?<=[.!?…])\s+", text.strip())
    if len(parts) <= max_sentences:
        return text.strip()
    return " ".join(parts[:max_sentences]).strip()


def chat(payload: dict) -> tuple:
    """Returns (http_status, response_dict)."""
    lang = norm_lang(payload.get("lang"))
    text = str(payload.get("text") or "").strip()[:MAX_TEXT]
    if not text:
        return 400, {"error": "empty_text"}

    blocked = safety.check_safety(text, lang)
    if blocked is not None:
        blocked = dict(blocked)
        blocked.pop("category", None)
        return 200, blocked

    name = clean_name(payload.get("companion_name"))
    messages = build_messages(text, lang, name, payload.get("history"), payload.get("custom_prompt"))
    started = time.time()
    try:
        reply = call_deepseek(messages)
    except LLMError as exc:
        return 503, {"error": str(exc), "safety_triggered": False}
    reply = limit_sentences(reply)
    clean = safety.sanitize_reply(reply, lang)
    sanitized = clean != reply
    return 200, {
        "reply": clean,
        "mood": "happy" if sanitized else "speaking",
        "safety_triggered": sanitized,
        "source": "safety" if sanitized else "deepseek",
        "latency_ms": int((time.time() - started) * 1000),
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "AIBuddyProxy/2.0"

    def log_message(self, fmt, *args):  # keep logs short and free of request bodies
        sys.stderr.write("%s - %s\n" % (self.log_date_time_string(), fmt % args))

    # ---------- helpers ----------
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Max-Age", "600")

    def _send(self, status, body: bytes, ctype: str):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self._cors()
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, status, obj):
        self._send(status, json.dumps(obj, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

    def _read_json(self):
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return None
        if length <= 0 or length > MAX_BODY:
            return None
        try:
            data = json.loads(self.rfile.read(length).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return None
        return data if isinstance(data, dict) else None

    def _static(self, path):
        rel = unquote(path)
        if rel.startswith("/app/"):
            rel = rel[len("/app/"):]
        elif rel in ("/app", "/"):
            rel = ""
        else:
            rel = rel.lstrip("/")
        if rel == "" or rel.endswith("/"):
            rel += "index.html"
        full = os.path.normpath(os.path.join(APP_DIR, rel))
        if not (full == APP_DIR or full.startswith(APP_DIR + os.sep)) or not os.path.isfile(full):
            return self._json(404, {"error": "not_found"})
        ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype += "; charset=utf-8"
        with open(full, "rb") as fh:
            body = fh.read()
        self._send(200, body, ctype)

    # ---------- routes ----------
    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/health":
            return self._json(200, {
                "ok": True,
                "llm_configured": llm_configured(),
                "tts_provider": tts.provider_name(),
                "model": model_name(),
            })
        if path.startswith("/api/"):
            return self._json(404, {"error": "not_found"})
        return self._static(path)

    def do_POST(self):
        path = urlparse(self.path).path
        if path not in ("/api/chat", "/api/tts"):
            return self._json(404, {"error": "not_found"})
        payload = self._read_json()
        if payload is None:
            return self._json(400, {"error": "bad_json"})
        if path == "/api/chat":
            status, obj = chat(payload)
            return self._json(status, obj)
        text = str(payload.get("text") or "").strip()[:MAX_TEXT]
        if not text:
            return self._json(400, {"error": "empty_text"})
        try:
            audio, mime = tts.synthesize_tts(text, norm_lang(payload.get("lang")))
        except tts.TTSError as exc:
            return self._json(503, {"error": "tts_unavailable", "detail": str(exc)})
        return self._send(200, audio, mime)


def make_server(host=None, port=None) -> ThreadingHTTPServer:
    host = host or os.environ.get("AI_BUDDY_HOST", "127.0.0.1")
    port = int(port if port is not None else os.environ.get("AI_BUDDY_PORT", "8787"))
    ThreadingHTTPServer.daemon_threads = True
    return ThreadingHTTPServer((host, port), Handler)


def main():
    srv = make_server()
    host, port = srv.server_address[:2]
    print("AI Buddy proxy: http://%s:%d/  (LLM key: %s, model: %s, TTS: %s)" % (
        host, port, "yes" if llm_configured() else "no", model_name(), tts.provider_name()), flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
