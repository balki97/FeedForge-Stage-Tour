using System.Numerics;

namespace FeedForge.StageTour;

// Each 5 ms block is downsampled to 8 kHz for pitch analysis.
internal sealed class OpenStringDetector
{
    internal const int Block = 240;
    private const int Step = 40, Window = 320, Bins = 100, Frames = 16;
    private readonly double[] tuning;
    private static readonly double[] Hann = Enumerable.Range(0,Window)
        .Select(i => .5 - .5*Math.Cos(2*Math.PI*i/(Window-1))).ToArray();
    private static readonly Complex[] Rotations = Enumerable.Range(0,Bins)
        .Select(i => Complex.FromPolarCoordinates(1,2*Math.PI*i/Window)).ToArray();
    private readonly double[,] templates;
    private readonly Complex[,] spectra = new Complex[Frames,Bins];
    private readonly double[,] magnitudes = new double[Frames,Bins];
    private readonly double[] history = new double[Window], signal = new double[Window];
    private readonly double[] longWindow = new double[1120];
    private readonly PitchTracker tracker = new();
    private readonly bool tuner;
    private readonly double[] strings = new double[5], previous = new double[5];
    private readonly double gate, guard;
    // Compare the body of a note and its higher harmonics on either side of an attack.
    private readonly double[] powerEnvelope = new double[20], edgeEnvelope = new double[20];
    private double lastPitch, lastSample, attackStrength, spectralRise, highGain;
    private int envelopeIndex;
    private int frame, since, quiet, lost, cooldown;
    private bool pending, overlap;
    internal int Lane { get; private set; } = -1;
    internal int Picks { get; private set; }
    internal double Hertz { get; private set; }
    internal double Level { get; private set; }
    internal OpenStringDetector(double gate, int[] notes = null, bool tuner = false, double guard = 1)
    {
        this.gate = gate;
        this.guard = guard;
        this.tuner = tuner;
        tuning = (notes ?? new[]{40,45,50,55,59}).Select(PitchTracker.Frequency).ToArray();
        templates = MakeTemplates();
    }

    private double[,] MakeTemplates()
    {
        double[] weights = { 1,1,.95,.85,.65,.5,.45,.4,.4,.4,.4 };
        var result = new double[5,Bins];
        for (int i = 0; i < 5; i++)
        for (int k = 2; k < Bins; k++)
        for (int h = 1; h <= weights.Length; h++)
        {
            double hz = k*8000.0/Window;
            double distance = (hz-tuning[i]*h)/(17+.004*hz);
            result[i,k] += weights[h-1]*Math.Exp(-distance*distance);
        }
        // Low E has more harmonics within this band and shares its third with B.
        for (int i = 0; i < 5; i++)
            if (tuning[i] < 90) for (int k = 2; k < Bins; k++) result[i,k] *= .96;
        return result;
    }

    internal void Push(ReadOnlySpan<float> samples)
    {
        Array.Copy(history,Step,history,0,Window-Step);
        double power = 0, edge = 0;
        for (int i = 0; i < Step; i++)
        {
            double sum = 0;
            for (int j = 6*i; j < 6*i+6; j++)
            {
                double x = samples[j];
                power += x*x;
                double delta = x-lastSample;
                edge += delta*delta;
                lastSample = x;
                sum += x;
            }
            history[Window-Step+i] = sum/6;
        }
        Level = Math.Sqrt(power/Block);
        Array.Copy(longWindow,Step,longWindow,0,longWindow.Length-Step);
        Array.Copy(history,Window-Step,longWindow,longWindow.Length-Step,Step);
        if (tuner)
        {
            if (++frame%8 == 0)
            {
                double candidate = Level >= gate*.35 ? tracker.Measure(longWindow) : 0;
                Hertz = candidate > 0 && Math.Abs(candidate-lastPitch) < candidate*.018 ? candidate : 0;
                lastPitch = candidate;
            }
            return;
        }
        powerEnvelope[envelopeIndex] = power;
        edgeEnvelope[envelopeIndex] = edge;
        envelopeIndex = (envelopeIndex+1)%powerEnvelope.Length;
        double flux = Analyze(out double background, out double brightness, out double impact);
        since++;
        if (cooldown > 0) cooldown--;
        quiet = Level < gate*.45 ? quiet+1 : 0;
        if (quiet >= 9) { Lane = -1; pending = false; }
        if (cooldown == 0 && Level >= gate && flux > 1)
        {
            since = 0;
            cooldown = 19; // 95 ms between deliberate attacks.
            attackStrength = spectralRise = 0;
            pending = true;
            overlap = Lane >= 0 && background > gate*.8;
        }
        if (pending)
        {
            attackStrength = Math.Max(attackStrength,impact);
            spectralRise = Math.Max(spectralRise,brightness);
            if (since >= 18) pending = false;
        }
        if (pending && since >= 5 && quiet == 0)
        {
            double hz = tracker.Measure(since < 11 ? history : longWindow.AsSpan(longWindow.Length-(since+1)*Step));
            int raw = -1;
            for (int i = 0; i < 5; i++)
                if (hz > 0 && Math.Abs(12*Math.Log2(hz/tuning[i])) <= .57) raw = i;
            int lane = raw;
            if (overlap)
            {
                lane = 0;
                for (int i = 1; i < 5; i++)
                    if (strings[i]+previous[i] > strings[lane]+previous[lane]) lane = i;
                if (!FreshPick(lane) || strings[lane]+previous[lane] < gate*.8)
                {
                    pending = false;
                    lane = -1;
                    // A rejected vibration should not block the next deliberate pick.
                    cooldown = 5;
                }
            }
            if (lane >= 0)
            {
                Lane = lane;
                Hertz = lane == raw ? hz : 0;
                Picks++;
                pending = false;
                lost = 0;
            }
            else if (since >= 17) pending = false;
        }
        else if (!pending && Lane >= 0 && since%4 == 0)
        {
            double strength = 0;
            for (int k = 2; k < Bins; k++)
                strength += templates[Lane,k]*magnitudes[frame,k]*magnitudes[frame,k];
            lost = strength > gate*gate*.32 ? 0 : lost+1;
            if (lost >= 3) Lane = -1;
        }
        frame = (frame+1)%Frames;
    }

    // Compare 25 ms following an onset with the 50 ms preceding it.
    private double Growth(double[] levels)
    {
        double recent = 0, prior = 0;
        for (int i = 0; i < 10; i++) prior += levels[(envelopeIndex+1+i)%levels.Length];
        for (int i = 15; i < 20; i++) recent += levels[(envelopeIndex+i)%levels.Length];
        return 2*recent/(prior+1e-15);
    }

    private bool FreshPick(int lane)
    {
        // A held string can produce high spectral flux as partials beat against
        // one another. Require a sustained level increase or a fresh pick attack.
        double growth = Math.Max(Growth(powerEnvelope),Growth(edgeEnvelope));
        if (growth >= 1 + .28*guard && (attackStrength > .06*guard || spectralRise > 1.7*guard || growth > 2)) return true;
        // A soft pick under a loud sustain may barely change the total level.
        // Look for both new harmonics at its pitch, rather than a single overtone.
        if (lane != Lane && growth > 1 + .05*guard && attackStrength > .06*guard && spectralRise > 1.35*guard &&
            RisingHarmonic(lane,2) && RisingHarmonic(lane,3)) return true;
        if (attackStrength < .055*guard || spectralRise < 1.5*guard) return false;
        return lane == Lane ? highGain > 1 + .9*guard : highGain > 1 + .15*guard;
    }

    private bool RisingHarmonic(int lane, int multiple)
    {
        int bin = (int)Math.Round(tuning[lane]*multiple*Window/8000);
        double before = magnitudes[(frame+Frames-8)%Frames,bin];
        return magnitudes[frame,bin] > (1 + .4*guard)*before + .2*gate;
    }

    // A ringing string has a predictable phase progression. Estimate it from
    // two earlier windows and score only the change against each open string.
    private double Analyze(out double background, out double brightness, out double impact)
    {
        Array.Copy(strings,previous,5);
        Array.Clear(strings);
        for (int i = 0; i < Window; i++) signal[i] = history[i]*Hann[i];
        double flux = 0, oldPower = 0, attack = 0, highPower = 0, highNow = 0, highBefore = 0;
        int p = (frame+Frames-8)%Frames, q = (frame+Frames-12)%Frames;
        for (int k = 2; k < Bins; k++)
        {
            var rotation = Rotations[k];
            double a = 0, b = 0, c = 2*rotation.Real;
            for (int i = 0; i < Window; i++)
            {
                double next = signal[i] + c*a - b;
                b = a; a = next;
            }
            var value = spectra[frame,k] = (a*rotation-b)/80;
            double mag = magnitudes[frame,k] = value.Magnitude;
            double baseline = Math.Max(Math.Max(magnitudes[p,k],magnitudes[q,k]),
                Math.Max(magnitudes[(p+1)%Frames,k],magnitudes[(q+1)%Frames,k]));
            oldPower += baseline*baseline;
            double rise = Math.Max(0,mag-1.22*baseline-gate*.05);
            flux += rise*rise;
            if (k >= 35)
            {
                double spike = Math.Max(0,mag-1.45*baseline-gate*.03);
                attack += spike*spike;
                highPower += baseline*baseline;
                highNow += mag*mag;
                highBefore += magnitudes[p,k]*magnitudes[p,k];
            }
            var phase = spectra[p,k]*Complex.Conjugate(spectra[q,k]);
            phase /= Math.Max(1e-12,phase.Magnitude);
            double residual = (value-spectra[p,k]*phase*phase).Magnitude;
            double change = Math.Max(0,Math.Min(residual,mag)-.16*baseline-gate*.05);
            double weight = Math.Sqrt(change*change+rise*rise);
            for (int i = 0; i < 5; i++) strings[i] += weight*templates[i,k];
        }
        background = Math.Sqrt(oldPower);
        highGain = Math.Sqrt(highNow/(highBefore + .03*gate*gate));
        brightness = Math.Sqrt(attack)/(.23*Math.Sqrt(highPower)+gate*.38);
        impact = Math.Sqrt(attack)/(background+gate);
        return Math.Max(brightness,
                        Math.Sqrt(flux)/(.45*background+gate*.7));
    }

}

// Normalized autocorrelation on 8 kHz samples. Longer windows cover low bass strings.
internal sealed class PitchTracker
{
    private readonly double[] signal = new double[1120], energy = new double[1121], scores = new double[360];
    internal static double Frequency(int midi) => 440*Math.Pow(2,(midi-69)/12.0);

    internal double Measure(ReadOnlySpan<double> samples)
    {
        int count = samples.Length;
        int end = Math.Min(scores.Length-2,(int)(count*.55));
        double mean = 0;
        for (int i = 0; i < count; i++) mean += samples[i];
        for (int i = 0; i < count; i++)
        {
            signal[i] = samples[i] - mean/count;
            energy[i+1] = energy[i] + signal[i]*signal[i];
        }
        double best = 0;
        for (int lag = 14; lag <= end+1; lag++)
        {
            double sum = 0;
            for (int i = lag; i < count; i++) sum += signal[i]*signal[i-lag];
            scores[lag] = 2*sum/(energy[count-lag]+energy[count]-energy[lag]+1e-12);
        }
        bool Peak(int i) => scores[i] > scores[i-1] && scores[i] >= scores[i+1];
        for (int i = 15; i <= end; i++) if (Peak(i)) best = Math.Max(best,scores[i]);
        if (best < .79) return 0;
        for (int i = 15; i <= end; i++)
        {
            if (!Peak(i) || scores[i] < best-.055) continue;
            double a = scores[i-1], b = scores[i], c = scores[i+1];
            return 8000/(i + .5*(a-c)/(a-2*b+c));
        }
        return 0;
    }
}
