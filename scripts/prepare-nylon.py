"""Build separate CC0 pick and fingerstyle banks from Meta Nylon v1.0.1.
Usage: python3 scripts/prepare-nylon.py path/to/meta-open-sound-meta-nylon-guitar-wav.zip [picked|fingerstyle]
Requires numpy, scipy and ffmpeg. Files contain isolated notes, never rendered phrases.
"""
import hashlib
import io
import math
import subprocess
import sys
import warnings
import zipfile
from pathlib import Path

import numpy as np
from scipy.io import wavfile

ROOT = Path(__file__).resolve().parents[1] / "public/audio"
STRINGS = [("LowE", 40), ("A", 45), ("D", 50), ("G", 55), ("B", 59), ("HighE", 64)]
NAMES = "C Cs D Ds E F Fs G Gs A As B".split()


def convert(data, dest):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", wavfile.WavFileWarning)
        sr, samples = wavfile.read(io.BytesIO(data))
    assert sr == 48000 and samples.dtype == np.int32 and samples.shape[1] == 2
    stereo = samples.astype(np.float64) / 2**31
    # Align each attack with the written beat, retaining a short lead-in for the fingertip.
    level = np.max(np.abs(stereo), axis=1)
    start = max(0, int(np.argmax(level > level.max() * .023)) - int(sr * .003))
    stereo = stereo[start:]
    # Partially match perceived attack levels. Keep the player's dynamics and stereo image.
    rms = np.sqrt(np.mean(stereo[:sr // 3] ** 2))
    target = 10 ** (-21 / 20)
    gain = min(.48 / level.max(), (target / max(rms, .001)) ** .77 * 1.3)
    assert len(stereo) > sr and math.isfinite(gain)
    subprocess.run(["ffmpeg", "-nostdin", "-y", "-v", "error", "-f", "f32le", "-ar", str(sr),
                    "-ac", "2", "-i", "pipe:0", "-map_metadata", "-1", "-codec:a", "libmp3lame",
                    "-q:a", "2", str(dest)], input=(stereo * gain).astype("<f4").tobytes(), check=True)


if __name__ == "__main__":
    bank = sys.argv[2] if len(sys.argv) > 2 else "fingerstyle"
    layer = {"fingerstyle": "Vel01Finger", "picked": "Vel02Pick"}[bank]
    BANK = ROOT / bank
    BANK.mkdir(exist_ok=True)
    with zipfile.ZipFile(sys.argv[1]) as archive:
        checks = dict(line.split('  ')[::-1] for line in archive.read('SHA256SUMS').decode().splitlines())
        (BANK / "LICENSE").write_bytes(archive.read("LICENSE"))
        for idx, (string, opened) in enumerate(STRINGS):
            for fret in range(18):
                pitch = opened + fret
                note = NAMES[pitch % 12] + str(pitch // 12 - 1)
                src = f"INSGuitarNylon_String{string}_{layer}_{note}_01.wav"
                data = archive.read(src)
                if hashlib.sha256(data).hexdigest() != checks[src]:
                    raise ValueError("Bad checksum for " + src)
                convert(data, BANK / f"{idx}-{fret}.mp3")
    print(f"Prepared six strings through fret 17 in {BANK}")
