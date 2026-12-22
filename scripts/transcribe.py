import json
import os
import subprocess
import sys

import numpy as np


def main() -> int:
    if len(sys.argv) != 2:
        print(json.dumps({"error": "Usage: transcribe.py AUDIO_PATH"}))
        return 2

    try:
        from faster_whisper import WhisperModel
    except ImportError:
        print(json.dumps({
            "error": "Local Whisper is not installed. Run: python -m pip install faster-whisper"
        }))
        return 3

    audio_path = sys.argv[1]
    model_name = os.environ.get("WHISPER_MODEL", "base")
    device = os.environ.get("WHISPER_DEVICE", "cpu")
    compute_type = os.environ.get("WHISPER_COMPUTE_TYPE", "int8" if device == "cpu" else "float16")

    try:
        # Decode through the app's existing FFmpeg requirement instead of
        # faster-whisper's PyAV path. This keeps transcription compatible with
        # current PyAV releases on Windows/Python 3.13.
        decoded = subprocess.run(
            ["ffmpeg", "-v", "error", "-i", audio_path, "-f", "s16le", "-ac", "1", "-ar", "16000", "pipe:1"],
            check=True,
            capture_output=True,
        ).stdout
        audio = np.frombuffer(decoded, dtype=np.int16).astype(np.float32) / 32768.0
        model = WhisperModel(model_name, device=device, compute_type=compute_type)
        segments, info = model.transcribe(audio, vad_filter=True, beam_size=5)
        result = {
            "language": info.language,
            "duration": float(info.duration or 0),
            "segments": [
                {
                    "start": round(float(segment.start), 3),
                    "end": round(float(segment.end), 3),
                    "text": " ".join(segment.text.strip().split()),
                }
                for segment in segments
                if segment.text.strip()
            ],
        }
        print(json.dumps(result, ensure_ascii=False))
        return 0
    except FileNotFoundError as error:
        print(json.dumps({"error": "FFmpeg is required to decode the MP3. Install FFmpeg and make sure ffmpeg is on PATH, then restart the development server."}))
        return 1
    except Exception as error:
        print(json.dumps({"error": f"Whisper transcription failed: {error}"}))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
