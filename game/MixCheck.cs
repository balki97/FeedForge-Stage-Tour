using FMOD;
using FMODUnity;
using RebirthClient.Common;
using RebirthClient.Common.Audio;
using RebirthClient.Common.Loading;
using RebirthClient.Common.Playback;
using RebirthCommon.Info;
using UnityEngine;
using UnityEngine.InputSystem;

namespace FeedForge.StageTour;

// Opt-in integration check. The desktop check drives the real mixer during stock playback.
public sealed class MixCheck : MonoBehaviour
{
    public MixCheck(IntPtr pointer) : base(pointer) { }
    private readonly string report = Environment.GetEnvironmentVariable("FEEDFORGE_MIX_QA");
    private static readonly SongStem[] stems = { SongStem.Guitar, SongStem.Bass, SongStem.Drums, SongStem.Vocals };
    private enum Step { Load, Start, Meters, Baseline, Half, HalfSample, Mute, Silent, Restore, Recovered, OpenOverlay, Lower, Raise }
    private Step step;
    private Keyboard testKeyboard;
    private readonly Dictionary<string, int> namedTracks = new(StringComparer.OrdinalIgnoreCase);
    private LoadSongAudioRoutine load;
    private SongAudio audio;
    private SongPlayer player;
    private readonly List<DSP> meters = new();
    private float[] peaks, baseline, half;
    private int sampleMs;
    private readonly HashSet<int> verifiedTracks = new();
    private int index;
    private int[] quiet;
    private float next = 9, sampleStart, stopAt = 240;
    private void Log(string line) => File.AppendAllText(report, line + Environment.NewLine);
    private static void Check(bool ok, string message) { if (!ok) throw new IOException(message); }
    private void Request(Step target, int volume)
    {
        step = target;
        Log("WAIT " + InstrumentMix.Names[index] + " " + volume);
    }
    private void StartSample(Step target)
    {
        audio.SetPositionMS(sampleMs);
        peaks = new float[meters.Count]; sampleStart = Time.realtimeSinceStartup; step = target;
    }
    private bool Sample()
    {
        float elapsed = Time.realtimeSinceStartup - sampleStart;
        if (elapsed < .45f) return false;
        for (int i = 0; i < meters.Count; i++) peaks[i] = Math.Max(peaks[i], PlaybackCheck.ReadPeak(meters[i], true));
        return elapsed > 1.65f;
    }
    private float Parameter(int i)
    {
        var id = i switch { 0 => audio._guitarVolumeId, 1 => audio._bassVolumeId, 2 => audio._drumsVolumeId, _ => audio._vocalsVolumeId };
        Check(audio._eventInstance.getParameterByID(id, out var value) == RESULT.OK, "Stem parameter unavailable");
        return value;
    }
    private void Expect(float gain)
    {
        RuntimeManager.StudioSystem.flushCommands();
        for (int i = 0; i < 4; i++)
        {
            float value = Parameter(i), expected = i == index ? gain : 1f;
            Check(Math.Abs(value - expected) < .002f, $"{stems[i]} expected {expected}, measured {value}");
        }
    }
    private void Finish()
    {
        Session.Menu = false;
        if (testKeyboard != null) InputSystem.RemoveDevice(testKeyboard);
        foreach (var meter in meters) meter.setMeteringEnabled(false, false);
        if (audio != null) audio.SetPlaying(false);
        if (player != null) player.Dispose(); else audio?.Dispose();
        enabled = false;
    }
    public void Update()
    {
        float now = Time.realtimeSinceStartup;
        if (now < next) return;
        next = now + .035f;
        try
        {
            Check(now < stopAt, "Timed out at " + step);
            switch (step)
            {
                case Step.Load:
                    var songs = GlobalVariables.Songs?.Cache?.SongsByID;
                    if (songs == null || !songs.ContainsKey("metallica_luxaeterna")) { next = now + 1; return; }
                    File.WriteAllText(report, "Stock playback: Lux Æterna" + Environment.NewLine);
                    var chart = GlobalVariables.Songs.GetSongNode("metallica_luxaeterna").LoadChart(Il2CppSystem.Threading.CancellationToken.None);
                    sampleMs = (int)(VocalCues.Get(chart).First(cue => cue.Time > 20000000).Time / 1000);
                    Log("Repeated vocal passage starts at " + sampleMs + " ms");
                    load = new(songs["metallica_luxaeterna"]); load.Begin(); step = Step.Start;
                    break;
                case Step.Start:
                    audio = load.SongAudioResult; if (audio == null) return;
                    player = new SongPlayer(audio); player.Update();
                    audio.SetVolume(.05f); audio.SetPositionMS(sampleMs); audio.SetPlaying(true);
                    step = Step.Meters; next = now + 1;
                    break;
                case Step.Meters:
                    Check(audio._eventInstance.getChannelGroup(out var group) == RESULT.OK, "Song mixer missing");
                    group.getNumGroups(out int count);
                    for (int i = 0; i < count; i++)
                    {
                        group.getGroup(i, out var track);
                        Check(track.getDSP(-2, out var meter) == RESULT.OK && meter.setMeteringEnabled(false, true) == RESULT.OK, "Could not meter track " + i);
                        track.getNumChannels(out int voices);
                        for (int j = 0; j < voices; j++)
                        {
                            track.getChannel(j, out var channel); channel.getCurrentSound(out var sound);
                            sound.getName(out var soundName, 256); if (!string.IsNullOrEmpty(soundName)) namedTracks[soundName] = i; Log($"Track {i} voice {j} name {soundName}");
                        }
                        meters.Add(meter);
                    }
                    StartSample(Step.Baseline); break;
                case Step.Baseline:
                    if (!Sample()) return;
                    baseline = peaks;
                    Log("Reference track peaks: " + string.Join(", ", baseline.Select(p => p.ToString("F5"))));
                    Request(Step.Half, 50); break;
                case Step.Half:
                    if (InstrumentMix.Level(index) != 50) return;
                    Expect(.5f);
                    player.SetMutePercentage(stems[index], .5f); Expect(.25f);
                    if (stems[index] == SongStem.Guitar || stems[index] == SongStem.Bass)
                    {
                        player.SetWhammy(stems[index], .35f); Expect(.25f); player.SetWhammy(stems[index], 0);
                    }
                    player.ResetMuting(); Expect(.5f);
                    Log(stems[index] + " half level and gameplay mute/reset verified");
                    StartSample(Step.HalfSample); break;
                case Step.HalfSample:
                    if (!Sample()) return;
                    half = peaks; Log("Half track peaks: " + string.Join(", ", half.Select(p => p.ToString("F5"))));
                    Request(Step.Mute, 0); break;
                case Step.Mute:
                    if (InstrumentMix.Level(index) != 0) return;
                    Expect(0); StartSample(Step.Silent); break;
                case Step.Silent:
                    if (!Sample()) return;
                    Log(stems[index] + " muted track peaks: " + string.Join(", ", peaks.Select(p => p.ToString("F5"))));
                    quiet = Enumerable.Range(0, meters.Count).Where(i => baseline[i] > .001f && peaks[i] < baseline[i] * .01f).ToArray();
                    Check(namedTracks.TryGetValue(stems[index].ToString(), out int expectedTrack) && quiet.Contains(expectedTrack),
                        "The named instrument did not fall silent");
                    foreach (int track in namedTracks.Values.Where(i => i != expectedTrack && baseline[i] > .01f))
                        Check(peaks[track] > .0005f, "An unrelated track fell silent");
                    Request(Step.Restore, 100); break;
                case Step.Restore:
                    if (InstrumentMix.Level(index) != 100) return;
                    Expect(1); StartSample(Step.Recovered); break;
                case Step.Recovered:
                    if (!Sample()) return;
                    foreach (int i in quiet)
                    {
                        Check(verifiedTracks.Add(i), "Controls affected the same track");
                        Check(peaks[i] > .001f && half[i] > 0 && half[i] < Math.Max(peaks[i], baseline[i]) * .9f, "Partial gain or recovery missing");
                        Log($"{stems[index]} meter at 50%: {half[i]:F5}");
                    }
                    Log(stems[index] + " restored tracks " + string.Join(",", quiet) + " · peaks " + string.Join(", ", quiet.Select(i => peaks[i].ToString("F5"))));
                    if (++index == 4) { index = 0; step = Step.OpenOverlay; }
                    else Request(Step.Half, 50);
                    break;
                case Step.OpenOverlay:
                    testKeyboard = InputSystem.AddDevice("Keyboard", "FeedForgeMixCheck", null).Cast<Keyboard>();
                    InputSystem.EnableDevice(testKeyboard);
                    Session.Menu = true;
                    BindingCheck.Press(testKeyboard, testKeyboard.enterKey);
                    Session.DrawOverlay(); step = Step.Lower;
                    break;
                case Step.Lower:
                    BindingCheck.Press(testKeyboard, testKeyboard.leftArrowKey);
                    Session.DrawOverlay(); Expect(.95f); step = Step.Raise;
                    break;
                case Step.Raise:
                    BindingCheck.Press(testKeyboard, testKeyboard.rightArrowKey);
                    Session.DrawOverlay(); Expect(1);
                    Log("In-game mixer lowered and restored guitar");
                    Finish(); Log("PASS");
                    break;
            }
        }
        catch (Exception e) { Log("FAIL " + e); Finish(); }
    }
}
