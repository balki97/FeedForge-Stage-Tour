using BepInEx.Configuration;
using HarmonyLib;
using RebirthClient.Gameplay.Controllers;
using Il2CppInterop.Runtime.InteropTypes.Arrays;
using RebirthClient.Common.Visuals.Highway;

namespace FeedForge.StageTour;

[HarmonyPatch(typeof(FiveFretController),nameof(FiveFretController.Initialize))]
internal static class GuitarColors
{
    private static readonly HighwayColor[] Palette = { HighwayColor.Green, HighwayColor.Red, HighwayColor.Yellow,
        HighwayColor.Blue, HighwayColor.Orange };
    private static readonly string[] Swatches = { "#60C797","#F47775","#F2CB68","#72ABF4","#EE9A62" };
    private static readonly int[] selected = { 0,1,2,3,4 };
    private static ConfigEntry<string> setting;
    internal static string Name(int lane) => Palette[selected[lane]].ToString();
    internal static string Hex(int lane, bool guitar = true) => Swatches[guitar ? selected[lane] : lane];

    internal static void Configure(ConfigFile file)
    {
        setting = file.Bind("Appearance","GuitarLaneColors","","Five-fret colors in lane order. Empty uses game defaults.");
        var values = setting.Value.Split(',');
        if (values.Length != 5) return;
        var order = values.Select(v => Array.FindIndex(Palette,p => p.ToString() == v)).ToArray();
        if (!order.Contains(-1) && order.Distinct().Count() == 5) Array.Copy(order,selected,5);
    }

    internal static void Draw(Overlay panel)
    {
        for (int i = 0; i < 5; i++)
        {
            int direction = panel.Adjust($"Lane {i+1}    ·    {StringTuning.Label(i)}",Name(i),Hex(i));
            if (direction == 0) continue;
            int next = (selected[i]+direction+Palette.Length)%Palette.Length;
            int other = Array.IndexOf(selected,next);
            if (other >= 0) selected[other] = selected[i];
            selected[i] = next;
            setting.Value = string.Join(",",Enumerable.Range(0,5).Select(Name));
        }
        if (panel.Option("Restore game colors"))
        {
            for (int i = 0; i < 5; i++) selected[i] = i;
            setting.Value = "";
        }
        panel.Line("Colors apply the next time you load a five-fret song.");
    }

    private static readonly List<(FiveFretController Player,AdvancedHighwayConfig Original,AdvancedHighwayConfig Copy)> applied = new();

    // Keep the game's shared asset intact. Each controller gets its own layout.
    private static void Prefix(FiveFretController __instance)
    {
        if (string.IsNullOrEmpty(setting.Value) || !SoloSettings.Solo) return;
        var original = __instance._highwayConfig?.TryCast<AdvancedHighwayConfig>();
        if (original == null) return;
        var copy = UnityEngine.Object.Instantiate(original).Cast<AdvancedHighwayConfig>();
        try
        {
            Apply(copy._rightyConfig);
            Apply(copy._leftyConfig);
            __instance._highwayConfig = copy;
            applied.Add((__instance,original,copy));
        }
        catch (Exception e)
        {
            UnityEngine.Object.Destroy(copy);
            Plugin.Logger.LogWarning("Lane colors: " + e.Message);
        }
    }

    private static void Apply(Il2CppReferenceArray<LaneConfig> lanes)
    {
        if (lanes == null) return;
        // The regular notes use a white tint on colored models. Move the full
        // native visual definitions together, leaving positions and inputs alone.
        var visuals = lanes.Select(l => (Fret:l.Fret, Notes:l.Notes)).ToArray();
        for (int i = 0; i < lanes.Length; i++)
        {
            var lane = lanes[i];
            var fret = visuals[i].Fret;
            if (fret == null) continue;
            int index = Array.IndexOf(Palette,fret.Color);
            if (index < 0) continue;
            var donor = Array.FindIndex(visuals,v => v.Fret?.Color == Palette[selected[index]]);
            if (donor < 0) continue;
            lane.Fret = visuals[donor].Fret;
            lane.Notes = visuals[donor].Notes;
            lanes[i] = lane;
        }
    }

    internal static void Clear()
    {
        foreach (var (player,original,copy) in applied)
        {
            if (player != null && player._highwayConfig == copy) player._highwayConfig = original;
            if (copy != null) UnityEngine.Object.Destroy(copy);
        }
        applied.Clear();
    }
}
