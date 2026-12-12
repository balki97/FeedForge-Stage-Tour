using BepInEx.Configuration;
using HarmonyLib;
using RebirthClient.Common;
using RebirthClient.Common.Audio;
using RebirthClient.Common.Players;
using RebirthClient.Gameplay;
using RebirthClient.Gameplay.Controllers;
using RebirthClient.Gameplay.HUD.Campaign;
using UnityEngine;
using UnityEngine.InputSystem;
using RebirthCommon.Engine;
using RebirthCommon.Info;

namespace FeedForge.StageTour;

internal static class SoloSettings
{
    internal static ConfigEntry<bool> PauseOnBlur, PauseOnDisconnect, MissMute, Whammy, KeyboardTaps;
    private static ConfigEntry<int> mode, width, height, fps, iconSize, iconAlpha, goalSize, goalAlpha, goalX, goalY;
    private static bool displayApplied;
    private static readonly Dictionary<int,(Transform Target, Vector3 Scale, Vector2 Position, float Opacity)> homes = new();

    internal static void Configure(ConfigFile file)
    {
        ConfigEntry<int> Number(string group, string key, int initial, int min, int max, string label) =>
            file.Bind(group, key, initial, new ConfigDescription(label, new AcceptableValueRange<int>(min,max)));
        mode = Number("Display","WindowMode",0,0,2,"Game default, borderless or windowed.");
        width = Number("Display","WindowWidth",1600,640,7680,"Window width in pixels.");
        height = Number("Display","WindowHeight",900,360,4320,"Window height in pixels.");
        fps = Number("Display","FrameLimit",0,0,500,"Frames per second. Zero keeps the game's limit.");
        PauseOnBlur = file.Bind("Play","PauseOnFocusLoss",false,"Pause solo playback while another window is active.");
        PauseOnDisconnect = file.Bind("Play","PauseOnDisconnect",false,"Open the pause menu if your local controller disconnects.");
        MissMute = file.Bind("Play","MuteTrackOnMiss",true,"Let a missed note mute the instrument track.");
        Whammy = file.Bind("Play","WhammyPitch",true,"Apply whammy pitch changes to the instrument audio.");
        KeyboardTaps = file.Bind("Play","KeyboardTaps",false,"Use the game's All Taps modifier on solo keyboard guitar and bass.");
        iconSize = Number("Appearance","TourIconSize",100,25,150,"Tour item icon size (%).");
        iconAlpha = Number("Appearance","TourIconOpacity",100,0,100,"Tour item icon opacity (%).");
        goalSize = Number("Appearance","TourGoalSize",100,25,150,"Tour goal size (%).");
        goalAlpha = Number("Appearance","TourGoalOpacity",100,0,100,"Tour goal opacity (%).");
        goalX = Number("Appearance","TourGoalX",0,-40,40,"Tour goal horizontal offset (%).");
        goalY = Number("Appearance","TourGoalY",0,-40,40,"Tour goal vertical offset (%).");
    }
    internal static void ApplyDisplay()
    {
        if (displayApplied || Time.realtimeSinceStartup < 5 || GlobalVariables.Settings == null) return;
        displayApplied = true;
        if (mode.Value == 1) Screen.SetResolution(Display.main.systemWidth, Display.main.systemHeight, FullScreenMode.FullScreenWindow);
        if (mode.Value == 2) Screen.SetResolution(width.Value, height.Value, FullScreenMode.Windowed);
        if (fps.Value > 0) { QualitySettings.vSyncCount = 0; Application.targetFrameRate = fps.Value; }
    }
    internal static bool Solo => GlobalVariables.Social?.IsInRoom != true;
    internal static void ApplyHud(Transform transform, bool goals)
    {
        if (transform == null || !Solo) return;
        int size = (goals ? goalSize : iconSize).Value, opacity = (goals ? goalAlpha : iconAlpha).Value;
        if (size == 100 && opacity == 100 && (!goals || (goalX.Value == 0 && goalY.Value == 0))) return;
        foreach (int old in homes.Where(pair => pair.Value.Target == null).Select(pair => pair.Key).ToArray()) homes.Remove(old);
        int id = transform.GetInstanceID();
        var rt = transform.GetComponent<RectTransform>();
        var group = transform.GetComponent<CanvasGroup>();
        if (!homes.TryGetValue(id, out var home))
            homes[id] = home = (transform, transform.localScale, rt?.anchoredPosition ?? Vector2.zero, group?.alpha ?? 1);
        transform.localScale = home.Scale * (size / 100f);
        if (opacity != 100) (group ?? transform.gameObject.AddComponent<CanvasGroup>()).alpha = home.Opacity * opacity / 100f;
        if (goals && rt != null && (goalX.Value != 0 || goalY.Value != 0))
        {
            var canvas = transform.GetComponentInParent<Canvas>();
            if (canvas != null)
            {
                var bounds = canvas.GetComponent<RectTransform>().rect;
                rt.anchoredPosition = home.Position + new Vector2(bounds.width * goalX.Value / 100f, bounds.height * goalY.Value / 100f);
            }
        }
    }
}

[HarmonyPatch(typeof(GameplayManager), nameof(GameplayManager.GetModifiers))]
internal static class KeyboardFretMode
{
    static void Postfix(Player player, ref NoteModifier __result)
    {
        if (!SoloSettings.KeyboardTaps.Value || !SoloSettings.Solo || player?.TryCast<LocalPlayer>() == null ||
            player.Profile.Instrument is not (Instrument.FiveFretGuitar or Instrument.FiveFretRhythm)) return;
        int index = GlobalVariables.Players.TryGetPlayerIndex(player);
        if (index >= 0 && GlobalVariables.Input.GetPlayerMainDevice(index)?.TryCast<Keyboard>() != null)
            __result = (__result & ~(NoteModifier.AllStrums | NoteModifier.TapsToHopos)) | NoteModifier.AllTaps;
    }
}

[HarmonyPatch(typeof(GameplayManager), nameof(GameplayManager.ShouldBePaused))]
internal static class PauseOnFocusLoss
{
    static void Postfix(ref bool __result)
    {
        if (SoloSettings.PauseOnBlur.Value && !Application.isFocused && SoloSettings.Solo) __result = true;
    }
}

[HarmonyPatch(typeof(GameplayManager), nameof(GameplayManager.HandlePotentialDisconnect))]
internal static class PauseOnDeviceLoss
{
    static bool Prefix(Player player)
    {
        if (!SoloSettings.PauseOnDisconnect.Value || player?.TryCast<LocalPlayer>() == null || !SoloSettings.Solo) return true;
        foreach (var controller in UnityEngine.Object.FindObjectsOfType<PlayerController>())
            if (controller.Player?.Pointer == player.Pointer) { controller.OnPause(); return false; }
        return true;
    }
}

[HarmonyPatch(typeof(PlayerController), nameof(PlayerController.MuteStem))]
internal static class MissMuteOption { static bool Prefix() => SoloSettings.MissMute.Value || !SoloSettings.Solo; }
[HarmonyPatch(typeof(SongAudio), nameof(SongAudio.SetWhammy))]
internal static class WhammyOption { static void Prefix(ref float whammy) { if (!SoloSettings.Whammy.Value) whammy = 0; } }
[HarmonyPatch(typeof(ItemActorContainer), nameof(ItemActorContainer.GameplayStart))]
internal static class TourIconStyle { static void Postfix(ItemActorContainer __instance) => SoloSettings.ApplyHud(__instance._actorContainer, false); }
[HarmonyPatch(typeof(CrowdDesireProgressContainer), nameof(CrowdDesireProgressContainer.GameplayStart))]
internal static class TourGoalStyle { static void Postfix(CrowdDesireProgressContainer __instance) => SoloSettings.ApplyHud(__instance.transform, true); }
