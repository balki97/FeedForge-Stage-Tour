using System.Runtime.InteropServices;

namespace FeedForge.StageTour;

// Native Linux: PulseAudio and PipeWire's Pulse server. All calls and callbacks
// belong to the capture worker. Never open a default device or redirect a stream.
internal sealed class PulseInput : IDisposable
{
    private const string Lib = "libpulse.so.0";
    private const int ContextReady = 4, StreamReady = 2, Float32LE = 5;
    private const uint DontMove = 0x200, AdjustLatency = 0x2000;
    [StructLayout(LayoutKind.Sequential)]
    private struct Spec { public int Format; public uint Rate; public byte Channels; }
    [StructLayout(LayoutKind.Sequential)]
    private struct Source { public IntPtr Name; public uint Index; public IntPtr Description; public Spec Sample; }
    [StructLayout(LayoutKind.Sequential)]
    private struct BufferSize { public uint Max, Target, Prebuffer, MinRequest, Fragment; }
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate void SourceInfo(IntPtr context, IntPtr info, int end, IntPtr data);
    [DllImport(Lib)] private static extern IntPtr pa_mainloop_new();
    [DllImport(Lib)] private static extern IntPtr pa_mainloop_get_api(IntPtr loop);
    [DllImport(Lib)] private static extern int pa_mainloop_iterate(IntPtr loop, int block, IntPtr result);
    [DllImport(Lib)] private static extern void pa_mainloop_free(IntPtr loop);
    [DllImport(Lib)] private static extern IntPtr pa_context_new(IntPtr api, string name);
    [DllImport(Lib)] private static extern int pa_context_connect(IntPtr context, IntPtr server, int flags, IntPtr spawn);
    [DllImport(Lib)] private static extern int pa_context_get_state(IntPtr context);
    [DllImport(Lib)] private static extern void pa_context_disconnect(IntPtr context);
    [DllImport(Lib)] private static extern void pa_context_unref(IntPtr context);
    [DllImport(Lib)] private static extern IntPtr pa_context_get_source_info_list(IntPtr context, SourceInfo callback, IntPtr data);
    [DllImport(Lib)] private static extern void pa_operation_unref(IntPtr operation);
    [DllImport(Lib)] private static extern void pa_operation_cancel(IntPtr operation);
    [DllImport(Lib)] private static extern IntPtr pa_stream_new(IntPtr context, string name, ref Spec sample, IntPtr map);
    [DllImport(Lib)] private static extern int pa_stream_connect_record(IntPtr stream, string device, ref BufferSize size, uint flags);
    [DllImport(Lib)] private static extern int pa_stream_get_state(IntPtr stream);
    [DllImport(Lib)] private static extern IntPtr pa_stream_get_device_name(IntPtr stream);
    [DllImport(Lib)] private static extern int pa_stream_peek(IntPtr stream, out IntPtr data, out nuint size);
    [DllImport(Lib)] private static extern int pa_stream_drop(IntPtr stream);
    [DllImport(Lib)] private static extern int pa_stream_disconnect(IntPtr stream);
    [DllImport(Lib)] private static extern void pa_stream_unref(IntPtr stream);

    private readonly IntPtr loop, context;
    private IntPtr stream;
    private readonly long deadline = Environment.TickCount64 + 4000;
    private PulseInput()
    {
        loop = pa_mainloop_new();
        if (loop == IntPtr.Zero) throw new IOException("Audio server unavailable");
        try
        {
            context = pa_context_new(pa_mainloop_get_api(loop), "FeedForge Stage Tour");
            if (context == IntPtr.Zero || pa_context_connect(context, IntPtr.Zero, 1, IntPtr.Zero) < 0)
                throw new IOException("Start PulseAudio or PipeWire Pulse");
            while (pa_context_get_state(context) != ContextReady) Pump(true);
        }
        catch { Dispose(); throw; }
    }
    private void Pump(bool connecting)
    {
        if (connecting && Environment.TickCount64 >= deadline) throw new IOException("Audio server timed out");
        if (pa_mainloop_iterate(loop, 0, IntPtr.Zero) < 0 || pa_context_get_state(context) > ContextReady ||
            (stream != IntPtr.Zero && pa_stream_get_state(stream) > StreamReady))
            throw new IOException("Audio disconnected · refresh devices");
        if (connecting) Thread.Sleep(1);
    }

    private GuitarEndpoint[] Sources()
    {
        var devices = new List<GuitarEndpoint>();
        int done = 0;
        SourceInfo callback = (_, info, end, _) => {
            if (end != 0 || info == IntPtr.Zero) { done = end > 0 ? 1 : -1; return; }
            var source = Marshal.PtrToStructure<Source>(info);
            var id = Marshal.PtrToStringUTF8(source.Name);
            if (!string.IsNullOrEmpty(id) && source.Sample.Channels is > 0 and <= 32)
                devices.Add(new GuitarEndpoint(id, Marshal.PtrToStringUTF8(source.Description) ?? id, source.Sample.Channels));
        };
        var op = pa_context_get_source_info_list(context, callback, IntPtr.Zero);
        if (op == IntPtr.Zero) throw new IOException("Cannot list inputs");
        try { while (done == 0) Pump(true); }
        finally
        {
            if (done == 0) pa_operation_cancel(op);
            pa_operation_unref(op);
            GC.KeepAlive(callback);
        }
        if (done < 0) throw new IOException("Cannot list inputs");
        return devices.OrderBy(d => d.Name).ThenBy(d => d.Id).ToArray();
    }

    internal static GuitarEndpoint[] ListInputs()
    {
        using var input = new PulseInput();
        return input.Sources();
    }

    internal static unsafe void Capture(GuitarEndpoint device, int channel, Func<bool> stopped, Action<float[]> push)
    {
        using var input = new PulseInput();
        if (!device.HasInput(channel + 1) ||
            !input.Sources().Any(d => d.Id == device.Id && d.Channels == device.Channels))
            throw new IOException("Inputs changed · refresh devices");
        if (stopped()) return;
        var spec = new Spec { Format = Float32LE, Rate = 48000, Channels = (byte)device.Channels };
        int stride = device.Channels * sizeof(float);
        var block = new float[OpenStringDetector.Block];
        var size = new BufferSize { Max = uint.MaxValue, Fragment = (uint)(stride * block.Length) };
        input.stream = pa_stream_new(input.context, "Real Guitar", ref spec, IntPtr.Zero);
        var stream = input.stream;
        if (stream == IntPtr.Zero || pa_stream_connect_record(stream, device.Id, ref size, DontMove | AdjustLatency) < 0)
            throw new IOException("Cannot open the selected input");
        while (!stopped() && pa_stream_get_state(stream) != StreamReady) input.Pump(true);
        int used = 0;
        while (!stopped())
        {
            input.Pump(false);
            if (pa_stream_peek(stream, out var ptr, out var bytes) < 0) throw new IOException("Cannot read guitar input");
            if (bytes == 0) { Thread.Sleep(1); continue; }
            try
            {
                if (Marshal.PtrToStringUTF8(pa_stream_get_device_name(stream)) != device.Id)
                    throw new IOException("Input changed · refresh devices");
                int frames = checked((int)bytes) / stride;
                for (int offset = 0; offset < frames && !stopped();)
                {
                    int count = Math.Min(block.Length - used, frames - offset);
                    var output = block.AsSpan(used, count);
                    if (ptr == IntPtr.Zero) output.Clear();
                    else device.CopyInput(new ReadOnlySpan<float>((float*)ptr + offset * device.Channels,
                        count * device.Channels), channel, output);
                    offset += count;
                    used += count;
                    if (used == block.Length) { push(block); used = 0; }
                }
            }
            finally { pa_stream_drop(stream); }
        }
    }
    public void Dispose()
    {
        if (stream != IntPtr.Zero) { pa_stream_disconnect(stream); pa_stream_unref(stream); }
        if (context != IntPtr.Zero) { pa_context_disconnect(context); pa_context_unref(context); }
        pa_mainloop_free(loop);
    }
}
