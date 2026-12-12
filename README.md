# FeedForge Stage Tour

Create charts for Stage Tour, edit each instrument and difficulty, or add a downloaded song to your game.

## Download the app

| Computer | Download version 1.0.0 |
| --- | --- |
| Windows x64 | [Windows installer](https://github.com/balki97/FeedForge-Stage-Tour/releases/download/v1.0.0/FeedForge-Stage-Tour-Setup-1.0.0.exe) · [Portable app](https://github.com/balki97/FeedForge-Stage-Tour/releases/download/v1.0.0/FeedForge-Stage-Tour-1.0.0-windows-x64.zip) |
| Mac | [Apple silicon](https://github.com/balki97/FeedForge-Stage-Tour/releases/download/v1.0.0/FeedForge-Stage-Tour-1.0.0-mac-arm64.dmg) · [Intel](https://github.com/balki97/FeedForge-Stage-Tour/releases/download/v1.0.0/FeedForge-Stage-Tour-1.0.0-mac-x64.dmg) |
| Linux x64 | [AppImage](https://github.com/balki97/FeedForge-Stage-Tour/releases/download/v1.0.0/FeedForge-Stage-Tour-1.0.0-linux-x64.AppImage) |

## Play a downloaded song on Windows

1. Download the **song ZIP** from its creator or the [FeedForge Stage Tour library](https://feedforge.org/stage-tour). Leave it zipped.
2. Launch **FeedForge Stage Tour**, click **Open**, and select the song ZIP. Check the title and artist in the editor.
3. Click **Add to game**. On first use, close Stage Tour, choose its installation folder if prompted, and approve playback setup. FeedForge installs the song under `FeedForge/Songs` inside the game folder.
4. Launch **Stage Tour**, open the music library and select the song. You can close FeedForge once the song is installed.

On Mac or Linux, you can edit and preview charts. To play one on your Windows game PC, choose **Export → Playable game folder** and transfer it. [Transfer instructions](docs/FIRST-SONG.md#play-it-in-stage-tour)

![The FeedForge Stage Tour editor](docs/images/editor.png)

## What you can do

### Chart and convert on Windows, Mac and Linux

| Feature | In FeedForge |
| --- | --- |
| Chart each difficulty | Author Easy, Medium, Hard and Expert separately for lead guitar, rhythm, bass and drums. Copy a difficulty as a starting point and edit individual notes, chords, sustains, tapping, HOPOs and Stage Power phrases. |
| Time a song | Set tempo changes, time signatures and chart delay. Tap the tempo, align the first beat, snap notes to the grid and mark song sections. Check a passage with the metronome, slower playback and section looping. |
| Work with audio | Add a full recording or individual stems, solo or mute a part and adjust its monitoring level. Split a recording locally when the optional FeedForge stem tools are installed. |
| Import existing charts | Open Clone Hero and YARG song folders, ZIPs, SNGs, MIDI, `.chart`, Guitar Pro 5 and FeedPak songs. Rocksmith PSARC import on Windows requires the FeedForge converter. A tablature-only import needs an aligned recording for game playback. |
| Convert a folder | Use **Batch convert** with selected files or a whole folder. Choose the destination, see each result and skip songs already installed. |
| Manage and share songs | Search the library, reopen projects, edit song details and cover art, and export a song folder, a playable Stage Tour folder or a community ZIP. The native preview export writes the compiled chart and song data alongside the audio. |
| Update the app | Read release notes in the app and approve the download from GitHub. Windows starts the installer, Linux replaces the running AppImage and macOS opens the downloaded disk image. |

### Play in Stage Tour on Windows

| Feature | In the game or editor |
| --- | --- |
| Game library | Open the supported Windows installation in **Library** to read its songs, charts and audio. Save an editable copy. You can also pair a chart with a local recording. |
| Install and revise songs | **Add to game** installs one song or updates your edited copy. With FeedForge playback installed, you can add songs while Stage Tour runs. Return to the Quick Play library after a performance, or use **F9 → Refresh song library**. |
| Custom song playback | Play available guitar, groove, drum, arcade and vocal parts. Show authored difficulties or allow generated levels, group tracks under **Custom Songs**, and choose whether to include them in Tour. |
| Live instrument mix | Adjust guitar, bass, drums and vocals from **F9 → Instrument mix** or the desktop **Game tools** mixer. Independent levels require separate stems in the song. |
| Gameplay controls | Open **F9 → Gameplay controls** from the main menu. Rebind supported keyboard and gamepad layouts, test held buttons and chords, and restore bindings. |
| Playback and appearance | Set song preview volume, toggle miss sounds, transpose custom vocals, and show timed lyrics when nobody is singing. Adjust lyric position, size and color, and the FeedForge menu heading color. |
| Plugin setup | Install or remove FeedForge playback from **Game tools**. Existing BepInEx installations can keep their other plugins. Once installed, the in-game controls work with the editor closed. |

## Create or share a chart

Choose **New**, enter the title and artist, and select **Add audio**. **Save project** keeps an editable copy. **Export → Community ZIP** packages one song with its chart, recordings and artwork. Upload the ZIP to your preferred file host and share its download link. Use recordings and artwork you have permission to distribute.

[Illustrated charting guide](docs/FIRST-SONG.md) · [Latest release](https://github.com/balki97/FeedForge-Stage-Tour/releases/latest) · [FeedForge Hub](https://feedforge.org/) · [Discord](https://discord.gg/9cUe6cacQN) · [Ko-fi](https://ko-fi.com/feedforge)
