"""/api/insights/* — AI wording for the Insights "Ask Anna" box.

The SPA computes every number locally (deterministic answer engine). This
endpoint only rewrites the answer in plain language from the question plus a
compact JSON summary of those metrics, using the same Anthropic Messages helper
pattern as ``app/ai.py``. Any failure returns an error with ``fallback: true``
so the client keeps its local answer.
"""
import json
import os

import httpx
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator

from ..anna_settings import anthropic_key
from ..deps import require_admin
from ..errors import error

router = APIRouter(prefix="/api/insights", dependencies=[Depends(require_admin)])

ANTHROPIC_URL = "https://api.anthropic.com/v1/messages"
MAX_QUESTION_CHARS = 500
MAX_METRICS_BYTES = 24_000
# Models that accept the server-side refusal fallback (beta) — others omit it.
_FALLBACK_MODELS = ("claude-opus-5-5", "claude-opus-5", "claude-fable-5-2", "claude-fable-5-1", "claude-sonnet-5-5")

SYSTEM = (
    "You are Anna, the analytics assistant inside QuickHire, a CDL truck-driver recruiting CRM. "
    "Answer the recruiting manager's question using ONLY the JSON metrics provided. Quote the specific "
    "numbers and the comparison period for every claim, name the segment (source, recruiter, carrier, "
    "position or state) that explains most of any change, and end with one concrete next step. "
    "If the metrics do not contain the answer, say so plainly instead of guessing. When "
    "`includesExampleData` is true, mention that some trends use labelled example history. "
    "Reply in plain text (no markdown headings or tables), at most 120 words."
)


def insights_model() -> str:
    return os.environ.get("INSIGHTS_MODEL") or "claude-opus-5-5"


class AskBody(BaseModel):
    question: str = Field(..., min_length=1)
    metrics: dict = Field(default_factory=dict)

    @field_validator("question")
    @classmethod
    def _question(cls, v: str) -> str:
        v = (v or "").strip()
        if not v:
            raise ValueError("question is required")
        if len(v) > MAX_QUESTION_CHARS:
            raise ValueError(f"question must be at most {MAX_QUESTION_CHARS} characters")
        return v


async def _ask_claude(api_key: str, model: str, question: str, metrics: dict) -> str:
    """One Messages API call (same pattern as ai._anthropic), returning plain text."""
    body: dict = {
        "model": model,
        "max_tokens": 16000,
        "system": SYSTEM,
        "output_config": {"effort": "medium"},
        "messages": [{
            "role": "user",
            "content": f"Metrics (JSON):\n{json.dumps(metrics, separators=(',', ':'))}\n\nQuestion: {question}",
        }],
    }
    headers = {"x-api-key": api_key, "anthropic-version": "2023-06-01", "content-type": "application/json"}
    if model in _FALLBACK_MODELS:
        body["fallbacks"] = "default"
        headers["anthropic-beta"] = "server-side-fallback-2026-07-01"
    async with httpx.AsyncClient(timeout=90) as client:
        res = await client.post(ANTHROPIC_URL, headers=headers, json=body)
    if not res.is_success:
        raise RuntimeError(f"Anthropic API error {res.status_code}")
    data = res.json()
    if data.get("stop_reason") == "refusal":
        raise RuntimeError("The model declined to answer")
    # thinking / fallback blocks can precede the answer — collect only text blocks
    text = "\n".join(b.get("text", "") for b in (data.get("content") or []) if b.get("type") == "text").strip()
    if not text:
        raise RuntimeError("Empty answer from the model")
    return text


@router.post("/ask")
async def ask(body: AskBody):
    metrics_json = json.dumps(body.metrics, separators=(",", ":"))
    if len(metrics_json.encode("utf-8")) > MAX_METRICS_BYTES:
        raise error(413, "metrics summary is too large", fallback=True)
    key = await anthropic_key()
    if not key:
        raise error(503, "AI is not configured (no Anthropic API key)", fallback=True)
    model = insights_model()
    try:
        answer = await _ask_claude(key, model, body.question, body.metrics)
    except Exception as e:  # noqa: BLE001 — any provider failure → client keeps the local answer
        raise error(502, f"AI answer unavailable: {e}", fallback=True)
    return {"answer": answer, "model": model, "source": "ai"}
