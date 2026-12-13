using UnityEngine.InputSystem;
using UnityEngine.InputSystem.Controls;

namespace FeedForge.StageTour;

internal static class ControlsMenu
{
    private enum View { Closed, Layouts, Maps, Bindings, Edit, Listen, Monitor, Calibration }
    private static View view;
    private static string group, map, message;
    private static BindingSlot slot;
    private static int page;
    private static BindingSlot[] monitorSlots;
    private static (string Action, ButtonControl Button)[] monitorButtons;
    private static int monitoredDevice;
    private static string lastPress;
    private const int PageSize = 8;
    internal static bool Open => view != View.Closed;
    internal static bool Listening => view is View.Listen or View.Monitor;
    internal static void Close() => view = View.Closed;
    internal static void Start(Overlay overlay) => Go(View.Layouts,overlay);
    private static void Go(View next, Overlay overlay)
    {
        view = next;
        message = "";
        overlay.ResetSelection();
    }
    internal static void Back(Overlay overlay)
    {
        Go(view switch { View.Monitor => View.Bindings, View.Listen => View.Edit, View.Edit => View.Bindings, View.Bindings => View.Maps,
            View.Maps or View.Calibration => View.Layouts, _ => View.Closed },overlay);
    }
    private static string Label(string path)
    {
        if (string.IsNullOrEmpty(path)) return "Unassigned";
        string control = path[(path.IndexOf('/') + 1)..];
        return control switch
        {
            "buttonSouth" => "A / Cross", "buttonEast" => "B / Circle",
            "buttonWest" => "X / Square", "buttonNorth" => "Y / Triangle",
            "leftShoulder" => "LB / L1", "rightShoulder" => "RB / R1",
            "leftTrigger" => "LT / L2", "rightTrigger" => "RT / R2",
            "leftStickPress" => "Left stick click", "rightStickPress" => "Right stick click",
            "dpad/left" => "D-pad left", "dpad/right" => "D-pad right",
            "dpad/up" => "D-pad up", "dpad/down" => "D-pad down",
            "start" => "Menu / Options", "select" => "View / Share",
            "leftShift" => "Left Shift", "rightShift" => "Right Shift",
            "leftCtrl" => "Left Ctrl", "rightCtrl" => "Right Ctrl",
            "leftButton" => "Mouse 1", "rightButton" => "Mouse 2", "middleButton" => "Mouse 3",
            "backButton" => "Mouse 4", "forwardButton" => "Mouse 5",
            _ => control.Length > 0 ? char.ToUpperInvariant(control[0]) + control[1..] : "Unassigned"
        };
    }
    internal static void StartMonitor(BindingSlot[] rows, Overlay overlay)
    {
        monitorSlots = rows;
        group = rows[0].Group; map = rows[0].Map;
        monitoredDevice = -1; lastPress = null;
        Go(View.Monitor,overlay);
    }
    private static void Monitor(Overlay overlay)
    {
        InputDevice device = group.StartsWith("MidiDevice") ? MidiDevices().FirstOrDefault() :
            group.StartsWith("Keyboard") ? Keyboard.current : Gamepad.current;
        if (device == null)
        {
            monitoredDevice = -1;
            overlay.Line("Waiting for " + GameplayBindings.Groups[group]);
        }
        else
        {
            if (device.deviceId != monitoredDevice)
            {
                monitorButtons = monitorSlots.Select(slot =>
                {
                    string path = GameplayBindings.Current(slot);
                    var source = path.StartsWith("<Mouse>/") ? Mouse.current : device;
                    var control = path.Length == 0 ? null : source?.TryGetChildControl(path[(path.IndexOf('/') + 1)..]);
                    return (slot.Action, control?.TryCast<ButtonControl>());
                }).Where(item => item.Item2 != null).ToArray();
                monitoredDevice = device.deviceId;
            }
            var held = new List<string>();
            var pressed = new List<string>();
            foreach (var (action,button) in monitorButtons)
            {
                if (button.isPressed && !held.Contains(action)) held.Add(action);
                if (button.wasPressedThisFrame && !pressed.Contains(action)) pressed.Add(action);
            }
            if (pressed.Count > 0) lastPress = string.Join(" + ",pressed);
            overlay.Line("Held");
            foreach (string action in held.Take(8)) overlay.Line("  " + action);
            if (held.Count == 0) overlay.Line("  —");
            overlay.Line("Last press");
            overlay.Line(lastPress ?? "  —");
        }
        if (overlay.Option("Back · Esc or Start + Select", false) ||
            (Gamepad.current?.startButton.isPressed == true && Gamepad.current.selectButton.isPressed)) Back(overlay);
    }
    private static IEnumerable<InputDevice> MidiDevices()
    {
        var devices = InputSystem.devices;
        for (int i = 0; i < devices.Count; i++)
            if (devices[i].TryGetChildControl("note060") != null) yield return devices[i];
    }
    internal static string Pressed(string device)
    {
        if (device == "<MidiDevice>")
        {
            foreach (var kit in MidiDevices())
                foreach (var control in kit.allControls)
                    if (control.name.StartsWith("note") && control.TryCast<ButtonControl>()?.wasPressedThisFrame == true)
                        return "<MidiDevice>/" + control.name;
            return null;
        }
        if (device == "<Keyboard>")
        {
            var keyboard = Keyboard.current;
            if (keyboard == null) return null;
            var keys = keyboard.allKeys;
            for (int i = 0; i < keys.Count; i++)
                if (keys[i].wasPressedThisFrame) return "<Keyboard>/" + keys[i].name;
            if (Mouse.current is Mouse mouse)
            {
                foreach (var button in new[] { mouse.leftButton, mouse.rightButton, mouse.middleButton, mouse.backButton, mouse.forwardButton })
                    if (button.wasPressedThisFrame) return "<Mouse>/" + button.name;
            }
        }
        else if (Gamepad.current is Gamepad pad)
        {
            string Button(ButtonControl control, string name) => control.wasPressedThisFrame ? "<Gamepad>/" + name : null;
            return Button(pad.buttonSouth,"buttonSouth") ?? Button(pad.buttonEast,"buttonEast") ??
                Button(pad.buttonWest,"buttonWest") ?? Button(pad.buttonNorth,"buttonNorth") ??
                Button(pad.leftShoulder,"leftShoulder") ?? Button(pad.rightShoulder,"rightShoulder") ??
                Button(pad.leftTrigger,"leftTrigger") ?? Button(pad.rightTrigger,"rightTrigger") ??
                Button(pad.leftStickButton,"leftStickPress") ?? Button(pad.rightStickButton,"rightStickPress") ??
                Button(pad.startButton,"start") ?? Button(pad.selectButton,"select") ??
                Button(pad.dpad.up,"dpad/up") ?? Button(pad.dpad.down,"dpad/down") ??
                Button(pad.dpad.left,"dpad/left") ?? Button(pad.dpad.right,"dpad/right");
        }
        return null;
    }
    private static void Assign(string path, Overlay overlay)
    {
        string error = GameplayBindings.Change(slot,path);
        Go(error == null ? View.Bindings : View.Edit,overlay);
        message = error ?? slot.Action + " · " + Label(GameplayBindings.Current(slot));
    }
    internal static string Status => message?.Length > 0 ? message : view switch
    {
        View.Layouts => "Choose the layout selected for your player in Stage Tour.",
        View.Calibration => "Adjust a saved device offset in 5 ms steps.",
        View.Maps => GameplayBindings.Groups[group],
        View.Bindings or View.Edit or View.Listen or View.Monitor => GameplayBindings.Groups[group] + " · " + GameplayBindings.Maps[map],
        _ => ""
    };
    internal static void Draw(Overlay overlay)
    {
        bool Button(string name) => overlay.Option(name);
        var all = GameplayBindings.Slots();
        switch (view)
        {
            case View.Layouts:
                foreach (var pair in GameplayBindings.Groups)
                    if (all.Any(s => s.Group == pair.Key) && Button(pair.Value))
                    { group = pair.Key; Go(View.Maps,overlay); return; }
                if (all.Count == 0) message = "Waiting for the game input system.";
                if (Button("Controller calibration")) { page = 0; Go(View.Calibration,overlay); return; }
                break;
            case View.Calibration:
                var players = RebirthClient.Common.GlobalVariables.Players;
                var offsets = players?.MainProfile?.InputCalibration;
                if (offsets == null || offsets.Count == 0)
                    overlay.Line("Calibrate a device in Stage Tour Settings first.");
                else
                {
                    var keys = new Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppStringArray(offsets.Count);
                    offsets.Keys.Cast<Il2CppSystem.Collections.Generic.ICollection<string>>().CopyTo(keys, 0);
                    foreach (var key in keys.OrderBy(k => k, StringComparer.Ordinal).Skip(page * PageSize).Take(PageSize))
                    {
                        int delta = overlay.Level(key, offsets[key], " ms");
                        if (delta != 0) { offsets[key] = Math.Clamp(offsets[key] + delta, -300, 300); players.Save(); }
                    }
                    if (page > 0 && Button("Previous page")) { page--; overlay.ResetSelection(); return; }
                    if ((page + 1) * PageSize < offsets.Count && Button("Next page")) { page++; overlay.ResetSelection(); return; }
                }
                break;
            case View.Maps:
                foreach (var pair in GameplayBindings.Maps)
                    if (all.Any(s => s.Group == group && s.Map == pair.Key) && Button(pair.Value))
                    { map = pair.Key; page = 0; Go(View.Bindings,overlay); return; }
                break;
            case View.Bindings:
                var rows = all.Where(s => s.Group == group && s.Map == map).ToList();
                if (Button("Test buttons and chords"))
                {
                    StartMonitor(rows.ToArray(),overlay); return;
                }
                foreach (var item in rows.Skip(page * PageSize).Take(PageSize))
                {
                    int lane = item.Action switch
                    {
                        "Green" or "GreenPad" or "Lane1" => 0, "Red" or "RedPad" or "Lane2" => 1,
                        "Yellow" or "YellowPad" or "Lane3" or "Lane3Alt" => 2, "Blue" or "BluePad" or "Lane4" => 3,
                        "Orange" or "Kick" or "Lane5" => 4, _ => -1
                    };
                    bool guitar = map == "FiveFretGuitar" && lane >= 0;
                    string stripe = lane < 0 ? "" : GuitarColors.Hex(lane,guitar);
                    string label = guitar ? $"Lane {lane+1}   ·   {GuitarColors.Name(lane)}" :
                        item.Action == "Lane3Alt" ? "Lane 3  (alternate)" : item.Label;
                    if (overlay.Option(label,true,Label(GameplayBindings.Current(item)),stripe))
                    { slot = item; Go(View.Edit,overlay); return; }
                }
                if (page > 0 && Button("Previous page")) { page--; overlay.ResetSelection(); return; }
                if ((page + 1) * PageSize < rows.Count && Button("Next page")) { page++; overlay.ResetSelection(); return; }
                break;
            case View.Edit:
                if (Button("Change " + slot.Action + "  ·  " + Label(GameplayBindings.Current(slot))))
                { Go(View.Listen,overlay); return; }
                if (Button("Clear this binding")) { Assign("",overlay); return; }
                if (Button("Restore  ·  " + Label(slot.Original))) { Assign(slot.Original,overlay); return; }
                break;
            case View.Monitor:
                Monitor(overlay); return;
            case View.Listen:
                string path = Pressed(slot.Device);
                if (path != null) { Assign(path,overlay); return; }
                if (overlay.Option(slot.Device == "<MidiDevice>" ? "Play a MIDI note · Esc to cancel" :
                    slot.Device == "<Keyboard>" ? "Press a key or mouse button · Esc to cancel" : "Press a gamepad button · Esc to cancel", false))
                    Back(overlay);
                return;
        }
        if (Button("Back")) Back(overlay);
    }
}
