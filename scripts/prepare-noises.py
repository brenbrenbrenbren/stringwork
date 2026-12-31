"""Build the CC0 playing noises from Karoryfer Black and Green Guitars v1.
python3 scripts/prepare-noises.py path/to/green-v1.zip (numpy, scipy, ffmpeg)
"""
import io
from pathlib import Path
import subprocess
import sys
import zipfile
import numpy as np
from scipy import signal
from scipy.io import wavfile

# Source, start, duration, high pass. The last two cuts isolate the upper
# friction component of longer releases. No pitched sustain is layered in.
cuts = [
    ('green/ord/twang_a3_p_rr1', 0, 32, 3200),
    ('black/ord/twang_a3_p_rr2', 0, 36, 3100),
    ('green/rel/release_d4_rr2', 0, 104, 1450),
    ('green/rel/release_gb4_rr1', 0, 92, 2400),
    ('green/rel/release_d4_rr4', 12, 148, 2150),
    ('green/rel/release_e3_rr4', 25, 164, 2250),
]
with zipfile.ZipFile(sys.argv[1]) as archive:
    assert b'CC0 1.0 Universal' in archive.read('LICENSE')
    slots = np.zeros((len(cuts), 5760), dtype='<f4')
    for slot, (name, start, length, cutoff) in zip(slots, cuts):
        rate, raw = wavfile.read(io.BytesIO(archive.read('Samples/' + name + '.wav')))
        x = signal.resample_poly(raw.astype(float), 24000, rate)
        x = signal.sosfilt(signal.butter(4, [cutoff, 7800], fs=24000, btype='band', output='sos'), x)
        x = x[start*24:(start+length)*24].copy()
        x[:48] *= np.linspace(0, 1, 48)
        fade = len(x)//2
        x[-fade:] *= np.cos(np.linspace(0, np.pi/2, fade))**2
        slot[240:240+len(x)] = x * min(.82/max(abs(x)), .115/np.sqrt(np.mean(x*x)))
subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar','24000','-ac','1','-i','-',
                '-b:a','64k','-map_metadata','-1',str(Path(__file__).resolve().parents[1] / 'public/audio/playing.mp3')],input=slots.tobytes(),check=True)
