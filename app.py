"""
AudioScrapper — FastAPI backend for audio transcription and rule-based formatting.

Transcribes audio files using OpenAI Whisper (local), extracts rules from a PDF,
and applies those rules to the transcript using the Gemini API.
"""

import os
import time
import json
import logging
import tempfile
import shutil
import base64
import mimetypes
from pathlib import Path

import pymupdf as fitz  # PyMuPDF
import requests
import whisper
from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------

load_dotenv()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
WHISPER_MODEL = os.getenv("WHISPER_MODEL", "base")

UPLOAD_DIR = Path("uploads")
UPLOAD_DIR.mkdir(exist_ok=True)

ALLOWED_AUDIO_EXTENSIONS = {".mp3", ".wav", ".m4a"}
ALLOWED_PDF_EXTENSIONS = {".pdf"}

# ---------------------------------------------------------------------------
# Logging
# ---------------------------------------------------------------------------

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-8s  %(message)s",
)
logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# FastAPI app
# ---------------------------------------------------------------------------

app = FastAPI(
    title="AudioScrapper",
    description="Transcribe audio and apply PDF-based formatting rules via Gemini.",
    version="1.0.0",
)

# CORS — allow all origins during development
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount static files (frontend)
STATIC_DIR = Path("static")
if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

# ---------------------------------------------------------------------------
# Whisper model (lazy-loaded)
# ---------------------------------------------------------------------------

_whisper_model = None


def get_whisper_model():
    """Load the Whisper model once and cache it."""
    global _whisper_model
    if _whisper_model is None:
        logger.info("Loading Whisper model '%s' …", WHISPER_MODEL)
        _whisper_model = whisper.load_model(WHISPER_MODEL)
        logger.info("Whisper model loaded.")
    return _whisper_model


# ---------------------------------------------------------------------------
# Helper functions
# ---------------------------------------------------------------------------


def validate_file_extension(filename: str, allowed: set[str]) -> str:
    """Return the lower-cased extension if it is in *allowed*, else raise."""
    ext = Path(filename).suffix.lower()
    if ext not in allowed:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(allowed))}",
        )
    return ext


def transcribe_audio(file_path: str) -> str:
    """Transcribe an audio file using the local Whisper model."""
    logger.info("Transcribing audio: %s", file_path)
    model = get_whisper_model()
    result = model.transcribe(file_path)
    transcript = result.get("text", "").strip()
    logger.info("Transcription complete (%d chars).", len(transcript))
    return transcript


def extract_pdf_text(file_path: str) -> str:
    """Extract all text from a PDF using PyMuPDF."""
    logger.info("Extracting text from PDF: %s", file_path)
    text_parts: list[str] = []
    with fitz.open(file_path) as doc:
        for page_num, page in enumerate(doc, start=1):
            page_text = page.get_text()
            if page_text.strip():
                text_parts.append(page_text)
            logger.debug("  Page %d: %d chars", page_num, len(page_text))
    full_text = "\n".join(text_parts).strip()
    logger.info("PDF text extracted (%d chars across %d pages).", len(full_text), len(text_parts))
    return full_text


def call_gemini(pdf_rules: str, raw_transcript: str, audio_path: str) -> dict:
    """Send the transcript + audio + rules to Gemini for formatting and speaker analysis.

    Sends audio as base64 inline data so Gemini can hear the voices and
    identify speakers, genders, and accents/nativity.

    Returns a dict with keys: formatted_transcript, speaker_analysis.
    """
    if not GEMINI_API_KEY:
        raise HTTPException(
            status_code=500,
            detail="GEMINI_API_KEY is not configured. Set it in the .env file.",
        )

    url = (
        "https://generativelanguage.googleapis.com/v1beta/"
        "models/gemini-flash-latest:generateContent"
    )
    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": GEMINI_API_KEY,
    }

    # --- Encode audio as base64 for multimodal input ---
    mime_type = mimetypes.guess_type(audio_path)[0] or "audio/mpeg"
    with open(audio_path, "rb") as f:
        audio_b64 = base64.b64encode(f.read()).decode("utf-8")
    logger.info("Audio encoded as base64 (%d bytes, mime=%s).", len(audio_b64), mime_type)

    prompt = (
        "You are an expert audio analyst and transcript formatter. "
        "You have TWO tasks:\n\n"
        "TASK 1 — SPEAKER ANALYSIS:\n"
        "Listen to the provided audio carefully and determine:\n"
        "- The total number of distinct speakers\n"
        "- For each speaker, determine:\n"
        "  • A label (e.g. Speaker 1, Speaker 2, or a name if mentioned)\n"
        "  • Gender — MUST be one of these exact values:\n"
        "      - \"MSV\" (Male Speaker Voice)\n"
        "      - \"FSV\" (Female Speaker Voice)\n"
        "      - \"Unknown\"\n"
        "  • Nativity — MUST be one of these exact values:\n"
        "      - \"Native\" (native English speaker)\n"
        "      - \"Nonnative\" (non-native English speaker, has an accent)\n"
        "      - \"TTS\" (text-to-speech / computer-generated voice)\n"
        "      - \"Unknown\"\n\n"
        "TASK 2 — TRANSCRIPT FORMATTING:\n"
        "Read the following RULES document very carefully. It defines specific "
        "TAGS, markers, annotations, and formatting conventions.\n"
        "You MUST apply ALL tags and formatting rules from the document to the "
        "transcript. Do NOT skip or omit any tags. Every tag described in the "
        "rules MUST appear in the formatted transcript wherever it is required.\n"
        "If the rules define tags for things like speaker turns, hesitations, "
        "pauses, background noise, crosstalk, unintelligible speech, or any "
        "other annotations — include them ALL in the formatted transcript "
        "exactly as specified in the rules.\n\n"
        "IMPORTANT: The formatted_transcript in your response must be the "
        "COMPLETE transcript with ALL tags inserted where they belong. "
        "Do not provide a summary or partial transcript.\n\n"
        f"Rules Document:\n{pdf_rules}\n\n"
        f"Raw Transcript:\n{raw_transcript}\n\n"
        "Return your response as valid JSON with this exact structure:\n"
        '{\n'
        '  "speaker_analysis": {\n'
        '    "total_speakers": <number>,\n'
        '    "speakers": [\n'
        '      {\n'
        '        "label": "Speaker 1",\n'
        '        "gender": "MSV or FSV or Unknown",\n'
        '        "nativity": "Native or Nonnative or TTS or Unknown"\n'
        '      }\n'
        '    ]\n'
        '  },\n'
        '  "formatted_transcript": "the COMPLETE formatted transcript with ALL tags applied as per rules"\n'
        '}\n'
    )

    payload = {
        "contents": [
            {
                "parts": [
                    {
                        "inline_data": {
                            "mime_type": mime_type,
                            "data": audio_b64,
                        }
                    },
                    {"text": prompt},
                ],
            }
        ],
        "generationConfig": {
            "response_mime_type": "application/json",
        },
    }

    logger.info("Calling Gemini API (multimodal with audio) …")
    try:
        resp = requests.post(url, headers=headers, json=payload, timeout=180)
        resp.raise_for_status()
    except requests.RequestException as exc:
        logger.error("Gemini API error: %s", exc)
        raise HTTPException(
            status_code=502,
            detail=f"Gemini API request failed: {exc}",
        )

    data = resp.json()

    # Extract generated text from the response
    try:
        raw_text = data["candidates"][0]["content"]["parts"][0]["text"]
    except (KeyError, IndexError) as exc:
        logger.error("Unexpected Gemini response structure: %s", data)
        raise HTTPException(
            status_code=502,
            detail=f"Could not parse Gemini response: {exc}",
        )

    logger.info("Gemini response received (%d chars).", len(raw_text))

    # Parse the JSON response
    try:
        result = json.loads(raw_text)
    except json.JSONDecodeError:
        # Fallback: if Gemini didn't return valid JSON, wrap in a basic structure
        logger.warning("Gemini did not return valid JSON — using raw text as formatted transcript.")
        result = {
            "speaker_analysis": {
                "total_speakers": 1,
                "speakers": [{"label": "Speaker 1", "gender": "Unknown", "nativity": "Unknown"}],
            },
            "formatted_transcript": raw_text.strip(),
        }

    return result


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------


@app.get("/")
async def serve_index():
    """Serve the frontend."""
    index_path = STATIC_DIR / "index.html"
    if index_path.exists():
        return FileResponse(str(index_path))
    return {"message": "AudioScrapper API is running. Place your frontend in static/index.html."}


@app.get("/api/health")
async def health_check():
    """Simple health check endpoint."""
    return {
        "status": "healthy",
        "whisper_model": WHISPER_MODEL,
        "gemini_configured": bool(GEMINI_API_KEY),
    }


@app.post("/api/transcribe")
async def transcribe(
    audio: UploadFile = File(..., description="Audio file (MP3, WAV, or M4A)"),
    pdf: UploadFile = File(..., description="PDF file containing formatting rules"),
):
    """
    Transcribe an audio file and apply PDF-based formatting rules.

    1. Validates uploaded files.
    2. Saves audio temporarily & transcribes with Whisper.
    3. Extracts rules from the PDF.
    4. Sends transcript + rules to Gemini for formatting.
    5. Returns both raw and formatted transcripts.
    """
    start_time = time.time()

    # --- Validate file types ---
    validate_file_extension(audio.filename or "", ALLOWED_AUDIO_EXTENSIONS)
    validate_file_extension(pdf.filename or "", ALLOWED_PDF_EXTENSIONS)

    audio_filename = audio.filename or "audio"
    audio_path: str | None = None
    pdf_path: str | None = None

    try:
        # --- Save audio to uploads/ ---
        audio_ext = Path(audio_filename).suffix.lower()
        audio_path = str(UPLOAD_DIR / f"audio_{int(time.time())}{audio_ext}")
        logger.info("Saving uploaded audio to %s", audio_path)
        with open(audio_path, "wb") as f:
            shutil.copyfileobj(audio.file, f)

        # --- Save PDF to a temp file ---
        pdf_tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".pdf")
        pdf_path = pdf_tmp.name
        logger.info("Saving uploaded PDF to %s", pdf_path)
        with open(pdf_path, "wb") as f:
            shutil.copyfileobj(pdf.file, f)

        # --- Transcribe audio ---
        raw_transcript = transcribe_audio(audio_path)
        if not raw_transcript:
            raise HTTPException(status_code=422, detail="Whisper returned an empty transcript.")

        # --- Extract rules from PDF ---
        pdf_rules = extract_pdf_text(pdf_path)
        if not pdf_rules:
            raise HTTPException(status_code=422, detail="No text could be extracted from the PDF.")

        # --- Analyse & format with Gemini (multimodal) ---
        gemini_result = call_gemini(pdf_rules, raw_transcript, audio_path)

        processing_time = round(time.time() - start_time, 2)
        logger.info("Processing complete in %.2fs.", processing_time)

        return {
            "raw_transcript": raw_transcript,
            "rules_applied": pdf_rules,
            "formatted_transcript": gemini_result.get("formatted_transcript", raw_transcript),
            "speaker_analysis": gemini_result.get("speaker_analysis", {}),
            "audio_filename": audio_filename,
            "processing_time": processing_time,
        }

    finally:
        # --- Clean up temp files ---
        for path in (audio_path, pdf_path):
            if path and os.path.exists(path):
                try:
                    os.remove(path)
                    logger.debug("Removed temp file: %s", path)
                except OSError:
                    logger.warning("Could not remove temp file: %s", path)


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app:app", host="0.0.0.0", port=8000, reload=True)
