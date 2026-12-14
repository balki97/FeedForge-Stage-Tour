namespace FeedForge.StageTour;

// Use unscaled menu time. A new selection can start after 200 ms, so the
// previous preview must release within that interval, even on repeated closes.
internal sealed class PreviewFade
{
    internal const float Release = .2f;
    private const float Attack = .55f, Tail = .65f;
    private readonly float start;
    private float end, tail;
    private float releaseLevel = 1;

    internal PreviewFade(float now, float duration)
    {
        start = now;
        end = now + duration;
        tail = end - Math.Min(Tail, duration / 2);
    }

    internal void Stop(float now)
    {
        if (end <= now + Release) return;
        releaseLevel = Level(now);
        tail = now;
        end = now + Release;
    }

    internal bool Finished(float now) => now >= end;
    internal float Level(float now)
    {
        if (now >= end) return 0;
        if (now >= tail) return releaseLevel * Smooth((end - now) / (end - tail));
        return Smooth((now - start) / Math.Min(Attack, tail - start));
    }

    private static float Smooth(float t)
    {
        t = Math.Clamp(t, 0, 1);
        return t * t * (3 - 2 * t);
    }
}
