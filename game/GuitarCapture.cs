using System.Runtime.InteropServices;

namespace FeedForge.StageTour;

// WASAPI shared capture. Never fall back to a default microphone.
internal sealed class GuitarCapture : IDisposable
{
    internal sealed class Reading
    {
        internal readonly int Lane, Picks;
        internal readonly double Hertz, Level;
        internal readonly long Stamp;
        internal Reading(int lane, int picks, double hz, double level, long stamp)
        { Lane = lane; Picks = picks; Hertz = hz; Level = level; Stamp = stamp; }
    }
    internal volatile Reading Latest = new(-1, 0, 0, 0, 0);
    internal volatile string Error;
    private volatile bool stop;
    private readonly Thread worker;

    internal GuitarCapture(int channel, double threshold, int[] notes = null, bool tuner = false, double guard = 1)
    {
        worker = new Thread(() =>
        {
            if (!OperatingSystem.IsWindows()) { Error = "Requires Windows audio"; return; }
            try { Run(channel, new OpenStringDetector(threshold, notes, tuner, guard)); }
            catch (Exception e) { Error = e is COMException ? $"Audio error 0x{e.HResult:X}" : e.Message; }
        }) { IsBackground = true, Name = "FeedForge guitar" };
        worker.Start();
    }

    public void Dispose()
    {
        stop = true;
        worker.Join(100);
    }

    [System.Runtime.Versioning.SupportedOSPlatform("windows")]
    private static Device FindInterface(Enumerator enumerator)
    {
        enumerator.EnumAudioEndpoints(1,1,out var list);
        try
        {
            list.GetCount(out uint count);
            for (uint i = 0; i < count; i++)
            {
                list.Item(i,out var device);
                bool match = false;
                try
                {
                    device.OpenPropertyStore(0,out var store);
                    try
                    {
                        var key = new PropertyKey { Id = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), Index = 14 };
                        store.GetValue(ref key,out var value);
                        try
                        {
                            var name = value.Type == 31 ? Marshal.PtrToStringUni(value.Text) : null;
                            match = name?.Contains("Focusrite USB",StringComparison.OrdinalIgnoreCase) == true &&
                                name.Contains("1 + 2");
                            if (match) return device;
                        }
                        finally { PropVariantClear(ref value); }
                    }
                    finally { Marshal.ReleaseComObject(store); }
                }
                finally { if (!match) Marshal.ReleaseComObject(device); }
            }
            throw new InvalidOperationException("Connect Focusrite USB · inputs 1 + 2");
        }
        finally { Marshal.ReleaseComObject(list); }
    }

    [System.Runtime.Versioning.SupportedOSPlatform("windows")]
    private unsafe void Run(int channel, OpenStringDetector detector)
    {
        var enumerator = (Enumerator)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("bcde0395-e52f-467c-8e3d-c4579291692e")));
        Device device = null;
        AudioClient client = null;
        CaptureClient capture = null;
        bool started = false;
        try
        {
            device = FindInterface(enumerator);
            Guid id = typeof(AudioClient).GUID;
            device.Activate(ref id,23,IntPtr.Zero,out client);
            var format = new Format { Tag=3, Channels=2, Rate=48000, BytesPerSecond=384000, Align=8, Bits=32 };
            client.Initialize(0,0x88000000,300000,0,ref format,IntPtr.Zero);
            id = typeof(CaptureClient).GUID;
            client.GetService(ref id,out capture);
            var block = new float[OpenStringDetector.Block];
            int used = 0;
            client.Start();
            started = true;
            while (!stop)
            {
                capture.GetNextPacketSize(out uint size);
                if (size == 0) { Thread.Sleep(2); continue; }
                capture.GetBuffer(out var data,out uint frames,out uint flags,IntPtr.Zero,IntPtr.Zero);
                try
                {
                    for (int i = 0; i < frames; i++)
                    {
                        block[used++] = (flags & 2) != 0 ? 0 : ((float*)data)[2*i+channel];
                        if (used != block.Length) continue;
                        used = 0;
                        detector.Push(block);
                        Latest = new(detector.Lane,detector.Picks,detector.Hertz,detector.Level,Environment.TickCount64);
                    }
                }
                finally { capture.ReleaseBuffer(frames); }
            }
        }
        finally
        {
            if (started) try { client.Stop(); } catch (COMException) { }
            if (capture != null) Marshal.ReleaseComObject(capture);
            if (client != null) Marshal.ReleaseComObject(client);
            if (device != null) Marshal.ReleaseComObject(device);
            Marshal.ReleaseComObject(enumerator);
        }
    }

    [StructLayout(LayoutKind.Sequential,Pack=2)]
    private struct Format { public ushort Tag, Channels; public uint Rate, BytesPerSecond; public ushort Align, Bits, Extra; }
    private struct PropertyKey { public Guid Id; public uint Index; }
    [StructLayout(LayoutKind.Explicit,Size=24)]
    private struct Variant { [FieldOffset(0)] public ushort Type; [FieldOffset(8)] public IntPtr Text; }
    [DllImport("ole32.dll")] private static extern int PropVariantClear(ref Variant value);

    [ComImport, Guid("a95664d2-9614-4f35-a746-de8db63617e6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface Enumerator { void EnumAudioEndpoints(int flow,uint mask,out Devices devices); }
    [ComImport, Guid("0bd7a1be-7a1a-44db-8397-cc5392387b5e"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface Devices { void GetCount(out uint count); void Item(uint i,out Device device); }
    [ComImport, Guid("d666063f-1587-4e43-81f1-b948e807363f"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface Device
    {
        void Activate(ref Guid id,uint context,IntPtr args,out AudioClient client);
        void OpenPropertyStore(uint mode,out Properties store);
    }
    [ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface Properties
    {
        void GetCount(); void GetAt();
        void GetValue(ref PropertyKey key,out Variant value);
    }
    [ComImport, Guid("1cb9ad4c-dbfa-4c32-b178-c2f568a703b2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface AudioClient
    {
        void Initialize(int mode,uint flags,long duration,long period,ref Format format,IntPtr session);
        void GetBufferSize(); void GetStreamLatency(); void GetCurrentPadding(); void IsFormatSupported();
        void GetMixFormat(); void GetDevicePeriod(); void Start(); void Stop(); void Reset(); void SetEventHandle();
        void GetService(ref Guid id,out CaptureClient capture);
    }
    [ComImport, Guid("c8adbd64-e71e-48a0-a4de-185c395cd317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface CaptureClient
    {
        void GetBuffer(out IntPtr data,out uint frames,out uint flags,IntPtr position,IntPtr counter);
        void ReleaseBuffer(uint frames);
        void GetNextPacketSize(out uint frames);
    }
}
