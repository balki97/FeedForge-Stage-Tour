using BepInEx.Configuration;
using FMOD;
using FMOD.Studio;
using HarmonyLib;
using RebirthClient.Common.Audio;
using RebirthClient.Common.Playback;
using RebirthCommon.Info;

namespace FeedForge.StageTour;

internal static class InstrumentMix
{
    internal static ConfigEntry<int>[] Levels;
    internal static readonly string[] Names = { "Guitar", "Bass", "Drums", "Vocals" };
    private static readonly SongStem[] stems = { SongStem.Guitar, SongStem.Bass, SongStem.Drums, SongStem.Vocals, SongStem.Rhythm };
    private static readonly float[] gameGain = new float[5];
    private static SongAudio active;

    internal static int Level(int index) => Math.Clamp(Levels[index].Value, 0, 100);
    internal static void Set(int index, int value) => Levels[index].Value = Math.Clamp(value, 0, 100);
    internal static void Configure(params ConfigEntry<int>[] levels)
    {
        Levels = levels;
        for (int i = 0; i < levels.Length; i++)
        {
            int instrument = i;
            levels[i].SettingChanged += (object sender, EventArgs args) =>
            {
                Apply(instrument);
                if (instrument == 0) Apply(4);
            };
        }
    }
    private static PARAMETER_ID Parameter(int slot) => stems[slot] switch
    {
        SongStem.Guitar => active._guitarVolumeId,
        SongStem.Rhythm => active._rhythmVolumeId,
        SongStem.Bass => active._bassVolumeId,
        SongStem.Drums => active._drumsVolumeId,
        _ => active._vocalsVolumeId
    };
    private static float Scale(int slot) => Level(slot == 4 ? 0 : slot) / 100f;
    internal static void Attach(SongAudio audio)
    {
        if (audio == null || audio.Pointer == active?.Pointer) return;
        Detach(active);
        active = audio;
        for (int i = 0; i < stems.Length; i++)
        {
            var ok = audio._eventInstance.getParameterByID(Parameter(i), out float current);
            gameGain[i] = ok == RESULT.OK ? current : 1f;
            if (Scale(i) != 1f) Apply(i);
        }
    }
    internal static void Detach(SongAudio audio)
    {
        if (active == null || active.Pointer != audio?.Pointer) return;
        for (int i = 0; i < stems.Length; i++)
            if (Scale(i) != 1f) active._eventInstance.setParameterByID(Parameter(i), gameGain[i], false);
        active = null;
    }
    private static void Apply(int slot)
    {
        if (active != null)
            active._eventInstance.setParameterByID(Parameter(slot), gameGain[slot] * Scale(slot), false);
    }
    internal static void OnMute(SongAudio audio, SongStem stem, ref float percentage)
    {
        if (active?.Pointer != audio.Pointer) return;
        int slot = Array.IndexOf(stems, stem);
        if (slot < 0) return;
        gameGain[slot] = Math.Clamp(1f - percentage, 0f, 1f);
        if (Scale(slot) != 1f) percentage = 1f - gameGain[slot] * Scale(slot);
    }
    internal static void Reset(SongAudio audio)
    {
        if (active?.Pointer != audio.Pointer) return;
        Array.Fill(gameGain, 1f);
        for (int i = 0; i < stems.Length; i++) if (Scale(i) != 1f) Apply(i);
    }
}

[HarmonyPatch(typeof(SongPlayer), nameof(SongPlayer.Update))]
internal static class MixPlayerUpdate
{
    static void Prefix(SongPlayer __instance) => InstrumentMix.Attach(__instance._audio);
}
[HarmonyPatch(typeof(SongPlayer), nameof(SongPlayer.Dispose))]
internal static class MixPlayerDisposed
{
    static void Prefix(SongPlayer __instance) => InstrumentMix.Detach(__instance._audio);
}
[HarmonyPatch(typeof(SongAudio), nameof(SongAudio.MuteStem))]
internal static class MixStemMuted
{
    static void Prefix(SongAudio __instance, SongStem stem, ref float percentage) => InstrumentMix.OnMute(__instance, stem, ref percentage);
}
[HarmonyPatch(typeof(SongAudio), nameof(SongAudio.ResetStemMuting))]
internal static class MixStemReset
{
    static void Postfix(SongAudio __instance) => InstrumentMix.Reset(__instance);
}
