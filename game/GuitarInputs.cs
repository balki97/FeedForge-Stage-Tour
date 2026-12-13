using BepInEx.Configuration;

namespace FeedForge.StageTour;

// Only the menu thread reads or writes config. The scan returns plain data,
// so no COM object crosses from the worker into Unity.
internal static class GuitarInputs
{
    private const int PageSize = 10;
    private static ConfigEntry<string> id;
    private static ConfigEntry<int> input;
    private static GuitarEndpoint[] devices = Array.Empty<GuitarEndpoint>();
    private static Task<GuitarEndpoint[]> scan;
    private static int page;
    private static bool migrate;
    private static string scanError;
    internal static GuitarEndpoint Selected { get; private set; }
    internal static int Number => input.Value;
    internal static bool Ready => scan == null && Selected != null && Selected.HasInput(Number);
    internal static string Message => scan != null ? "Looking for recording devices…" :
        scanError ?? (Selected == null ? (id.Value.Length > 0 ? "Saved input offline · refresh audio interfaces" :
        "Choose an audio interface in Real Guitar") : !Ready ? "Choose an available input channel" : null);

    internal static void Configure(ConfigFile file, bool enabled)
    {
        id = file.Bind("RealGuitar","AudioEndpoint","","Recording endpoint ID selected in F9.");
        input = file.Bind("RealGuitar","Input",1,new ConfigDescription("Channel on the selected recording device",new AcceptableValueRange<int>(1,256)));
        migrate = OperatingSystem.IsWindows() && enabled && id.Value.Length == 0;
        if (enabled) Refresh();
    }

    internal static void Refresh()
    {
        if (scan != null) return;
        scanError = null;
        scan = Task.Run(GuitarCapture.ListInputs);
    }

    internal static void Poll()
    {
        if (scan == null || !scan.IsCompleted) return;
        var completed = scan;
        scan = null;
        try { devices = completed.GetAwaiter().GetResult(); }
        catch (Exception e)
        {
            devices = Array.Empty<GuitarEndpoint>();
            scanError = OperatingSystem.IsLinux() ? "Check PulseAudio or PipeWire Pulse" : "Can't list audio devices · try Refresh";
            Plugin.Logger.LogWarning("Audio devices: " + e.Message);
        }
        Selected = GuitarEndpoint.Resolve(devices,id.Value,migrate);
        if (Selected != null && migrate) id.Value = Selected.Id;
        migrate = false;
        page = Math.Max(0,Array.IndexOf(devices,Selected)) / PageSize;
    }

    internal static void Draw(Overlay panel)
    {
        if (scan != null) { panel.Line("Looking for recording devices…"); return; }
        int pages = (devices.Length+PageSize-1)/PageSize;
        if (devices.Length == 0) panel.Line(scanError ?? "No recording devices. Check sound settings.");
        for (int i = page*PageSize; i < Math.Min(devices.Length,(page+1)*PageSize); i++)
        {
            var device = devices[i];
            string channels = device.Channels == 1 ? "Mono" : device.Channels+" inputs";
            string name = (i+1)+"   "+device.Name;
            if (name.Length > 53) name = name[..31]+"…"+name[^19..];
            bool active = device == Selected;
            if (!panel.Device(name,active ? "Selected" : channels,active)) continue;
            if (!active || !Ready) input.Value = 1;
            id.Value = device.Id;
            Selected = device;
            RealGuitar.FinishSelection(true);
            Session.Show(Session.MenuPage.Guitar);
            return;
        }
        if (pages > 1)
        {
            int delta = panel.Adjust("Device list",$"{page+1} / {pages}");
            if (delta != 0) { page = (page+pages+delta)%pages; panel.ResetSelection(); }
        }
        if (panel.Option("Refresh devices")) { panel.ResetSelection(); Refresh(); }
    }

    internal static void DrawChannel(Overlay panel)
    {
        if (Selected == null || scan != null) return;
        if (Selected.Channels == 1 && Ready) { panel.Line("Input channel","1   ·   Mono"); return; }
        int change = panel.Adjust("Input channel",Ready ? $"{Number} of {Selected.Channels}" : "Select");
        if (change == 0) return;
        RealGuitar.Stop();
        input.Value = Selected.NextInput(Number,change);
    }
}
