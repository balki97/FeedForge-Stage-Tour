using BepInEx.Configuration;
using Il2CppInterop.Runtime;
using HarmonyLib;
using UnityEngine;
using UnityEngine.InputSystem;
using RebirthClient.Common;
using RebirthClient.Common.Audio;
using InputManager = RebirthClient.Common.Input.InputManager;
using RebirthClient.Gameplay;
using RebirthClient.Gameplay.Controllers;
using RebirthClient.Menu.MusicLibrary;
using RebirthClient.Campaign.TourTimeline.SongSelection;
using RebirthCommon.Song;
using RebirthCommon.Parsing;
using RebirthCommon.Info;
using ICollections = Il2CppSystem.Collections.Generic;

namespace FeedForge.StageTour;

public sealed class Session : MonoBehaviour
{
    public Session(IntPtr ptr) : base(ptr) { }
    internal static ConfigEntry<string> AdditionalFolders;
    internal static ConfigEntry<int> VocalShift, PreviewLevel;
    internal static ConfigEntry<bool> CustomLibrary;
    internal static ConfigEntry<bool> Diagnostics;
    private static ConfigEntry<Key> MenuKey;
    internal static string Shortcut => MenuKey.Value == Key.None ? "" : MenuKey.Value.ToString();
    internal static void CloseMenu() { Menu = false; Show(MenuPage.Home); ControlsMenu.Close(); }
    internal static ConfigEntry<bool> Previews, MissSounds, Lyrics, ShowDifficulties, ShowTag, HideTour, Progress, FillMissing, ImportVocals;
    internal static ConfigEntry<string> LyricColor, HeadingColor;
    private static ConfigEntry<int> LyricSize, LyricHeight, LyricSide;
    internal static bool Menu;
    internal static int MenuFrames;
    private static Overlay overlay;
    internal enum MenuPage { Home, Mix, Library, Playback, Appearance, Guitar, Inputs, Tuner, Strings, Colors }
    private static MenuPage page;
    private static void BackPage() =>
        Show(page is MenuPage.Inputs or MenuPage.Strings or MenuPage.Tuner or MenuPage.Colors ? MenuPage.Guitar : MenuPage.Home);

    internal static void Show(MenuPage next)
    {
        if (page == MenuPage.Inputs) RealGuitar.FinishSelection(false);
        if (next == MenuPage.Tuner) StringTuning.EnterTuner();
        if (page is MenuPage.Tuner or MenuPage.Guitar || next == MenuPage.Tuner) RealGuitar.Stop();
        if (next == MenuPage.Inputs || (next == MenuPage.Guitar && page == MenuPage.Home))
            RealGuitar.RefreshInputs();
        page = next;
        overlay?.ResetSelection();
    }
    private static bool overlayReady = true;
    internal static MusicLibrary Library;
    internal static GameplayManager Gameplay;
    private static LocalSong waiting;
    private static SongAudio playing;
    private static float due, lastVolume;
    private static PreviewFade fade;
    private static Texture2D cover;
    private static string coverFolder;
    private static string status = "";
    private static Caption lyric;
    private static LyricTrack lyricTrack;
    private static IntPtr chartId;
    internal static void Configure(ConfigFile c)
    {
        GameplayBindings.Configure(c);
        SoloSettings.Configure(c);
        RealGuitar.Configure(c);
        var volume = new ConfigDescription("Gameplay stem level as a percentage of the original mix.", new AcceptableValueRange<int>(0, 100));
        InstrumentMix.Configure(
            c.Bind("Mix", "GuitarVolumePercent", 100, volume), c.Bind("Mix", "BassVolumePercent", 100, volume),
            c.Bind("Mix", "DrumsVolumePercent", 100, volume), c.Bind("Mix", "VocalsVolumePercent", 100, volume));
        LyricColor = c.Bind("Appearance", "LyricColor", "#FFFFFF", "FeedForge lyric text color in #RRGGBB format.");
        HeadingColor = c.Bind("Appearance", "HeadingColor", "#FFFFFF", "FeedForge menu heading color in #RRGGBB format.");
        AdditionalFolders = c.Bind("Library", "AdditionalFolders", "", "Additional compiled FeedForge libraries separated by semicolons.");
        MenuKey = c.Bind("Library", "MenuKey", Key.F9, "Keyboard shortcut for library options.");
        Diagnostics = c.Bind("Library", "Diagnostics", false, "Write detailed per-song catalog and playback information.");
        VocalShift = c.Bind("Play", "VocalPitchOffset", 0, "Transpose pitched custom vocals by up to 24 semitones.");
        FillMissing = c.Bind("Library", "FillMissingDifficulties", true, "Offer generated difficulty levels when available.");
        ImportVocals = c.Bind("Library", "PlayableVocals", true, "Offer the vocal part in the song library.");
        LyricSide = c.Bind("Play", "LyricHorizontalPercent", 0, "Horizontal lyric offset from center.");
        CustomLibrary = c.Bind("Library", "CustomSongs", true, "Include installed FeedForge songs in the game library.");
        PreviewLevel = c.Bind("Library", "PreviewVolumePercent", 60, new ConfigDescription("Preview volume as a percentage.", new AcceptableValueRange<int>(0, 100)));
        Previews = c.Bind("Library", "Previews", true, "Preview the highlighted song.");
        MissSounds = c.Bind("Play", "MissSounds", true, "Play miss sounds.");
        Lyrics = c.Bind("Play", "Lyrics", true, "Show words when no vocalist is playing.");
        HideTour = c.Bind("Library", "HideInTour", true, "Limit custom songs to quick play.");
        ShowDifficulties = c.Bind("Library", "DifficultyLabels", true, "Show authored levels for the highlighted custom song.");
        ShowTag = c.Bind("Library", "CustomGenre", true, "Group FeedForge songs under Custom Songs.");
        Progress = c.Bind("Library", "ShowScanStatus", true, "Show how many local songs were found.");
        LyricSize = c.Bind("Play", "LyricFontSize", 26, "Overlay font size.");
        LyricHeight = c.Bind("Play", "LyricHeightPercent", 12, "Distance from the top of the screen.");
    }
    internal static void StopPreview()
    {
        waiting = null;
        fade?.Stop(Time.realtimeSinceStartup);
    }
    private static void ReleasePreview()
    {
        var audio = playing;
        playing = null;
        fade = null;
        if (audio == null) return;
        try { audio.SetPlaying(false); }
        finally { audio.Dispose(); }
    }
    internal static void Preview(LocalSong song, float delay)
    {
        StopPreview();
        if (!Previews.Value) return;
        waiting = song;
        due = Time.realtimeSinceStartup + Math.Max(PreviewFade.Release, delay);
    }
    private static void UpdatePreview()
    {
        if (playing == null && waiting == null) return;
        try
        {
            float now = Time.realtimeSinceStartup;
            if (playing != null)
            {
                float volume = fade.Level(now) * (PreviewLevel.Value / 100f);
                if (volume != lastVolume) playing.SetVolume(lastVolume = volume);
                if (fade.Finished(now)) ReleasePreview();
            }
            if (waiting == null || now < due || playing != null) return;
            var song = waiting;
            waiting = null;
            if (!Previews.Value) return;
            int offset = song.PreviewMs > 0 && song.PreviewMs < song.LengthMs
                ? song.PreviewMs : Math.Min(30000, song.LengthMs / 3);
            playing = LocalAudio.Create(song, 1);
            playing.SetVolume(lastVolume = 0);
            playing.SetPositionMS(offset);
            playing.SetPlaying(true);
            fade = new PreviewFade(Time.realtimeSinceStartup, Math.Min(18f, (song.LengthMs - offset) / 1000f));
        }
        catch (Exception e)
        {
            Plugin.Logger.LogWarning("Song preview: " + e.Message);
            ReleasePreview();
        }
    }
    public void OnApplicationQuit() { RealGuitar.Stop(); MixConnection.Stop(); ReleasePreview(); }
    public void Update()
    {
        MixConnection.Update();
        SoloSettings.ApplyDisplay();
        BindingCheck.Inspect();
        Catalog.Update();
        if (MenuKey.Value != Key.None && Keyboard.current?[MenuKey.Value]?.wasPressedThisFrame == true)
        {
            Menu = !Menu; Show(MenuPage.Home); ControlsMenu.Close();
        }
        else if (Menu && (Keyboard.current?.escapeKey.wasPressedThisFrame == true ||
                 (!ControlsMenu.Listening && Gamepad.current?.buttonEast.wasPressedThisFrame == true)))
        {
            if (page != MenuPage.Home) BackPage();
            else if (ControlsMenu.Open) ControlsMenu.Back(overlay); else Menu = false;
        }
        RealGuitar.Update(Menu && page == MenuPage.Guitar, Menu && page == MenuPage.Tuner);
        if (overlayReady) { try { DrawOverlay(); } catch (Exception e) { overlayReady = false; Plugin.Logger.LogError("Overlay: " + e); } }
        UpdatePreview();
    }

    // Returning from results can restore the selected entry without opening
    // its row again. Repair only custom artwork, after the native UI updates.
    public void LateUpdate()
    {
        if (Library == null || !Library.isActiveAndEnabled || Gameplay != null) return;
        var entry = Library._selectedEntry;
        if (entry != null && entry.Id is string id && Plugin.Songs.TryGetValue(id, out var song))
            Cover(Library, song);
    }
    internal static void Cover(MusicLibrary library, LocalSong song)
    {
        var image = library._albumCover;
        if (image == null) return;
        // A destroyed Unity texture compares equal to null while its managed
        // wrapper still exists. A real null means there was no usable art.
        if (song.Folder != coverFolder || (cover is not null && cover == null))
        {
            if (cover != null) UnityEngine.Object.Destroy(cover);
            coverFolder = song.Folder;
            cover = ReadCover(song);
        }
        var texture = cover != null ? cover : library._defaultAlbumCover;
        if (image.texture != texture) image.texture = texture;
        if (image.color != Color.white) image.color = Color.white;
    }
    internal static Texture2D ReadCover(LocalSong song)
    {
        var file = Path.Combine(song.Folder, "cover.rgba");
        if (!File.Exists(file)) return null;
        try
        {
            using var r = new BinaryReader(File.OpenRead(file));
            int width = r.ReadInt32(), height = r.ReadInt32();
            if (width < 1 || height < 1 || width > 512 || height > 512 || r.BaseStream.Length != 8L + width * height * 4) throw new InvalidDataException("Invalid cover dimensions.");
            return Texture(width, height, r.ReadBytes(width * height * 4));
        }
        catch (Exception e) { Plugin.Logger.LogWarning("Album art: " + e.Message); }
        return null;
    }

    internal static Texture2D Texture(int width, int height, byte[] bytes)
    {
        if (bytes.Length != width * height * 4) throw new InvalidDataException("Invalid RGBA data.");
        var texture = new Texture2D(width, height, TextureFormat.RGBA32, false);
        try
        {
            unsafe { fixed (byte* ptr = bytes) texture.LoadRawTextureData((IntPtr)ptr, bytes.Length); }
            texture.Apply(false, true);
            return texture;
        }
        catch { UnityEngine.Object.Destroy(texture); throw; }
    }
    internal static int LoadWords(RebirthCommon.Parsing.Chart chart)
    {
        lyricTrack = VocalCues.Track(chart);
        return VocalCues.Get(chart).Count;
    }
    internal static void UpdateWords(GameplayManager game)
    {
        Gameplay = game;
        if (!Lyrics.Value || game.SingingPlayers > 0 || game.Chart == null) { lyric = default; return; }
        if (chartId != game.Chart.Pointer)
        {
            chartId = game.Chart.Pointer;
            LoadWords(game.Chart);
        }
        lyric = lyricTrack?.At(game.SongTime.Value) ?? default;
    }
    internal static void EndGameplay() { RealGuitar.End(); GuitarColors.Clear(); Gameplay = null; chartId = IntPtr.Zero; lyric = default; lyricTrack = null; }
    internal static void DrawOverlay()
    {
        string detail = Plugin.Scanning && Progress.Value ? "Scanning local songs · " + Plugin.ScanCount : "";
        if (!Menu && Library != null && ShowDifficulties.Value && Plugin.Custom(Library._selectedEntry))
        {
            var labels = Plugin.Songs[Library._selectedEntry.Id].Authored;
            if (labels != null)
            {
                var partial = labels.Where(x => x.Value != 0 && x.Value != 15).Select(x => x.Key + ": " + string.Join("/", new[] { "E", "M", "H", "X" }.Where((d, i) => (x.Value & (1 << i)) != 0)));
                var text = string.Join("  ", partial); if (text.Length > 0) detail = "Authored levels · " + text;
            }
        }
        if (!Menu && Gameplay != null) detail = RealGuitar.Detail;
        if (overlay == null && !Menu && detail.Length == 0 && lyric.Text == null) return;
        overlay ??= new Overlay();
        if (Menu && Progress.Value) detail = !CustomLibrary.Value ? "Official songs only" : status.Length > 0 ? status : Plugin.Songs.Count + " songs indexed";
        if (Menu && ControlsMenu.Open) detail = ControlsMenu.Status;
        if (Menu && page == MenuPage.Mix) detail = "Use the arrows to adjust each instrument in 5% steps.";
        if (Menu && page == MenuPage.Appearance) detail = "Lyrics on the instrument highway";
        if (Menu && page == MenuPage.Playback) detail = "Song previews, feedback and pause settings";
        if (Menu && page is MenuPage.Guitar or MenuPage.Tuner) detail = RealGuitar.Status;
        if (Menu && page == MenuPage.Inputs) detail = "Choose a recording device, then its input channel.";
        if (Menu && page == MenuPage.Strings) detail = "Left / right to change the string for each lane";
        if (Menu && page == MenuPage.Colors) detail = "Left / right to change colors. Used colors swap places.";
        overlay.Begin(Menu, lyric.Text ?? "", Math.Clamp(LyricSize.Value, 14, 60), Math.Clamp(LyricSide.Value, -40, 40), Math.Clamp(LyricHeight.Value, 0, 85), detail, lyric.Sung);
        if (!Menu) return;
        bool Button(string text) => overlay.Option(text);
        void Toggle(string label, ConfigEntry<bool> value) { if (overlay.Option(label, true, value.Value ? "On" : "Off")) value.Value = !value.Value; }
        bool Adjust(string label, ConfigEntry<int> value, int step, int min, int max, string unit = "%")
        {
            int delta = overlay.Adjust(label, value.Value + unit);
            if (delta == 0) return false;
            value.Value = Math.Clamp(value.Value + step * delta, min, max);
            return true;
        }
        string title = ControlsMenu.Open ? "Gameplay controls" : page switch
        {
            MenuPage.Home => "FeedForge Stage Tour", MenuPage.Mix => "Instrument mix", MenuPage.Guitar => "Real Guitar",
            MenuPage.Inputs => "Audio interface", MenuPage.Tuner => StringTuning.TunerTitle, MenuPage.Strings => "String assignments",
            MenuPage.Colors => "Guitar lane colors", _ => page.ToString()
        };
        overlay.Title(title);
        if (ControlsMenu.Open) ControlsMenu.Draw(overlay);
        else if (page == MenuPage.Home)
        {
            bool Link(string name, string label) => overlay.Option(name,true,label+"  ›");
            if (Link("Instrument mix","Volume")) Show(MenuPage.Mix);
            else if (Gameplay == null && Link("Gameplay controls","Bindings")) ControlsMenu.Start(overlay);
            else if (Link("Real Guitar",RealGuitar.Enabled ? StringTuning.Profile : "Set up")) Show(MenuPage.Guitar);
            else if (Link("Library",CustomLibrary.Value ? "Custom songs" : "Official only")) Show(MenuPage.Library);
            else if (Link("Playback","Options")) Show(MenuPage.Playback);
            else if (Link("Appearance","Lyrics")) Show(MenuPage.Appearance);
            else if (Gameplay == null && CustomLibrary.Value && Button("Refresh song library"))
            {
                try { Catalog.Refresh(); status = ""; } catch (Exception e) { status = e.Message; }
            }
            else if (Button("Close · " + MenuKey.Value)) Menu = false;
        }
        else
        {
            switch (page)
            {
                case MenuPage.Tuner:
                    StringTuning.DrawTuner(overlay,RealGuitar.Pitch);
                    break;
                case MenuPage.Strings:
                    StringTuning.DrawMapping(overlay);
                    break;
                case MenuPage.Colors:
                    GuitarColors.Draw(overlay);
                    break;
                case MenuPage.Inputs:
                    GuitarInputs.Draw(overlay);
                    break;
                case MenuPage.Guitar:
                    RealGuitar.Draw(overlay);
                    break;
                case MenuPage.Mix:
                    for (int i = 0; i < InstrumentMix.Names.Length; i++)
                    {
                        int value = InstrumentMix.Level(i);
                        int delta = overlay.Level(InstrumentMix.Names[i], value);
                        if (delta != 0) InstrumentMix.Set(i, value + delta);
                    }
                    break;
                case MenuPage.Library:
                    if (Gameplay == null && overlay.Option("Custom songs",true,CustomLibrary.Value ? "On" : "Off"))
                        Catalog.SetEnabled(!CustomLibrary.Value);
                    Toggle("Hide custom songs in Tour", HideTour);
                    Toggle("Show authored difficulties", ShowDifficulties);
                    Toggle("Fill missing levels on refresh", FillMissing);
                    Toggle("Playable vocals on refresh", ImportVocals);
                    Toggle("Custom Songs genre on refresh", ShowTag);
                    Toggle("Show scan status", Progress);
                    break;
                case MenuPage.Playback:
                    Toggle("Menu previews", Previews);
                    if (!Previews.Value) StopPreview();
                    Adjust("Preview volume",PreviewLevel,5,0,100);
                    Toggle("Miss sounds", MissSounds);
                    Toggle("Keyboard guitar · all taps", SoloSettings.KeyboardTaps);
                    Toggle("Mute instrument on miss", SoloSettings.MissMute);
                    Toggle("Whammy pitch bend", SoloSettings.Whammy);
                    Toggle("Pause on focus loss", SoloSettings.PauseOnBlur);
                    Toggle("Pause on controller disconnect", SoloSettings.PauseOnDisconnect);
                    break;
                case MenuPage.Appearance:
                    Toggle("Show lyrics", Lyrics);
                    Adjust("Lyric height",LyricHeight,1,0,85);
                    Adjust("Lyric horizontal offset",LyricSide,1,-40,40);
                    Adjust("Lyric text size",LyricSize,2,14,60,"");
                    break;
            }
            if (Button("Back")) BackPage();
        }
        if (overlay.End()) MenuFrames++;
    }
}
[HarmonyPatch(typeof(InputManager), nameof(InputManager.SendMenuInput))]
internal static class ModalInput { static bool Prefix() => !Session.Menu; }
[HarmonyPatch(typeof(InputManager), nameof(InputManager.SendMenuPressFromUI))]
internal static class ModalClicks { static bool Prefix() => !Session.Menu; }
[HarmonyPatch(typeof(PlayerController), nameof(PlayerController.PlayMissSound))]
internal static class MissSound { static bool Prefix() => Session.MissSounds.Value; }
[HarmonyPatch(typeof(GameplayManager), nameof(GameplayManager.Update))]
internal static class LyricUpdate { static void Postfix(GameplayManager __instance) => Session.UpdateWords(__instance); }
[HarmonyPatch(typeof(GameplayManager), nameof(GameplayManager.OnDestroy))]
internal static class EndPlay { static void Prefix() => Session.EndGameplay(); }
[HarmonyPatch(typeof(SongSelectionSubMenu), nameof(SongSelectionSubMenu.GetCandidates))]
internal static class TourCandidates
{
    static void Postfix(ICollections.List<Il2CppSystem.ValueTuple<SongEntry, float>> __result)
    {
        Filter(__result, Session.HideTour.Value);
    }
    internal static void Filter(ICollections.List<Il2CppSystem.ValueTuple<SongEntry, float>> entries, bool hide)
    {
        if (!hide || entries == null) return;
        // IList boxes ValueTuple correctly on this IL2CPP build.
        var boxed = entries.Cast<Il2CppSystem.Collections.IList>();
        var first = Il2CppType.Of<Il2CppSystem.ValueTuple<SongEntry, float>>().GetField("Item1");
        for (int i = entries.Count - 1; i >= 0; i--)
        {
            var song = first.GetValue(boxed[i])?.TryCast<SongEntry>();
            if (Plugin.Custom(song)) boxed.RemoveAt(i);
        }
    }
}
[HarmonyPatch(typeof(MusicLibrary), nameof(MusicLibrary.OnEnable))]
internal static class EnterLibrary { static void Postfix(MusicLibrary __instance) => Session.Library = __instance; }
[HarmonyPatch(typeof(MusicLibrary), nameof(MusicLibrary.OnDisable))]
internal static class LeaveLibrary { static void Prefix() { Session.Library = null; Session.StopPreview(); } }
[HarmonyPatch(typeof(MusicLibrary), nameof(MusicLibrary.PlayCurrentSongSelection))]
internal static class StartPlay { static void Prefix() => Session.StopPreview(); }

