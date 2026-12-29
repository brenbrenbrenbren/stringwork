"""Build two choices of pick attack at two dynamics from Karoryfer Green.
Source archive and commit are listed in docs/SOUND_RESEARCH.md.
Requires ffmpeg, numpy and scipy. Use the v1.000 release ZIP (not the repository source archive).
"""
import io
import re
import subprocess
import sys
import zipfile
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt

BANK = Path(__file__).resolve().parents[1] / "public/audio/electric"


def encode(data, dest):
    rate, wave = wavfile.read(io.BytesIO(data))
    assert rate == 44100 and wave.dtype == np.int32 and wave.ndim == 1
    note = wave.astype(np.float64) / 2**31
    # Leave the pick in the recording. The filters roll off rumble and the direct
    # pickup's top octave, with a small amount of soft saturation for loud attacks.
    start = max(0, np.argmax(abs(note) > max(abs(note)) * .022) - round(rate * .003))
    note = note[start:start + round(rate * 4.5)]
    note = sosfilt(butter(2, [65, 6200], 'bandpass', fs=rate, output='sos'), note)
    note = sosfilt(butter(2, 4900, fs=rate, output='sos'), note)
    rms = np.sqrt(np.mean(note[:rate // 4] ** 2))
    assert .0001 < rms < 1 and len(note) > rate // 2
    note = .62 * np.tanh(note * (.19 / rms))
    release = round(rate * .14)
    note[-release:] *= np.linspace(1, 0, release)
    subprocess.run(["ffmpeg", "-nostdin", "-y", "-v", "error", "-f", "f32le", "-ar", str(rate),
                    "-ac", "1", "-i", "pipe:0", "-map_metadata", "-1", "-codec:a", "libmp3lame",
                    "-q:a", "2", str(dest)], input=note.astype("<f4").tobytes(), check=True)


if __name__ == "__main__":
    BANK.mkdir(exist_ok=True)
    with zipfile.ZipFile(sys.argv[1]) as z:
        mapping = 'Programs/modules/maps_green/ord.sfz'
        prefix = next(name.removesuffix(mapping) for name in z.namelist() if name.endswith(mapping))
        sfz = z.read(prefix + mapping).decode('utf-8-sig')
        license_text = z.read(prefix + 'LICENSE').decode('utf-8-sig')
        assert 'CC0 1.0 Universal' in license_text
        (BANK / 'LICENSE').write_text('\n'.join(line.rstrip() for line in license_text.splitlines()).strip() + '\n')
        files = {}
        for region in sfz.split('<region>')[1:]:
            params = dict(re.findall(r'(\w+)=(\S+)', region))
            sample = params['sample']
            variant = re.search(r'_(p|mf)_rr([12])\.wav$', sample)
            midi = int(params.get('pitch_keycenter', '60'))
            if variant and 40 <= midi <= 81:
                assert int(params['lokey']) == midi
                files[(midi, *variant.groups())] = prefix + sample.removeprefix('../')
        assert len(files) == 42 * 4, sorted(set(range(40,82)) - {m for m, _, _ in files})
        for (midi, layer, take), source in sorted(files.items()):
            encode(z.read(source), BANK / f'{midi}-{layer}-{take}.mp3')
        print(f'Prepared {len(files)} isolated notes.')
