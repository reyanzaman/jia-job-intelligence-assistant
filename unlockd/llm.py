"""One place for model calls, with a hard spending cap (the RM150 budget must not be exceeded).

Switching models is one line in .env: LLM_PROVIDER=gemini | openai | deepseek | openrouter (plus that provider's key).
LLM_MODEL / LLM_BASE_URL / PRICE_*_PER_M override the preset when set."""
import base64
import hashlib
import io
import json
import os
import re
import threading
import time
import wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import httpx
from openai import (APIConnectionError, APITimeoutError, AuthenticationError, InternalServerError, NotFoundError,
                    OpenAI, PermissionDeniedError, RateLimitError)

from .jobs import db

# provider: (base_url, default model, USD per 1M input tokens, USD per 1M output tokens)
PROVIDERS = {
    "gemini": ("https://generativelanguage.googleapis.com/v1beta/openai/", "gemini-3.8-flash", 0.75, 3.75),
    "openai": ("https://api.openai.com/v1", "gpt-6-luna", 0.10, 0.50),
    "deepseek": ("https://api.deepseek.com", "deepseek-chat", 0.28, 0.42),
    "openrouter": ("https://openrouter.ai/api/v1", "google/gemini-3.5-flash-lite", 0.30, 2.50),
}
PROVIDER = (os.getenv("LLM_PROVIDER") or "gemini").strip().lower()
if PROVIDER not in PROVIDERS:
    raise RuntimeError(f"LLM_PROVIDER must be one of {', '.join(PROVIDERS)} (got {PROVIDER!r}).")
_base, _model, _pin, _pout = PROVIDERS[PROVIDER]
BASE_URL = os.getenv("LLM_BASE_URL") or _base
MODEL = os.getenv("LLM_MODEL") or _model
PRICE_IN = float(os.getenv("PRICE_IN_PER_M") or _pin)
PRICE_OUT = float(os.getenv("PRICE_OUT_PER_M") or _pout)
CAP_TOTAL = float(os.getenv("SPEND_CAP_USD", "25"))
CAP_SESSION = float(os.getenv("SESSION_CAP_USD", "0.50"))
COUNT_FROM = float(os.getenv("SPEND_COUNT_FROM") or 0)  # the overall cap counts spend after this time (e.g. when a new key was added)
TIMEOUT = float(os.getenv("LLM_TIMEOUT", "60"))
# Optional fast fallback: if the main model is overloaded (503) or slow, the call is retried on this one at once.
FALLBACK = (os.getenv("LLM_FALLBACK_MODEL") or ("gemini-3.5-flash-lite" if PROVIDER == "gemini" else "")).strip()
FALLBACK_AFTER = float(os.getenv("LLM_FALLBACK_AFTER", "20"))  # seconds the main model gets when a fallback exists
# low by default on OpenAI: measured 20 Dec 2026 on a course module, 37% fewer tokens and 15 s instead of 23 s, same usable
# output (code checks the facts). Set LLM_REASONING=medium to think more.
REASONING = (os.getenv("LLM_REASONING") or ("low" if PROVIDER == "openai" else "")).strip()
_model_cool: dict[str, float] = {}  # model -> time it may be tried again

# Main key plus optional backup: when one hits its quota (free tier), calls move to the other one.
KEYS = [k for k in (os.getenv("LLM_API_KEY"), os.getenv("LLM_API_KEY_BACKUP")) if k]
_clients: dict[int, OpenAI] = {}
_key_cool: dict[int, float] = {}  # key index -> time it may be used again


class BudgetExceeded(Exception):
    pass


def _key_index() -> int:
    if not KEYS:
        raise RuntimeError("No AI key configured. Add LLM_API_KEY to the .env file and restart.")
    ready = [i for i in range(len(KEYS)) if _key_cool.get(i, 0) <= time.time()]
    return ready[0] if ready else min(range(len(KEYS)), key=lambda i: _key_cool.get(i, 0))


def reload_keys() -> None:
    """After a key changed in the environment (Settings in the interface): rebuild the key list and drop cached clients."""
    KEYS[:] = [k for k in (os.getenv("LLM_API_KEY"), os.getenv("LLM_API_KEY_BACKUP")) if k]
    _clients.clear()
    _key_cool.clear()


def client(i: int | None = None) -> OpenAI:
    i = _key_index() if i is None else i
    if i not in _clients:
        _clients[i] = OpenAI(api_key=KEYS[i], base_url=BASE_URL, timeout=TIMEOUT, max_retries=1)
    return _clients[i]


_reset_at: dict[str, float] = {}  # session -> when "Reset cost" was pressed; rows are kept, so the total cap still counts them


def reset_session(session: str) -> None:
    """Restart this session's shown cost and its per-session cap from zero. The overall cap (CAP_TOTAL) is unaffected."""
    _reset_at[session] = time.time()


def spent(session: str | None = None) -> float:
    q, a = (("select coalesce(sum(usd),0) from spend where session=? and ts>?", (session, _reset_at.get(session, 0.0))) if session
            else ("select coalesce(sum(usd),0) from spend where ts>?", (COUNT_FROM,)))
    return db().execute(q, a).fetchone()[0]


def _log(session: str, usd: float) -> None:
    con = db()
    con.execute("insert into spend values(?,?,?)", (time.time(), session, usd))
    con.commit()


def _check_budget(session: str) -> None:
    if spent() >= CAP_TOTAL:
        raise BudgetExceeded("The demo budget cap has been reached.")
    if spent(session) >= CAP_SESSION:
        raise BudgetExceeded("This session has reached its usage limit. Press Reset cost in the header, or start a new session.")


def chat(messages: list[dict], session: str = "-", tools: list | None = None, as_json: bool = False):
    _check_budget(session)
    kw = {"messages": messages}
    if tools and PROVIDER == "openai":  # its chat endpoint refuses function tools unless reasoning is 'none' (Ask JIA turns)
        kw["reasoning_effort"] = "none"
    elif REASONING:
        kw["reasoning_effort"] = REASONING
    if tools:
        kw["tools"] = tools
    if as_json:
        kw["response_format"] = {"type": "json_object"}
    chain = [m for m in (MODEL, FALLBACK) if m]
    for attempt in range(5):
        i = _key_index()
        model = next((m for m in chain if _model_cool.get(m, 0) <= time.time()), chain[-1])
        last = model == chain[-1]
        try:
            # A long JSON answer (a course module, a CV) takes 15-40 s: cutting it off at FALLBACK_AFTER would pay for it
            # twice (the provider still bills the abandoned call, which isn't counted here), so those get the full timeout.
            c = client(i) if last else client(i).with_options(timeout=TIMEOUT if as_json else FALLBACK_AFTER, max_retries=0)
            r = c.chat.completions.create(model=model, **kw)
            break
        except (InternalServerError, APITimeoutError, APIConnectionError, NotFoundError):
            if last:  # nothing left to fall back to: two short waits for a passing overload, then give up
                if attempt >= 2:
                    raise
                time.sleep(3 * (attempt + 1))
                continue
            _model_cool[model] = time.time() + 120  # main model overloaded: use the fallback for the next 2 minutes
        except RateLimitError as e:  # quota hit: park this key, use the backup at once, or wait out a short limit
            m = re.search(r"retry in ([\d.]+)s", str(e)) or re.search(r"retryDelay['\"]?:\s*['\"](\d+)", str(e))
            wait = float(m.group(1)) + 1 if m else 20
            _key_cool[i] = time.time() + wait
            if any(_key_cool.get(k, 0) <= time.time() for k in range(len(KEYS))):
                continue
            if not last:  # every key is out of quota on this model; Gemini quotas are per model, so the fallback has room
                _model_cool[model] = time.time() + max(wait, 60)
                for k in [k for k, t in _key_cool.items() if t - time.time() < 3600]:  # keep day-long bans on dead keys
                    _key_cool.pop(k)
                continue
            if attempt == 4 or wait > 45:
                raise
            time.sleep(wait)
        except (AuthenticationError, PermissionDeniedError):  # a dead or blocked key: drop it for a day if another works
            _key_cool[i] = time.time() + 86400
            if not any(_key_cool.get(k, 0) <= time.time() for k in range(len(KEYS))):
                raise
    else:
        raise RuntimeError("The AI service is busy on every key. Please try again in a minute.")
    u = r.usage
    if u:
        _log(session, (u.prompt_tokens * PRICE_IN + u.completion_tokens * PRICE_OUT) / 1e6)
    msg = r.choices[0].message
    if not as_json:
        return msg
    txt = re.sub(r"^```(?:json)?\s*|\s*```$", "", (msg.content or "").strip())  # some providers wrap JSON in a fence
    return json.loads(txt or "{}")


# ---------------- voice ----------------
# TTS_PROVIDER=gemini (default) | openai | browser.  "browser" skips the API and the page uses the device's own voice.
TTS_PROVIDER = (os.getenv("TTS_PROVIDER") or "gemini").strip().lower()
TTS_MODELS = [m.strip() for m in (os.getenv("TTS_MODEL") or "gemini-3.8-flash-lite-tts,gemini-3.8-flash-tts,gemini-2.5-flash-preview-tts").split(",") if m.strip()]
TTS_VOICE = os.getenv("TTS_VOICE") or ("Achird" if TTS_PROVIDER == "gemini" else "coral")
# Voices the student can pick in the page (Gemini prebuilt voices; each one has its own character)
VOICES = {"Aoede": "Breezy", "Leda": "Youthful", "Achird": "Friendly", "Sulafat": "Warm", "Puck": "Upbeat", "Charon": "Informative", "Fenrir": "Excitable", "Kore": "Firm"}
# The page and the arena use Gemini voice names; OpenAI gets a voice of the same gender. marin and cedar are OpenAI's newest,
# most natural voices, then the expressive ash/coral/sage/verse/ballad set; the older flat ones (onyx, nova, echo) are not used.
OPENAI_VOICE = {"Kore": "marin", "Charon": "cedar", "Sulafat": "coral", "Achird": "ash", "Aoede": "sage", "Puck": "verse",
                "Fenrir": "ballad", "Leda": "shimmer"}
TTS_PRICE_OUT = float(os.getenv("TTS_PRICE_OUT_PER_M", "20"))  # USD per 1M audio tokens (conservative)
CACHE = Path(__file__).resolve().parent.parent / "data" / "tts_cache"
_cooldown: dict[tuple, float] = {}  # (key, model) -> time it may be tried again (quota hit)


class VoiceUnavailable(Exception):
    pass


def _gemini_keys() -> list[str]:
    if os.getenv("GEMINI_API_KEY"):
        return [os.environ["GEMINI_API_KEY"]]
    return KEYS if PROVIDER == "gemini" else []


def _wav(pcm: bytes, rate: int) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1), w.setsampwidth(2), w.setframerate(rate)
        w.writeframes(pcm)
    return buf.getvalue()


def _gemini_tts(text: str, session: str, voice: str) -> bytes:
    keys = _gemini_keys()
    if not keys:
        raise VoiceUnavailable("no Gemini key")
    ready = [(k, m) for k in keys for m in TTS_MODELS if _cooldown.get((k[-6:], m), 0) <= time.time()]
    if not ready:
        raise VoiceUnavailable("all voice models are over quota")
    for key, model in ready:
        slot = (key[-6:], model)
        try:
            r = httpx.post(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                           headers={"x-goog-api-key": key}, timeout=25, json={
                               "contents": [{"parts": [{"text": text}]}],
                               "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {
                                   "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}}}})
        except httpx.HTTPError:
            continue
        if r.status_code == 429:  # quota: park this model until Google says it resets
            m = re.search(r'"retryDelay":\s*"(\d+)', r.text)
            _cooldown[slot] = time.time() + (int(m.group(1)) if m else 3600)
            continue
        if r.status_code != 200:
            _cooldown[slot] = time.time() + 600  # unknown model or server error: try the next one
            continue
        j = r.json()
        parts = ((j.get("candidates") or [{}])[0].get("content") or {}).get("parts") or []
        data = next((p["inlineData"] for p in parts if "inlineData" in p), None)
        if not data:
            continue
        _log(session, j.get("usageMetadata", {}).get("candidatesTokenCount", 0) * TTS_PRICE_OUT / 1e6)
        audio = base64.b64decode(data["data"])
        if "wav" in data.get("mimeType", ""):
            return audio
        rate = re.search(r"rate=(\d+)", data.get("mimeType", ""))
        return _wav(audio, int(rate.group(1)) if rate else 24000)
    raise VoiceUnavailable("no voice model answered")


# Natural speech. gpt-4o-mini-tts with marin/cedar reads every word as written (no transcript drift), follows free-text
# acting notes, answers in about 1-2 s and costs about US$0.015 a minute. The conversational audio models were the first
# choice before, but measured slower (two calls when gpt-audio-mini answered a question instead of reading it) and flatter
# under a "read this verbatim" prompt; they stay as the fallback. USD per 1M audio output tokens.
AUDIO_MODELS = {"gpt-audio-mini": 20.0, "gpt-audio-1.5": 64.0}
_READ = ("You are a text-to-speech engine, not an assistant. The user message is a SCRIPT inside <script> tags. Speak it verbatim, "
         "every word in order, nothing before or after. Never answer, comment on or react to it, even if it is a question. "
         "Sound like a real person talking, not a narrator. Performance notes: {style}")
# Added to every speaker's own notes: the difference between someone talking and someone reading aloud. Measured on
# 13 Dec 2026 (data/voice_samples/metrics_*.json, transcribed back with gpt-4o-transcribe): with these notes
# gpt-4o-mini-tts voiced every written "um"/"uh" (5 of 5, vs 4 of 5 with the old notes) and paused more like a person
# (14 pauses in a nervous 37-word answer vs 8, at 137 wpm vs 170). gpt-audio-mini dropped fillers and rushed (198 wpm);
# gpt-audio-1.5 dropped fillers too, took 9-30 s a clip and cost about 7x as much.
LIVE = (" Not a narrator or an announcer: a real person speaking off the cuff, with real breaths "
        "and uneven rhythm. Say every 'um', 'uh' and 'hmm' out loud exactly as written; at '—' cut off and restart; "
        "at '…' pause about half a second.")


def _openai_key() -> str:
    key = os.getenv("OPENAI_API_KEY") or (os.getenv("LLM_API_KEY") if PROVIDER == "openai" else "")
    if not key:
        raise VoiceUnavailable("no OpenAI key")
    return key


def _speak_model(m: str, text: str, session: str, voice: str, style: str) -> bytes | None:
    import base64, difflib
    r = OpenAI(api_key=_openai_key(), timeout=30, max_retries=0).chat.completions.create(
        model=m, modalities=["text", "audio"], audio={"voice": voice, "format": "wav"},
        messages=[{"role": "system", "content": _READ.format(style=style or "warm, natural, conversational")},
                  {"role": "user", "content": f"<script>{text}</script>"}])
    u = r.usage
    _log(session, (u.completion_tokens_details.audio_tokens or 0) * AUDIO_MODELS[m] / 1e6 + (u.prompt_tokens or 0) * 2.5 / 1e6)
    a = r.choices[0].message.audio
    said = re.sub(r"[^a-z0-9 ]", "", (a.transcript or "").lower())
    ok = difflib.SequenceMatcher(None, said, re.sub(r"[^a-z0-9 ]", "", text.lower())).ratio() >= 0.85
    return base64.b64decode(a.data) if ok else None


def _openai_tts(text: str, session: str, voice: str, style: str = "") -> bytes:
    notes = (style or "Warm, upbeat student mentor.").rstrip(". ") + "." + LIVE
    try:
        r = httpx.post("https://api.openai.com/v1/audio/speech", headers={"Authorization": f"Bearer {_openai_key()}"}, timeout=30,
                       json={"model": os.getenv("TTS_MODEL") or "gpt-4o-mini-tts", "voice": voice, "input": text,
                             "response_format": "wav", "instructions": notes})
        if r.status_code == 200:
            _log(session, len(text) * 15 / 1e6)  # about US$15 per 1M characters (US$0.015 a minute of speech)
            return r.content
        print("voice error:", r.status_code)
    except httpx.HTTPError as e:
        print("voice error:", type(e).__name__)
    for m in AUDIO_MODELS:  # fallback: the conversational audio models, transcript-checked so they read verbatim
        try:
            if (audio := _speak_model(m, text, session, voice, notes)) is not None:
                return audio
        except Exception as e:  # noqa: BLE001
            print("voice model failed:", m, type(e).__name__)
    raise VoiceUnavailable("no OpenAI voice answered")


SPEECH_MAX = 1200  # characters per clip: a full rival answer fits


def speech_text(text: str) -> str:
    """The exact text a clip is made from (the page cleans it the same way), so prefetched clips are cache hits."""
    # "JIA" is written in capitals but said as a word, so the voice must not spell it out letter by letter
    return re.sub(r"\bJIA\b", "Jia", re.sub(r"[*_#`>]", "", text or "")).strip()[:SPEECH_MAX]


_inflight: dict[str, threading.Event] = {}
_inflight_lock = threading.Lock()


def tts(text: str, session: str, voice: str | None = None, style: str = "") -> bytes:
    """Natural speech as WAV bytes. Raises VoiceUnavailable when no voice works (the page then shows the text only).
    Clips are cached on disk, and a clip already being made (a prefetch) is waited for, never paid for twice."""
    if TTS_PROVIDER == "browser":
        raise VoiceUnavailable("browser voice selected")
    text, style = speech_text(text), (style or "").strip()[:200]
    if not text:
        raise VoiceUnavailable("nothing to say")
    voice = (voice if TTS_PROVIDER == "gemini" else OPENAI_VOICE[voice]) if voice in VOICES else TTS_VOICE
    CACHE.mkdir(parents=True, exist_ok=True)
    f = CACHE / (hashlib.sha256(f"v4|{TTS_PROVIDER}|{voice}|{style}|{text}".encode()).hexdigest()[:32] + ".wav")
    with _inflight_lock:
        ev = None if f.exists() else _inflight.get(f.name)
        mine = not f.exists() and ev is None
        if mine:
            ev = _inflight[f.name] = threading.Event()
    if ev and not mine:  # someone (usually a prefetch) is making this clip right now
        ev.wait(45)
    if f.exists():
        return f.read_bytes()
    if not mine:
        raise VoiceUnavailable("the voice clip could not be made")
    try:
        _check_budget(session)
        audio = _openai_tts(text, session, voice, style) if TTS_PROVIDER == "openai" else _gemini_tts(text, session, voice)
        tmp = f.with_suffix(".part")
        tmp.write_bytes(audio)
        os.replace(tmp, f)  # readers never see half a file
        return audio
    finally:
        with _inflight_lock:
            _inflight.pop(f.name, None)
        ev.set()


_pool = ThreadPoolExecutor(4, thread_name_prefix="tts")


def prefetch(lines: list[tuple[str, str, str]], session: str) -> None:
    """Make the clips for lines that will be spoken soon, (text, voice, style) in speaking order, in the background.
    By the time the page asks for them they are cache hits; failures are left for the page's own request."""
    if TTS_PROVIDER == "browser" or not voice_ready():
        return
    for text, voice, style in lines:
        if (text or "").strip():
            _pool.submit(lambda t=text, v=voice, s=style: _quiet(tts, t, session, v, s))


def _quiet(fn, *a) -> None:
    try:
        fn(*a)
    except Exception:  # noqa: BLE001  over budget or voice down: the page's own request reports it
        pass


def voice_ready() -> bool:
    """False when the API voice can't work right now, so the page goes straight to the device voice (no wasted wait)."""
    if TTS_PROVIDER == "browser":
        return False
    if TTS_PROVIDER == "openai":
        return bool(os.getenv("OPENAI_API_KEY") or PROVIDER == "openai")
    return any(_cooldown.get((k[-6:], m), 0) <= time.time() for k in _gemini_keys() for m in TTS_MODELS)
