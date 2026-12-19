"""ElevenLabs generator for Dhaba Rush sound (owner's request, 19 Dec 2026).

usage: python3 -I tools/audio/elevenlabs.py JOBS.json OUTDIR   (key: ~/.elevenlabs_key, sk_..., needs Sound Effects and Music access)
JOBS: [{"name", "kind": "sfx"|"amb"|"music", "fmt", "text", "seconds", "loop", "influence", "versions"}]
sfx  -> POST /v1/sound-generation, raw PCM 44.1 kHz stereo, mixed and halved to 22050 Hz and written as WAV (the game's format)
music-> POST /v1/music, MP3 44.1 kHz 128 kbps
The key is read from ~/.elevenlabs_key and never printed.
"""
import array
import json
import os
import sys
import time
import urllib.error
import urllib.request
import wave

KEY = open(os.path.expanduser("~/.elevenlabs_key")).read().strip()
API = "https://api.elevenlabs.io"


def post(path, body, fmt):
    req = urllib.request.Request(f"{API}{path}?output_format={fmt}", data=json.dumps(body).encode(),
                                 headers={"xi-api-key": KEY, "Content-Type": "application/json"}, method="POST")
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            msg = e.read()[:400].decode("utf8", "replace")
            if e.code in (429, 500, 502, 503) and attempt < 2:
                time.sleep(5 * (attempt + 1))
                continue
            raise SystemExit(f"HTTP {e.code} on {path}: {msg}")


def main():
    jobs = json.load(open(sys.argv[1]))
    out = sys.argv[2]
    os.makedirs(out, exist_ok=True)
    for j in jobs:
        for v in range(1, int(j.get("versions", 3)) + 1):
            name = f"{j['name']}_v{v}"
            if j["kind"] == "amb":
                # long loops (day / night backgrounds): small MP3 straight from the API
                path = os.path.join(out, name + ".mp3")
                if os.path.exists(path):
                    continue
                body = {"text": j["text"], "duration_seconds": float(j["seconds"]),
                        "prompt_influence": float(j.get("influence", 0.4)), "loop": True,
                        "model_id": "eleven_text_to_sound_v2"}
                open(path, "wb").write(post("/v1/sound-generation", body, j.get("fmt", "mp3_22050_32")))
            elif j["kind"] == "sfx":
                path = os.path.join(out, name + ".wav")
                if os.path.exists(path):
                    continue
                body = {"text": j["text"], "duration_seconds": float(j["seconds"]),
                        "prompt_influence": float(j.get("influence", 0.5))}
                if j.get("loop"):
                    body["loop"] = True
                    body["model_id"] = "eleven_text_to_sound_v2"
                pcm = post("/v1/sound-generation", body, "pcm_44100")
                # 44.1 kHz stereo 16-bit -> 22.05 kHz mono (the game's sounds): each output
                # sample is the mean of two stereo frames (L1, R1, L2, R2)
                n = len(pcm) // 8
                vals = array.array("h", pcm[: n * 8])
                half = array.array("h", ((vals[4 * i] + vals[4 * i + 1] + vals[4 * i + 2] + vals[4 * i + 3]) // 4
                                         for i in range(n)))
                with wave.open(path, "wb") as w:
                    w.setnchannels(1)
                    w.setsampwidth(2)
                    w.setframerate(22050)
                    w.writeframes(half.tobytes())
            else:
                path = os.path.join(out, name + ".mp3")
                if os.path.exists(path):
                    continue
                body = {"prompt": j["text"], "music_length_ms": int(float(j["seconds"]) * 1000),
                        "model_id": "music_v1", "force_instrumental": True}
                data = post("/v1/music", body, j.get("fmt", "mp3_44100_64"))
                open(path, "wb").write(data)
            print(f"made {name} ({os.path.getsize(path) // 1024} KB)", flush=True)


main()
