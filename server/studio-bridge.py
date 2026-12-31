#!/usr/bin/env python3
"""
Dual-Voice Studio Render Bridge for Stringwork (macOS Apple Silicon / Intel).

Optional Mac plugin host. Requires a local instrument and a saved patch.
Use --setup guitar or --setup violin with --plugin /path/to/instrument.vst3.
Only the instrument's own mappings determine which articulations and CCs respond.

One-time setup (opens the plugin editor once per voice to select the patch, then saves state locally):
    uv run --with pedalboard --with mido --with numpy python3 server/studio-bridge.py --setup guitar
    uv run --with pedalboard --with mido --with numpy python3 server/studio-bridge.py --setup violin

Start locally (use --host with the Mac LAN address for an iPad on trusted Wi-Fi):
    uv run --with pedalboard --with mido --with numpy python3 server/studio-bridge.py --serve

Render quick local audition clips of Stringwork's starter phrases once setup is done:
    uv run --with pedalboard --with mido --with numpy python3 server/studio-bridge.py --test-render
"""
import argparse
import hashlib
import ipaddress
import io
import json
import math
import queue
import secrets
import sys
import subprocess
import tempfile
import threading
import wave
from concurrent.futures import Future
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from http.cookies import CookieError, SimpleCookie
from pathlib import Path

OPEN_MIDI = [40, 45, 50, 55, 59, 64]
STATE_DIR = Path.home() / "Library" / "Application Support" / "Stringwork" / "studio-states"
CACHE_DIR = Path.home() / "Library" / "Application Support" / "Stringwork" / "render-cache"
SR = 44100

KONTAKT_CANDIDATES = [
    "/Library/Audio/Plug-Ins/Components/Kontakt 8.component",
    "/Library/Audio/Plug-Ins/VST3/Kontakt 8.vst3",
    "/Library/Audio/Plug-Ins/Components/Kontakt 7.component",
    "/Library/Audio/Plug-Ins/VST3/Kontakt 7.vst3",
    "/Library/Audio/Plug-Ins/Components/Kontakt.component",
    "/Library/Audio/Plug-Ins/VST3/Kontakt.vst3",
    "/Library/Audio/Plug-Ins/Components/DecentSampler.component",
    "/Library/Audio/Plug-Ins/VST3/DecentSampler.vst3",
]


def find_plugin(explicit: str = "") -> str:
    if explicit:
        p = Path(explicit).expanduser()
        if not p.exists():
            raise SystemExit(f"Plugin not found: {p}")
        return str(p)
    for cand in KONTAKT_CANDIDATES:
        if Path(cand).exists():
            return cand
    raise SystemExit(
        "No Kontakt Player (or DecentSampler) plugin found in /Library/Audio/Plug-Ins/.\n"
        "Install free Native Instruments Kontakt 8 Player via Native Access, or pass --plugin /path/to/plugin.vst3"
    )


def chord_tones(chord: dict) -> list[int]:
    root = int(chord["root"]) % 12
    q = str(chord.get("quality", ""))
    minor = q.startswith("m") and not q.startswith("maj")
    sus = "sus" in q
    dim = "dim" in q or "°" in q
    third = (2 if "sus2" in q else 5) if sus else (3 if minor or dim else 4)
    fifth = 6 if (dim or "b5" in q) else (8 if ("aug" in q or "+" in q) else 7)
    return [(root + i) % 12 for i in (0, third, fifth)]


def build_guitar_midi_events(plan: dict, include_lead: bool, include_chords: bool, backing_scale: float = 0.72) -> tuple[list[tuple[bytes, float]], float]:
    """
    Encode guitar MIDI for a local instrument:
      - Micro-rolled double stops and chords (7–11 ms organic finger spread)
      - Overlapping note durations (+32 ms) on hammer/pull/slide for patches supporting legato
      - Gentle warm acoustic chord bed underneath the lead when requested
    """
    import mido

    bpm = float(plan.get("tempo", 76))
    beat_sec = 60.0 / bpm
    loop_from, loop_to = plan.get("loop", [0, 16])
    loop_dur = (loop_to - loop_from) * beat_sec
    msgs: list[tuple[float, int, bytes]] = []  # (time_sec, priority, raw_bytes)

    def add_note(t_on: float, t_off: float, note: int, vel: int):
        note = max(36, min(96, note))
        vel = max(24, min(120, vel))
        msgs.append((max(0.0, t_on), 2, mido.Message("note_on", note=note, velocity=vel).bytes()))
        msgs.append((max(t_on + 0.04, t_off), 1, mido.Message("note_off", note=note, velocity=0).bytes()))

    if include_chords and plan.get("spans"):
        for sp in plan["spans"]:
            at = float(sp["at"])
            dur = float(sp["d"])
            if at >= loop_to - 1e-6 or at + dur <= loop_from + 1e-6:
                continue
            chord = sp["chord"]
            bass_pc = int(chord["bass"] if chord.get("bass") is not None else chord["root"]) % 12
            bass = 40 + ((bass_pc - 4) % 12)
            triad = []
            for pc in chord_tones(chord):
                n = 52 + ((pc - 4) % 12)
                if n < 53:
                    n += 12
                if n > 64:
                    n -= 12
                triad.append(n)
            triad.sort()
            t0 = (at - loop_from) * beat_sec
            d_sec = min(dur, loop_to - at) * beat_sec
            # Soft thumb + warm inner chord on downbeat
            for idx, m in enumerate([bass, *triad]):
                add_note(t0 + idx * 0.012, t0 + d_sec - 0.04, m, int(round(56 * backing_scale)))
            if dur >= 3:
                mid_t = t0 + 2.0 * beat_sec
                if mid_t < loop_dur - 0.15:
                    for idx, m in enumerate([triad[0], triad[-1]]):
                        add_note(mid_t + idx * 0.01, t0 + d_sec - 0.04, m, int(round(44 * backing_scale)))

    if include_lead:
        notes = sorted(
            [n for n in plan.get("notes", []) if loop_from - 1e-6 <= float(n["at"]) < loop_to - 1e-6],
            key=lambda n: float(n["at"]),
        )
        for i, n in enumerate(notes):
            at = float(n["at"])
            dur = float(n["d"])
            t0 = (at - loop_from) * beat_sec
            extra_ring = 0.55 if n.get("ring") else 0.02
            # If the next note is a hammer/pull/slide, overlap this note by +32ms for legato patches.
            next_is_slur = i + 1 < len(notes) and notes[i + 1].get("how") in ("hammer", "pull", "slide")
            overlap = 0.032 if next_is_slur else 0.0
            t1 = min(loop_dur + 0.35, t0 + dur * beat_sec + extra_ring + overlap)
            base_vel = int(round(float(n.get("vel", 0.74)) * 108))
            if n.get("how") in ("hammer", "pull", "slide"):
                base_vel = max(48, base_vel - 10)
            for idx, sp in enumerate(n.get("spots", [])):
                midi_note = OPEN_MIDI[int(sp["s"])] + int(sp["f"])
                add_note(t0 + idx * 0.008, t1, midi_note, base_vel)

    msgs.sort(key=lambda x: (x[0], x[1]))
    return [(bytes(b), t) for t, _, b in msgs], loop_dur + 1.2


# AGML 4 calls the open low E (MIDI 40) E1, so its C0/E0/F0 are 24/28/29.
# The local audition renders a short pre-roll, then trims it at the beat.
AMPLE_LEAD_IN = .18


def find_ample_plugin(explicit: str = "") -> str:
    if explicit:
        return find_plugin(explicit)
    for folder in (Path("/Library/Audio/Plug-Ins"), Path.home() / "Library/Audio/Plug-Ins"):
        for kind, suffix in (("VST3", ".vst3"), ("Components", ".component")):
            for p in sorted((folder / kind).glob("*" + suffix)):
                name = p.stem.lower().replace(" ", "").replace("-", "")
                if name.startswith(("agml", "ampleguitarmlite")) and "liteii" not in name and name != "agml2":
                    return str(p)
    raise SystemExit("Ample Guitar M Lite 4 was not found. Install its Mac VST3 and sample library first.")


def ample_events(plan: dict) -> tuple[list[tuple[bytes, float]], float]:
    """AGML 4 lead only. See Ample's Main Panel Manual §§2.2 and 2.12."""
    beat = 60 / float(plan["tempo"])
    lo, hi = plan["loop"]
    duration = (hi - lo) * beat
    voices = []
    previous = {}
    for n in sorted(plan["notes"], key=lambda n: n["at"]):
        at = n["at"]
        if at >= hi - 1e-6:
            break
        lag = n.get("offsetMs", 7 if at % 1 else 0) / 1000
        for i, spot in enumerate(n["spots"]):
            s, fret = spot["s"], spot["f"]
            if not (0 <= s < len(OPEN_MIDI) and 0 <= fret <= 17):
                raise ValueError("Check the string and fret before rendering.")
            pitch = OPEN_MIDI[s] + fret
            old = previous.get(s)
            how = n.get("how")
            switch = 24
            if old and old["end"] >= at - 1e-6:
                step = pitch - old["pitch"]
                if (how == "hammer" and step > 0) or (how == "pull" and step < 0):
                    switch = 29
                elif how == "slide" and step:
                    switch = 28

            # On a slurred downbeat, the source note belongs in the trimmed
            # lead-in. Never add an audible pickup or invent one after a rest.
            onset = max(0, (at - lo) * beat + lag + i * .008)
            if at >= lo - 1e-6 and old:
                if old["onset"] is None:
                    if switch != 24 and abs(at - lo) < 1e-6:
                        old["onset"] = -.13
                        old["switch"] = 24
                        voices.append(old)
                    else:
                        switch = 24
                if switch != 24:
                    old["off"] = onset + min(.032, n["d"] * beat * .4)
                else:
                    old["off"] = min(old["off"], onset - .010)
            off = onset + n["d"] * beat + n.get("releaseOffsetMs", 0) / 1000
            vel = max(25, min(120, round(n.get("vel", .73) * 111)))
            current = dict(pitch=pitch, string=s, switch=switch, velocity=vel, end=at + n["d"],
                           onset=onset if at >= lo - 1e-6 else None, off=off)
            if current["onset"] is not None:
                voices.append(current)
            previous[s] = current

    events = []
    def note(key, vel, start, end):
        events.append((bytes((144, key, vel)), AMPLE_LEAD_IN + start))
        events.append((bytes((128, key, 0)), AMPLE_LEAD_IN + end))

    for v in voices:
        t = v["onset"]
        # G0..C1 force low E..high e respectively. Release the selector
        # before the next string of a rolled double stop.
        note(v["switch"], 96, t - .006, t + .001)
        note(31 + v["string"], 90, t - .003, t + .002)
        note(v["pitch"], v["velocity"], t, max(t + .008, v["off"]))
    events.sort(key=lambda pair: (pair[1], pair[0][0]))
    return events, duration + AMPLE_LEAD_IN + .35


def bovo_events(plan: dict) -> tuple[list[tuple[bytes, float]], float]:
    """Live keyboard, Assisted. In Bovo, sending CC1 takes dynamics out of Auto."""
    start, end = plan["loop"]
    beat = 60 / float(plan["tempo"])
    length = (end - start) * beat
    notes = []
    for n in plan.get("notes", []):
        if start <= n["at"] < end:
            for spot in n["spots"]:
                pitch = OPEN_MIDI[spot["s"]] + spot["f"]
                if not 55 <= pitch <= 105:
                    raise ValueError("Bovo starts at G3. Choose a higher line or a guitar voice.")
                notes.append(((n["at"] - start) * beat, pitch, n))
    notes.sort(key=lambda x: (x[0], x[1]))
    chord = any(a[0] == b[0] for a, b in zip(notes, notes[1:]))
    if any(sum(t == at for t, _, _ in notes) > 4 for at in {t for t, _, _ in notes}):
        raise ValueError("Use up to four simultaneous notes on violin.")
    # Leave CC1, CC11, bow force and vibrato under Assisted control. Some
    # hosts apply a saved room asynchronously, so set the room before the downbeat.
    events = [(bytes([176, cc, value]), 0.0) for cc, value in
              [(109, 44), (91, 7), (94, 12), (92, 30), (72, 127), (71, 4)]]
    for i, (time, pitch, n) in enumerate(notes):
        off = time + n["d"] * beat
        if i + 1 < len(notes) and not chord:
            next_at, next_pitch, nxt = notes[i+1]
            slur = next_pitch != pitch and nxt.get("how") in ("hammer", "pull", "slide")
            if abs(next_at - off) < .025 and slur:
                off = next_at + min(.025, .18 * nxt["d"] * beat)
            else:
                off = min(off, next_at - min(.045, .33 * (next_at - time)))
        vel = max(1, min(127, round(112 * n.get("vel", .72) + (24 if n["d"] <= .25 else 0))))
        events.extend([(bytes([144, pitch, vel]), time), (bytes([128, pitch, 0]), min(length, max(time + .01, off)))])
    events.sort(key=lambda m: (m[1], m[0][0] == 144))
    return events, length + .5


def build_violin_midi_events(plan: dict) -> tuple[list[tuple[bytes, float]], float]:
    """
    Encode violin MIDI for patches using CC11 dynamics and CC1 vibrato:
      - CC11 (Expression/Dynamics): warm singing bow curve (64–86), breathing subtly on held notes
      - CC1 (Vibrato intensity): stays clean & minimal (~14) on brisk fiddle eighth notes,
        swells organically (~54) on sustained tones > 0.55 s
      - Monophonic true-legato overlap (+26 ms) between adjacent notes so compatible
        bow transitions connect smoothly without choppy gaps
    """
    import mido

    bpm = float(plan.get("tempo", 88))
    beat_sec = 60.0 / bpm
    loop_from, loop_to = plan.get("loop", [0, 16])
    loop_dur = (loop_to - loop_from) * beat_sec
    msgs: list[tuple[float, int, bytes]] = []

    # Initial warm bow dynamics & subtle vibrato floor
    msgs.append((0.0, 0, mido.Message("control_change", control=11, value=70).bytes()))
    msgs.append((0.0, 0, mido.Message("control_change", control=1, value=14).bytes()))

    notes = sorted(
        [n for n in plan.get("notes", []) if loop_from - 1e-6 <= float(n["at"]) < loop_to - 1e-6],
        key=lambda n: float(n["at"]),
    )

    for i, n in enumerate(notes):
        at = float(n["at"])
        dur_s = float(n["d"]) * beat_sec
        t0 = (at - loop_from) * beat_sec
        next_gap = ((float(notes[i + 1]["at"]) - loop_from) * beat_sec - (t0 + dur_s)) if i + 1 < len(notes) else 1.0
        # Slight legato overlap when connected cleanly to next note
        t1 = t0 + dur_s + (0.026 if -0.02 <= next_gap <= 0.06 else -0.01)
        vel = int(max(52, min(110, round(float(n.get("vel", 0.76)) * 106))))

        # Preserve every written pitch. The patch determines its available range and polyphony.
        spots = sorted(n.get("spots", []), key=lambda s: OPEN_MIDI[int(s["s"])] + int(s["f"]))
        for sp in spots:
            midi_note = OPEN_MIDI[int(sp["s"])] + int(sp["f"])
            msgs.append((max(0.0, t0), 2, mido.Message("note_on", note=midi_note, velocity=vel).bytes()))
            msgs.append((max(t0 + 0.05, t1), 1, mido.Message("note_off", note=midi_note, velocity=0).bytes()))

        # Sculpt bow phrasing (CC11) & delayed vibrato bloom (CC1) on longer tones
        if dur_s >= 0.52:
            steps = 8
            for k in range(steps + 1):
                frac = k / steps
                tk = t0 + frac * dur_s
                swell = math.sin(frac * math.pi)
                cc11 = int(round(66 + 18 * swell))
                # Delayed vibrato blooms gently after bow settles (first 25% straight, then warm vibrato)
                vib_curve = max(0.0, (frac - 0.22) / 0.78) * math.sin(min(1.0, frac * 1.15) * math.pi)
                cc1 = int(round(14 + 44 * vib_curve))
                msgs.append((tk, 0, mido.Message("control_change", control=11, value=cc11).bytes()))
                msgs.append((tk, 0, mido.Message("control_change", control=1, value=cc1).bytes()))
        else:
            msgs.append((t0, 0, mido.Message("control_change", control=11, value=72).bytes()))
            msgs.append((t0, 0, mido.Message("control_change", control=1, value=12).bytes()))

    msgs.sort(key=lambda x: (x[0], x[1]))
    return [(bytes(b), t) for t, _, b in msgs], loop_dur + 1.0


def encode_mp3(stereo_f32) -> bytes:
    """Normalize cleanly and encode stereo float32 (2, N) -> crisp 192 kbps MP3 (or WAV fallback)."""
    import numpy as np

    arr = np.asarray(stereo_f32, dtype=np.float32)
    if arr.ndim == 2 and arr.shape[0] <= 2 and arr.shape[1] > 2:
        arr = arr.T  # (N, ch)
    if arr.ndim == 1:
        arr = np.stack([arr, arr], axis=1)
    peak = float(np.max(np.abs(arr))) if len(arr) else 0.0
    if peak > 1e-5:
        arr = arr * min(1.8, 0.88 / peak)
    pcm = np.clip(arr * 32767.0, -32768, 32767).astype(np.int16)

    # Try ffmpeg MP3 (small, instant over Wi-Fi to iPad Safari); fallback to WAV if ffmpeg absent
    try:
        # A seekable file gives the encoder room to write the delay/padding header.
        with tempfile.NamedTemporaryFile(suffix=".mp3") as out:
            proc = subprocess.run(
                ["ffmpeg", "-y", "-v", "error", "-f", "s16le", "-ar", str(SR), "-ac", "2",
                 "-i", "pipe:0", "-b:a", "192k", out.name],
                input=pcm.tobytes(), stderr=subprocess.PIPE,
            )
            if proc.returncode == 0:
                return out.read()
    except FileNotFoundError:
        pass

    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())
    return buf.getvalue()


def apply_bovo_profile(plug) -> None:
    plug.performance_mode = "Live keyboard"
    plug.legato_character = "Classical Cantabile"
    plug.venue = "Studio"
    plug.reverb_amount = .065
    plug.finger_damping = 1.0
    plug.shared_string_resonance = .05
    plug.auto_expression = True
    plug.auto_bow_character = True
    plug.auto_vibrato_intensity = True


def setup_bovo() -> None:
    """Set up the user's installed instrument with a dry practice patch."""
    from pedalboard import load_plugin
    path = Path.home() / "Library/Audio/Plug-Ins/VST3/Bovo Violin.vst3"
    state_file, meta_file = STATE_DIR / "violin.state", STATE_DIR / "violin.json"
    if state_file.exists() or meta_file.exists():
        raise SystemExit("A violin patch already exists. Leaving it unchanged.")
    plug = load_plugin(str(path))
    apply_bovo_profile(plug)
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    state_file.write_bytes(plug.raw_state)
    meta_file.write_text(json.dumps({"voice": "violin", "plugin": str(path)}, indent=2))
    print(f"Saved {plug.name}, {plug.venue}, {plug.legato_character}, reverb {plug.reverb_amount}.")


def run_setup(voice: str, plugin_path: str) -> None:
    from pedalboard import load_plugin

    STATE_DIR.mkdir(parents=True, exist_ok=True)
    state_file = STATE_DIR / f"{voice}.state"
    meta_file = STATE_DIR / f"{voice}.json"

    print(f"\nLoading {plugin_path} for '{voice}' voice...")
    plugin = load_plugin(plugin_path)
    if state_file.exists() and meta_file.exists() and json.loads(meta_file.read_text()).get("plugin") == plugin_path:
        plugin.raw_state = state_file.read_bytes()
    print(f"Choose your {voice} patch. Close the plugin window to save it.")
    plugin.show_editor()
    state_file.write_bytes(plugin.raw_state)
    meta_file.write_text(json.dumps({"voice": voice, "plugin": plugin_path}, indent=2))
    print(f"Saved {voice} state to {state_file} ({state_file.stat().st_size // 1024} KB).")


class StudioEngine:
    def __init__(self, plugin_override: str = "", *, ample_plugin: str = ""):
        from pedalboard import load_plugin

        self.plugins: dict[str, object] = {}
        self.locks: dict[str, threading.Lock] = {}
        self.meta: dict[str, dict] = {}
        CACHE_DIR.mkdir(parents=True, exist_ok=True)

        profile = hashlib.sha256(b"stringwork-midi-v7")
        if ample_plugin:
            # Audition in this process only. Do not replace a saved patch,
            # load other instruments, expose a web endpoint or reuse an old take.
            self.plugins["guitar"] = load_plugin(ample_plugin)
            self.locks["guitar"] = threading.Lock()
            self.meta["guitar"] = {"ample": True}
            self.profile = "ample-audition"
            return
        for voice in ("guitar", "violin"):
            sf = STATE_DIR / f"{voice}.state"
            mf = STATE_DIR / f"{voice}.json"
            if not sf.exists():
                continue
            meta = json.loads(mf.read_text()) if mf.exists() else {}
            ppath = plugin_override or meta.get("plugin") or find_plugin()
            print(f"Pre-loading {voice} voice from {sf.name} ({Path(ppath).name})...", flush=True)
            plug = load_plugin(ppath)
            state = sf.read_bytes()
            plug.raw_state = state
            profile.update(voice.encode())
            profile.update(ppath.encode())
            profile.update(state)
            self.plugins[voice] = plug
            self.locks[voice] = threading.Lock()
            self.meta[voice] = {**meta, "bovo": Path(ppath).name == "Bovo Violin.vst3"}
        self.profile = profile.hexdigest()[:24]

    def available_voices(self) -> list[str]:
        return list(self.plugins.keys())

    def render_plan(self, plan: dict) -> tuple[bytes, str]:
        import numpy as np

        req_voice = plan.get("voice", "guitar")
        mode = plan.get("mode", "both")
        backing = float(plan.get("backingLevel", 0.34))
        if req_voice not in self.plugins:
            raise ValueError("No saved patch for the requested instrument.")
        if mode not in ("lead", "both", "chords") or not 0 <= backing <= 1:
            raise ValueError("Invalid mode or backing level.")
        bpm = float(plan["tempo"])
        start, end = plan["loop"]
        if not 6.25 <= bpm <= 340 or not 0 < (end - start) * 60 / bpm <= 180:
            raise ValueError("Choose a loop of up to three minutes for studio playback.")
        if mode == "chords" and backing > 0.02 and "guitar" not in self.plugins:
            raise ValueError("Chord backing requires a saved guitar patch.")
        key = json.dumps([self.profile, plan], sort_keys=True, allow_nan=False)
        cache_key = hashlib.sha256(key.encode()).hexdigest()[:24]
        cached_mp3 = CACHE_DIR / f"{cache_key}.mp3"
        ample = self.meta.get("guitar", {}).get("ample", False)
        if not ample and cached_mp3.exists():
            return cached_mp3.read_bytes(), "audio/mpeg"

        want_violin = req_voice == "violin"
        have_guitar = "guitar" in self.plugins

        tracks: list[np.ndarray] = []

        if ample:
            if mode != "lead":
                raise ValueError("Ample auditions play the lead without backing.")
            events, seconds = ample_events(plan)
            with self.locks["guitar"]:
                raw = self.plugins["guitar"](events, duration=seconds, sample_rate=SR, num_channels=2)
            track = np.asarray(raw, dtype=np.float32)[:, round(AMPLE_LEAD_IN * SR):]
            if not np.max(np.abs(track[:, :round((end - start) * 60 / bpm * SR)])) > .0001:
                raise ValueError("Ample returned silence. Check that its sample library is loaded.")
            tracks.append(track)
        elif want_violin:
            if mode != "chords":
                bovo = self.meta["violin"]["bovo"]
                v_msgs, v_dur = (bovo_events if bovo else build_violin_midi_events)(plan)
                with self.locks["violin"]:
                    plugin = self.plugins["violin"]
                    if bovo:
                        # The plugin initializes its Live defaults on the first processing block.
                        # Warm it up before applying parameters and starting the musical clock.
                        plugin([], duration=.06, sample_rate=SR, num_channels=2)
                        apply_bovo_profile(plugin)
                        times = [at for msg, at in v_msgs if msg[0] == 144]
                        plugin.articulation = "Arco / chords" if len(set(times)) < len(times) else "Legato"
                    v_audio = plugin(v_msgs, duration=v_dur, sample_rate=SR, num_channels=2, reset=not bovo)
                    if v_msgs and not np.max(np.abs(v_audio)) > 0.0001:
                        raise ValueError("The violin returned silence. Check the note range and patch.")
                tracks.append(np.asarray(v_audio, dtype=np.float32))
            if mode != "lead" and have_guitar and backing > 0.02:
                g_msgs, g_dur = build_guitar_midi_events(plan, include_lead=False, include_chords=True, backing_scale=backing * 2.1)
                with self.locks["guitar"]:
                    g_audio = self.plugins["guitar"](g_msgs, duration=g_dur, sample_rate=SR, num_channels=2)
                tracks.append(np.asarray(g_audio, dtype=np.float32) * 0.72)
        else:
            g_msgs, g_dur = build_guitar_midi_events(
                plan,
                include_lead=(mode != "chords"),
                include_chords=(mode != "lead" and backing > 0.02),
                backing_scale=max(0.35, min(1.0, backing * 2.2)),
            )
            with self.locks["guitar"]:
                g_audio = self.plugins["guitar"](g_msgs, duration=g_dur, sample_rate=SR, num_channels=2)
            tracks.append(np.asarray(g_audio, dtype=np.float32))

        # An exact beat boundary matters at a tempo change. Avoid wrapping the
        # final note of the phrase onto its very first attack.
        frames = round((end - start) * 60 / bpm * SR)
        mix = np.zeros((2, frames), dtype=np.float32)
        for track in tracks:
            mix[:, :track.shape[1]] += track[:, :frames]
        fade = min(frames, round(.012 * SR))
        mix[:, -fade:] *= np.linspace(1, 0, fade, dtype=np.float32)
        if not np.isfinite(mix).all():
            raise ValueError("Instrument returned invalid audio.")
        payload = encode_mp3(mix)
        content_type = "audio/mpeg" if payload[:3] == b"ID3" or payload[:2] in (b"\xff\xfb", b"\xff\xf3", b"\xff\xf2") else "audio/wav"
        if not ample and content_type == "audio/mpeg":
            with tempfile.NamedTemporaryFile(dir=CACHE_DIR, delete=False) as f:
                f.write(payload)
            Path(f.name).replace(cached_mp3)
        return payload, content_type


def serve(port: int, plugin_override: str = "", host: str = "127.0.0.1",
          player: bool = False, open_player: bool = False) -> None:
    if player and not any(ipaddress.ip_address(host) in ipaddress.ip_network(net)
                          for net in ("127.0.0.0/8", "192.168.0.0/16", "10.0.0.0/8", "172.16.0.0/12")):
        raise SystemExit("Choose a private Wi-Fi address or 127.0.0.1.")
    engine = StudioEngine(plugin_override)
    voices = engine.available_voices()
    if not voices:
        raise SystemExit(
            f"No saved plugin states found in {STATE_DIR}.\n"
            "Run once:\n"
            "  uv run --with pedalboard --with mido --with numpy python3 server/studio-bridge.py --setup guitar\n"
            "  uv run --with pedalboard --with mido --with numpy python3 server/studio-bridge.py --setup violin"
        )

    if player:
        if not engine.meta.get("violin", {}).get("bovo"):
            raise SystemExit("Set up Bovo Violin with --setup-bovo first.")
        voices = ["violin"]
        app = (Path(__file__).resolve().parents[1] / "dist/Stringwork.html").read_bytes()
        invite = secrets.token_urlsafe(24)
        session = secrets.token_urlsafe(32)

    # VST3 reset and patch initialization must run on the thread that loaded
    # the plugin. Keep browser connections concurrent and serialize only renders.
    jobs = queue.Queue(maxsize=8)

    class StudioServer(ThreadingHTTPServer):
        def service_actions(self):
            try:
                plan, result = jobs.get_nowait()
            except queue.Empty:
                return
            if not result.set_running_or_notify_cancel():
                return
            try:
                result.set_result(engine.render_plan(plan))
            except Exception as exc:
                result.set_exception(exc)

    class Handler(BaseHTTPRequestHandler):
        def _cors(self):
            if player:
                self.send_header("Cache-Control", "no-store")
                # Keep the invitation out of request headers. The player page
                # itself needs its same-origin POST origin for render requests.
                self.send_header("Referrer-Policy", "same-origin" if self.path == "/" else "no-referrer")
                self.send_header("X-Frame-Options", "DENY")
                self.send_header("X-Content-Type-Options", "nosniff")
                return
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")

        def _allowed(self):
            # A session is issued only via the QR/link displayed on this Mac.
            # It expires on restart and is never part of a preference backup.
            if not player:
                return True
            if self.headers.get("Host") != address:
                self.send_error(403)
                return False
            if self.command == "GET" and self.path == "/join/" + invite:
                self.send_response(303)
                self._cors()
                self.send_header("Set-Cookie", f"swplayer={session}; Path=/; HttpOnly; SameSite=Lax")
                self.send_header("Location", "/#bovo")
                self.end_headers()
                return False
            cookie = SimpleCookie()
            try:
                cookie.load(self.headers.get("Cookie", ""))
            except CookieError:
                self.send_error(403, "Scan the current code from the Mac.")
                return False
            if ("swplayer" not in cookie or cookie["swplayer"].value != session or
                    (self.command == "POST" and self.headers.get("Origin") != "http://" + address)):
                self.send_error(403, "Scan the current code from the Mac.")
                return False
            return True

        def do_OPTIONS(self):
            if player:
                self.send_error(405)
                return
            self.send_response(204)
            self._cors()
            self.end_headers()

        def do_GET(self):
            if not self._allowed():
                return
            if player and self.path == "/":
                self.send_response(200)
                self._cors()
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(app)))
                self.end_headers()
                self.wfile.write(app)
                return
            if self.path.split("?")[0] == "/health":
                body = json.dumps({"ok": True, "voices": voices, "profile": engine.profile,
                                   "bovo": engine.meta.get("violin", {}).get("bovo", False)}).encode("utf-8")
                self.send_response(200)
                self._cors()
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            self.send_response(404)
            self.end_headers()

        def do_POST(self):
            if not self._allowed():
                return
            if self.path.split("?")[0] != "/render":
                self.send_response(404)
                self.end_headers()
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if not 0 < length <= 512 * 1024:
                    self.send_error(413)
                    return
                plan = json.loads(self.rfile.read(length))
                if not isinstance(plan, dict):
                    raise ValueError("Expected a practice plan.")
                if player and (plan.get("voice") != "violin" or plan.get("mode") != "lead"):
                    raise ValueError("Choose a Bovo violin line.")
                result = Future()
                jobs.put_nowait((plan, result))
                audio_bytes, ctype = result.result(timeout=60)
            except queue.Full:
                self.send_error(503, "Studio is busy. Try again shortly.")
                return
            except Exception as exc:
                client_error = isinstance(exc, (KeyError, TypeError, ValueError))
                if not client_error:
                    print(f"Instrument error: {type(exc).__name__}: {exc}", file=sys.stderr, flush=True)
                message = (str(exc) if client_error else "Instrument error. Check the Mac window.").encode()
                self.send_response(400 if client_error else 500)
                self._cors()
                self.send_header("Content-Type", "text/plain; charset=utf-8")
                self.send_header("Content-Length", str(len(message)))
                self.end_headers()
                self.wfile.write(message)
                return
            self.send_response(200)
            self._cors()
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(audio_bytes)))
            self.end_headers()
            self.wfile.write(audio_bytes)

        def log_message(self, fmt, *args):
            if not player:
                print(f"[studio-bridge] {fmt % args}", flush=True)

    with StudioServer((host, port), Handler) as server:
        address = f"{host}:{server.server_port}"
        if player:
            url = "http://" + address + "/join/" + invite
            if not host.startswith("127."):
                print("\nScan with the iPad on the same trusted Wi-Fi. Keep this code private.", flush=True)
                subprocess.run(["node", "-e",
                                "require('qrcode-terminal').generate(require('fs').readFileSync(0,'utf8'),"
                                "{small:true}, art=>console.log('\\x1b[97;40m'+art+'\\x1b[0m'))"],
                               input=url, text=True, cwd=Path(__file__).resolve().parents[1])
            print(f"\nStringwork • Bovo Violin\n{url}\nPress Control-C to stop.\n", flush=True)
            if open_player:
                import webbrowser
                webbrowser.open(url)
        else:
            print(f"\nStringwork Studio Bridge ready on http://{address} (voices: {', '.join(voices)})", flush=True)
        try:
            server.serve_forever(poll_interval=.025)
        except KeyboardInterrupt:
            pass


def test_render(plugin_override: str = "") -> None:
    engine = StudioEngine(plugin_override)
    out_dir = Path.cwd() / "studio-renders"
    out_dir.mkdir(exist_ok=True)

    if "guitar" in engine.available_voices():
        sample_plan = {
            "voice": "guitar",
            "mode": "lead",
            "tempo": 72,
            "beats": 4,
            "loop": [0, 20],
            "spans": [],
            "notes": [
                {"at": 0, "d": 3.5, "spots": [{"s": 1, "f": 0}], "ring": True, "vel": 0.62},
                {"at": 0, "d": 1.5, "spots": [{"s": 3, "f": 6}, {"s": 5, "f": 5}], "vel": 0.76},
                {"at": 1.5, "d": 0.5, "spots": [{"s": 5, "f": 7}], "how": "hammer", "vel": 0.68},
                {"at": 2, "d": 1, "spots": [{"s": 5, "f": 5}], "how": "pull", "vel": 0.65},
                {"at": 3, "d": 1, "spots": [{"s": 3, "f": 4}, {"s": 5, "f": 4}], "vel": 0.72},
                {"at": 4, "d": 3.5, "spots": [{"s": 0, "f": 4}], "ring": True, "vel": 0.60},
                {"at": 4, "d": 1, "spots": [{"s": 3, "f": 4}, {"s": 5, "f": 4}], "vel": 0.74},
                {"at": 5, "d": 0.5, "spots": [{"s": 3, "f": 6}, {"s": 5, "f": 5}], "how": "slide", "vel": 0.68},
                {"at": 5.5, "d": 0.5, "spots": [{"s": 3, "f": 4}, {"s": 5, "f": 4}], "how": "slide", "vel": 0.64},
                {"at": 6, "d": 1, "spots": [{"s": 2, "f": 6}, {"s": 4, "f": 5}], "vel": 0.70},
                {"at": 7, "d": 1, "spots": [{"s": 4, "f": 7}], "how": "slide", "vel": 0.74},
                {"at": 8, "d": 3.5, "spots": [{"s": 0, "f": 2}], "ring": True, "vel": 0.60},
                {"at": 8, "d": 1.5, "spots": [{"s": 3, "f": 2}, {"s": 5, "f": 0}], "ring": True, "vel": 0.74},
                {"at": 9.5, "d": 0.5, "spots": [{"s": 4, "f": 2}], "vel": 0.68},
                {"at": 10, "d": 1, "spots": [{"s": 4, "f": 0}], "how": "pull", "ring": True, "vel": 0.64},
                {"at": 12, "d": 3.5, "spots": [{"s": 2, "f": 0}], "ring": True, "vel": 0.62},
                {"at": 12, "d": 1, "spots": [{"s": 3, "f": 2}, {"s": 5, "f": 0}], "ring": True, "vel": 0.74},
                {"at": 13, "d": 1, "spots": [{"s": 5, "f": 2}], "how": "hammer", "vel": 0.74},
                {"at": 14, "d": 1, "spots": [{"s": 5, "f": 0}], "how": "pull", "vel": 0.67},
                {"at": 16, "d": 3.5, "spots": [{"s": 1, "f": 0}, {"s": 3, "f": 2}, {"s": 4, "f": 2}, {"s": 5, "f": 0}], "ring": True, "vel": 0.72},
            ],
        }
        data, mime = engine.render_plan(sample_plan)
        p = out_dir / ("test_guitar.mp3" if mime == "audio/mpeg" else "test_guitar.wav")
        p.write_bytes(data)
        print(f"Rendered {p}")

    if "violin" in engine.available_voices():
        fiddle_plan = {
            "voice": "violin",
            "mode": "lead",
            "tempo": 92,
            "beats": 4,
            "loop": [0, 16],
            "spans": [],
            "notes": [
                {"at": 0, "d": 0.5, "spots": [{"s": 5, "f": 0}], "vel": 0.68},
                {"at": 0.5, "d": 0.5, "spots": [{"s": 5, "f": 2}], "vel": 0.72},
                {"at": 1, "d": 1.5, "spots": [{"s": 5, "f": 5}], "vel": 0.80},
                {"at": 2.5, "d": 0.5, "spots": [{"s": 5, "f": 7}], "vel": 0.74},
                {"at": 3, "d": 0.5, "spots": [{"s": 5, "f": 9}], "vel": 0.82},
                {"at": 3.5, "d": 0.5, "spots": [{"s": 5, "f": 7}], "vel": 0.74},
                {"at": 4, "d": 1, "spots": [{"s": 5, "f": 5}], "vel": 0.78},
                {"at": 5, "d": 1.5, "spots": [{"s": 5, "f": 2}], "vel": 0.82},
                {"at": 6.5, "d": 0.5, "spots": [{"s": 4, "f": 3}], "vel": 0.70},
                {"at": 7, "d": 0.5, "spots": [{"s": 4, "f": 5}], "vel": 0.73},
                {"at": 7.5, "d": 0.5, "spots": [{"s": 5, "f": 2}], "vel": 0.76},
                {"at": 8, "d": 1, "spots": [{"s": 5, "f": 4}], "vel": 0.80},
                {"at": 9, "d": 0.5, "spots": [{"s": 5, "f": 7}], "vel": 0.78},
                {"at": 9.5, "d": 1, "spots": [{"s": 5, "f": 12}], "vel": 0.84},
                {"at": 10.5, "d": 0.5, "spots": [{"s": 5, "f": 10}], "vel": 0.76},
                {"at": 11, "d": 0.5, "spots": [{"s": 5, "f": 7}], "vel": 0.74},
                {"at": 11.5, "d": 0.5, "spots": [{"s": 5, "f": 4}], "vel": 0.72},
                {"at": 12, "d": 3.5, "spots": [{"s": 4, "f": 5}, {"s": 5, "f": 5}], "vel": 0.80},
            ],
        }
        data, mime = engine.render_plan(fiddle_plan)
        p = out_dir / ("test_violin.mp3" if mime == "audio/mpeg" else "test_violin.wav")
        p.write_bytes(data)
        print(f"Rendered {p}")


def render_ample(paths: list[str], plugin: str):
    """One-off local comparisons from Stringwork plan or exported line JSON."""
    engine = StudioEngine(ample_plugin=find_ample_plugin(plugin))
    destination = STATE_DIR.parent / "auditions"
    destination.mkdir(parents=True, exist_ok=True)
    for source in paths:
        plan = json.loads(Path(source).read_text())
        if "loop" not in plan:
            beats = plan["beats"]
            end = max(n["at"] + n["d"] for n in plan["notes"])
            plan["loop"] = [0, math.ceil(end / beats) * beats]
        data, mime = engine.render_plan({**plan, "voice": "guitar", "mode": "lead"})
        suffix = ".mp3" if mime == "audio/mpeg" else ".wav"
        with tempfile.NamedTemporaryFile(dir=destination, prefix=Path(source).stem + "-ample-",
                                         suffix=suffix, delete=False) as result:
            result.write(data)
            print(result.name)


def main():
    p = argparse.ArgumentParser(description="Stringwork Studio Render Bridge (Kontakt Player / DecentSampler)")
    p.add_argument("--setup", choices=["guitar", "violin"], help="Open plugin GUI once to save voice state")
    p.add_argument("--render-ample", nargs="+", metavar="LINE.json",
                   help="Audition original lines privately in Ample Guitar M Lite 4, without starting a server")
    p.add_argument("--setup-bovo", action="store_true", help="Use Bovo Violin in Assisted mode")
    p.add_argument("--serve", action="store_true", help="Start headless dual-voice HTTP render bridge")
    p.add_argument("--player", action="store_true", help="Serve a session-only Bovo player with the built app")
    p.add_argument("--open-player", action="store_true", help="Open the private player in the default browser")
    p.add_argument("--test-render", action="store_true", help="Render starter guitar & violin phrases to ./studio-renders/")
    p.add_argument("--plugin", default="", help="Path to the installed .component or .vst3 instrument")
    p.add_argument("--host", default="127.0.0.1", help="Bind address, defaults to this Mac only")
    p.add_argument("--port", type=int, default=8787)
    args = p.parse_args()

    if args.render_ample:
        render_ample(args.render_ample, args.plugin)
    elif args.setup_bovo:
        setup_bovo()
    elif args.setup:
        run_setup(args.setup, find_plugin(args.plugin))
    elif args.test_render:
        test_render(args.plugin)
    elif args.player or args.serve:
        serve(args.port, args.plugin, args.host, args.player, args.open_player)
    else:
        p.print_help()


if __name__ == "__main__":
    main()
