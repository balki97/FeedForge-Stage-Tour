using BepInEx.Configuration;
using RebirthClient.Common;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.LowLevel;

namespace FeedForge.StageTour;

// Opt-in smoke test in a separate game process, with its own settings file.
internal static class BindingCheck
{
    internal static readonly string Report = Environment.GetEnvironmentVariable("FEEDFORGE_BINDING_QA");
    private static bool finished;
    private static float next = 8;
    internal static ConfigFile Config(ConfigFile normal) => string.IsNullOrEmpty(Report) ? normal : new ConfigFile(Report + ".cfg",true);
    private static void Require(bool condition, string label)
    {
        if (!condition) throw new InvalidOperationException(label);
        File.AppendAllText(Report,label + Environment.NewLine);
    }
    internal static void Press(InputDevice device, UnityEngine.InputSystem.Controls.ButtonControl button)
    {
        var data = StateEvent.From(device,out var inputEvent,Unity.Collections.Allocator.Temp);
        try
        {
            InputControlExtensions.WriteValueIntoEvent((InputControl)button,1f,inputEvent);
            InputState.Change(device,inputEvent,InputUpdateType.Dynamic);
        }
        finally { data.Dispose(); }
    }
    private static void ReportAction(InputAction action, InputDevice device, bool pressed)
    {
        var controls = action.controls;
        var paths = Enumerable.Range(0,controls.Count).Select(i => controls[i].path);
        File.AppendAllText(Report,$"{device.path} enabled={device.enabled} pressed={pressed}; {action.name} controls={string.Join(",",paths)} active={action.activeControl?.path} pressed={action.IsPressed()}" + Environment.NewLine);
    }
    internal static void Inspect()
    {
        if (finished || string.IsNullOrEmpty(Report) || Time.realtimeSinceStartup < next) return;
        next = Time.realtimeSinceStartup + 2;
        if (GameplayBindings.Default == null) return;
        finished = true;
        InputDevice keyboard = null, gamepad = null, mouse = null, midi = null;
        var focusPolicy = InputSystem.settings.backgroundBehavior;
        try
        {
            var rows = GameplayBindings.Slots();
            BindingSlot Slot(string map,string action,string group) => rows.First(s => s.Map == map && s.Action == action && s.Group == group);
            const string keys = "Keyboard.1-Default", pad = "Gamepad.1-Controller.Default";
            var key = Slot("FourLaneGamepad","Lane1",keys);
            var button = Slot("FiveLaneGamepad","Lane1",pad);
            var strum = Slot("FiveFretGuitar","StrumDown",keys);
            string Effective(InputActionAsset asset,BindingSlot slot)
            {
                var action = asset.FindAction(slot.Map + "/" + slot.Action,true);
                return action.bindings[GameplayBindings.Index(action,slot)].effectivePath;
            }
            var original = GameplayBindings.Default;
            var menu = original.FindAction("Menu/Green",true);
            var nav = menu.bindings[0].effectivePath;
            File.WriteAllText(Report,"FeedForge gameplay binding checks" + Environment.NewLine);
            var captions = new LyricTrack(new() { (100,"Sun-"), (200,"rise+#"), (250,"+#"), (300,"again"), (3_000_000,"Hello") },
                new() { (100,4_000_000) });
            Require(captions.At(200) == new Caption("Sunrise again",7) && captions.At(100) == new Caption("Sunrise again",3),
                "Stable caption and syllable highlights when seeking backwards");
            Require(captions.At(2_000_000).Text == null && captions.At(3_000_000) == new Caption("Hello",5)
                && captions.At(4_000_000).Text == null,"Hide captions during rests and at phrase end");
            if (GameplayBindings.Current(key) == "<Keyboard>/f8")
                Require(Effective(original,key) == "<Keyboard>/f8" && Effective(original,button) == "<Gamepad>/buttonSouth","Previously saved bindings applied at game startup");
            Require(GameplayBindings.Change(key,"<Keyboard>/f8") == null && Effective(original,key) == "<Keyboard>/f8","Keyboard four-lane override");
            Require(GameplayBindings.Change(button,"<Gamepad>/buttonSouth") == null && Effective(original,button) == "<Gamepad>/buttonSouth","Gamepad five-lane override");
            Require(GameplayBindings.Change(strum,"") == null && Effective(original,strum) == "","Clear one strum alternative");
            var other = Slot("FourLaneGamepad","Lane2",keys);
            Require(GameplayBindings.Change(other,"<Keyboard>/f8") != null && Effective(original,other) == other.Original,"Reject duplicate within layout");
            GameplayBindings.Configure(Config(null));
            Require(GameplayBindings.Current(button) == "<Gamepad>/buttonSouth","Reload saved controller binding");
            var player = GlobalVariables.Input.CreatePlayerActions();
            try
            {
                Require(Effective(player.Asset,key) == "<Keyboard>/f8" && Effective(player.Asset,button) == "<Gamepad>/buttonSouth","New player inherits both bindings");
                InputSystem.settings.backgroundBehavior = InputSettings.BackgroundBehavior.IgnoreFocus;
                keyboard = InputSystem.AddDevice("Keyboard","FeedForgeTestKeyboard",null);
                gamepad = InputSystem.AddDevice("Gamepad","FeedForgeTestGamepad",null);
                InputSystem.EnableDevice(keyboard); InputSystem.EnableDevice(gamepad);
                var action = player.Asset.FindAction(key.Map + "/" + key.Action,true);
                player.SetDevice(keyboard); player.SetScheme("Keyboard.Default"); action.Enable();
                Press(keyboard,keyboard.Cast<Keyboard>().f8Key);
                ReportAction(action, keyboard, keyboard.Cast<Keyboard>().f8Key.isPressed);
                Require(action.IsPressed() && action.activeControl?.device.deviceId == keyboard.deviceId,"Software keyboard press activates remapped lane");
                Require(ControlsMenu.Pressed("<Keyboard>") == "<Keyboard>/f8","Binding screen captures keyboard key");
                mouse = InputSystem.AddDevice("Mouse","FeedForgeTestMouse",null);
                InputSystem.EnableDevice(mouse);
                Require(GameplayBindings.Change(key,"<Mouse>/backButton") == null,"Assign a mouse button to a keyboard layout");
                Press(mouse,mouse.Cast<Mouse>().backButton);
                ReportAction(action, mouse, mouse.Cast<Mouse>().backButton.isPressed);
                Require(action.IsPressed() && action.activeControl?.device.deviceId == mouse.deviceId,"Mouse button activates the player's lane");
                Require(GameplayBindings.Change(key,"<Keyboard>/f8") == null,"Restore keyboard-only device filter");
                action.Disable();
                action = player.Asset.FindAction(button.Map + "/" + button.Action,true);
                player.SetDevice(gamepad); player.SetScheme("Gamepad.Controller.Default"); action.Enable();
                Press(gamepad,gamepad.Cast<Gamepad>().buttonSouth);
                ReportAction(action, gamepad, gamepad.Cast<Gamepad>().buttonSouth.isPressed);
                Require(action.IsPressed() && action.activeControl?.device.deviceId == gamepad.deviceId,"Software controller press activates remapped lane");
                Require(ControlsMenu.Pressed("<Gamepad>") == "<Gamepad>/buttonSouth","Binding screen captures controller button");
                Press(gamepad,gamepad.Cast<Gamepad>().dpad.up);
                var overlay = new Overlay();
                string Hex(Color color) => $"{(int)Math.Round(color.r * 255):X2}{(int)Math.Round(color.g * 255):X2}{(int)Math.Round(color.b * 255):X2}";
                File.AppendAllText(Report,$"Game settings: missSounds={Session.MissSounds.Value}, previewVolume={Session.PreviewLevel.Value}, lyricColor=#{Hex(overlay.LyricTint)}, headingColor=#{Hex(overlay.HeadingTint)}" + Environment.NewLine);
                overlay.Begin(true,"",26,0,12,"");
                ControlsMenu.StartMonitor(rows.Where(s => s.Map == button.Map && s.Group == button.Group).ToArray(),overlay);
                ControlsMenu.Draw(overlay); overlay.End();
                Require(overlay.MenuText.Contains("Lane1") && overlay.MenuText.Contains("Lane2"),"Monitor shows both held chord lanes");
                ControlsMenu.Close();
                overlay.Begin(false,"",26,0,12,"");
                action.Disable();
                foreach (var layout in new[]{"XInputControllerWindows","DualShock4GamepadHID","DualSenseGamepadHID"})
                {
                    InputDevice padTest = null;
                    try
                    {
                        padTest = InputSystem.AddDevice(layout, "FeedForge"+layout,null);
                        InputSystem.EnableDevice(padTest);
                        player.SetDevice(padTest); player.SetScheme("Gamepad.Controller.Default"); action.Enable();
                        Press(padTest,padTest.Cast<Gamepad>().buttonSouth);
                        ReportAction(action,padTest,padTest.Cast<Gamepad>().buttonSouth.isPressed);
                        Require(action.IsPressed() && action.activeControl?.device.deviceId == padTest.deviceId, "Remapped lane active on "+layout);
                        Require(ControlsMenu.Pressed("<Gamepad>") == "<Gamepad>/buttonSouth", "South button captured on "+layout);
                    }
                    finally {action.Disable(); if(padTest!=null)InputSystem.RemoveDevice(padTest);}
                }
                const string kit = "MidiDevice.1-Drumkit.Default";
                var red = Slot("FourLaneDrums","RedPad",kit);
                // Stage Tour reads the MIDI identifier as soon as the device is added.
                midi = InputSystem.AddDevice(new UnityEngine.InputSystem.Layouts.InputDeviceDescription
                {
                    deviceClass = "MidiDevice", interfaceName = "MIDI", manufacturer = "FeedForge",
                    product = "FeedForgeTestMidi", serial = "1", version = "1.0", capabilities = "{}"
                });
                InputSystem.EnableDevice(midi);
                player.SetDevice(midi); player.SetScheme("MidiDevice.Drumkit.Default");
                var drum = player.Asset.FindAction("FourLaneDrums/RedPad",true);
                const string midiPath = "<MidiDevice>/note105";
                Require(GameplayBindings.Change(red,midiPath) == null,"Assign MIDI note to red pad");
                drum.Enable();
                var note = midi.TryGetChildControl("note105").Cast<UnityEngine.InputSystem.Controls.ButtonControl>();
                Press(midi,note);
                Require(drum.IsPressed() && ControlsMenu.Pressed("<MidiDevice>") == midiPath,"Capture MIDI note and activate red pad");
                Require(GameplayBindings.Change(red,red.Original) == null,"Restore MIDI mapping");
                drum.Disable();
            }
            finally { player.Dispose(); }
            Require(GameplayBindings.Change(strum,strum.Original) == null && Effective(original,strum) == strum.Original,"Restore strum");
            Require(GameplayBindings.Change(key,key.Original) == null && Effective(original,key) == key.Original,"Restore keyboard");
            Require(GameplayBindings.Change(button,button.Original) == null && Effective(original,button) == button.Original,"Restore gamepad");
            Require(menu.bindings[0].effectivePath == nav,"Menu navigation preserved");
            File.AppendAllText(Report,"PASS");
        }
        catch (Exception e) { File.AppendAllText(Report,"FAIL " + e); }
        finally
        {
            InputSystem.settings.backgroundBehavior = focusPolicy;
            if (gamepad != null) InputSystem.RemoveDevice(gamepad);
            if (keyboard != null) InputSystem.RemoveDevice(keyboard);
            if (mouse != null) InputSystem.RemoveDevice(mouse);
            if (midi != null) InputSystem.RemoveDevice(midi);
        }
    }
}
