using BepInEx;
using BepInEx.Logging;
using BepInEx.Unity.IL2CPP;
using Cysharp.Threading.Tasks;
using HarmonyLib;
using Il2CppInterop.Runtime.InteropTypes.Arrays;
using RebirthCommon.Song;
using RebirthClient.Common.Loading;
using RebirthClient.Menu.MusicLibrary;
using RebirthClient.Gameplay;
using RebirthCommon.Parsing;

namespace FeedForge.StageTour;

[BepInPlugin("org.feedforge.stagetour.songs", "FeedForge Stage Tour", "1.0.5")]
public sealed class Plugin : BasePlugin
{
    internal static ManualLogSource Logger;
    internal static Dictionary<string, LocalSong> Songs = new();
    private static Task<Dictionary<string, LocalSong>> scan;
    internal static volatile int ScanCount;
    internal static bool Scanning => scan != null && !scan.IsCompleted;
    internal static void BeginScan()
    {
        if (scan != null || !Session.CustomLibrary.Value) return;
        ScanCount = 0;
        var roots = new[] { Path.Combine(Paths.GameRootPath, "FeedForge", "Songs") }.Concat(Session.AdditionalFolders.Value.Split(';', StringSplitOptions.RemoveEmptyEntries).Select(p => p.Trim())).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
        if (Environment.GetEnvironmentVariable("FEEDFORGE_VERIFY_LOCAL_SONGS") == "1" &&
            Environment.GetEnvironmentVariable("FEEDFORGE_GUIDE_SONG_ROOT") is string guideRoot)
            roots = roots.Append(guideRoot).ToArray();
        scan = Task.Run(() =>
        {
            var songs = new Dictionary<string, LocalSong>();
            foreach (var root in roots)
            {
                try { foreach (var pair in LocalSong.Scan(Path.GetFullPath(root, Paths.GameRootPath))) songs.TryAdd(pair.Key, pair.Value); }
                catch (Exception e) { Logger.LogWarning("Song folder " + root + ": " + e.Message); }
            }
            var artists = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            var albums = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            var genres = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            string Canonical(Dictionary<string, string> values, string text)
            {
                text = string.Join(" ", (text ?? "").Split((char[])null, StringSplitOptions.RemoveEmptyEntries));
                if (values.TryGetValue(text, out var saved)) return saved;
                values.Add(text, text); return text;
            }
            foreach (var song in songs.Values)
            {
                song.Artist = Canonical(artists, song.Artist); song.Album = Canonical(albums, song.Album);
                song.Genre = Canonical(genres, song.Genre ?? "Other");
            }
            return songs;
        });
    }
    internal static void FinishScan()
    {
        if (scan == null) return;
        Songs = scan.GetAwaiter().GetResult(); scan = null;
        Logger.LogInfo($"Indexed {Songs.Count} FeedForge songs.");
    }
    internal static bool Custom(SongEntry entry) => entry != null && Songs.ContainsKey(entry.Id);
    public override void Load()
    {
        Logger = Log;
        string mixTest = Environment.GetEnvironmentVariable("FEEDFORGE_MIX_QA");
        Session.Configure(string.IsNullOrEmpty(mixTest) ? BindingCheck.Config(Config) : new BepInEx.Configuration.ConfigFile(mixTest + ".cfg",true));
        AddComponent<Session>();
        MixConnection.Start();
        Catalog.StartMonitoring();
        BeginScan();
        new Harmony("org.feedforge.stagetour.songs").PatchAll(typeof(Plugin).Assembly);
        if (Environment.GetEnvironmentVariable("FEEDFORGE_VERIFY_LOCAL_SONGS") == "1") AddComponent<PlaybackCheck>();
        if (!string.IsNullOrEmpty(Environment.GetEnvironmentVariable("FEEDFORGE_MIX_QA"))) AddComponent<MixCheck>();

    }
}
[HarmonyPatch(typeof(SongContainer), nameof(SongContainer.SortEntries))]
internal static class Catalog
{
    private static Il2CppReferenceArray<SongEntry> original;
    private static Il2CppSystem.Collections.Generic.List<SongEntry> hidden;
    private static Il2CppSystem.Collections.Generic.SortedDictionary<string, Il2CppSystem.Collections.Generic.List<string>> genres;
    private static bool refreshing;
    // An editor install commits by renaming a directory directly under Songs.
    // Sample the directory timestamp twice so a running batch can settle first.
    private static string monitoredFolder;
    private static DateTime lastWrite;
    private static long nextPoll;
    private static bool changed;
    internal static void StartMonitoring(){
        monitoredFolder=Path.Combine(Paths.GameRootPath,"FeedForge","Songs");
        if(Environment.GetEnvironmentVariable("FEEDFORGE_VERIFY_LOCAL_SONGS")=="1" &&
           Environment.GetEnvironmentVariable("FEEDFORGE_GUIDE_SONG_ROOT") is string qaFolder)monitoredFolder=qaFolder;
        lastWrite=LibraryTime();
    }
    private static DateTime LibraryTime(){
        var root=Directory.GetLastWriteTimeUtc(monitoredFolder);
        var marker=File.GetLastWriteTimeUtc(Path.Combine(monitoredFolder,".feedforge-refresh"));
        return root>marker?root:marker;
    }
    private static void CheckForEdits(){
        long now=Environment.TickCount64;
        if(now<nextPoll || original==null || !Session.CustomLibrary.Value || Session.Gameplay!=null)return;
        nextPoll=now+1200;
        DateTime time;
        try{time=LibraryTime();}
        catch(IOException){return;}
        catch(UnauthorizedAccessException){return;}
        if(time!=lastWrite){lastWrite=time;changed=true;return;}
        if(changed && !refreshing){changed=false;Refresh();}
    }
    internal static void Refresh()
    {
        if (original == null) throw new InvalidOperationException("Open the music library first.");
        Plugin.BeginScan(); refreshing = true;
    }
    internal static void Update()
    {
        CheckForEdits();
        if (!refreshing || Plugin.Scanning || Session.Gameplay!=null) return;
        refreshing = false; Plugin.FinishScan();
        Rebuild();
    }
    internal static void Rebuild()
    {
        Session.StopPreview();
        if (original == null) return;
        RebirthClient.Common.GlobalVariables.Songs.Cache = SongContainer.SortEntries(original, hidden, genres);
        Session.Library?.RefreshSongList();
    }
    internal static void SetEnabled(bool value)
    {
        Session.CustomLibrary.Value = value;
        if (value) { Plugin.BeginScan(); refreshing = true; }
        Rebuild();
    }
    static void Prefix(ref Il2CppReferenceArray<SongEntry> songList, Il2CppSystem.Collections.Generic.List<SongEntry> hiddenList,
        ref Il2CppSystem.Collections.Generic.SortedDictionary<string, Il2CppSystem.Collections.Generic.List<string>> genreMap)
    {
        if (songList == null || songList.Length == 0) return;
        if (!songList.Any(e => e != null && e.Id.StartsWith("feedforge_"))) { original = songList; hidden = hiddenList; genres = genreMap; }
        if (!Session.CustomLibrary.Value) return;
        if (!refreshing) Plugin.FinishScan();
        if (Plugin.Songs.Count == 0) return;
        var mergedGenres = new Il2CppSystem.Collections.Generic.SortedDictionary<string, Il2CppSystem.Collections.Generic.List<string>>();
        var keys = new Il2CppStringArray(genreMap.Count);
        genreMap.Keys.Cast<Il2CppSystem.Collections.Generic.ICollection<string>>().CopyTo(keys, 0);
        foreach (var key in keys)
            mergedGenres.Add(key, new Il2CppSystem.Collections.Generic.List<string>(genreMap[key].Cast<Il2CppSystem.Collections.Generic.IEnumerable<string>>()));
        genreMap = mergedGenres;
        var entries = songList.ToList();
        var ids = new HashSet<string>(entries.Where(e => e != null).Select(e => e.Id));
        var settings = entries[0].Settings;
        foreach (var item in Plugin.Songs.Values)
        {
            if (ids.Contains(item.Id)) continue;
            try
            {
                var entry = item.Entry(settings);
                SongContainer.TryAddGenres(entry.Song, genreMap);
                entries.Add(entry);
                if (FeedForge.StageTour.Session.Diagnostics.Value || Environment.GetEnvironmentVariable("FEEDFORGE_VERIFY_LOCAL_SONGS") == "1") Plugin.Logger.LogInfo($"Added {item.Artist} - {item.Name} to the music library.");
            }
            catch (Exception e) { Plugin.Logger.LogError(e); }
        }
        songList = new Il2CppReferenceArray<SongEntry>(entries.ToArray());
    }
}
[HarmonyPatch(typeof(LoadSongChartRoutine), nameof(LoadSongChartRoutine.Begin))]
internal static class ChartLoad
{
    static bool Prefix(LoadSongChartRoutine __instance, ref UniTask __result)
    {
        if (!Plugin.Custom(__instance._song)) return true;
        var song = Plugin.Songs[__instance._song.Id];
        try { __instance.ChartResult = song.ReadChart(); __instance.Result = RoutineResult.SuccessfulResult; Plugin.Logger.LogInfo("Loaded chart: " + song.Name); }
        catch (Exception e) { Plugin.Logger.LogError(e); __instance.Result = RoutineResult.ErrorResult(e.Message); }
        __result = UniTask.CompletedTask; return false;
    }
}
[HarmonyPatch(typeof(LoadSongAudioRoutine), nameof(LoadSongAudioRoutine.Begin))]
internal static class AudioLoad
{
    static bool Prefix(LoadSongAudioRoutine __instance, ref UniTask __result)
    {
        if (!Plugin.Custom(__instance._song)) return true;
        var song = Plugin.Songs[__instance._song.Id];
        try { __instance.SongAudioResult = LocalAudio.Create(song, 1f); __instance.Result = RoutineResult.SuccessfulResult; Plugin.Logger.LogInfo($"Loaded {song.Stems.Count} stems: {song.Name}"); }
        catch (Exception e) { Plugin.Logger.LogError(e); __instance.Result = RoutineResult.ErrorResult(e.Message); }
        __result = UniTask.CompletedTask; return false;
    }
}
[HarmonyPatch(typeof(LoadSongLipSyncRoutine), nameof(LoadSongLipSyncRoutine.Begin))]
internal static class LipLoad
{
    static bool Prefix(LoadSongLipSyncRoutine __instance, ref UniTask __result)
    {
        if (!Plugin.Custom(__instance._song)) return true;
        try { __instance.LipSyncResult = Plugin.Songs[__instance._song.Id].ReadLipSync(); __instance.Result = RoutineResult.SuccessfulResult; }
        catch (Exception e) { Plugin.Logger.LogWarning(e.Message); __instance.LipSyncResult = new LipSyncData(); __instance.Result = RoutineResult.SuccessfulResult; }
        __result = UniTask.CompletedTask; return false;
    }
}
[HarmonyPatch(typeof(MusicLibrary), nameof(MusicLibrary.OpenCurrentSongView))]
internal static class LocalSongView
{
    static bool Prefix(MusicLibrary __instance, SongEntry entry, bool useDelay)
    {
        if (!Plugin.Custom(entry)) { Session.StopPreview(); return true; }
        var song = Plugin.Songs[entry.Id];
        float delay = useDelay ? __instance._previewDelay : 0;
        if (useDelay) __instance._previewDelay = .3f;
        // The native row starts the cover and preview tasks directly in this method.
        Session.Cover(__instance, song);
        Session.Preview(song, delay);
        return false;
    }
}
[HarmonyPatch(typeof(MusicLibrary), nameof(MusicLibrary.CloseCurrentSongView))]
internal static class CloseLocalSongView
{
    static void Prefix() => Session.StopPreview();
}
[HarmonyPatch(typeof(SongListItem), nameof(SongListItem.Initialize))]
internal static class LocalSelection
{
    static bool Prefix(SongListItem __instance, MusicLibrary musicLibrary, SongEntry entry)
    {
        if (!Plugin.Custom(entry)) return true;
        var song = Plugin.Songs[entry.Id];
        // Stock rows also look up a PAC-backed SongNode. Local media is loaded
        // by the chart, audio and artwork handlers and has no such node.
        __instance._musicLibrary = musicLibrary;
        __instance._entry = entry;
        __instance._song = null;
        __instance._songNameText.text = song.Name;
        __instance._artistNameText.text = song.Artist;
        __instance.RefreshBestRun();
        __instance.SetLocked(false);
        return false;
    }
}
// Custom song IDs only exist on this PC. Keep their local plays out of the game's score service.
[HarmonyPatch(typeof(GameplayManager), nameof(GameplayManager.StartPerformanceServer))]
internal static class LocalScores
{
    static bool Prefix(GameplayManager __instance, ref UniTask __result)
    {
        if (!Plugin.Custom(__instance.SongEntry)) return true;
        __result = UniTask.CompletedTask; return false;
    }
}
[HarmonyPatch(typeof(GameplayManager), nameof(GameplayManager.EndPerformanceServer))]
internal static class LocalResults
{
    static bool Prefix(GameplayManager __instance, ref UniTask __result)
    {
        if (!Plugin.Custom(__instance.SongEntry)) return true;
        __result = UniTask.CompletedTask; return false;
    }
}

