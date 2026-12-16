# Make and play your first chart

## Start with a recording

Choose **New**, enter the title and artist, then **Apply**. Choose **Add audio** for a full mix. If you have separate recordings, use the **+** beside **Audio stems**. To edit an existing Stage Tour song, choose **Open** and select its downloaded ZIP.

## Chart a part

Select an instrument and difficulty. Enter the tempo or tap along with **Tap**. Pause on the first downbeat and choose **Align**. Click a lane to add a note, drag to give it a sustain, and right-click to erase it. Press **Space** to listen. Use **Loop** to check a difficult phrase, then listen near the end to catch timing drift.

![Placing eight notes on an Easy lead chart](images/draw-notes.gif)

On a five-fret track, a **dark center** means strum, a **white center** means hammer-on or pull-off (HOPO), and a **square T** means tap. Hover over a note to see its type.

On a new chart or an editable `.chart` track, choose **Flip HOPO / strum** between the eraser and the hand, then click an existing note. This reverses its automatic type. Click again to restore it. The first note needs a strum unless you make it a tap with the hand tool. Turn off any forced gameplay modifiers when checking the chart in Stage Tour.

Switch instruments or difficulties to chart the next part. Choose **Save project** to keep an editable copy.

## Play it in Stage Tour

1. Start Stage Tour once and close it. In FeedForge, open your chart or song ZIP and choose **Add to game**. If asked, select the game folder and approve setup. You can also install the plugin separately from **Game tools**.
2. Follow the instructions below for the game you run. The first launch may take longer while BepInEx prepares the plugin.
3. Choose **Game tools → Launch Stage Tour** or start the game in Steam. Press **F9** at the main menu, then look for your song in **Quick Play**. The editor can stay closed.

### Windows

Choose the folder containing `StageTour.exe`. No Steam launch option is needed.

### Linux

In Steam, use **Manage → Browse local files** to locate the game. In FeedForge, open **Game tools** and choose **Copy launch option**. Paste it in **Steam → Stage Tour → Properties → General → Launch Options**. Keep any other settings and use just one `%command%`.

| Game installed | File in the folder | Steam launch option |
| --- | --- | --- |
| Native Linux x64 | `StageTour` or `StageTour.x86_64` | `./run_bepinex.sh %command%` |
| Windows via Proton | `StageTour.exe` | `WINEDLLOVERRIDES="winhttp.dll=n,b" %command%` |

If you switch builds, use the matching loader and launch option. Keep different runtimes in separate game folders. FeedForge stops if it detects a mismatched runtime. Native Linux guitar input needs PulseAudio or PipeWire with Pulse support.

### macOS

Stage Tour has no native Mac release. First confirm that the Windows game works in your CrossOver or Wine bottle. Choose the folder containing `StageTour.exe` in that bottle. Open **Wine Configuration → Libraries**, add `winhttp` and set it to **Native, then Builtin**. Restart Steam in the same bottle. Try **Fn + F9** if the function keys control media.

### If F9 does not open

On Linux or Mac, leave Stage Tour at its main menu and choose **Game tools → Check connection**. If it still says **Waiting for Stage Tour**, confirm the game folder, launch option or bottle setting above. Close the game before installing or updating Game tools. If the loader started, its log is in `BepInEx/LogOutput.log` under the game folder. Installed songs live in `FeedForge/Songs`.

To revise an installed song, select it in FeedForge’s **Library** and choose **Open in editor**. Make your changes, choose **Add to game** and confirm **Update song**. Restart the song in Stage Tour to play the revision.

## Find your songs and adjust playback

For several songs at once, open **Batch convert**, select **Stage Tour songs** and check the destination shown. Choose the folder containing your downloads, then click **Convert**. The results show which songs were installed, skipped or need attention.

Open **Quick Play** in Stage Tour. With the custom genre enabled, filter by **Custom Songs** to find your charts. You can install another song during a performance. The library picks it up after you return to the menu.

Press **F9** in Stage Tour to open the FeedForge menu. Choose **Instrument mix** to adjust individual stems during play. From the main menu, choose **Gameplay controls** to rebind or test your buttons. Choose your layout and instrument, select the row for the action, then choose **Change** and press the new input. **Test buttons and chords** shows what the game receives. In the desktop app, **Game tools** also lets you choose library, playback and lyric settings.

For Xbox and PlayStation controllers, match **Gamepad · Default** or **Gamepad · Classic** to the layout you use in Stage Tour. For a real guitar, open **F9 → Real Guitar → Audio interface**, select the recording device and input channel, then enable **Guitar input**. Check each open string before starting solo five-fret lead in Practice.

![Appearance settings in Game tools, including lyric size, position and color](images/game-tools.png)

## Play in Clone Hero or YARG

1. Open a project, a song ZIP or a Stage Tour chart with its recordings. For built-in songs, choose **Library**, select your Stage Tour installation, pick a song and click **Open game chart and audio**.
2. Check the title, artist and audio, then choose **Export → Clone Hero / YARG**.
3. Select the **Songs** directory that your game scans. FeedForge creates one new folder named for the artist and song. It leaves existing folders alone.
4. Scan for songs in Clone Hero or YARG and search for the title.

Compiled Stage Tour charts become MIDI. Groove maps to bass. The export includes available difficulties, audio stems and cover art. The separate count-in and Stage Tour stage effects stay behind. Vocal gameplay depends on the destination game. Existing MIDI and .chart projects keep their format.

The conversion runs locally. Only share songs and recordings you have permission to distribute.

### Native Linux installations

In **Library**, choose the directory containing `StageTour` and `StageTour_Data`. Look for **Native Linux** in the song details. The reader needs the installation’s x64 AssetLoading and FMOD libraries. Only approve libraries from a game installation you trust. FeedForge asks again after restarting or if either library changes.

A standalone copy of `songs.pac` only provides the song list. If the libraries are missing, check the installation in Steam. Native game compatibility still needs confirmation on a retail Linux installation.

### Built-in songs on Linux with Faugus or Proton

Use the Linux AppImage. Select the Windows game directory containing `StageTour.exe` and `StageTour_Data`. This path uses the Windows game libraries through Wine.

FeedForge looks for Wine and installed Proton runners. To switch runners, click **Change runner** in the song details. If none was found, click **Choose Wine runner** and select `wine` or `wine64` under your trusted Proton installation’s `files/bin` directory. Faugus usually installs runners under `~/.local/share/Steam/compatibilitytools.d/`. Press **Ctrl+H** in the file picker to see hidden folders.

The first song can take longer while FeedForge creates its own Wine prefix. Your game's prefix and installed mods stay untouched.

## Share your chart

Choose **Export → Stage Tour song ZIP**. Reopen the ZIP, check the audio and chart, and share a download link to that single file. The recipient can open it directly in FeedForge.
