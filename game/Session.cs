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
    internal static ConfigEntry<bool> Previews, MissSounds, Lyrics, ShowDifficulties, ShowTag, HideTour, Progress, FillMissing, ImportVocals;
    internal static ConfigEntry<string> LyricColor, HeadingColor;
    private static ConfigEntry<int> LyricSize, LyricHeight, LyricSide;
    internal static bool Menu;
    internal static int MenuFrames;
    private static Overlay overlay;
    private enum MenuPage { Home, Mix, Library, Playback, Appearance }
    private static MenuPage page;
    private static void Show(MenuPage next)
    {
        page = next;
        overlay?.ResetSelection();
    }
    private static bool overlayReady = true;
    internal static MusicLibrary Library;
    internal static GameplayManager Gameplay;
    private static LocalSong waiting;
    private static SongAudio playing;
    private static float due;
    private static Texture2D cover;
    private static string coverId;
    private static string status = "";
    private static string lyric = "";
    private static IntPtr chartId;
    private static readonly List<(long Time, string Text)> words = new();
    internal static void Configure(ConfigFile c)
    {
        GameplayBindings.Configure(c);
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
        if (playing != null) { playing.SetPlaying(false); playing.Dispose(); playing = null; }
    }
    internal static void Preview(LocalSong song, float delay)
    {
        StopPreview(); if (!Previews.Value) return; waiting = song; due = Time.realtimeSinceStartup + Math.Max(.2f, delay);
    }
    public void OnApplicationQuit() => MixConnection.Stop();
    public void Update()
    {
        MixConnection.Update();
        BindingCheck.Inspect();
        Catalog.Update();
        if (MenuKey.Value != Key.None && Keyboard.current?[MenuKey.Value]?.wasPressedThisFrame == true)
        {
            Menu = !Menu; Show(MenuPage.Home); ControlsMenu.Close();
        }
        else if (Menu && (Keyboard.current?.escapeKey.wasPressedThisFrame == true ||
                 (!ControlsMenu.Listening && Gamepad.current?.buttonEast.wasPressedThisFrame == true)))
        {
            if (page != MenuPage.Home) Show(MenuPage.Home);
            else if (ControlsMenu.Open) ControlsMenu.Back(overlay); else Menu = false;
        }
        if (overlayReady) { try { DrawOverlay(); } catch (Exception e) { overlayReady = false; Plugin.Logger.LogError("Overlay: " + e); } }
        if (waiting != null && Time.realtimeSinceStartup >= due)
        {
            var song = waiting; waiting = null;
            try
            {
                playing = LocalAudio.Create(song, 1); playing.SetVolume(PreviewLevel.Value / 100f);
                playing.SetPositionMS(song.PreviewMs > 0 ? song.PreviewMs : Math.Min(30000, song.LengthMs / 3)); playing.SetPlaying(true);
                due = Time.realtimeSinceStartup + 18;
            }
            catch (Exception e) { Plugin.Logger.LogWarning(e.Message); StopPreview(); }
        }
        else if (playing != null && Time.realtimeSinceStartup >= due) StopPreview();
    }
    internal static void Cover(MusicLibrary library, LocalSong song)
    {
        if (library._albumCover == null) return;
        if (song.Id != coverId)
        {
            if (cover != null) UnityEngine.Object.Destroy(cover);
            cover = null; coverId = song.Id;
            cover = ReadCover(song);
        }
        library._albumCover.texture = cover ?? library._defaultAlbumCover;
    }
    internal static Texture2D ReadCover(LocalSong song)
    {
        var file = Path.Combine(song.Folder, "cover.rgba");
        if (!File.Exists(file)) return null;
        Texture2D texture = null;
        try
        {
            using var r = new BinaryReader(File.OpenRead(file));
            int width = r.ReadInt32(), height = r.ReadInt32();
            if (width < 1 || height < 1 || width > 512 || height > 512 || r.BaseStream.Length != 8L + width * height * 4) throw new InvalidDataException("Invalid cover dimensions.");
            var bytes = r.ReadBytes(width * height * 4);
            texture = new Texture2D(width, height, TextureFormat.RGBA32, false);
            unsafe { fixed (byte* ptr = bytes) texture.LoadRawTextureData((IntPtr)ptr, bytes.Length); }
            texture.Apply(false, true);
            return texture;
        }
        catch (Exception e) { if (texture != null) UnityEngine.Object.Destroy(texture); Plugin.Logger.LogWarning("Album art: " + e.Message); }
        return null;
    }
    internal static int LoadWords(RebirthCommon.Parsing.Chart chart)
    {
        words.Clear();
        words.AddRange(VocalCues.Get(chart));
        return words.Count;
    }
    internal static void UpdateWords(GameplayManager game)
    {
        Gameplay = game;
        if (!Lyrics.Value || game.SingingPlayers > 0 || game.Chart == null) { lyric = ""; return; }
        if (chartId != game.Chart.Pointer)
        {
            words.Clear(); chartId = game.Chart.Pointer;
            try
            {
                LoadWords(game.Chart);
            }
            catch (Exception e) { Plugin.Logger.LogWarning("Lyrics: " + e.Message); }
        }
        lyric = "";
        var time = game.SongTime.Value;
        int lo = 0, hi = words.Count;
        while (lo < hi) { int m = (lo + hi) / 2; if (words[m].Time <= time) lo = m + 1; else hi = m; }
        int i = lo - 1; if (i < 0 || time - words[i].Time > 1300000) return;
        int left = i, right = i;
        while (left > 0 && i - left < 4 && words[left].Time - words[left - 1].Time < 650000) left--;
        while (right + 1 < words.Count && right - i < 4 && words[right + 1].Time - words[right].Time < 650000) right++;
        lyric = string.Join(" ", words.GetRange(left, right - left + 1).Select(w => w.Text)).Replace("- ", "");
    }
    internal static void EndGameplay() { Gameplay = null; chartId = IntPtr.Zero; lyric = ""; words.Clear(); }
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
        if (overlay == null && !Menu && detail.Length == 0 && lyric.Length == 0) return;
        overlay ??= new Overlay();
        if (Menu && Progress.Value) detail = !CustomLibrary.Value ? "Official songs only" : status.Length > 0 ? status : Plugin.Songs.Count + " songs indexed";
        if (Menu && ControlsMenu.Open) detail = ControlsMenu.Status;
        if (Menu && page == MenuPage.Mix) detail = "Instrument mix · Left / right or click a row’s left / right half to adjust";
        overlay.Begin(Menu, lyric, Math.Clamp(LyricSize.Value, 14, 60), Math.Clamp(LyricSide.Value, -40, 40), Math.Clamp(LyricHeight.Value, 0, 85), detail);
        if (!Menu) return;
        bool Button(string text) => overlay.Option(text);
        void Toggle(string label, ConfigEntry<bool> value) { if (Button(label + "   " + (value.Value ? "On" : "Off"))) value.Value = !value.Value; }
        string title = ControlsMenu.Open ? "Gameplay controls" : page switch
        {
            MenuPage.Home => "FeedForge Stage Tour", MenuPage.Mix => "Instrument mix", _ => page.ToString()
        };
        overlay.Title(title);
        if (ControlsMenu.Open) ControlsMenu.Draw(overlay);
        else if (page == MenuPage.Home)
        {
            if (Button("Instrument mix")) Show(MenuPage.Mix);
            else if (Gameplay == null && Button("Gameplay controls")) ControlsMenu.Start(overlay);
            else if (Button("Library")) Show(MenuPage.Library);
            else if (Button("Playback")) Show(MenuPage.Playback);
            else if (Button("Appearance")) Show(MenuPage.Appearance);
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
                case MenuPage.Mix:
                    for (int i = 0; i < InstrumentMix.Names.Length; i++)
                    {
                        int value = InstrumentMix.Level(i);
                        int delta = overlay.Level(InstrumentMix.Names[i], value);
                        if (delta != 0) InstrumentMix.Set(i, value + delta);
                    }
                    break;
                case MenuPage.Library:
                    if (Gameplay == null && Button("Custom songs   " + (CustomLibrary.Value ? "On" : "Off")))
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
                    if (Button("Preview volume · " + PreviewLevel.Value + "%"))
                    {
                        PreviewLevel.Value = PreviewLevel.Value >= 100 ? 0 : Math.Min(100, PreviewLevel.Value + 20);
                        playing?.SetVolume(PreviewLevel.Value / 100f);
                    }
                    Toggle("Miss sounds", MissSounds);
                    break;
                case MenuPage.Appearance:
                    Toggle("Show lyrics", Lyrics);
                    if (Button("Lyric height · " + LyricHeight.Value + "%")) LyricHeight.Value = (LyricHeight.Value + 10) % 90;
                    if (Button("Lyric horizontal offset · " + LyricSide.Value + "%")) LyricSide.Value = LyricSide.Value >= 40 ? -40 : LyricSide.Value + 10;
                    if (Button("Lyric text size · " + LyricSize.Value)) LyricSize.Value = LyricSize.Value >= 42 ? 18 : LyricSize.Value + 4;
                    break;
            }
            if (Button("Back")) Show(MenuPage.Home);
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

