using System.Text.Json;
using BepInEx.Configuration;
using HarmonyLib;
using RebirthClient.Common;
using RebirthClient.Common.Input.Actions;
using UnityEngine.InputSystem;

namespace FeedForge.StageTour;

internal sealed class BindingSlot
{
    internal readonly string Map, Action, Group, Original;
    internal readonly int Occurrence;
    internal BindingSlot(string map, string action, string group, string original, int occurrence)
    {
        Map = map; Action = action; Group = group; Original = original; Occurrence = occurrence;
    }
    internal string Id => string.Join("|", Map, Action, Group, Original, Occurrence);
    internal string Device => Original.Split('/')[0];
}

internal static class GameplayBindings
{
    internal static readonly Dictionary<string, string> Maps = new()
    {
        ["FourLaneGamepad"] = "Arcade · 4 lanes", ["FiveLaneGamepad"] = "Arcade · 5 lanes",
        ["FiveFretGuitar"] = "Guitar · frets and strum", ["FourLaneDrums"] = "Drums", ["Vocals"] = "Vocals"
    };
    internal static readonly Dictionary<string, string> Groups = new()
    {
        ["Keyboard.1-Default"] = "Keyboard · Default", ["Keyboard.2-KeyJam"] = "Keyboard · KeyJam",
        ["Gamepad.1-Controller.Default"] = "Gamepad · Default", ["Gamepad.4-Controller.Shoulders"] = "Gamepad · Classic",
        ["Gamepad.2-RoGuitar"] = "Gamepad · RO guitar", ["Gamepad.5-OtherGuitar"] = "Gamepad · Other guitar"
    };
    private static readonly Dictionary<IntPtr, InputActionAsset> players = new();
    private static ConfigEntry<string> setting;
    private static Dictionary<string,string> changes = new();
    private static List<BindingSlot> slots;
    internal static InputActionAsset Default => GlobalVariables.Input?._defaultActions?.Asset;

    internal static void Configure(ConfigFile config)
    {
        setting = config.Bind("Controls", "GameplayBindings", "{}", "Gameplay button overrides by layout. Edit with the FeedForge controls menu.");
        changes = Read(setting.Value);
    }
    internal static Dictionary<string,string> Read(string json)
    {
        try { return JsonSerializer.Deserialize<Dictionary<string,string>>(json) ?? new(); }
        catch (JsonException) { Plugin.Logger.LogWarning("Could not read saved gameplay bindings."); return new(); }
    }
    internal static List<BindingSlot> Slots(InputActionAsset source = null)
    {
        if (slots != null) return slots;
        var asset = source ?? Default;
        if (asset == null) return new();
        var list = new List<BindingSlot>();
        using var json = JsonDocument.Parse(asset.ToJson());
        foreach (var map in json.RootElement.GetProperty("maps").EnumerateArray())
        {
            string name = map.GetProperty("name").GetString();
            if (!Maps.ContainsKey(name)) continue;
            var seen = new Dictionary<(string,string,string),int>();
            foreach (var binding in map.GetProperty("bindings").EnumerateArray())
            {
                string path = binding.GetProperty("path").GetString(), group = binding.GetProperty("groups").GetString();
                if (group == null || path == null || !Groups.ContainsKey(group) || !(path.StartsWith("<Keyboard>/") || path.StartsWith("<Gamepad>/"))) continue;
                if (binding.GetProperty("isPartOfComposite").GetBoolean() || binding.GetProperty("isComposite").GetBoolean()) continue;
                string action = binding.GetProperty("action").GetString();
                var key = (action,group,path);
                int occurrence = seen.GetValueOrDefault(key);
                seen[key] = occurrence + 1;
                list.Add(new(name,action,group,path,occurrence));
            }
        }
        return slots = list;
    }
    internal static string Current(BindingSlot slot) => changes.GetValueOrDefault(slot.Id,slot.Original);
    internal static int Index(InputAction action, BindingSlot slot)
    {
        var bindings = action.bindings;
        int occurrence = 0;
        for (int i = 0; i < bindings.Count; i++)
        {
            var b = bindings[i];
            if (b.path == slot.Original && b.groups == slot.Group && !b.isComposite && !b.isPartOfComposite && occurrence++ == slot.Occurrence) return i;
        }
        return -1;
    }
    internal static bool Apply(InputActionAsset asset, BindingSlot slot, string path)
    {
        var action = asset.FindAction(slot.Map + "/" + slot.Action, false);
        if (action == null) return false;
        int index = Index(action, slot);
        if (index < 0) return false;
        if (path == null) InputActionRebindingExtensions.RemoveBindingOverride(action,index);
        else InputActionRebindingExtensions.ApplyBindingOverride(action,index,path);
        return true;
    }
    internal static string Conflict(BindingSlot slot, string path)
    {
        if (string.IsNullOrEmpty(path)) return null;
        return Slots().FirstOrDefault(other => other != slot && other.Group == slot.Group && other.Map == slot.Map &&
            !(path == slot.Original && other.Original == path) &&
            string.Equals(Current(other),path,StringComparison.OrdinalIgnoreCase))?.Action;
    }
    internal static string Change(BindingSlot slot, string path)
    {
        var conflict = Conflict(slot,path);
        if (conflict != null) return "Already assigned to " + conflict + ". Clear that slot first.";
        if (path == slot.Original) path = null;
        string old = changes.GetValueOrDefault(slot.Id);
        var applied = new List<InputActionAsset>();
        try
        {
            foreach (var asset in players.Values.Append(Default).Where(a => a != null).DistinctBy(a => a.Pointer))
                if (Apply(asset,slot,path)) applied.Add(asset);
            if (applied.Count == 0) return "Layout unavailable. Return to the game menu and retry.";
            if (path == null) changes.Remove(slot.Id); else changes[slot.Id] = path;
            setting.Value = JsonSerializer.Serialize(changes);
            return null;
        }
        catch (Exception e)
        {
            if (old == null) changes.Remove(slot.Id); else changes[slot.Id] = old;
            foreach (var asset in applied) Apply(asset,slot,old);
            Plugin.Logger.LogWarning("Gameplay bindings: " + e.Message);
            return "Could not save the binding.";
        }
    }
    internal static void Track(PlayerActions player)
    {
        var asset = player?.Asset;
        if (asset == null) return;
        players[player.Pointer] = asset;
        if (changes.Count == 0) return;
        foreach (var slot in Slots(asset))
            if (changes.TryGetValue(slot.Id,out string path)) Apply(asset,slot,path);
    }
    internal static void Forget(PlayerActions player) => players.Remove(player.Pointer);
}

[HarmonyPatch(typeof(PlayerActions), nameof(PlayerActions.PopulateActions))]
internal static class RegisterBindings
{
    static void Postfix(PlayerActions __instance) => GameplayBindings.Track(__instance);
}
[HarmonyPatch(typeof(PlayerActions), nameof(PlayerActions.SetScheme))]
internal static class RefreshBindings
{
    static void Postfix(PlayerActions __instance) => GameplayBindings.Track(__instance);
}
[HarmonyPatch(typeof(PlayerActions), nameof(PlayerActions.Dispose))]
internal static class ReleaseBindings
{
    static void Prefix(PlayerActions __instance) => GameplayBindings.Forget(__instance);
}
