using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using RebirthCommon.Info;
using RebirthCommon.Parsing;
using RebirthCommon.Parsing.Guitar;
using RebirthCommon.Parsing.Drums;
using RebirthCommon.Parsing.Vocals;
using RebirthCommon.Song;

namespace FeedForge.StageTour;

// The editor compiles the chart. The game extension only indexes manifests and
// hands the compiled bytes to the installed game's own STct reader.
internal sealed class LocalSong
{
    public string Name { get; set; }
    public string Artist { get; set; }
    public string Album { get; set; }
    public string Genre { get; set; }
    public int Year { get; set; }
    public int LengthMs { get; set; }
    public float Bpm { get; set; }
    public int PreviewMs { get; set; }
    public Dictionary<string, int> Authored { get; set; }
    public int Lead { get; set; }
    public int Groove { get; set; }
    public int Drums { get; set; }
    public bool Vocals { get; set; }
    public int Format { get; set; }
    internal string Folder, Id;
    internal readonly Dictionary<string, string> Stems = new(StringComparer.OrdinalIgnoreCase);
    internal static Dictionary<string, LocalSong> Scan(string root)
    {
        var songs = new Dictionary<string, LocalSong>();
        if (!Directory.Exists(root)) return songs;
        var options = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = FileAttributes.ReparsePoint | FileAttributes.Hidden };
        foreach (var manifest in Directory.EnumerateFiles(root, "feedforge.json", options))
        {
            var folder = Path.GetDirectoryName(manifest);
            if (Path.GetFileName(folder).StartsWith(".")) continue;

            try
            {
                var logicalFolder=folder;
                var metadata=manifest;
                var pointer=Path.Combine(folder,".feedforge-current");
                if(File.Exists(pointer)){
                    if(new FileInfo(pointer).Length!=36 || !Guid.TryParseExact(File.ReadAllText(pointer),"D",out var revision))
                        throw new InvalidDataException("Invalid song revision.");
                    var revisions=Path.Combine(folder,".revisions");
                    folder=Path.Combine(revisions,revision.ToString("D"));
                    if(((File.GetAttributes(revisions)|File.GetAttributes(folder)) & FileAttributes.ReparsePoint)!=0)
                        throw new InvalidDataException("Invalid revision folder.");
                    metadata=Path.Combine(folder,"revision.json");
                }
                if(new FileInfo(metadata).Length>65536)throw new InvalidDataException("Oversized manifest");
                var s=JsonSerializer.Deserialize<LocalSong>(File.ReadAllBytes(metadata));
                var chart = new FileInfo(Path.Combine(folder, "chart.bin"));
                if (s?.Format != 1 || string.IsNullOrWhiteSpace(s.Name) || !chart.Exists || chart.Length < 20 || chart.Length > 64 * 1024 * 1024) throw new InvalidDataException("Incomplete song");
                s.Folder = folder;
                s.Id = "feedforge_" + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(Path.GetFileName(logicalFolder).ToUpperInvariant())))[..24].ToLowerInvariant();
                foreach (var file in Directory.EnumerateFiles(folder))
                {
                    var ext = Path.GetExtension(file).ToLowerInvariant();
                    if (ext is not (".ogg" or ".wav" or ".mp3" or ".flac")) continue;
                    string slot = Path.GetFileNameWithoutExtension(file).ToLowerInvariant() switch
                    {
                        "backing" or "song" => "BackingTrack",
                        "guitar" => "Guitar",
                        "rhythm" => "Rhythm",
                        "bass" => "Bass",
                        "drums" => "Drums",
                        "vocals" => "Vocals",
                        "keys" => "Keys",
                        "countin" => "CountIn",
                        "crowd" => "Crowd",
                        _ => null
                    };
                    if (slot != null) s.Stems.Add(slot, file);
                }
                if (s.Stems.Count == 0) throw new InvalidDataException("No audio");
                songs.Add(s.Id, s); Interlocked.Increment(ref Plugin.ScanCount);
            }
            catch (Exception e) { Plugin.Logger.LogWarning($"{folder}: {e.Message}"); }
        }
        return songs;
    }
    public unsafe Chart ReadChart()
    {
        var authoredFile = Path.Combine(Folder, "chart-authored.bin");
        var bytes = File.ReadAllBytes(!Session.FillMissing.Value && File.Exists(authoredFile) ? authoredFile : Path.Combine(Folder, "chart.bin"));
        try { VocalCues.Transpose(bytes, Session.VocalShift.Value); } catch (Exception e) { Plugin.Logger.LogWarning("Vocal pitch: " + e.Message); }
        fixed (byte* ptr = bytes)
        {
            var span = new RebirthCommon.IO.Native.NativeSpan<byte> { Ptr = ptr, Length = bytes.Length };
            var instruments = new Il2CppSystem.Collections.Generic.HashSet<Instrument>();
            foreach (var value in Enum.GetValues<Instrument>()) instruments.Add(value);
            return Chart.LoadCompiled(span, instruments, Il2CppMicrosoft.Extensions.Logging.Abstractions.NullLogger.Instance.Cast<Il2CppMicrosoft.Extensions.Logging.ILogger>())
                ?? throw new InvalidDataException("The game rejected the compiled chart.");
        }
    }
    public unsafe LipSyncData ReadLipSync()
    {
        using var reader = new BinaryReader(File.OpenRead(Path.Combine(Folder, "song.dat")));
        reader.BaseStream.Position = 40; long pos = reader.ReadInt64(), len = reader.ReadInt64();
        if (len == 0) return new LipSyncData();
        if (pos < 56 || len < 12 || len > 16 * 1024 * 1024 || pos > reader.BaseStream.Length - len) throw new InvalidDataException("Invalid lip sync section.");
        reader.BaseStream.Position = pos; var data = reader.ReadBytes((int)len);
        fixed (byte* ptr = data)
        {
            return LipSyncData.LoadCompiled(new RebirthCommon.IO.Native.NativeSpan<byte> { Ptr = ptr, Length = data.Length }, Il2CppMicrosoft.Extensions.Logging.Abstractions.NullLogger.Instance.Cast<Il2CppMicrosoft.Extensions.Logging.ILogger>());
        }
    }
    private static RadarGroup<T> Levels<T>(int mask, T radar) where T : unmanaged
    {
        Il2CppSystem.Nullable<T> Value(int bit) => (mask & bit) != 0 ? new Il2CppSystem.Nullable<T>(radar) : new Il2CppSystem.Nullable<T>();
        return new RadarGroup<T> { Easy = Value(1), Medium = Value(2), Hard = Value(4), Expert = Value(8) };
    }
    public SongEntry Entry(SettingsInfo settings)
    {
        var meta = SongInfo.DEFAULT;
        meta.Name = new StringGroup(Name);
        meta.Artist = new[] { new StringGroup(Artist) };
        meta.Album = new StringGroup(Album ?? "");
        meta.Genre = Session.ShowTag.Value ? new[] { Genre ?? "Other", "Custom Songs" }.Distinct(StringComparer.OrdinalIgnoreCase).ToArray() : new[] { Genre ?? "Other" };
        // Quick Play hides the subgenre for null and otherwise displays element zero.
        meta.SubGenre = null; meta.Year = Year; meta.SongLength = LengthMs;
        meta.BPM = new[] { Bpm > 0 ? Bpm : 120f };
        var chart = ChartInfo.DEFAULT; chart.PreviewStart = (uint)PreviewMs; chart.Author = new[] { "FeedForge" }; chart.Hidden = new Il2CppSystem.Nullable<bool>(false);
        var parts = DifficultyInfo.DEFAULT;
        int LevelsFor(string part, int all) => !Session.FillMissing.Value && Authored != null && Authored.TryGetValue(part, out var mask) && File.Exists(Path.Combine(Folder, "chart-authored.bin")) ? mask : all;
        int lead = LevelsFor("Lead", Lead), groove = LevelsFor("Groove", Groove), drums = LevelsFor("Drums", Drums);
        parts.LeadGuitar = Levels(lead, new GuitarIntensityRadar { Rating = 3 });
        parts.RhythmGuitar = Levels(groove, new GuitarIntensityRadar { Rating = 3 });
        parts.Drums = Levels(drums, new DrumsIntensityRadar { Rating = 3 });
        int pad = lead != 0 ? lead : groove != 0 ? groove : drums;
        parts.FourLanePad = Levels(pad, new RebirthCommon.Parsing.GamePad.PadIntensityRadar { Rating = 3 });
        parts.FiveLanePad = Levels(pad, new RebirthCommon.Parsing.GamePad.PadIntensityRadar { Rating = 3 });
        if (Authored != null) chart.LoadingPhrase = Authored.Where(p => p.Value != 0 && p.Value != 15).Select(p => p.Key + " authored on " + string.Join(", ", new[] { "Easy", "Medium", "Hard", "Expert" }.Where((d, i) => (p.Value & (1 << i)) != 0))).ToArray();
        if (Vocals && Session.ImportVocals.Value) parts.Vocals = new Il2CppSystem.Nullable<VocalsIntensityRadar>(new VocalsIntensityRadar { Rating = 3 });
        return new SongEntry(Id, meta, chart, parts, settings, new CreditsInfo()) { IsEnabled = true };
    }
}

