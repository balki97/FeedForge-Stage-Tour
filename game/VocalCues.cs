using System.Buffers.Binary;
using System.Text;
using HarmonyLib;
using RebirthCommon.IO.Native;
using RebirthCommon.Parsing;

namespace FeedForge.StageTour;

// Read the length-delimited vocal block. The game's IL2CPP tuple wrappers do not
// expose the managed lyric strings reliably on all supported Unity builds.
internal static class VocalCues
{
    private static readonly Dictionary<IntPtr, (List<(long Time, string Text)> Words, LyricTrack Track)> charts = new();
    internal static List<(long Time, string Text)> Get(Chart chart)
    {
        lock (charts) return charts.TryGetValue(chart.Pointer, out var item) ? item.Words : new();
    }
    internal static LyricTrack Track(Chart chart)
    {
        lock (charts) return charts.TryGetValue(chart.Pointer, out var item) ? item.Track : null;
    }
    private static int Offset(ReadOnlySpan<byte> bytes, out int length)
    {
        length = 0;
        if (bytes.Length < 20 || BinaryPrimitives.ReadUInt32LittleEndian(bytes) != 0x74635453 ||
           BinaryPrimitives.ReadInt32LittleEndian(bytes[4..]) != 26110701) return -1;
        int pos = 20;
        for (int track = 0; track <= 7; track++)
        {
            if (pos > bytes.Length - 8 || BinaryPrimitives.ReadUInt32LittleEndian(bytes[pos..]) != 0x6b745453) return -1;
            length = BinaryPrimitives.ReadInt32LittleEndian(bytes[(pos + 4)..]); pos += 8;
            if (length < 0 || length > bytes.Length - pos) return -1;
            if (track == 7) return pos;
            pos += length;
        }
        return -1;
    }
    internal static void Parse(byte[] block, List<(long Time, string Text)> words, int shift, List<(long Start, long End)> phrases = null)
    {
        using var stream = new MemoryStream(block);
        using var r = new BinaryReader(stream);
        int Number() { int n = r.Read7BitEncodedInt(); return n >= 0 ? n : throw new InvalidDataException(); }
        int Count() { int count = r.ReadInt32(); return count >= 0 && count <= 250000 && count <= stream.Length - stream.Position ? count : throw new InvalidDataException(); }
        for (int section = 0; section < 7; section++)
        {
            long start = 0;
            for (int count = Count(); count > 0; count--)
            {
                start += Number();
                if (section == 0 || section == 1)
                {
                    int duration = Number(); r.ReadByte();
                    if (section == 0) phrases?.Add((start, start + duration));
                    start += duration;
                }
                else if (section == 2 || section == 4 || section == 5) Number();
                else if (section == 6) throw new InvalidDataException("Unknown vocal section.");
            }
        }
        long time = 0;
        for (int count = Count(); count > 0; count--)
        {
            time += Number(); int size = Number();
            if (size > 65536 || size > stream.Length - stream.Position) throw new InvalidDataException();
            string word = Encoding.UTF8.GetString(block, (int)stream.Position, size); stream.Position += size;
            if (!string.IsNullOrWhiteSpace(word)) words?.Add((time, word));
        }
        if (shift == 0) return;
        for (int count = Count(); count > 0; count--)
        {
            Number(); int pos = (int)stream.Position; byte value = r.ReadByte(); int pitch = value & 127;
            if (pitch != 0) block[pos] = (byte)((value & 128) | Math.Clamp(pitch + shift, 1, 127));
        }
    }
    internal static void Transpose(byte[] chart, int semitones)
    {
        if (semitones == 0) return;
        int offset = Offset(chart, out var size);
        if (offset < 0 || size == 0 || size > 8 * 1024 * 1024) return;
        var block = chart.AsSpan(offset, size).ToArray(); Parse(block, null, Math.Clamp(semitones, -24, 24));
        block.CopyTo(chart, offset);
    }
    internal static unsafe void Capture(NativeSpan<byte> data, Chart chart)
    {
        if (chart == null || data.Ptr == null || data.Length < 20 || data.Length > 64 * 1024 * 1024) return;
        var bytes = new ReadOnlySpan<byte>(data.Ptr, (int)data.Length);
        int offset = Offset(bytes, out int size);
        var result = new List<(long, string)>();
        var phrases = new List<(long Start, long End)>();
        if (offset >= 0 && size > 0 && size <= 8 * 1024 * 1024) Parse(bytes.Slice(offset, size).ToArray(), result, 0, phrases);
        var track = new LyricTrack(result, phrases);
        lock (charts) { if (charts.Count >= 8) charts.Clear(); charts[chart.Pointer] = (result, track); }
    }
}
[HarmonyPatch(typeof(Chart), nameof(Chart.LoadCompiled))]
internal static class CaptureVocalChart
{
    static void Postfix(NativeSpan<byte> data, Chart __result)
    {
        try { VocalCues.Capture(data, __result); } catch (Exception e) { Plugin.Logger.LogWarning("Lyric track: " + e.Message); }
    }
}

