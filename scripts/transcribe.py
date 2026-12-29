import json
import os
import subprocess
import sys

import numpy as np

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="backslashreplace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="backslashreplace")


def main() -> int:
    if len(sys.argv) not in (2, 3):
        print(json.dumps({"error": "Usage: transcribe.py AUDIO_PATH [SCRIPT_PROMPT]"}))
        return 2

    try:
        from faster_whisper import WhisperModel
    except ImportError:
        print(json.dumps({
            "error": "Local Whisper is not installed. Run: python -m pip install faster-whisper"
        }))
        return 3

    audio_path = sys.argv[1]
    script_prompt = sys.argv[2].strip() if len(sys.argv) == 3 else ""
    model_name = os.environ.get("WHISPER_MODEL", "base")
    device = os.environ.get("WHISPER_DEVICE", "cpu")
    compute_type = os.environ.get("WHISPER_COMPUTE_TYPE", "int8" if device == "cpu" else "float16")

    try:
        # Decode through the app's existing FFmpeg requirement instead of
        # faster-whisper's PyAV path. This keeps transcription compatible with
        # current PyAV releases on Windows/Python 3.13.
        try:
            decoded = subprocess.run(
                ["ffmpeg", "-v", "error", "-i", audio_path, "-f", "s16le", "-ac", "1", "-ar", "16000", "pipe:1"],
                check=True,
                capture_output=True,
            ).stdout
            audio = np.frombuffer(decoded, dtype=np.int16).astype(np.float32) / 32768.0
        except FileNotFoundError:
            # PyAV can decode the input directly when the FFmpeg executable is
            # unavailable. Avoid faster-whisper's PyAV call, which passes an
            # option unsupported by current PyAV releases on Windows.
            import av

            resampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
            chunks = []
            with av.open(audio_path, mode="r") as container:
                for frame in container.decode(audio=0):
                    chunks.extend(converted.to_ndarray().reshape(-1) for converted in resampler.resample(frame))
                chunks.extend(converted.to_ndarray().reshape(-1) for converted in resampler.resample(None))
            audio = np.concatenate(chunks).astype(np.float32) / 32768.0
        model = WhisperModel(model_name, device=device, compute_type=compute_type)
        segments, info = model.transcribe(
            audio,
            language=os.environ.get("WHISPER_LANGUAGE") or None,
            initial_prompt=script_prompt or None,
            vad_filter=False,
            beam_size=5,
            word_timestamps=True,
            condition_on_previous_text=False,
        )
        result = {
            "language": info.language,
            "duration": float(info.duration or 0),
            "segments": [
                {
                    "start": round(float(segment.start), 3),
                    "end": round(float(segment.end), 3),
                    "text": " ".join(segment.text.strip().split()),
                    "words": [
                        {
                            "start": round(float(word.start), 3),
                            "end": round(float(word.end), 3),
                            "word": word.word.strip(),
                        }
                        for word in (segment.words or [])
                        if word.word.strip()
                    ],
                }
                for segment in segments
                if segment.text.strip()
            ],
        }
        print(json.dumps(result, ensure_ascii=False))
        return 0
    except FileNotFoundError as error:
        print(json.dumps({"error": f"The audio file could not be found: {error}"}))
        return 1
    except Exception as error:
        print(json.dumps({"error": f"Whisper transcription failed: {error}"}))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
