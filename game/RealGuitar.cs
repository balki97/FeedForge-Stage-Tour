using BepInEx.Configuration;
using RebirthClient.Common.Players;
using RebirthClient.Gameplay.Controllers;
using RebirthCommon.Info;
using RebirthCommon.Input;
using UnityEngine;

namespace FeedForge.StageTour;

internal static class RealGuitar
{
    private static readonly GuitarAction[] Frets = { GuitarAction.Green, GuitarAction.Red, GuitarAction.Yellow, GuitarAction.Blue, GuitarAction.Orange };
    private static ConfigEntry<bool> enabled, meter;
    private static ConfigEntry<int> gate, protection;
    private static readonly string[] Filters = { "Light", "Balanced", "Strong" };
    private static readonly double[] Sensitivity = { .82, 1, 1.4 };
    internal static bool Enabled => enabled.Value;
    private static float peakDb = -100;
    private static GuitarCapture capture;
    private static bool tuning, needsInput, enableOnPick;
    private static PlayerController target;
    private static int held = -1, seen, picks, repeats, last = -1;
    private static long strumUntil, nextReport, songTime = long.MinValue;
    private static string report = "", error;
    internal static double Pitch => capture != null && Environment.TickCount64-capture.Latest.Stamp <= 150
        ? capture.Latest.Hertz : 0;
    internal static string Status
    {
        get
        {
            var read = capture?.Latest;
            if (error != null || capture?.Error != null) return error ?? capture.Error;
            if (GuitarInputs.Message is string message) return message;
            var name = GuitarInputs.Selected.Name;
            if (name.Length > 45) name = name[..23]+"…"+name[^20..];
            if (read == null) return name;
            if (Environment.TickCount64-read.Stamp > 150) return "Waiting for audio · " + name;
            string mode = tuning ? "A4 = 440 Hz" : read.Picks == 1 ? "1 pick" : $"{read.Picks} picks";
            return $"{name}   ·   {mode}";
        }
    }
    internal static int ActiveLane => held;
    internal static string Detail => !enabled.Value || !meter.Value || Session.Gameplay == null || Session.Gameplay.Paused ? "" :
        error ?? capture?.Error ?? (needsInput ? "Real Guitar · F9\n"+GuitarInputs.Message : null) ??
        (target == null ? (capture == null ? "" : "Real Guitar · connecting") :
        $"Real Guitar    ·    {(held < 0 ? "Ready" : StringTuning.Label(held))}\n{picks} picks    ·    {repeats} repeats{report}");

    internal static void Configure(ConfigFile file)
    {
        StringTuning.Configure(file);
        GuitarColors.Configure(file);
        enabled = file.Bind("RealGuitar","Enabled",false,"Use a Windows audio input for guitar in solo five-fret lead.");
        meter = file.Bind("RealGuitar","ShowStats",true,"Show picks and the game's live score counters.");
        GuitarInputs.Configure(file,enabled.Value);
        protection = file.Bind("RealGuitar","PickFilter",1,new ConfigDescription("Reject vibrations between picks. 0 light, 1 balanced, 2 strong.",new AcceptableValueRange<int>(0,2)));
        gate = file.Bind("RealGuitar","ThresholdDb",-80,new ConfigDescription("Minimum pick level (dBFS)",new AcceptableValueRange<int>(-85,-25)));
    }

    internal static void Draw(Overlay overlay)
    {
        var read = capture?.Latest;
        bool live = read != null && Environment.TickCount64-read.Stamp <= 150 && capture.Error == null;
        overlay.Strings(live ? read.Lane : -1,live ? read.Picks : 0,peakDb,gate.Value,live);
        if (overlay.Option("Guitar input",true,enabled.Value ? "On" : "Off"))
        {
            Stop();
            error = null;
            if (!enabled.Value && !GuitarInputs.Ready)
            {
                enableOnPick = true;
                Session.Show(Session.MenuPage.Inputs);
                return;
            }
            enabled.Value = !enabled.Value;
        }
        if (overlay.Option("Audio interface",true,GuitarInputs.Selected == null ? "Choose  ›" : "Change  ›"))
        { Session.Show(Session.MenuPage.Inputs); return; }
        GuitarInputs.DrawChannel(overlay);
        if (overlay.Option("Tuner and tuning",true,StringTuning.Profile+"  ›")) { Session.Show(Session.MenuPage.Tuner); return; }
        if (overlay.Option("Assign strings",true,"5 lanes  ›")) { Session.Show(Session.MenuPage.Strings); return; }
        if (overlay.Option("Lane colors",true,"Customize  ›")) { Session.Show(Session.MenuPage.Colors); return; }
        int change = overlay.Adjust("Pick filter",Filters[protection.Value]);
        if (change != 0) { Stop(); protection.Value = (protection.Value+change+3)%3; }
        int delta = overlay.Level("Minimum level",gate.Value," dB");
        if (delta != 0) { Stop(); gate.Value = Math.Clamp(gate.Value+delta,-85,-25); }
        if (overlay.Option("Show live stats",true,meter.Value ? "On" : "Off")) meter.Value = !meter.Value;
        overlay.Line("Stray hits? Try Strong. Missing soft picks? Try Light.");
    }

    private static void Send(GuitarAction action, bool down)
    {
        var inputEvent = new GameInput(Session.Gameplay.InputTime,(int)action,down);
        target.OnGameplayInput(ref inputEvent);
    }

    private static void Release()
    {
        if (target != null && Session.Gameplay != null)
        {
            if (strumUntil != 0) Send(GuitarAction.StrumDown,false);
            if (held >= 0) Send(Frets[held],false);
        }
        strumUntil = 0;
        held = -1;
    }

    internal static void RefreshInputs()
    {
        error = null;
        GuitarInputs.Refresh();
    }

    internal static void FinishSelection(bool picked)
    {
        if (picked && enableOnPick) enabled.Value = true;
        enableOnPick = false;
    }

    internal static void Stop()
    {
        needsInput = false;
        capture?.Dispose();
        capture = null;
        peakDb = -100;
        try { Release(); }
        catch (Exception e) { Plugin.Logger.LogWarning("Guitar release: " + e.Message); }
        target = null;
        seen = 0; held = -1; strumUntil = 0;
    }

    internal static void End()
    {
        if (picks > 0) Plugin.Logger.LogInfo($"Real Guitar · {picks} picks · {repeats} repeats {report}");
        Stop();
        picks = repeats = 0; last = -1; report = "";
        songTime = long.MinValue;
    }

    internal static void Update(bool monitor, bool tuner)
    {
        try { Tick(monitor,tuner); }
        catch (Exception e)
        {
            Stop();
            error = "Input stopped · toggle Real Guitar to retry";
            Plugin.Logger.LogError("Real Guitar: " + e);
        }
    }

    private static void Tick(bool monitor, bool tuner)
    {
        GuitarInputs.Poll();
        needsInput = false;
        if (error != null || (!enabled.Value && !tuner)) return;
        var game = Session.Gameplay;
        bool play = !Session.Menu && game != null && !game.Paused &&
                    game.GameplayType is GameplayType.Practice or GameplayType.Quickplay &&
                    game.Players != null &&
                    game.Players.Cast<Il2CppSystem.Collections.Generic.IReadOnlyCollection<PlayerController>>().Count == 1 &&
                    game.Players[0]?.Player?.TryCast<LocalPlayer>() != null &&
                    game.Players[0].Player.Profile.Instrument == Instrument.FiveFretGuitar;
        if ((!monitor && !tuner && !play) || !Application.isFocused || !SoloSettings.Solo)
        {
            if (capture != null) Stop();
            return;
        }
        tuning = tuner;
        if (!GuitarInputs.Ready) { needsInput = play; return; }
        capture ??= new GuitarCapture(GuitarInputs.Selected,GuitarInputs.Number-1,Math.Pow(10,gate.Value/20.0),StringTuning.LaneNotes,tuner,Sensitivity[protection.Value]);
        var read = capture.Latest;
        if (monitor)
            peakDb = Math.Max(peakDb-32*Time.unscaledDeltaTime,(float)(20*Math.Log10(Math.Max(1e-6,read.Level))));
        long now = Environment.TickCount64;
        if (!play || capture.Error != null || now-read.Stamp > 150)
        {
            Release();
            seen = read.Picks;
            return;
        }
        long time = game.SongTime.Value;
        if (songTime != long.MinValue && time < songTime - 250000)
        {
            Release();
            seen = read.Picks;
            picks = repeats = 0;
            last = -1;
            report = "";
        }
        songTime = time;
        var current = game.Players[0];
        if (target == null || target.Pointer != current.Pointer)
        {
            Release();
            target = current;
            Plugin.Logger.LogInfo($"Real Guitar · input {GuitarInputs.Number} · {current.Player.Profile.Difficulty}");
        }
        if (strumUntil != 0 && now >= strumUntil)
        {
            Send(GuitarAction.StrumDown,false);
            strumUntil = 0;
        }
        if (held >= 0 && held != read.Lane) Release();
        // A repeated pick pulses only the strum. The fret stays down until the string changes or dies.
        if (read.Picks != seen && read.Lane >= 0)
        {
            if (held < 0)
            {
                held = read.Lane;
                Send(Frets[held],true);
            }
            if (strumUntil != 0) Send(GuitarAction.StrumDown,false);
            Send(GuitarAction.StrumDown,true);
            strumUntil = now+35;
            picks++;
            if (last == held) repeats++;
            last = held;
        }
        seen = read.Picks;
        if (now >= nextReport && meter.Value && current.EngineControl != null)
        {
            var stats = current.EngineControl.GetStats();
            report = $"\n{stats.NotesHit} hits    ·    {stats.Overstrums} extra\n{stats.SustainTicks} hold ticks    ·    {stats.Score} pts";
            nextReport = now+200;
        }
    }
}
