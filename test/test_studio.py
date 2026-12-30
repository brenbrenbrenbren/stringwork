"""Test MIDI events, patch identity and loop duration without any licensed plugins."""
import importlib.util
import io
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

import numpy as np

spec = importlib.util.spec_from_file_location("studio", Path(__file__).parents[1] / "server/studio-bridge.py")
studio = importlib.util.module_from_spec(spec)
spec.loader.exec_module(studio)

PLAN = dict(tempo=120, mode="lead", voice="guitar", loop=[0, 1],
            notes=[dict(at=0, d=.5, spots=[dict(s=4, f=5), dict(s=5, f=5)])])


class Instrument:
    def __call__(self, events, *, duration, sample_rate, num_channels):
        self.received = events
        return np.zeros((num_channels, round(duration * sample_rate)), dtype=np.float32)


class BridgeTest(unittest.TestCase):
    def test_ample_switches_follow_the_tab_and_only_slurs_overlap(self):
        notes = [
            dict(at=0, d=.5, spots=[dict(s=3, f=6)]),
            dict(at=.5, d=.5, spots=[dict(s=3, f=7)], how="hammer"),
            dict(at=1, d=.5, spots=[dict(s=3, f=4)], how="pull"),
            dict(at=1.5, d=.5, spots=[dict(s=3, f=6)], how="slide"),
            dict(at=2, d=.5, spots=[dict(s=3, f=6)]),
            dict(at=2.5, d=.5, spots=[dict(s=4, f=7)], how="hammer"),
            dict(at=3.5, d=.5, spots=[dict(s=4, f=5)], how="pull"),
        ]
        plan = {**PLAN, "notes": notes, "loop": [0, 4]}
        events, _ = studio.ample_events(plan)
        ons = [(m[1], t) for m, t in events if m[0] == 144]
        self.assertEqual([p for p, t in ons if p < 31], [24, 29, 29, 28, 24, 24, 24])
        self.assertEqual([p for p, t in ons if 31 <= p <= 36], [34] * 5 + [35, 35])
        self.assertEqual([p for p, t in ons if p >= 40], [61, 62, 59, 61, 61, 66, 64])
        attacks = [t for p, t in ons if p >= 40]
        releases = [t for m, t in events if m[0] == 128 and m[1] >= 40]
        self.assertTrue(all(releases[i] > attacks[i+1] for i in range(3)))
        self.assertLess(releases[3], attacks[4])
        self.assertEqual([t for _, t in events], sorted(t for _, t in events))
        # The lead-in is private to the renderer. No pickup before the loop.
        events, _ = studio.ample_events({**plan, "loop": [1.5, 2]})
        audible = [(m[1], t) for m, t in events if m[0] == 144 and m[1] >= 40]
        self.assertEqual([p for p, _ in audible], [59, 61])
        self.assertLess(audible[0][1], studio.AMPLE_LEAD_IN)
        self.assertGreaterEqual(audible[1][1], studio.AMPLE_LEAD_IN)

    def test_private_ample_audition_ignores_saved_patches_and_rejects_silence(self):
        with tempfile.TemporaryDirectory() as path, patch.object(studio, 'STATE_DIR', Path(path)), \
                patch.object(studio, 'CACHE_DIR', Path(path)), \
                patch('pedalboard.load_plugin', return_value=Instrument()) as load:
            state = Path(path) / "violin.state"
            state.write_bytes(b"keep")
            engine = studio.StudioEngine(ample_plugin="AGML.vst3")
            self.assertEqual(engine.available_voices(), ["guitar"])
            load.assert_called_once_with("AGML.vst3")
            with self.assertRaisesRegex(ValueError, "silence"):
                engine.render_plan(PLAN)
            self.assertEqual(state.read_bytes(), b"keep")
            self.assertEqual(list(Path(path).iterdir()), [state])

    def test_short_double_stop_keeps_both_notes_on_each_voice(self):
        for events, _ in [studio.build_guitar_midi_events(PLAN, True, False),
                          studio.build_violin_midi_events(PLAN)]:
            self.assertTrue(all(isinstance(m, bytes) for m, _ in events))
            self.assertEqual([m[1] for m, _ in events if m[0] == 144], [64, 69])
            self.assertEqual([t for _, t in events], sorted(t for _, t in events))

    def test_bovo_preserves_auto_expression_and_marks_slurs(self):
        notes = [dict(at=0, d=.5, spots=[dict(s=3, f=0)]),
                 dict(at=.5, d=.25, spots=[dict(s=3, f=2)], how='hammer'),
                 dict(at=.75, d=.25, spots=[dict(s=3, f=4)])]
        events, _ = studio.bovo_events({**PLAN, 'notes': notes})
        self.assertFalse(any(m[0] == 176 and m[1] in (1, 11) for m, _ in events))
        self.assertEqual([m[1] for m, _ in events if m[0] == 144], [55, 57, 59])
        releases = [t for m, t in events if m[0] == 128]
        self.assertGreater(releases[0], .25)
        self.assertLess(releases[1], .375)
        notes[0]['spots'] = [dict(s=2, f=4)]
        with self.assertRaisesRegex(ValueError, 'G3'):
            studio.bovo_events({**PLAN, 'notes': notes})

    def test_voice_timing_and_cache(self):
        with tempfile.TemporaryDirectory() as path, patch.object(studio, 'STATE_DIR', Path(path)), \
                patch.object(studio, 'CACHE_DIR', Path(path)), \
                patch('pedalboard.load_plugin', return_value=Instrument()), \
                patch('subprocess.run', side_effect=FileNotFoundError):
            state = Path(path) / 'guitar.state'
            state.write_bytes(b'first')
            engine = studio.StudioEngine('test')
            state.write_bytes(b'second')
            self.assertNotEqual(studio.StudioEngine('test').profile, engine.profile)
            for invalid in [dict(voice='violin'), dict(loop=[0, 100000]), dict(tempo=0)]:
                with self.assertRaises(ValueError):
                    engine.render_plan({**PLAN, **invalid})
            for speed in (60, 120, 240):
                audio, mime = engine.render_plan({**PLAN, 'tempo':speed})
                self.assertEqual(mime, 'audio/wav')
                with wave.open(io.BytesIO(audio)) as wav:
                    self.assertEqual(wav.getnframes(), round(studio.SR * 60 / speed))


if __name__ == '__main__':
    unittest.main()
