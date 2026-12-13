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
