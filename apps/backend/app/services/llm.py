"""LLM access via OpenRouter's OpenAI-compatible API, with a demo fallback.

The product must never show a dead chat. When ``OPENROUTER_API_KEY`` is not
configured — or the provider fails before the first token — we stream a warm,
canned bilingual reply instead, clearly labelled as demo mode.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import re
import uuid
from collections.abc import AsyncIterator, Sequence
from typing import Any

from app.core.config import Settings
from app.prompts.system import SYSTEM_PROMPT
from app.schemas.chat import ChatMessage, DoneEvent, ErrorEvent, TokenEvent

logger = logging.getLogger(__name__)

Event = TokenEvent | DoneEvent | ErrorEvent

_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
_FALLBACK_DELAY_S = 0.02

#: Canned replies (still streamed) when no LLM is reachable. Each one is warm,
#: bilingual-friendly, and transparent about being demo mode.
_FALLBACK_REPLIES: dict[str, tuple[str, ...]] = {
    "hi": (
        (
            "मैं यहीं हूँ, आपके साथ। 💛 जो आपने कहा, वह मायने रखता है। "
            "(डेमो मोड में हूँ, इसलिए यह एक तैयार जवाब है।) थोड़ा और बताइए — "
            "आज आपको कैसा महसूस हो रहा है?"
        ),
        (
            "सुन रहा हूँ, धीरे-धीरे बताइए। 💛 आप इसमें अकेले नहीं हैं। "
            "(अभी भाषा-मॉडल जुड़ा नहीं है, इसलिए यह तैयार जवाब है।) "
            "क्या आज कुछ ऐसा हुआ जो मन में रह गया?"
        ),
        (
            "आपकी बात समझ रहा हूँ, और आपका यहाँ होना ज़रूरी है। 💛 "
            "(डेमो मोड — यह तैयार जवाब है।) बताइए, अभी सबसे ज़्यादा किस बात "
            "का बोझ लग रहा है?"
        ),
    ),
    "en": (
        (
            "I'm right here with you. 💛 What you said matters. "
            "(I'm in demo mode — the language model isn't connected yet, so this is a "
            "ready-made reply.) Tell me a little more — how are you feeling right now?"
        ),
        (
            "I'm listening, take your time. 💛 You're not alone in this. "
            "(Demo mode for now, so this reply is ready-made.) Has anything happened "
            "today that's been sitting heavy on your mind?"
        ),
        (
            "I hear you, and I'm glad you're here. 💛 (Just so you know, I'm in demo "
            "mode — this is a ready-made reply.) What's weighing on you the most right "
            "now, in your own words?"
        ),
    ),
}


class LLMService:
    """Streams companion replies, degrading to canned text when unavailable."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._client: Any | None = None
        self._client_lock = asyncio.Lock()

    @property
    def configured(self) -> bool:
        """True when OpenCode Go or OpenRouter has a usable key."""
        return self._settings.llm_configured

    def build_messages(self, messages: Sequence[ChatMessage]) -> list[dict[str, str]]:
        """System prompt plus a bounded window of the client-supplied history."""
        window = list(messages)[-self._settings.llm_history_messages :]
        return [
            {"role": "system", "content": SYSTEM_PROMPT},
            *(
                {"role": message.role, "content": message.content} for message in window
            ),
        ]

    async def stream_chat(self, messages: Sequence[ChatMessage]) -> AsyncIterator[Event]:
        """Yield ``token`` events, then exactly one ``done`` or ``error`` event."""
        if not self.configured:
            logger.info("OPENROUTER_API_KEY is not set; streaming the canned demo reply")
            async for event in self._stream_fallback(messages):
                yield event
            return

        emitted = False
        try:
            async for text in self._stream_provider(self.build_messages(messages)):
                emitted = True
                yield TokenEvent(text=text)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.exception("LLM request failed")
            if emitted:
                yield ErrorEvent(message="I lost the connection while replying. Please try again.")
                return
            logger.warning("Falling back to the canned demo reply: %s", exc)
            async for event in self._stream_fallback(messages):
                yield event
            return

        yield DoneEvent()

    # --- OpenRouter ---------------------------------------------------------

    async def _get_client(self) -> Any:
        if self._client is not None:
            return self._client
        async with self._client_lock:
            if self._client is None:
                from openai import AsyncOpenAI

                self._client = AsyncOpenAI(
                    api_key=self._settings.resolved_llm_api_key,
                    base_url=self._settings.resolved_llm_base_url,
                    timeout=self._settings.llm_timeout_s,
                    max_retries=1,
                    default_headers=self._settings.llm_default_headers,
                )
        return self._client

    async def _stream_provider(self, messages: list[dict[str, str]]) -> AsyncIterator[str]:
        client = await self._get_client()
        stream = await client.chat.completions.create(
            model=self._settings.resolved_llm_model,
            messages=messages,  # type: ignore[arg-type] - plain OpenAI message dicts
            temperature=self._settings.llm_temperature,
            max_tokens=self._settings.llm_max_tokens,
            stream=True,
            extra_headers={"x-opencode-session": f"ses_{uuid.uuid4().hex}"},
            extra_body=self._settings.llm_extra_body,
        )
        async for chunk in stream:
            if not chunk.choices:
                continue
            delta = chunk.choices[0].delta
            content = getattr(delta, "content", None) if delta else None
            if content:
                yield content

    # --- Demo fallback ------------------------------------------------------

    async def _stream_fallback(self, messages: Sequence[ChatMessage]) -> AsyncIterator[Event]:
        reply = self._fallback_reply(messages)
        for token in re.findall(r"\S+\s*", reply):
            yield TokenEvent(text=token)
            await asyncio.sleep(_FALLBACK_DELAY_S)
        yield DoneEvent()

    @staticmethod
    def _fallback_reply(messages: Sequence[ChatMessage]) -> str:
        last_user = next((message.content for message in reversed(messages) if message.role == "user"), "")
        language = "hi" if _DEVANAGARI_RE.search(last_user) else "en"
        variants = _FALLBACK_REPLIES[language]
        digest = hashlib.sha256(last_user.encode("utf-8")).hexdigest()
        return variants[int(digest, 16) % len(variants)]
