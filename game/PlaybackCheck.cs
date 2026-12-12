using RebirthClient.Common.Audio;
using Il2CppInterop.Runtime;
using UnityEngine;
using System.Runtime.InteropServices;
namespace FeedForge.StageTour;

// Opt-in integration test for the installed game build and audio banks.
public sealed class PlaybackCheck : MonoBehaviour
{
    public PlaybackCheck(IntPtr pointer) : base(pointer) { }
    private float next = 12;
    private SongAudio active;
    private int tries;
    private bool completed;
    private int libraryAttempts, expectedSlots;
    private FMOD.DSP meter;
    [StructLayout(LayoutKind.Sequential)]
    private unsafe struct MeterInfo
    {
        public int Samples;
        public fixed float Peak[32];
        public fixed float Rms[32];
        public short Channels;
    }
    [DllImport("fmodstudio")]
    private static extern unsafe int FMOD_DSP_GetMeteringInfo(IntPtr dsp, MeterInfo* input, MeterInfo* output);
    internal static unsafe float ReadPeak(FMOD.DSP dsp, bool output = false)
    {
        MeterInfo info = default;
        if (FMOD_DSP_GetMeteringInfo(dsp.handle, output ? null : &info, output ? &info : null) != 0) throw new IOException("Could not read song mixer level.");
        float peak = 0;
        for (int i = 0; i < Math.Clamp((int)info.Channels, 0, 32); i++) peak = Math.Max(peak, info.Peak[i]);
        return peak;
    }
    public void Update()
    {
        if (Time.realtimeSinceStartup < next) return;
        next = Time.realtimeSinceStartup + 3;
        try
        {
            if (completed)
            {
                if (++libraryAttempts > 20) { enabled = false; return; }
                var manager = RebirthClient.Common.GlobalVariables.Songs;
                if (manager?.Cache == null) return;
                var local = Plugin.Songs.Values.First();
                if (!manager.Cache.SongsByID.ContainsKey(local.Id)) throw new IOException("Custom entry missing before visibility check.");
                try
                {
                    Catalog.SetEnabled(false);
                    if (manager.Cache.SongsByID.ContainsKey(local.Id)) throw new IOException("Custom entry still visible.");
                }
                finally { Catalog.SetEnabled(true); }
                if (!manager.Cache.SongsByID.ContainsKey(local.Id)) throw new IOException("Custom entry missing after re-enable.");
                Plugin.Logger.LogInfo("Official-only library and restore passed.");
                var node = manager.GetSongNode("metallica_luxaeterna");
                if (node == null) { enabled = false; return; }
                var stock = node.LoadChart(Il2CppSystem.Threading.CancellationToken.None);
                Plugin.Logger.LogInfo("Stock lyric check: " + VocalCues.Get(stock).Count + " cues in Lux Æterna.");
                enabled = false; return;
            }
            if (active != null)
            {
                if (meter.handle == IntPtr.Zero)
                {
                    if (active._eventInstance.getChannelGroup(out var group) != FMOD.RESULT.OK ||
                       group.getDSP(-2, out meter) != FMOD.RESULT.OK || meter.setMeteringEnabled(true, false) != FMOD.RESULT.OK)
                        throw new IOException("Could not enable song meter.");
                    return;
                }
                float peak = ReadPeak(meter);
                if (peak <= 0.000001f) throw new IOException("Game mixer reported silent PCM.");
                Plugin.Logger.LogInfo($"Song mixer input peak {peak:F6}.");
                meter = default;
                Session.Menu = false; Plugin.Logger.LogInfo("Rendered library menu frames: " + Session.MenuFrames);
                var position = active.GetPositionMS();
                var routed = LocalAudio.RoutedSlots(active._eventInstance.handle);
                active.SetPlaying(false); active.Dispose(); active = null;
                if (position <= 0 || routed.Length != expectedSlots) throw new IOException($"Mixer position {position} ms; {routed.Length} routed stems.");
                Plugin.Logger.LogInfo($"Playback check passed. Game audio advanced to {position} ms with {routed.Length} routed stems.");
                Plugin.Logger.LogInfo("Routed mixer slots: " + string.Join(", ", routed));
                completed = true; return;
            }
            Plugin.FinishScan();
            var song = Environment.GetEnvironmentVariable("FEEDFORGE_GUIDE_SONG_ROOT") is string guideRoot
                ? Plugin.Songs.Values.First(s => Path.GetFullPath(s.Folder).StartsWith(Path.GetFullPath(guideRoot) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                : Plugin.Songs.Values.First();
            expectedSlots = song.Stems.Count;
            var entry = song.Entry(RebirthCommon.Parsing.SettingsInfo.DEFAULT);
            var choices = new Il2CppSystem.Collections.Generic.List<Il2CppSystem.ValueTuple<RebirthCommon.Song.SongEntry, float>>();
            var type = Il2CppType.Of<Il2CppSystem.ValueTuple<RebirthCommon.Song.SongEntry, float>>();
            var candidate = Il2CppSystem.Activator.CreateInstance(type);
            type.GetField("Item1").SetValue(candidate, entry);
            choices.Cast<Il2CppSystem.Collections.IList>().Add(candidate);
            TourCandidates.Filter(choices, false);
            if (choices.Count != 1) throw new IOException("Tour opt-in failed.");
            TourCandidates.Filter(choices, true);
            if (choices.Count != 0) throw new IOException("Tour exclusion failed.");
            Plugin.Logger.LogInfo("Tour candidate exclusion and opt-in passed.");
            var chartRoutine = new RebirthClient.Common.Loading.LoadSongChartRoutine(entry);
            chartRoutine.Begin();
            var chart = chartRoutine.ChartResult;
            if (song.Lead != 0 && chart.FiveFretGuitar.IsEmpty()) throw new IOException("The game loaded an empty lead part.");
            if ((song.Lead | song.Groove | song.Drums) != 0 && (chart.FourLanePad.IsEmpty() || chart.FiveLanePad.IsEmpty())) throw new IOException("Missing arcade notes.");
            int cueCount = Session.LoadWords(chart);
            Plugin.Logger.LogInfo("Timed lyric cues: " + cueCount);
            if (song.Vocals && cueCount == 0) Plugin.Logger.LogWarning("This chart has no lyric words.");
            var art = Session.ReadCover(song); if (art != null) { Plugin.Logger.LogInfo($"Album cover: {art.width} x {art.height}"); UnityEngine.Object.Destroy(art); }
            var lip = song.ReadLipSync();
            Plugin.Logger.LogInfo($"Game parser: both arcade highways, {lip?.Visemes?.Count ?? 0} mouth cues, {chart.FourLaneDrums?.BodyAnimations?.Count ?? 0} drummer cues.");
            var audioRoutine = new RebirthClient.Common.Loading.LoadSongAudioRoutine(entry);
            audioRoutine.Begin(); active = audioRoutine.SongAudioResult;
            if (active == null) throw new IOException("Audio not ready"); Session.Menu = true; active.SetPositionMS(Math.Min(60000, song.LengthMs / 3)); active.SetVolume(.02f); active.SetPlaying(true);
            Plugin.Logger.LogInfo($"Playback check opened {song.Name}, its compiled chart and {song.Stems.Count} stems.");
        }
        catch (Exception e)
        {
            active?.Dispose(); active = null; meter = default;
            Plugin.Logger.LogWarning("Playback check: " + e);
            if (++tries >= 6) enabled = false;
        }
    }
}

