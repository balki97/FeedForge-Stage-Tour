<p align="center"><img src="desktop/icon.png" width="96" alt="FeedForge emblem"></p>
<h1 align="center">FeedForge Stage Tour</h1>
<p align="center">Chart your own music, bring existing songs into Stage Tour, and set up your instruments for play.</p>
<p align="center">
  <a href="https://github.com/balki97/FeedForge-Stage-Tour/releases/latest"><strong>Download FeedForge</strong></a> ·
  <a href="docs/FIRST-SONG.md">Player guide</a> ·
  <a href="https://feedforge.org/stage-tour">Song library</a> ·
  <a href="https://discord.gg/9cUe6cacQN">Discord</a>
</p>

## Play your first song

1. Download a song ZIP. In FeedForge, choose **Open** and select the ZIP.
2. Click **Add to game**. The first time, close Stage Tour, select its installation folder and approve playback setup. Your songs go in `FeedForge/Songs` inside that folder.
3. Open **Game tools → Launch Stage Tour**, then select the song in **Quick Play**. You can close the editor while you play.

Already have a folder of charts? Choose **Batch convert → Stage Tour songs** to review the destination and install them together. You can add songs while the game is running. Return to the song library after your performance to see them.

[Download for Windows, Linux x64 or macOS (Apple silicon and Intel)](https://github.com/balki97/FeedForge-Stage-Tour/releases/latest). On Linux, **Game tools** detects native Stage Tour or Steam Proton and gives you the launch option to copy. On Mac, select the Windows game in a working CrossOver or Wine bottle. Stage Tour has no native Mac game build. [First-time setup and F9 troubleshooting](docs/FIRST-SONG.md#play-it-in-stage-tour).

## Inside Stage Tour

**Already using FeedForge?** Close Stage Tour, update the app, then choose **Game tools → Update game tools** to get the new F9 menu. [See the setup guide](https://feedforge.org/stage-tour/how-to-play#menu).

Press **F9** for FeedForge. Open **Instrument mix** during a song to balance guitar, bass, drums and vocals when the recording has separate stems. **Library** controls song grouping, generated difficulties and Tour availability.

![FeedForge's F9 menu in Stage Tour, showing the instrument mix, gameplay controls and library refresh](docs/images/f9-menu.webp)

### Set up an instrument

From the game's main menu, open **F9 → Gameplay controls**, choose your layout and instrument, then select the action to change. The lane colors follow the highway and the keycaps show the current assignment. Test a chord, change a single binding or restore its original input. Supported layouts include keyboard, mouse buttons on keyboard layouts, gamepad and MIDI drums.

For an Xbox or PlayStation controller recognized by Stage Tour, choose **Gamepad · Default** or **Gamepad · Classic** to match your in-game layout. Pick an instrument and action, choose **Change** and press the new button. Check it under **Test buttons and chords**. Remaps apply to the selected layout.

<p>
  <img src="docs/images/gameplay-controls.webp" width="48%" alt="Five-fret guitar keyboard bindings and strum alternatives">
  <img src="docs/images/gamepad.webp" width="48%" alt="Arcade gamepad layout showing Xbox and PlayStation button names">
</p>

### Real Guitar (experimental)

<p>
  <img src="docs/images/audio-interface.webp" width="48%" alt="Example Windows recording devices in the audio interface menu">
  <img src="docs/images/real-guitar.webp" width="48%" alt="Real Guitar with the five open strings and input level">
</p>

Open **F9 → Real Guitar → Audio interface**. Choose the recording device you plugged into, select **Input channel** and turn **Guitar input** on. If your driver lists pairs such as “Inputs 3 + 4”, select that pair and choose channel 1 for jack 3 or channel 2 for jack 4. Mono sources have one channel.

Native Linux uses PulseAudio or PipeWire’s Pulse server. Proton and Wine show the recording devices available inside the Windows environment. The plugin remembers your selection. If you unplug it, reconnect it and choose **Audio interface → Refresh devices**. An ASIO-only input needs a Windows recording endpoint to appear here.

Use **Tuner and tuning** to select a 6-, 7- or 8-string guitar and a tuning such as Drop D. Check one open string at a time. Left and right change the target notes. A separate 4-, 5- or 6-string bass tuner is available.

<img src="docs/images/tuner.webp" width="48%" alt="Guitar tuner showing an open D string in tune">

In **Assign strings**, choose five open strings. String 1 is the thinnest. **Lane colors** changes the five game colors the next time you load a song.

Pick each string with the menu open. Its tile should flash once, then stay tinted while the string rings. The white mark on the input meter shows the minimum level. Start with **Balanced** and **−80 dB**. Try **Strong** if a ringing string triggers another lane, or **Light** if soft picks get missed. If the meter stays below the mark when you pick, lower **Minimum level**.

Choose solo five-fret lead in **Practice** or **Quick Play**. Pick once per note and let sustains ring. Each new pick takes over from the last string. **Show live stats** displays picks, repeats, hits, extra strums, sustain ticks and score. The detector follows one pitch at a time. Chords and very fast overlapping runs can confuse it.

### Tune playback and appearance

- Follow a phrase while playing an instrument. Lyrics stay in place as the sung syllables light up. Adjust text size, color and position.
- Set preview volume, miss sounds, instrument muting, whammy pitch and custom vocal transposition. Enable fret-only play for solo keyboard guitar or bass.
- Adjust saved controller calibration offsets. Choose whether solo play pauses when the game loses focus or a controller disconnects.
- Use the desktop **Game tools** panel for window mode, resolution, frame limit, and Tour goal and item appearance. Launch the game or open the installed songs folder from the same panel.
- Install, update or remove the FeedForge playback plugin from the editor. It works alongside other plugins in an existing compatible BepInEx installation.

## In the chart editor

![FeedForge editor with the Strum, HOPO and Tap key above a five-fret chart](docs/images/editor.png)

Strums have a dark center, HOPOs have a white center and taps are squares marked **T**. On an editable `.chart` track, choose **Flip HOPO / strum** and click a note to reverse its automatic type.

- **Author each part.** Chart lead guitar, rhythm, bass and drums on Easy, Medium, Hard and Expert. Edit single notes, chords, sustains, taps, HOPOs and Stage Power phrases.
- **Get the timing right.** Tap the tempo, align the downbeat, add tempo and time-signature changes, snap to the grid and mark sections. Slow playback down or loop a passage with the metronome.
- **Work with recordings.** Add a full mix or separate instrument stems. Solo, mute and balance the parts as you chart. Local stem splitting uses the optional FeedForge stem tools.
- **Bring an existing chart.** Open Clone Hero or YARG folders, ZIPs, SNGs, MIDI, .chart, Guitar Pro 5 and FeedPak songs. Windows can also use the FeedForge converter for Rocksmith PSARC files. Tablature needs an aligned recording for playback.
- **Explore and revise.** Open built-in songs from a supported Windows installation on Windows or through Wine or Proton on Linux. The [native Linux reader](docs/FIRST-SONG.md#native-linux-installations) uses the Linux game libraries and still needs confirmation on a retail installation. Save an editable copy, update your custom songs, or export a playable folder.
- **Play in Clone Hero or YARG.** Open a song and choose **Export → Clone Hero / YARG**. Pick your Songs folder and rescan in the game. [See the steps](docs/FIRST-SONG.md#play-in-clone-hero-or-yarg).
- **Share a song.** Choose **Export → Stage Tour song ZIP** to include its chart, recordings and artwork. Open the ZIP in FeedForge to check it before sharing. Use material you have permission to distribute.
- **Update from the app.** Read the release notes and approve the download. Windows opens the installer, macOS opens the downloaded disk image and Linux updates the AppImage.

[Illustrated player guide](docs/FIRST-SONG.md) · [FeedForge website](https://feedforge.org/) · [Support FeedForge on Ko-fi](https://ko-fi.com/feedforge)
