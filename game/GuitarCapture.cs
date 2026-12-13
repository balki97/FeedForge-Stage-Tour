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

    internal GuitarCapture(GuitarEndpoint endpoint, int channel, double threshold, int[] notes = null, bool tuner = false, double guard = 1)
    {
        worker = new Thread(() =>
        {
            try
            {
                var detector = new OpenStringDetector(threshold, notes, tuner, guard);
                if (OperatingSystem.IsWindows()) Run(endpoint, channel, detector);
                else if (OperatingSystem.IsLinux())
                    PulseInput.Capture(endpoint, channel, () => stop, block => Publish(detector, block));
                else Error = "Unsupported audio system";
            }
            catch (COMException e)
            {
                Error = e.HResult switch
                {
                    unchecked((int)0x80070005) => "Allow desktop audio input in Windows settings",
                    unchecked((int)0x8889000A) => "Input busy · close exclusive audio apps and retry",
                    unchecked((int)0x88890008) => "Unsupported format · check Windows sound settings",
                    unchecked((int)0x80070490) or unchecked((int)0x88890004) => "Input disconnected · refresh audio interfaces",
                    _ => $"Audio error 0x{e.HResult:X} · refresh audio interfaces"
                };
            }
            catch (Exception e) { Error = e.Message; }
        }) { IsBackground = true, Name = "FeedForge guitar" };
        worker.Start();
    }

    public void Dispose()
    {
        stop = true;
        worker.Join(100);
    }

    [System.Runtime.Versioning.SupportedOSPlatform("windows")]
    private static Enumerator CreateEnumerator() =>
        (Enumerator)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("bcde0395-e52f-467c-8e3d-c4579291692e")));

    // Only inspect active recording endpoints. Scanning never starts a stream.
    internal static GuitarEndpoint[] ListInputs()
    {
        if (OperatingSystem.IsLinux()) return PulseInput.ListInputs();
        if (!OperatingSystem.IsWindows()) return Array.Empty<GuitarEndpoint>();
        var result = new List<GuitarEndpoint>();
        var enumerator = CreateEnumerator();
        Devices list = null;
        try
        {
            enumerator.EnumAudioEndpoints(1,1,out list);
            list.GetCount(out uint count);
            for (uint i = 0; i < count; i++)
            {
                Device device = null;
                Properties store = null;
                AudioClient client = null;
                try
                {
                    list.Item(i,out device);
                    device.GetId(out string id);
                    device.OpenPropertyStore(0,out store);
                    var key = new PropertyKey { Id = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), Index = 14 };
                    store.GetValue(ref key,out var value);
                    string name;
                    try { name = value.Type == 31 ? Marshal.PtrToStringUni(value.Text) : null; }
                    finally { PropVariantClear(ref value); }
                    if (string.IsNullOrWhiteSpace(name)) continue;
                    var format = Activate(device,out client);
                    result.Add(new GuitarEndpoint(id,string.Join(" ",name.Split(' ',StringSplitOptions.RemoveEmptyEntries)),format.Base.Channels));
                }
                catch (COMException) { /* A driver can disappear mid-scan. Keep the other inputs. */ }
                finally
                {
                    if (client != null) Marshal.ReleaseComObject(client);
                    if (store != null) Marshal.ReleaseComObject(store);
                    if (device != null) Marshal.ReleaseComObject(device);
                }
            }
        }
        finally
        {
            if (list != null) Marshal.ReleaseComObject(list);
            Marshal.ReleaseComObject(enumerator);
        }
        return result.OrderBy(d => d.Name,StringComparer.OrdinalIgnoreCase).ThenBy(d => d.Id,StringComparer.Ordinal).ToArray();
    }

    private static StreamFormat Activate(Device device, out AudioClient client)
    {
        var id = typeof(AudioClient).GUID;
        device.Activate(ref id,23,IntPtr.Zero,out client);
        client.GetMixFormat(out var pointer);
        try
        {
            var source = Marshal.PtrToStructure<Format>(pointer);
            var mix = source.Tag == 0xfffe && source.Extra >= 22
                ? Marshal.PtrToStructure<StreamFormat>(pointer)
                : new StreamFormat { Base = source };
            if (mix.Base.Channels is 0 or > 256) throw new COMException("Unsupported channel count");
            return mix;
        }
        finally { Marshal.FreeCoTaskMem(pointer); }
    }

    private void Publish(OpenStringDetector detector, float[] block)
    {
        detector.Push(block);
        Latest = new(detector.Lane,detector.Picks,detector.Hertz,detector.Level,Environment.TickCount64);
    }

    [System.Runtime.Versioning.SupportedOSPlatform("windows")]
    private unsafe void Run(GuitarEndpoint endpoint, int channel, OpenStringDetector detector)
    {
        var enumerator = CreateEnumerator();
        Device device = null;
        AudioClient client = null;
        CaptureClient capture = null;
        bool started = false;
        try
        {
            enumerator.GetDevice(endpoint.Id,out device);
            var mix = Activate(device,out client);
            if (mix.Base.Channels != endpoint.Channels || !endpoint.HasInput(channel+1))
                throw new InvalidOperationException("Inputs changed · refresh audio interfaces");

            // Keep the driver's channel layout. WASAPI converts only the sample
            // rate and representation to the 48 kHz float frames the detector uses.
            int stride = mix.Base.Channels * sizeof(float);
            var format = new StreamFormat
            {
                Base = new Format { Tag=0xfffe, Channels=mix.Base.Channels, Rate=48000, BytesPerSecond=(uint)(48000*stride),
                                    Align=(ushort)stride, Bits=32, Extra=22 },
                ValidBits=32, Mask=mix.Mask, Subtype=new Guid("00000003-0000-0010-8000-00aa00389b71")
            };
            client.Initialize(0,0x88000000,300000,0,ref format,IntPtr.Zero);
            var id = typeof(CaptureClient).GUID;
            client.GetService(ref id,out capture);
            var block = new float[OpenStringDetector.Block];
            int used = 0;
            if (stop) return;
            client.Start();
            started = true;
            while (!stop)
            {
                capture.GetNextPacketSize(out uint size);
                if (size == 0) { Thread.Sleep(2); continue; }
                capture.GetBuffer(out var data,out uint frames,out uint flags,IntPtr.Zero,IntPtr.Zero);
                try
                {
                    for (int offset = 0; offset < frames;)
                    {
                        int count = Math.Min(block.Length-used,(int)frames-offset);
                        var output = block.AsSpan(used,count);
                        if ((flags & 2) != 0) output.Clear();
                        else
                        {
                            var source = (float*)data + offset * endpoint.Channels;
                            endpoint.CopyInput(new ReadOnlySpan<float>(source,count*endpoint.Channels),channel,output);
                        }
                        offset += count;
                        used += count;
                        if (used != block.Length) continue;
                        used = 0;
                        Publish(detector, block);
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
    [StructLayout(LayoutKind.Sequential,Pack=2)]
    private struct StreamFormat { public Format Base; public ushort ValidBits; public uint Mask; public Guid Subtype; }
    private struct PropertyKey { public Guid Id; public uint Index; }
    [StructLayout(LayoutKind.Explicit,Size=24)]
    private struct Variant { [FieldOffset(0)] public ushort Type; [FieldOffset(8)] public IntPtr Text; }
    [DllImport("ole32.dll")] private static extern int PropVariantClear(ref Variant value);

    [ComImport, Guid("a95664d2-9614-4f35-a746-de8db63617e6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface Enumerator
    {
        void EnumAudioEndpoints(int flow,uint mask,out Devices devices);
        void GetDefaultAudioEndpoint();
        void GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id,out Device device);
    }
    [ComImport, Guid("0bd7a1be-7a1a-44db-8397-cc5392387b5e"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface Devices { void GetCount(out uint count); void Item(uint i,out Device device); }
    [ComImport, Guid("d666063f-1587-4e43-81f1-b948e807363f"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface Device
    {
        void Activate(ref Guid id,uint context,IntPtr args,out AudioClient client);
        void OpenPropertyStore(uint mode,out Properties store);
        void GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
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
        void Initialize(int mode,uint flags,long duration,long period,ref StreamFormat format,IntPtr session);
        void GetBufferSize(); void GetStreamLatency(); void GetCurrentPadding(); void IsFormatSupported();
        void GetMixFormat(out IntPtr format); void GetDevicePeriod(); void Start(); void Stop(); void Reset(); void SetEventHandle();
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
