# 🎙️ AudioScrapper

**Transcribe audio files and apply custom formatting rules using AI.**

AudioScrapper is a FastAPI-powered tool that:
1. Transcribes audio files locally using **OpenAI Whisper**
2. Extracts formatting rules from an uploaded **PDF** document
3. Applies those rules to the transcript using the **Google Gemini API**

---

## ✨ Features

- **Local Audio Transcription** — Uses OpenAI Whisper running entirely on your machine (no cloud transcription costs)
- **PDF Rule Extraction** — Parses PDF documents to extract formatting rules using PyMuPDF
- **AI-Powered Formatting** — Sends the transcript and rules to Google Gemini for intelligent formatting
- **REST API** — Clean FastAPI endpoints with automatic Swagger docs at `/docs`
- **Multiple Audio Formats** — Supports MP3, WAV, and M4A files
- **Health Check** — Built-in health endpoint for monitoring

---

## 📋 Prerequisites

- **Python 3.8+**
- **ffmpeg** — Required by Whisper for audio processing
  ```bash
  # macOS
  brew install ffmpeg

  # Ubuntu / Debian
  sudo apt update && sudo apt install ffmpeg

  # Windows (via Chocolatey)
  choco install ffmpeg
  ```
- **Google Gemini API Key** — See [Getting a Gemini API Key](#-getting-a-gemini-api-key) below

---

## 🚀 Installation

### 1. Clone the repository

```bash
git clone <your-repo-url>
cd AudioScrapper
```

### 2. Create a virtual environment

```bash
python -m venv venv
source venv/bin/activate   # macOS / Linux
# venv\Scripts\activate    # Windows
```

### 3. Install dependencies

```bash
pip install -r requirements.txt
```

### 4. Configure environment variables

```bash
cp .env.example .env
```

Open `.env` and set your Gemini API key:

```
GEMINI_API_KEY=your_actual_api_key_here
WHISPER_MODEL=base
```

### Available Whisper models

| Model    | Size   | English-only | Speed     |
|----------|--------|--------------|-----------|
| `tiny`   | 39 M   | ✅           | ~32x      |
| `base`   | 74 M   | ✅           | ~16x      |
| `small`  | 244 M  | ✅           | ~6x       |
| `medium` | 769 M  | ✅           | ~2x       |
| `large`  | 1550 M | ❌           | 1x        |

---

## 🔑 Getting a Gemini API Key

1. Go to [Google AI Studio](https://aistudio.google.com/apikey)
2. Sign in with your Google account
3. Click **"Create API Key"**
4. Copy the key and paste it into your `.env` file

---

## 🏃 Usage

### Start the server

```bash
python app.py
```

The server starts at **http://localhost:8000**.

### API Endpoints

| Method | Endpoint           | Description                          |
|--------|--------------------|--------------------------------------|
| `GET`  | `/`                | Serves the frontend (`static/index.html`) |
| `GET`  | `/api/health`      | Health check                         |
| `POST` | `/api/transcribe`  | Transcribe audio + apply PDF rules   |
| `GET`  | `/docs`            | Interactive Swagger API docs         |

### Using the API with cURL

```bash
curl -X POST http://localhost:8000/api/transcribe \
  -F "audio=@recording.mp3" \
  -F "pdf=@rules.pdf"
```

### Example response

```json
{
  "raw_transcript": "The raw transcribed text from the audio...",
  "rules_applied": "The text extracted from the PDF...",
  "formatted_transcript": "The transcript after applying the rules...",
  "audio_filename": "recording.mp3",
  "processing_time": 12.34
}
```

---

## 🎵 Supported Formats

### Audio
- `.mp3` — MPEG Audio Layer 3
- `.wav` — Waveform Audio
- `.m4a` — MPEG-4 Audio

### Documents
- `.pdf` — Portable Document Format (for rules)

---

## 📁 Project Structure

```
AudioScrapper/
├── app.py              # FastAPI application (main entry point)
├── requirements.txt    # Python dependencies
├── .env.example        # Example environment variables
├── .env                # Your local environment variables (git-ignored)
├── .gitignore          # Git ignore rules
├── README.md           # This file
├── static/             # Frontend files
│   └── index.html      # Web UI
└── uploads/            # Temporary audio uploads (git-ignored)
```

---

## 📄 License

MIT
