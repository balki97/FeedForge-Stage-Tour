using BepInEx.Configuration;

namespace FeedForge.StageTour;

internal static class StringTuning
{
    // Strings are stored from thickest to thinnest. String 1 is the highest.
    private static readonly (string Name, int[] Notes)[] Guitar =
    {
        ("6 Standard", new[]{40,45,50,55,59,64}), ("6 Drop D", new[]{38,45,50,55,59,64}),
        ("6 Eb", new[]{39,44,49,54,58,63}), ("6 D standard", new[]{38,43,48,53,57,62}),
        ("6 Drop C", new[]{36,43,48,53,57,62}), ("7 Standard", new[]{35,40,45,50,55,59,64}),
        ("7 Drop A", new[]{33,40,45,50,55,59,64}), ("8 Standard", new[]{30,35,40,45,50,55,59,64}),
        ("8 Drop E", new[]{28,35,40,45,50,55,59,64})
    };
    private static readonly (string Name, int[] Notes)[] Bass =
    {
        ("4 Standard", new[]{28,33,38,43}), ("4 Drop D", new[]{26,33,38,43}),
        ("5 Standard", new[]{23,28,33,38,43}), ("6 Standard", new[]{23,28,33,38,43,48})
    };
    private static readonly string[] Names = { "C","C#","D","D#","E","F","F#","G","G#","A","A#","B" };
    private static ConfigEntry<string> guitarSetting, bassSetting, stringsSetting;
    private static int[] guitar, bass, strings;
    private static bool bassTuner;
    private static int target = -1;
    private static int[] Notes => bassTuner ? bass : guitar;
    private static (string Name,int[] Notes)[] Presets => bassTuner ? Bass : Guitar;
    private static int Preset => Array.FindIndex(Presets,p => p.Notes.SequenceEqual(Notes));
    private static string Name(int note) => Names[note%12]+(note/12-1);
    internal static int[] LaneNotes => strings.Select(i => guitar[i]).ToArray();
    internal static int Number(int lane) => guitar.Length-strings[lane];
    internal static string Label(int lane) => Name(guitar[strings[lane]]);
    internal static string Profile => Guitar.FirstOrDefault(p => p.Notes.SequenceEqual(guitar)).Name ?? guitar.Length+" Custom";
    internal static string TunerTitle => bassTuner ? "Bass tuner" : "Guitar tuner";

    internal static void Configure(ConfigFile file)
    {
        guitarSetting = file.Bind("RealGuitar","GuitarTuning","40,45,50,55,59,64","Open MIDI notes from lowest to highest.");
        bassSetting = file.Bind("RealGuitar","BassTuning","28,33,38,43","Bass tuner targets, lowest to highest.");
        stringsSetting = file.Bind("RealGuitar","LaneStrings","6,5,4,3,2","String number per lane. The thinnest string is 1.");
        guitar = Parse(guitarSetting.Value,6,8,28,71) ?? Guitar[0].Notes.ToArray();
        bass = Parse(bassSetting.Value,4,6,19,64) ?? Bass[0].Notes.ToArray();
        var numbers = Parse(stringsSetting.Value,5,5,1,guitar.Length);
        strings = numbers?.Select(i => guitar.Length-i).ToArray() ?? Enumerable.Range(0,5).ToArray();
    }

    private static int[] Parse(string value,int min,int max,int low,int high)
    {
        var notes = value.Split(',').Select(s => int.TryParse(s,out int n) ? n : -1).ToArray();
        return notes.Length >= min && notes.Length <= max && notes.All(n => n >= low && n <= high) &&
            notes.Distinct().Count() == notes.Length ? notes : null;
    }

    private static void SaveStrings()
    {
        stringsSetting.Value = string.Join(",", strings.Select(i => guitar.Length-i));
        RealGuitar.Stop();
    }

    internal static void DrawMapping(Overlay panel)
    {
        if (panel.Option("Guitar tuning",true,Profile)) { Session.Show(Session.MenuPage.Tuner); return; }
        for (int i = 0; i < 5; i++)
        {
            int delta = panel.Adjust($"Lane {i+1}   ·   {GuitarColors.Name(i)}",
                $"#{guitar.Length-strings[i]}   {Label(i)}",GuitarColors.Hex(i));
            if (delta == 0) continue;
            int next = (strings[i]+delta+guitar.Length)%guitar.Length;
            int other = Array.IndexOf(strings,next);
            if (other >= 0) strings[other] = strings[i];
            strings[i] = next;
            SaveStrings();
        }
        if (panel.Option("Use lowest five strings")) { strings = Enumerable.Range(0,5).ToArray(); SaveStrings(); }
        if (panel.Option("Use highest five strings")) { strings = Enumerable.Range(guitar.Length-5,5).ToArray(); SaveStrings(); }
        panel.Line("String 1 is thinnest. Shared assignments swap places.");
    }

    internal static void EnterTuner() { bassTuner = false; target = -1; }
    internal static void DrawTuner(Overlay panel,double hz)
    {
        double pitch = hz > 0 ? 69+12*Math.Log2(hz/440) : 0;
        int active = target >= 0 ? target : Array.IndexOf(Notes,Notes.MinBy(note => Math.Abs(note-pitch)));
        // A chord can produce a low subharmonic. Do not suggest a large
        // adjustment on an unrelated pitch or a string outside this tuning.
        int cents = (int)Math.Round(100*(pitch-Notes[active]));
        panel.Tuner(hz > 0 ? Name((int)Math.Round(pitch)) : "",hz,cents);
        if (panel.Option("Instrument",true,bassTuner ? "Bass · tuner only" : "Guitar"))
        { bassTuner = !bassTuner; target = -1; }
        int preset = Preset;
        int change = panel.Adjust("Tuning preset",preset < 0 ? Notes.Length+" Custom" : Presets[preset].Name);
        if (change != 0)
        {
            int index = preset < 0 ? (change > 0 ? 0 : Presets.Length-1) : (preset+change+Presets.Length)%Presets.Length;
            var next = Presets[index].Notes.ToArray();
            if (bassTuner) bass = next;
            else
            {
                if (next.Length != guitar.Length) strings = Enumerable.Range(0,5).ToArray();
                guitar = next;
                SaveStrings();
            }
            target = -1;
            SaveNotes();
        }
        int select = panel.Adjust("Target string",target < 0 ? "Auto" : "#"+(Notes.Length-target)+" "+Name(Notes[target]));
        if (select != 0) target = (target+1+select+Notes.Length+1)%(Notes.Length+1)-1;
        for (int i = 0; i < Notes.Length; i++)
        {
            int adjust = panel.Adjust($"String {Notes.Length-i}     {PitchTracker.Frequency(Notes[i]):F1} Hz",Name(Notes[i]),
                active == i && (hz > 0 || target >= 0) ? "#BCE7F7" : "");
            if (adjust == 0) continue;
            int note = Notes[i]+adjust;
            if (note < (bassTuner ? 19 : 28) || note > (bassTuner ? 64 : 71) || Notes.Contains(note)) continue;
            Notes[i] = note;
            SaveNotes();
        }
        panel.Line("Left / right changes the target by one semitone.");
    }

    private static void SaveNotes()
    {
        (bassTuner ? bassSetting : guitarSetting).Value = string.Join(",",Notes);
    }
}
