using System.Text;

namespace FeedForge.StageTour;

internal readonly record struct Caption(string Text, int Sung);

internal sealed class LyricTrack
{
    private readonly List<(long Start, long End, Caption Caption)> frames = new();

    internal LyricTrack(List<(long Time, string Text)> cues, List<(long Start, long End)> phrases)
    {
        var line = new StringBuilder();
        var syllables = new List<(long Time, int Characters)>();
        int phrase = -1, characters = 0;
        bool join = false;
        void Finish(long limit)
        {
            if (syllables.Count == 0) return;
            string text = line.ToString();
            long last = syllables[^1].Time;
            long end = phrase >= 0 && phrases[phrase].End > last
                ? phrases[phrase].End : last + 1_300_000;
            for (int i = 0; i < syllables.Count; i++)
                frames.Add((syllables[i].Time, i + 1 < syllables.Count ? syllables[i + 1].Time : Math.Min(end, limit),
                    new Caption(text, syllables[i].Characters)));
            line.Clear(); syllables.Clear(); characters = 0; join = false;
        }
        foreach (var (time, raw) in cues)
        {
            string word = raw.Trim().TrimEnd('#', '^', '*', '$').Replace('_', ' ').Trim();
            if (word.Length == 0 || word == "+") continue;
            int next = phrase;
            while (next + 1 < phrases.Count && phrases[next + 1].Start <= time) next++;
            bool hasRest = syllables.Count > 0 && time - syllables[^1].Time > 1_500_000;
            if (next != phrase || hasRest || (syllables.Count > 0 && !join && characters + word.Length > 43))
                Finish(hasRest && next == phrase ? syllables[^1].Time + 1_300_000 : time);
            phrase = next;
            bool continues = word.EndsWith('-');
            if (continues) word = word.TrimEnd('-');
            if (word.Length == 0) continue;
            if (line.Length > 0 && !join) { line.Append(' '); characters++; }
            line.Append(word);
            characters += word.EnumerateRunes().Count();
            syllables.Add((time, characters));
            join = continues;
        }
        Finish(long.MaxValue);
    }

    internal Caption At(long time)
    {
        int lo = 0, hi = frames.Count;
        while (lo < hi)
        {
            int mid = lo + (hi - lo) / 2;
            if (frames[mid].Start <= time) lo = mid + 1; else hi = mid;
        }
        return lo > 0 && time < frames[lo - 1].End ? frames[lo - 1].Caption : default;
    }
}
