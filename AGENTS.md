# Working on Stringwork

- Keep every line editable as timed notes with guitar string and fret. Derive audio, guitar tab, chord labels and Nashville numbers from the same plan. Transpose the entire app from the shared key selector.
- Keep the home key until the player explicitly changes it. Write, imports and practice transpositions may use a different key for one piece. Track progress in the key actually played. Run test/home-key-e2e.mjs to check this.
- Preserve the acoustic range, no bends and reachable fingering. Exercise ideas over chord changes, and check them in every key.
- Keep touch controls at least 44 CSS pixels and usable on an iPad in both orientations. Test swipes across the score, audio after a swipe, Undo, the tempo ramp and the practice set.
- Use only cleared instrument recordings. Keep private plugin states and render caches on the local machine. Never commit personal preferences, recordings, credentials, backups or third-party track excerpts.
- Run npm ci, npm test, npm run build and npm run test:e2e. WebKit checks are described in README.md. The source lives on main and the static site on gh-pages.
- Keep modules for the music, playback and interface independent. See docs/SOUND_RESEARCH.md for rebuilding the recorded banks.
