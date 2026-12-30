# Stringwork

An iPad-first guitar practice app. Pieces store timed notes and fingerings. Change the key, tempo or voice and the player uses those same notes. Tab always shows guitar strings, chord names and Nashville numbers.

## Play

[Open the player feed](https://brenbrenbrenbren.github.io/stringwork/#players). Tap Players in Discover to browse the newest edition first. New clears on this device after opening a notebook. Each new notebook pairs two original studies with a performance, a lesson and a notation resource. External references need a connection. The studies are bundled for offline practice.

[Discover player studies](https://brenbrenbrenbren.github.io/stringwork/#discover). Tap the inspiration above a score for the Player notebook. Its videos open externally. The studies are original, editable note events, independent of the recordings. My style compares recent ratings with earlier picks and shows which influences and techniques recur in logged practice. Swipe slowly to preview the next influence.

[Open Patterns](https://brenbrenbrenbren.github.io/stringwork/#patterns). Choose a scale and a fret range. The diagram reads like tab, with the thinnest string on top. R marks the root, peach labels mark the characteristic note and filled dots show the current phrase. Start with the lower and higher string groups for triads and sevenths. The inversion cue names the lowest chord tone in each voicing. Choose Climbing sequence or Falling turn for melodic skips and turns, or tap Slide for the neighboring position. The optional scale warm-up is last in the menu and excluded from the normal rotation. Play, Listen, looping, and recording work as in Practice. **+ Save** adds the line to Repertoire and Due today. The 180 lines are included in the offline app.

[Play Late Turn with Connected nylon](https://brenbrenbrenbren.github.io/stringwork/#connected). Tap **Play** for the four-bar line at 104 bpm, without backing. Listen for the slide into bar two. To learn it slowly, tap **Options → Start slow** before you play.

[Open Discover](https://brenbrenbrenbren.github.io/stringwork/#discover). One lick fills the screen. If the first one is silent, tap the card once. The next lick starts automatically after each swipe. The tab follows the music. Tap a page arrow to stop and study a longer line.

- Swipe **right** to add a lick to Repertoire, **left** to skip it or **up** to love it. Love pins it in Repertoire and counts twice as much as Like.
- The buttons along the bottom do the same things. **Undo** brings the last lick back and reverses its effect on your taste and saved lines. **Later** sets a lick aside without rating it.
- **My style** shows what your swipes suggest about style, feel, tempo, difficulty and technique. Quick skips count less. For You looks for a change of feel every fifth pick. Turn on **Fresh variations** to continue with new lines after the original set.
- **My style → Reset taste** clears the preferences on this device. It keeps Repertoire, Later, practice progress and the list of lines you’ve already heard.

- **Sound** — Connected nylon is the default. Hammer-ons, pull-offs and slides change the pitch of the ringing string. Loop bar two of *Late Turn* to hear the slide arrive on D without a fresh pick. Tap the instrument name to switch to Picked nylon, Clean electric or Fingerstyle. The switch keeps the notes and tempo. Discover plays just the line until you turn on Chords.
- **Mac** — Open `dist/Stringwork.html` after building for a single-file copy with instruments and fonts. The `#listen` address still opens the fingerstyle example.
- **Optional local Wi-Fi copy** — On the Mac, double-click `Start on iPad.command` and scan the QR code on the same trusted Wi-Fi. Leave the Terminal window open for page reloads. Control-C stops sharing. The launcher serves just the built player on port 4176. Anyone who can reach that port can load the player.
- **Optional Bovo violin** — After [Mac plugin setup](docs/SOUND_RESEARCH.md), double-click `Start Bovo.command`. The Mac opens a separate player. On the same trusted private Wi-Fi, scan its QR code on the iPad. Leave the window open, then press Control-C to end the session. The private player has separate browser storage. The public site always works without the Mac.
- **Storage** — Keep using the same address and browser. Mac, iPad, file and web addresses have separate storage. Use Sound → Export Private Backup to move your lines and progress. Backups omit studio connection credentials. Keep the musical content and ratings private. Live microphone recording requires a secure context such as HTTPS or localhost. You can open existing recordings over local Wi-Fi.

## Listen and check a rep

[Open Practice](https://brenbrenbrenbren.github.io/stringwork/#practice). Play previews the music. **Listen** requests microphone access and gives you a bar of clicks before each rep. Stay quiet during the count-in. The app listens for the pitches on the visible tab in their written order, including the selected loop and transposition. Only the click plays. The microphone starts off on every visit. Stop, manual navigation and leaving the page release it. In a daily Session the mic stays on across automatic changes and stops after the last line. Listen keeps no takes and sends no audio to a server.

Tap **Calibrate mic** once on the device you play on. Stay quiet through four clicks, then pick the open G, B and high E strings about a second apart. This checks three distinct pitches and stores only input and room levels and a measured delay when available. Repeat under Options if you change your setup. Each count-in still checks the room and prefers fresh click evidence.

In a daily Session, tap **Listen** to play to a click for three graded reps per line, with a short pause to correct the third grade. A selected loop stays on that loop. Patterns use the same controls. **My style** compares the last seven days with the preceding seven by player, technique and pattern. This counts graded attempts on lines tagged with each trait. It cannot identify picking technique by sound. The local private backup includes the grade history. Sync picks excludes it.

Teal frets show clean notes. The score marks × missed or wrong pitches, ‹ rushed entries, › late entries and + extra attacks. The last call stays available during the next rep. Tap **Mark Clean** or **Mark Miss** to pause and replace it, including the speed and review change. Three clean reps add four percentage points of the written tempo. A miss takes off five. **Lock tempo** holds the speed without blocking key progress. Melody only stays a rehearsal, just like manual grading.

Run `GUITAR_TEST=1 npm test` with ffmpeg installed to exercise the recorded guitar fixtures.

Use the built-in mic near the guitar, with the click at a comfortable level. Listen estimates room noise and click delay during the count-in. Quiet, interrupted, overloaded or unclear input gives **No grade**. Octave doublings can sound like a single note and its overtones, so use Melody only or grade those by hand. Fast slurs, long ringing tails and other instruments can confuse the detector. Listen checks pitches and entrances, not which finger or string you used.

**Options** holds the mix, slow ramp, Ear-first and Finger Session. **Record Me** is separate and saves audio only when explicitly requested.

## Practice without Wi-Fi

Open [offline practice](https://brenbrenbrenbren.github.io/stringwork/#offline) in the iPad browser you use for practice. Tap **Save offline** once on Wi-Fi and keep the page open until **Ready offline** appears. The download is about 30 MB. Reopen the [app](https://brenbrenbrenbren.github.io/stringwork/) in the same browser, even with Wi-Fi off. The instrument button opens the same offline controls. If the transfer stops, **Retry** reuses the files already saved.

The app saves the player and its four built-in guitar voices. Saved licks, imports and edits are already local. Keep changing keys and tempos, adding lines and practicing offline. Studio plugins still require a separate Mac setup.

## Record and compare

In Practice, tap **Record Me** and allow the microphone. Tap **Stop recording** and wait for the saved message. Each take keeps the lick, the key you actually played, the starting tempo and the date. **Mine** and **Back-to-Back** use the latest take in the current key.

Open **Takes** beside Record Me. Choose two dates and tap **Play both**. When possible, the app starts with a take from about a week before the newest one in that key. Tap a waveform to hear just one. **Repertoire → All takes** also finds recordings of licks you never liked or saved.

Use the trash button and confirm **Delete** to remove one take. **Save file** exports its original audio. Private backups contain licks and progress only. Keep copies of important takes before clearing website data or changing browsers. If storage is full, export any take marked **Unsaved** before closing the tab.

## Daily practice

[Open Due today and Repertoire](https://brenbrenbrenbren.github.io/stringwork/#repertoire) in the browser where you saved your licks. The [main app](https://brenbrenbrenbren.github.io/stringwork/) opens this shelf when reviews are waiting. Otherwise it opens Discover.

- **Due today** starts with the three oldest reviews. Expand the list to see the rest. Tap a title to loop that lick and use **Next** to move through the list at your own pace. **Play all** plays every due lick three times in order and returns to the shelf. The right arrow on a pedal or keyboard also advances.
- Tap **Clean +** or **Miss** to log a rep. During a hands-free run the grade saves the speed for next time without restarting the three plays. Listening alone leaves a lick due. New saves are due immediately. Each grade schedules the next review in 1, 2, 3 or 7 local calendar days for zero, one, two or three learned keys. Overdue pieces stay in the queue.
- **Repertoire** shows every saved lick, with loved pieces first. Tap the play icon to hear one or **Practice** to open its tab. Tap a key to work on that transposition. A dash means unplayed, a percentage is the saved speed, and a fraction shows consecutive clean reps at 95% speed or faster. Three earn a check. The last practice date includes reps in any key.

## Home key

Set **Home** with the roller at the top. It starts at A and stays on this device across licks and reloads. Discover, Next and pieces opened from Repertoire use that key.

Write and imports can open a line in its own key. For example, write over G D Em C while Home is A and tap **Practice →** to play the line in G. Tap the centered **A** to play it in A, or **Set G as home** to make G your new default. The three practice key buttons and routine changes apply only to the current line. Clean and Miss count toward the key you played.

## Practice

[Try the melody of Singing Sixths](https://brenbrenbrenbren.github.io/stringwork/#melody). Press **Play** to hear the upper line at 75% speed. Tap **Add harmony** to put the lower notes back under the same fingers.

On lines with simultaneous notes, **Melody only** is available in Discover, Practice and Write. It keeps the highest pitch at each attack on its original string and fret. It starts without chord backing. Keep your key, loop and tempo as you switch. Tapping a fret previews the top note. Restore harmony to edit the full part or earn clean reps toward mastery. Your saved notes stay intact.

Tap **Start slow**, then **Play**. The initial setting is 50%. Adjust it with – or + while stopped. Each pass adds five percentage points up to 100%. In Take Turns, your reply gets the same tempo as the example. Stop returns to the chosen start. Clean and Miss register your own assessment. The automatic ramp gives no mastery credit.

Tap a bar to loop it or a fret to edit it. Your edits are saved on this device. Editing a starter or transposition creates a separate copy. **Next →** also works with the right arrow on a keyboard or pedal. **Switch → Play hands-free from here** runs each piece three times, once around the list. In a saved repertoire with at least two pieces, start on a saved piece to play just that repertoire. The ramp restarts for each piece. Passed and undecided lines stay out of automatic rotation. You can still pick one directly.

## Bring in music

Use **Write → Bring a line** or **Practice → Switch → Bring a line**. Set the source key, chords, tempo and meter. Saving opens the line in that key. You can also describe a style and progression in Write. The built-in writer recognizes common instructions and generates a new line locally. It does not fetch music or analyze URLs.

- Paste six aligned tab rows in standard tuning, high e first. Use `|` for bars, dashes for space, and h, p or slash for articulation. Spacing supplies timing. For precise durations use named notes or JSON.
- Named pitches include octaves. `E4:0.5` means half a beat. `C#4+A4` gives a double stop and `R` a rest. Each defaults to one beat. Use spaces between bars of chords and commas between changes within a bar.
- Open one pitched MIDI track and channel, 3/4 or 4/4. The first tempo is used. For a solo recording, enter its tempo first. The local detector accepts up to one minute of clear melody, aligns the first note to beat one and rounds to sixteenths. Review pitches, repeated notes and rests. The detector does not separate a band into parts.
- For a chat agent, expand **How to enter a line → Save current piece as JSON**. This exports only the musical data. Paste or open the agent's edited JSON to practice it. Fields are `title`, `key`, `tempo`, `beats`, `chords` and `notes`. Each note has absolute zero-based beat `at`, duration `d` in beats and `spots` with string `s` (0 low E to 5 high e) and fret `f` (0–12). Optional fields include `how` (hammer, pull, slide), `ring` and `vel` (above 0 through 1). Connected nylon also reads optional `offsetMs` and `releaseOffsetMs` values from −60 to +60 for attack and release timing relative to the score. Imports allow up to 64 bars and 1,024 events.

## Development

Use Node 20.1+ and npm. Run `npm ci`, then `npm run dev` for development or `npm run build` for the web and single-file copies. Rebuild after edits before using the iPad launcher. All four guitar voices are included.

- `npm test` checks pitch, fret reach, writer, progression, timing, imports, daily scheduling and taste ranking. `npm run test:e2e` builds, uses installed Chrome and checks the launcher on loopback. For WebKit, run `node node_modules/playwright-core/cli.js install webkit` then `WEBKIT=1 node test/reviews-e2e.mjs`, `WEBKIT=1 node test/discover-e2e.mjs` or `WEBKIT=1 node test/practice-e2e.mjs`.
- `src/core/` owns musical data, the writer, practice scheduling, imports and taste. `src/audio/` handles playback, local transcription and recording. `src/ui/` owns tab, import forms and local preferences. `src/main.ts` connects the three views.
- See [Sound sources and optional Mac setup](docs/SOUND_RESEARCH.md) for sample provenance, limitations, reproducible conversion and plugin tests. The browser instruments work without a plugin host.

`npm run build` also generates `dist/sw.js` from `scripts/offline-worker.js` and the public asset list. Publish it beside the built index over HTTPS. The worker checks file digests and maintains separate player and guitar caches under the deployment scope. Test the built version with `WEBKIT=1 node test/device-e2e.mjs` for offline reload, interrupted downloads, microphone capture with simulated input, comparison, export and deletion.

Personal history and editable lines stay in browser storage. The browser stores microphone audio and its index in a separate local IndexedDB database. Only a configured Mac bridge receives note plans to render. Keep backups, private recordings, plugin states, render caches and paid sample libraries out of git.

## Adding a player with a research agent

On request, research a guitarist or fiddler and choose a public performance or lesson with a stable direct link. Write a concise listening cue that describes an audible choice, then compose a new two-bar answer over common changes. Do not download audio or copy a recorded passage. For an exact transcription, use notes or a recording supplied by the player privately.

Prepend a batch to `editions` in `src/core/editions.ts`. Verify each performance, lesson and score link and flag paid access. Use a fresh ID for each new study. The feed, notebooks, taste tags, practice catalog and offline build all use the same entries. Attacks contain the absolute beat, string (0 is low E), fret and optionally a second string and fret. Chords default to A D | E A, with two changes per bar. Run `npm test` and `npm run test:e2e`. The static app only opens clips on demand. It never sends taste data to an agent.

### Daily session and private transfer

In Saved, tap Session beside a Discover like to start there, or Start for today's rotation. Up to three likes play three times each with a softer chord part. The final four bars borrow two playing gestures, favoring different players when available. With a single influence, the line supplies a contrasting answer. Tap + Save to keep it. Clean and Miss still log practice.

Swipes live in each browser. In Saved or My style, choose Sync picks → Share picks. AirDrop the readable JSON file to your own device or save it in private Files storage. On the other device use Saved → Sync picks → Merge file. Repeat in reverse for two-way updates. The newest choice per lick wins, existing saves remain, and importing twice won't count votes twice. Only Discover choices and any saved Discover variation scores travel. Recordings, practice history, settings and personal drafts stay local.

### Playing noises

In Sound & Controls, toggle Playing noises or adjust its level (default 35%). Connected notes share one pick. Releases follow fretted notes and larger shifts use string friction. The layer follows the guitar line and stays silent for violin, backing-only turns and Listen.

Six short CC0 excerpts from [Karoryfer Black and Green Guitars](https://github.com/sfzinstruments/karoryfer.black-and-green-guitars), recorded by Brian Wood, share one 12 KB mono MP3. The shift sounds use filtered friction from longer releases. Run `python3 scripts/prepare-noises.py path/to/green-v1.zip` to rebuild from the original archive. The portable player embeds the file and offline mode caches it separately.
