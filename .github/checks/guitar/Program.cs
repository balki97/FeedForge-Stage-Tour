using FeedForge.StageTour;

static void Require(bool condition,string label)
{
    if (!condition) throw new InvalidOperationException(label);
}

static void Play(OpenStringDetector detector,int ms,params (double Hz,double Gain)[] strings)
{
    var block = new float[OpenStringDetector.Block];
    for (int i = 0; i < ms/5; i++)
    {
        for (int j = 0; j < block.Length; j++)
        {
            double time = (i*block.Length+j)/48000.0;
            double value = 0;
            foreach (var (hz,gain) in strings)
            {
                double angle = time*hz*2*Math.PI;
                value += gain*(Math.Sin(angle)+.55*Math.Sin(2*angle)+.28*Math.Sin(3*angle));
            }
            block[j] = (float)value;
        }
        detector.Push(block);
    }
}

foreach (int note in new[]{ 23,26,28,30,33,35,38,40,45,50,55,59,64 })
foreach (int cents in new[]{ -19,0,21 })
{
    var tuner = new OpenStringDetector(.0001,tuner:true);
    double hz = PitchTracker.Frequency(note)*Math.Pow(2,cents/1200.0);
    Play(tuner,400,(hz,.0004));
    Require(Math.Abs(1200*Math.Log2(tuner.Hertz/hz)) < 2,$"Tuner {note} at {cents} cents: {tuner.Hertz}");
}

foreach (int[] notes in new[]{new[]{38,45,50,55,59},new[]{35,40,50,59,64},new[]{28,35,40,45,55},new[]{64,59,55,50,45}})
{
    for (int i = 0; i < notes.Length; i++)
    {
        var detector = new OpenStringDetector(.0001,notes);
        double hz = PitchTracker.Frequency(notes[i]);
        Play(detector,900,(hz,.00045));
        Require(detector.Lane == i && detector.Picks == 1,$"Hold {notes[i]} on {i}: {detector.Lane}, {detector.Picks}");
        Play(detector,65);
        Require(detector.Lane == -1,"Stuck after silence");
        Play(detector,200,(hz,.0004));
        Require(detector.Lane == i && detector.Picks == 2,"Repeat "+notes[i]);
    }
}
var drop = new OpenStringDetector(.0001,new[]{38,45,50,55,59});
Play(drop,500,(82.407,.001));
Require(drop.Picks == 0,"Standard E triggered in Drop D");
Console.WriteLine("Guitar and bass tuning, string assignments, sustains, repeats and off-key rejection passed.");

// Low E continues underneath the quieter A, D and G picks.
var run = new OpenStringDetector(.0001);
int[] pitches = {40,45,50,55,59};
var audio = new float[OpenStringDetector.Block];
for (int frame = 0; frame < 5*36; frame++)
{
    int newest = frame/36;
    for (int j = 0; j < audio.Length; j++)
    {
        double sample = 0;
        for (int i = 0; i <= newest; i++)
        {
            double seconds = ((frame-i*36)*audio.Length+j)/48000.0;
            double phase = seconds*2*Math.PI*PitchTracker.Frequency(pitches[i]);
            double envelope = (i == 0 ? .003 : .001)*Math.Exp(-seconds*3);
            sample += envelope*(Math.Sin(phase)+.7*Math.Sin(phase*2)+.4*Math.Sin(phase*3)+.2*Math.Sin(phase*12));
        }
        audio[j] = (float)sample;
    }
    run.Push(audio);
    if (frame%36 == 22) Require(run.Lane == newest && run.Picks == newest+1,
        $"Overlapping pick {newest+1}: got lane {run.Lane}, {run.Picks} picks");
}
Console.WriteLine("Unmuted run passed.");

// Brief contact noise on a decaying note used to register as a new lane.
foreach (var (guard, noise) in new[]{(.82,.18),(1.0,.18),(1.4,.24)})
for (int lane = 0; lane < pitches.Length; lane++)
{
    var held = new OpenStringDetector(.0001,guard:guard);
    var rng = new Random(27);
    for (int frame = 0; frame < 200; frame++)
    {
        for (int j = 0; j < audio.Length; j++)
        {
            double time = (frame*audio.Length+j)/48000.0;
            double angle = time*PitchTracker.Frequency(pitches[lane])*2*Math.PI;
            double tone = Math.Sin(angle)+.55*Math.Sin(2*angle)+.28*Math.Sin(3*angle);
            double click = frame is 40 or 95 or 140 ? noise*(rng.NextDouble()*2-1) : 0;
            audio[j] = (float)(.006*(tone*Math.Exp(-time*2)+click));
        }
        held.Push(audio);
        if (frame >= 20) Require(held.Picks == 1 && held.Lane == lane,
            $"Noise on lane {lane} at {frame*5} ms (guard {guard}): got lane {held.Lane}, {held.Picks} picks");
    }
    Play(held,90);
    Play(held,250,(PitchTracker.Frequency(pitches[lane]),.0004));
    Require(held.Picks == 2 && held.Lane == lane,$"Missed soft repeat on lane {lane} (guard {guard})");
}
Console.WriteLine("Contact noise rejected and soft repeats detected on all five lanes with each filter.");

// Names can collide or change. Persist only the endpoint ID and never
// replace a disconnected device with a default microphone.
var old = new GuitarEndpoint("usb","Analogue 1 + 2 (Focusrite USB Audio)",2);
var twin = new GuitarEndpoint("usb2",old.Name,2);
var mic = new GuitarEndpoint("mic","Microphone",1);
var inputs = new[]{mic,old};
Require(GuitarEndpoint.Resolve(inputs,"",false) == null,"First use must ask");
Require(GuitarEndpoint.Resolve(inputs,"",true) == old,"Legacy input migration");
Require(GuitarEndpoint.Resolve(new[]{old,twin},"",true) == null,"Ambiguous legacy pair");
Require(GuitarEndpoint.Resolve(inputs,"usb2",true) == null,"Unplugged input must stay offline");
Require(GuitarEndpoint.Resolve(new[]{twin,mic,old},"usb",false) == old,"Device order and duplicate names");
Require(GuitarEndpoint.Resolve(new[]{mic},"",true) == null,"No implicit microphone");

foreach (int channels in new[]{1,2,4,8,16,32})
{
    var device = new GuitarEndpoint("device","USB Audio",channels);
    Require(!device.HasInput(0) && !device.HasInput(channels+1),"Channel limits");
    Require(device.NextInput(1,-1)==channels && device.NextInput(channels,1)==1,"Channel wrap");
    var packet = new float[channels*317];
    for (int i=0; i<packet.Length; i++) packet[i]=i;
    var mono = new float[317];
    for (int c=0; c<channels; c++)
    {
        device.CopyInput(packet,c,mono.AsSpan(0,97));
        device.CopyInput(packet.AsSpan(97*channels),c,mono.AsSpan(97));
        for (int i=0; i<mono.Length; i++)
            Require(mono[i]==i*channels+c,"Input leaked between channels");
    }
}
Console.WriteLine("Audio device identity, migration, disconnect and channel isolation passed.");

// Isolated QA sink, left silent and right driven by a test tone.
if (Environment.GetEnvironmentVariable("FEEDFORGE_TEST_PULSE") == "1")
{
    var source = PulseInput.ListInputs().Single(d => d.Id == "fftest.monitor");
    Require(source.Channels == 2, "Stereo monitor");
    for (int channel = 0; channel < 2; channel++)
    {
        var timer = System.Diagnostics.Stopwatch.StartNew();
        int samples = 0;
        float peak = 0;
        PulseInput.Capture(source, channel, () => samples >= 24000 || timer.ElapsedMilliseconds > 6000, block =>
        {
            foreach (float sample in block) peak = Math.Max(peak, Math.Abs(sample));
            samples += block.Length;
        });
        Console.WriteLine($"Pulse channel {channel + 1}: {samples} samples, peak {peak}");
        Require(samples >= 24000 && (channel == 0 ? peak < .001 : peak > .1), "Pulse input routing");
    }
}

foreach (float duration in new[] { .05f, .4f, 1f, 18f })
{
    const float start = 12;
    var fade = new PreviewFade(start, duration);
    Require(fade.Level(start) == 0 && fade.Level(start + duration) == 0, "Silent endpoints");
    Require(fade.Level(start + duration / 2) > .999f, "Preview reaches the configured volume");
    float previous = 0;
    for (int i = 1; i <= 100; i++)
    {
        float gain = fade.Level(start + duration * i / 100);
        Require(gain >= 0 && gain <= 1, "Preview gain limits");
        Require(i <= 50 ? gain >= previous : gain <= previous, "Continuous attack and release");
        previous = gain;
    }
}
foreach (float time in new[] { 0f, .12f, 8f, 17.6f, 17.93f })
{
    var fade = new PreviewFade(0, 18);
    float initial = fade.Level(time);
    fade.Stop(time);
    Require(Math.Abs(initial - fade.Level(time)) < .0001f, "No jump on changing song");
    var remaining = fade.Level(time + .05f);
    fade.Stop(time + .05f);
    Require(fade.Level(time + .1f) <= remaining && remaining <= initial, "Repeated close never increases volume");
    Require(fade.Finished(time + PreviewFade.Release), "Old preview stops before the next starts");
}
Console.WriteLine("Preview fades, short excerpts and rapid selection changes passed.");
