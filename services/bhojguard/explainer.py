"""
BhojGuard EN/HI Explainer + Deterministic Numeric Fact-Checker + Amazon Polly Audio.

Calls Amazon Bedrock when enabled, verifies every number in the generated text
against the Python Danger Zone engine output, and falls back instantly to
verified EN/HI templates on any number mismatch or Bedrock throttling.
"""

from __future__ import annotations

import base64
import json
import os
import re
from dataclasses import asdict, dataclass
from typing import Any

from .engine import FoodAssessmentResult

_NUMBER_RE = re.compile(r"-?\d+(?:\.\d+)?")

_FOOD_LABELS = {
    "DAIRY_PANEER": ("Paneer & Dairy Gravy", "पनीर और डेयरी ग्रेवी"),
    "COOKED_RICE": ("Cooked Rice / Biryani", "पका हुआ चावल / बिरयानी"),
    "DRY_MITHAI": ("Dry Mithai & Sweets", "सूखी मिठाई"),
}


@dataclass(frozen=True)
class ExplanationResult:
    english: str
    hindi: str
    source: str  # "LIVE_BEDROCK_VERIFIED" | "TEMPLATE_FALLBACK"
    fact_check_passed: bool
    fact_check_note: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _allowed_numbers(assessment: FoodAssessmentResult) -> set[float]:
    """Numbers that are factually grounded in the Python engine output or FSSAI rules."""
    nums = {
        4.0,
        60.0,
        75.0,
        2.0,
        float(assessment.hours_unrefrigerated),
        float(assessment.pickup_eta_minutes),
        float(assessment.ambient_temp_c),
        float(assessment.remaining_safe_minutes),
        float(assessment.effective_exposure_minutes),
        float(assessment.max_safe_minutes),
        round(assessment.ambient_temp_c),
        round(assessment.hours_unrefrigerated),
    }
    return nums


def verify_numeric_fidelity(text: str, assessment: FoodAssessmentResult) -> tuple[bool, list[float]]:
    """
    Deterministic numeric fact-checker.
    Every number appearing in the generated explanation must match a grounded
    value from the Python food-safety assessment (or FSSAI 4°C/60°C/75°C constants).
    """
    allowed = _allowed_numbers(assessment)
    unexpected: list[float] = []
    for raw in _NUMBER_RE.findall(text):
        val = float(raw)
        if not any(abs(val - ref) < 0.15 for ref in allowed):
            unexpected.append(val)
    return (len(unexpected) == 0, unexpected)


def build_template_explanation(assessment: FoodAssessmentResult) -> tuple[str, str]:
    en_food, hi_food = _FOOD_LABELS.get(assessment.food_class, (assessment.food_class, assessment.food_class))
    temp = assessment.ambient_temp_c
    hrs = assessment.hours_unrefrigerated
    rem = assessment.remaining_safe_minutes
    eta = assessment.pickup_eta_minutes

    if assessment.verdict == "DONATE_TIER_A":
        en = (
            f"{en_food} left unrefrigerated for {hrs} hours at {temp}°C still has {rem} safe minutes "
            f"after a {eta}-minute pickup. Safe for immediate NGO donation (4°C to 60°C is the Danger Zone)."
        )
        hi = (
            f"{hi_food} को {temp}°C तापमान पर {hrs} घंटे बाहर रखने के बाद और {eta} मिनट की पिकअप यात्रा के बाद "
            f"अभी {rem} सुरक्षित मिनट बचे हैं। यह तुरंत दान के लिए सुरक्षित है (4°C से 60°C खतरे का क्षेत्र है)।"
        )
    elif assessment.verdict == "REHEAT_ONLY":
        en = (
            f"{en_food} left out for {hrs} hours at {temp}°C has only {rem} safe minutes left after {eta}-minute transit. "
            f"Do not donate to shelters; bring to a rolling 75°C reheat immediately or divert to compost."
        )
        hi = (
            f"{hi_food} ({hrs} घंटे, {temp}°C) में {eta} मिनट की यात्रा के बाद केवल {rem} सुरक्षित मिनट बचे हैं। "
            f"इसे आश्रय गृह में दान न करें; तुरंत 75°C तक अच्छी तरह गर्म करें या कम्पोस्ट में भेजें।"
        )
    else:
        if assessment.bacillus_cereus_toxin_risk:
            en = (
                f"Do not donate or reheat this {en_food} ({hrs} hours at {temp}°C; {rem} safe minutes left). "
                f"Cooked rice in the 4°C to 60°C Danger Zone can form heat-stable toxins that reheating cannot destroy. Send to compost or bio-gas."
            )
            hi = (
                f"इस {hi_food} ({hrs} घंटे, {temp}°C; {rem} सुरक्षित मिनट) को दान न करें और न ही दोबारा गर्म करें। "
                f"4°C से 60°C में रखे चावल में ऐसे विषाक्त तत्व बन सकते हैं जो गर्म करने से भी नहीं जाते। इसे कम्पोस्ट या बायो-गैस में भेजें।"
            )
        else:
            en = (
                f"Do not donate this {en_food} ({hrs} hours at {temp}°C; {rem} safe minutes left). "
                f"Winter air between 4°C and 60°C is not a fridge — divert this batch to compost or bio-gas."
            )
            hi = (
                f"इस {hi_food} ({hrs} घंटे, {temp}°C; {rem} सुरक्षित मिनट) को दान न करें। "
                f"4°C से 60°C के बीच की सर्द हवा फ्रिज नहीं है — इस बैच को कम्पोस्ट या बायो-गैस में भेजें।"
            )
    return en, hi


def explain_assessment(
    assessment: FoodAssessmentResult,
    *,
    bedrock_override_text: dict[str, str] | None = None,
) -> ExplanationResult:
    """
    Generate EN/HI plain-language summaries via Amazon Bedrock, validated by
    the deterministic numeric fact-checker. Falls back to verified templates on
    mismatch, throttling, or offline execution.
    """
    fallback_en, fallback_hi = build_template_explanation(assessment)

    candidate: dict[str, str] | None = bedrock_override_text
    if candidate is None and os.getenv("FOGSHIELD_USE_AWS") == "true" and os.getenv("BEDROCK_MODEL_ID"):
        try:
            import boto3  # type: ignore

            client = boto3.client("bedrock-runtime", region_name=os.getenv("AWS_REGION", "ap-southeast-1"))
            prompt = (
                "Return ONLY valid JSON with keys 'english' and 'hindi'. "
                "Write warm, plain-language 2-sentence food safety guidance for a wedding caterer using ONLY these exact facts: "
                + json.dumps(assessment.to_dict())
            )
            body = json.dumps(
                {
                    "anthropic_version": "bedrock-2023-05-31",
                    "max_tokens": 350,
                    "temperature": 0.1,
                    "messages": [{"role": "user", "content": prompt}],
                }
            )
            resp = client.invoke_model(
                modelId=os.getenv("BEDROCK_MODEL_ID"),
                contentType="application/json",
                accept="application/json",
                body=body,
            )
            payload = json.loads(resp["body"].read().decode("utf-8"))
            raw_text = payload.get("content", [{}])[0].get("text", "{}")
            parsed = json.loads(raw_text)
            if isinstance(parsed, dict) and "english" in parsed and "hindi" in parsed:
                candidate = {"english": str(parsed["english"]), "hindi": str(parsed["hindi"])}
        except Exception:
            candidate = None

    if candidate is not None:
        en_ok, en_bad = verify_numeric_fidelity(candidate.get("english", ""), assessment)
        hi_ok, hi_bad = verify_numeric_fidelity(candidate.get("hindi", ""), assessment)
        if en_ok and hi_ok:
            return ExplanationResult(
                english=candidate["english"],
                hindi=candidate["hindi"],
                source="LIVE_BEDROCK_VERIFIED",
                fact_check_passed=True,
                fact_check_note="All numbers verified against Python Danger Zone engine.",
            )
        return ExplanationResult(
            english=fallback_en,
            hindi=fallback_hi,
            source="TEMPLATE_FALLBACK",
            fact_check_passed=False,
            fact_check_note=f"Fact-checker blocked mismatched numbers {en_bad + hi_bad}; fell back to verified EN/HI template.",
        )

    return ExplanationResult(
        english=fallback_en,
        hindi=fallback_hi,
        source="TEMPLATE_FALLBACK",
        fact_check_passed=True,
        fact_check_note="Verified deterministic EN/HI safety template.",
    )


def synthesize_polly_audio(text: str, language: str = "en") -> dict[str, Any]:
    """
    Synthesize spoken audio via Amazon Polly (Kajal / Aditi Indian voices).
    Returns base64 MP3 when AWS Polly is active, or a browser SpeechSynthesis
    fallback descriptor when offline.
    """
    voice_id = "Aditi" if language.lower().startswith("hi") else "Kajal"
    engine = "standard" if voice_id == "Aditi" else "neural"

    if os.getenv("FOGSHIELD_USE_AWS") == "true":
        try:
            import boto3  # type: ignore

            polly = boto3.client("polly", region_name=os.getenv("AWS_REGION", "ap-southeast-1"))
            resp = polly.synthesize_speech(
                Text=text,
                OutputFormat="mp3",
                VoiceId=voice_id,
                Engine=engine,
            )
            audio_bytes = resp["AudioStream"].read()
            return {
                "source": "LIVE_POLLY",
                "voiceId": voice_id,
                "contentType": "audio/mpeg",
                "audioBase64": base64.b64encode(audio_bytes).decode("ascii"),
            }
        except Exception:
            pass

    return {
        "source": "BROWSER_SPEECH_FALLBACK",
        "voiceId": voice_id,
        "languageCode": "hi-IN" if language.lower().startswith("hi") else "en-IN",
        "text": text,
    }
