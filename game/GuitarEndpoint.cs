namespace FeedForge.StageTour;

internal sealed class GuitarEndpoint
{
    internal readonly string Id, Name;
    internal readonly int Channels;

    internal GuitarEndpoint(string id, string name, int channels)
    {
        Id = id;
        Name = name;
        Channels = channels;
    }

    internal bool HasInput(int number) => number >= 1 && number <= Channels;

    // A missing device must never redirect an enabled guitar to another recording source.
    internal static GuitarEndpoint Resolve(GuitarEndpoint[] devices, string id, bool migrate)
    {
        if (!string.IsNullOrEmpty(id)) return Array.Find(devices,d => d.Id == id);
        if (!migrate) return null;
        var legacy = devices.Where(d => d.Name.Contains("Focusrite USB",StringComparison.OrdinalIgnoreCase)
            && d.Name.Contains("1 + 2")).Take(2).ToArray();
        return legacy.Length == 1 ? legacy[0] : null;
    }

    internal int NextInput(int number, int direction)
    {
        if (!HasInput(number)) return direction < 0 ? Channels : 1;
        return (number - 1 + direction + Channels) % Channels + 1;
    }

    internal void CopyInput(ReadOnlySpan<float> frames, int index, Span<float> output)
    {
        if (!HasInput(index+1) || frames.Length / Channels < output.Length)
            throw new ArgumentOutOfRangeException(nameof(index));
        for (int i = 0; i < output.Length; i++) output[i] = frames[i*Channels+index];
    }
}
