from __future__ import annotations

from typing import Any, Optional
from ..config import get_settings

try:
    from google import genai
    from google.genai import types as genai_types
except ImportError:
    genai = None
    genai_types = None


def get_llm_status() -> dict[str, Any]:
    settings = get_settings()
    return {
        "provider": "Google Gemini API",
        "model": settings.gemini_model,
        "sdk_installed": genai is not None,
        "api_key_configured": settings.is_gemini_configured,
        "active_mode": "gemini" if (genai is not None and settings.is_gemini_configured) else "extractive",
        "configuration_note": (
            "Ready for live grounded Gemini generation."
            if (genai is not None and settings.is_gemini_configured)
            else "Set GEMINI_API_KEY in backend/.env to enable generative Gemini responses. Currently operating in transparent Extractive Retrieval Mode."
        ),
    }


def generate_grounded_text(
    system_prompt: str,
    user_prompt: str,
    *,
    temperature: float = 0.1,
) -> tuple[Optional[str], Optional[str]]:
    """Call Google Gemini API with strict grounding instructions.

    Returns (text, error_message). Never fabricates responses on missing key or error.
    """
    settings = get_settings()
    if genai is None:
        return None, "google-genai SDK is not installed."
    if not settings.is_gemini_configured:
        return None, "GEMINI_API_KEY is not configured in backend/.env."

    try:
        client = genai.Client(api_key=settings.gemini_api_key)
        response = client.models.generate_content(
            model=settings.gemini_model,
            contents=user_prompt,
            config=genai_types.GenerateContentConfig(
                system_instruction=system_prompt,
                temperature=temperature,
            ) if genai_types is not None else None,
        )
        text = getattr(response, "text", None)
        if not text:
            return None, "Gemini returned an empty response."
        return text.strip(), None
    except Exception as exc:
        return None, f"Gemini API error: {str(exc)[:240]}"
