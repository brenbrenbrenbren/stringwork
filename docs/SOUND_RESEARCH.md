# Sound sources and listening notes

## Connected nylon

[Late Turn](https://brenbrenbrenbren.github.io/stringwork/#connected) uses the same editable player as the rest of the library. Its 30 notes use 21 picked attacks in A. A hammer-on or pull-off retunes the same recording in a few milliseconds. A slide takes up to 61 ms. Each fret change follows the written dynamics. The other strings keep their pitches. Picking the same string again lets the old sound fade over about 270 ms.

The player resolves these transitions after choosing the key, voicing and loop. Loop just bar two to hear the D enter on the sustain of the preceding C♯. The pickup stays outside the loop. A rest, a different string or a change in the wrong direction starts a new pick. At very slow tempos a long slur can outlast a recording. The player crossfades a short sustain within that recording so the string can finish the phrase without repeating the pick.

The room comes from OpenAIR's [Genesis 6 Studio Live Room](https://www.openair.hosted.york.ac.uk/?page_id=483), [licensed under CC BY 4.0](https://github.com/rerdavies/ToobAmp/blob/7cc3bd89b6ec7b652288421f86d135f0192c1d75/impulseFiles/reverb/LICENSE.md). To rebuild it, download the [source impulse response](https://github.com/rerdavies/ToobAmp/blob/7cc3bd89b6ec7b652288421f86d135f0192c1d75/impulseFiles/reverb/Genesis%206%20Studio%20Live%20Room.wav) and run `python3 scripts/prepare-nylon.py --room PATH_TO_WAV` with NumPy and SciPy installed. The script verifies the source, decodes to stereo, trims and filters the response and adds two quiet reflections. The web and offline players include the resulting 320 ms room response and attribution.

Picked nylon, Fingerstyle and Clean electric share this connected fingering. Each retains its own recordings, tone and timing.

## Picked and fingerstyle nylon

[Meta Nylon Guitar](https://github.com/facebookincubator/Meta-open-sound/blob/main/systems/instruments/meta-nylon-guitar/README.md) includes a fingerstyle layer and two picked layers. Stringwork uses Vel02Pick and Vel01Finger across all six strings. It plays the recording for the actual string and fret in the tab, including different recordings when a pitch can be played in two positions. Changing speed moves attacks and releases without changing tuning.

The recordings vary in pitch. In *Late Turn*, for example, the E and F♯ on the B string were about 19 and 21 cents flat early in the notes. The player applies a fixed correction for each measured recording relative to A4 = 440 Hz. The same correction applies to previews, chords and loops at every tempo. No processing is needed while loading the samples on the iPad.

The [instrument license](https://github.com/facebookincubator/Meta-open-sound/blob/main/README.md#license) is CC0. The original license is also in `public/audio/fingerstyle/LICENSE`. Each bank contains 108 isolated notes, frets 0–17. Acoustic fingering is limited to fret 12. Each layer uses one take per string and fret. Slurs use changes in pitch and level. There are no sampled slide transitions or alternate takes on repeated notes. Technical checks do not establish listener approval.

To rebuild, download the WAV ZIP from [Meta Nylon v1.0.1](https://github.com/facebookincubator/Meta-open-sound/releases/tag/meta-nylon-guitar-v1.0.1). The archive used here has SHA-256 `3bf96ab82c6577077135210fe1c8696dbb98a562bff2dafe0fe9cf8ba56ca0dc`. Run `python3 scripts/prepare-nylon.py PATH_TO_ZIP picked` and repeat with `fingerstyle` in place of `picked` with NumPy, SciPy and ffmpeg installed. This checks each source file against the archive manifest, trims leading silence, partially balances attack levels, and encodes stereo MP3s at 48 kHz.

Run `python3 scripts/prepare-nylon.py --tuning` on both completed banks, then rebuild. It measures the fundamental in four windows after the attack and checks that at least one overtone supports the result. It leaves small errors, unstable pitches and ambiguous readings unchanged. Inspect `src/audio/nylon-tuning.ts` if replacing any recordings.

## Clean electric

[Karoryfer Black and Green Guitars](https://shop.karoryfer.com/pages/free-black-and-green-guitars) provides the Green guitar. The app uses the ordinary picked Gretsch samples at two dynamics with two alternating takes for each MIDI pitch 40–81. Each pitch has a specific recording, shared by equivalent fret positions. The conversion trims the attack lead-in, rolls off lows and highs, balances levels and applies mild saturation. The [CC0 license](https://github.com/sfzinstruments/karoryfer.black-and-green-guitars/blob/main/LICENSE) is included in `public/audio/electric/LICENSE`.

Download the instrument archive from the [v1.000 release](https://github.com/sfzinstruments/karoryfer.black-and-green-guitars/releases/tag/v1.000) and run `python3 scripts/prepare-electric.py PATH_TO_ZIP` with NumPy, SciPy and ffmpeg. The release file is `Karoryfer_Black_And_Green_Guitars_1000.zip`, SHA-256 `ba95221d32fb6386c5d0a0799b93904fd55520aca017c5f121da290075c140c0`. The source snapshot can have damaged WAVs due to line ending conversion.

## What to listen for in a run

Use *Late Turn* at 104 bpm, line only, for a level-matched audition. Listen to the first pull-off and the slide across the first bar line. Can you hear the new pitch without a second hard pick attack? Then listen to the consecutive pull-offs in bar three. Check a slower pass independently. The arrangement, note lengths, fingerings and dynamics should be recoverable from the score.

- The original [Green instrument](https://shop.karoryfer.com/pages/free-black-and-green-guitars) includes separate hammer-on recordings. Its [SFZ program](https://github.com/sfzinstruments/karoryfer.black-and-green-guitars/blob/main/Programs/01-green_keyswitch.sfz) selects them with MIDI note 38. The web electric uses the regular picks. A local comparison can pair [sfizz](https://github.com/sfztools/sfizz) with [GuitarML’s clean amp captures](https://guitarml.com/tonelibrary/tonelib-pro.html). The library has no separate pull-off recordings.
- [Ample Guitar M Lite](https://amplesound.net/en/pro-pd.asp?id=7) supports hammer-ons, pull-offs and legato slides for free. The free version is fingerstyle and reuses a pitch across fret positions. [Bedroom Producers Blog’s hands-on comparison](https://bedroomproducersblog.com/free-vst-plugins/guitar/) describes the download accounts and tested platforms. Evaluate single-note lead parts separately from strumming.
- A [VI-Control discussion of playable melodies](https://vi-control.net/community/threads/are-the-spitfire-acoustic-guitars-good.161884/) flags unpredictable string changes during slides. [Picked Acoustic](https://www.native-instruments.com/products/session-guitarist-picked-acoustic) offers a dedicated melody instrument and is [included in NI 360 Plus](https://support.native-instruments.com/support/solutions/articles/69000879201-ni-360-bundle-what-s-included-). Check the string, articulation and release in the actual run before considering a paid patch.

## Other free options

- [Shreddage 3 Stratus Free](https://impactsoundworks.com/product/shreddage-3-stratus-free-kp/) is a neck-pickup electric guitar for Kontakt Player. It requires separate installation.
- [MG Soft Nylon Guitar Lite](https://www.pianobook.co.uk/packs/mg-soft-nylon-guitar-lite/) is a separate Pianobook download for Decent Sampler. Download requires sign-in.
- [Emilyguitar](https://shop.karoryfer.com/pages/free-emilyguitar) is a flatwound electric guitar with WAV and SFZ files. It is a candidate for a future comparison.
- [Bovo Violin](https://bovo.ai/instruments/violin) is a free solo instrument with a Mac plugin. Its download asks for email verification. [Muse Strings](https://www.musehub.com/muse-sounds/muse-strings) offers solo violins in MuseScore Studio.

These options are not bundled. The audition does not use commercial Soft Nylon or Friedlander patches. Compare a new patch against the same short line before expanding the repertoire.

## Optional Mac plugin bridge

For a private guitar comparison, install the Mac VST3 and sample library from an [Ample Guitar M Lite 4 distributor](https://www.amplesound.net/en/download.asp). Export the original line as JSON from Write. The following local Studio Bridge command accepts one or more such files.

```sh
uv run --with pedalboard --with mido --with numpy python server/studio-bridge.py --render-ample line.json
```

This experimental adapter follows the [Ample Guitar M Lite manual](https://amplesound.net/en/Main_Panel_Manual-AGML.pdf) for string selection, articulation switches and overlapping notes. It trims a short lead-in before the first beat. It renders the lead without backing and requires the installed instrument to verify its sound. Files stay in `~/Library/Application Support/Stringwork/auditions`. The command does not start a server, modify saved patches or add audio to the public build.

The public player offers four guitar voices. In the local build, an installed [Bovo Violin](https://bovo.ai/instruments/violin) VST3 can play the lead. The [Bovo manual](https://bovo.ai/instruments/violin/manual/print) describes its G3 minimum and Assisted controls. The bridge rejects lower notes to preserve the tab and pitch. Sustained strings can partly cover a short note, especially when crossing strings.

Install the Bovo VST3 in `~/Library/Audio/Plug-Ins/VST3`. Build the app, then run `uv run --with pedalboard --with numpy --with mido python server/studio-bridge.py --setup-bovo` once. This saves the active violin patch on the Mac. Install ffmpeg for MP3 caching. Open `Start Bovo.command` for the Mac and iPad player. The session runs in the foreground on port 4177, on a private address if one is available, otherwise only on loopback. Only use trusted Wi-Fi. Local HTTP traffic is unencrypted. The QR code grants a browser session until the Mac player stops. The launcher offers only the player, health check and Bovo note rendering. To use just this Mac, run the same Python command with `--player --open-player` instead of `--setup-bovo`.

Bovo uses the same guitar tab as the browser instruments. The private Discover queue and hands-free rotation skip lines outside the selected key's violin range. Switching to a guitar makes them available again. Picks and pull-offs guide short accents and slurs. The app keeps the original pitches. No plugin binaries, factory presets or studio renders are included in the web release.

### Other local instruments

For a compatible, installed AU or VST3 instrument, run the following from the repository. Select a patch in the editor and close it to save. Use `violin` instead of `guitar` for a violin patch.

```sh
uv run --with pedalboard --with mido --with numpy python server/studio-bridge.py --setup guitar --plugin /path/to/instrument.vst3
uv run --with pedalboard --with mido --with numpy python server/studio-bridge.py --serve
```

In Sound → Mac studio, connect to `http://127.0.0.1:8787` from the Mac. For iPad access, bind explicitly with `--host` and the Mac's LAN address. Use a trusted network only. The optional bridge accepts unauthenticated render requests. Its default bind is loopback. Avoid exposing it to the internet. The iPad launcher does not start it.

State and rendered audio stay under the user's local Stringwork application support directory. Saved browser takes use IndexedDB and depend on the server, patch profile, exact notes, mode, backing level and tempo. New keys, tempos and loop boundaries need a new render. Studio loops are limited to three minutes. Reconnect after changing patches. MIDI controller assignments, legato and polyphony depend on the selected plugin.

`uv run --with pedalboard --with mido --with numpy python test/test_studio.py` tests message encoding, short double stops, timing and patch identity using a stand-in instrument. The general browser suite uses a simulated bridge. With Bovo installed, the optional `node test/bovo-e2e.mjs` test exercises actual local renders. Set `STUDIO_PYTHON` to the Python environment containing the bridge dependencies, or use `.local/venv/bin/python`. The test uses a temporary loopback server and does not open a LAN port.
