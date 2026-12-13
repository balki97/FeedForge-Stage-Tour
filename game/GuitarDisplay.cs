using TMPro;
using UnityEngine;
using UnityEngine.UI;

namespace FeedForge.StageTour;

internal sealed partial class Overlay
{
    private Image stringStrip, tunerStrip, levelBar, threshold, needle;
    private TextMeshProUGUI tuneNote, tuneValue, tuneDirection, signal;
    private readonly (Image Body,Image Rail,TextMeshProUGUI Pitch,TextMeshProUGUI String)[] tiles =
        new (Image,Image,TextMeshProUGUI,TextMeshProUGUI)[5];
    private bool showStrings, showTuner;
    private int shownPicks, lastLane = -1;
    private float flashAt;

    private static Image Rect(Transform parent, string name, string color, float x, float y, float w, float h)
    {
        var image = Box(name,parent);
        image.color = TextColor(color);
        Place(image.rectTransform,x,y,w,h);
        return image;
    }

    private static TextMeshProUGUI Caption(Transform parent,string text,int size,float x,float y,float w,float h)
    {
        var item = Label(text,parent,size);
        item.text = text;
        item.alignment = TextAlignmentOptions.Center;
        Place(item.rectTransform,x,y,w,h);
        return item;
    }

    private void BuildStrings()
    {
        stringStrip = Rect(panel.transform,"String monitor","#111215",12,Header,486,106);
        for (int i = 0; i < tiles.Length; i++)
        {
            var body = Rect(stringStrip.transform,"Lane "+(i+1),"#202328",i*98,0,94,68);
            var rail = Rect(body.transform,"Lane color","#FFFFFF",0,0,94,3);
            var pitch = Caption(body.transform,"Note",24,0,6,94,32);
            pitch.fontStyle = FontStyles.Bold;
            var label = Caption(body.transform,"String",13,0,37,94,24);
            tiles[i] = (body,rail,pitch,label);
        }
        signal = Caption(stringStrip.transform,"Input",13,0,72,98,26);
        signal.alignment = TextAlignmentOptions.MidlineLeft;
        signal.color = TextColor("#C3CDD4");
        Rect(stringStrip.transform,"Range","#333940",100,82,384,6);
        levelBar = Rect(stringStrip.transform,"Signal","#65DCA4",100,82,0,6);
        threshold = Rect(stringStrip.transform,"Pick threshold","#FFFFFF",100,78,2,14);
    }

    internal void Strings(int lane,int picks,float db,int gate,bool listening)
    {
        if (stringStrip == null) BuildStrings();
        showStrings = true;
        listTop += 104;
        if (!listening || picks == 0) lastLane = -1;
        else if (picks != shownPicks) { lastLane = lane; flashAt = Time.unscaledTime; }
        shownPicks = picks;
        for (int i = 0; i < tiles.Length; i++)
        {
            var tile = tiles[i];
            Color tint = TextColor(GuitarColors.Hex(i));
            bool hit = lastLane == i && Time.unscaledTime-flashAt < .16f;
            bool active = listening && lane == i;
            tile.Rail.color = tint;
            tile.Body.color = hit ? tint : active ? Color.Lerp(TextColor("#17191D"),tint,.28f) : TextColor("#202328");
            tile.Pitch.color = hit ? TextColor("#101113") : tint;
            tile.String.color = hit ? TextColor("#101113") : active ? Color.white : TextColor("#B5BDC7");
            string note = StringTuning.Label(i);
            string caption = "String " + StringTuning.Number(i);
            if (tile.Pitch.text != note) tile.Pitch.text = note;
            if (tile.String.text != caption) tile.String.text = caption;
        }
        signal.text = listening ? db <= -90 ? "No signal" : $"{db:F0} dB" : "Input off";
        static float Position(float value) => 384*Math.Clamp((value+90)/90,0,1);
        levelBar.color = TextColor(db > -3 ? "#FF7066" : db >= gate ? "#69DCA5" : "#8A949E");
        Place(levelBar.rectTransform,100,82,listening ? Position(db) : 0,6);
        Place(threshold.rectTransform,100+Position(gate),78,2,14);
    }

    private void BuildTuner()
    {
        tunerStrip = Rect(panel.transform,"Pitch meter","#1D2025",12,Header,486,78);
        tuneNote = Caption(tunerStrip.transform,"Note",26,6,4,88,38);
        tuneNote.fontStyle = FontStyles.Bold;
        tuneValue = Caption(tunerStrip.transform,"Frequency",13,2,39,96,25);
        tuneValue.color = TextColor("#AAB8C1");
        tuneDirection = Caption(tunerStrip.transform,"Pitch",16,100,5,376,28);
        Rect(tunerStrip.transform,"Scale","#454C56",114,46,348,2);
        Rect(tunerStrip.transform,"In tune","#409E78",271,43,34,8);
        for (int i = -5; i <= 5; i++)
        {
            bool major = i%5 == 0;
            Rect(tunerStrip.transform,"Tick","#8D99A5",287+i*34.8f,major ? 40 : 44,2,major ? 14 : 6);
        }
        for (int i = 0; i < 3; i++)
            Caption(tunerStrip.transform,new[]{"Flat","0","Sharp"}[i],12,88+i*174,54,52,20).color = TextColor("#AAB8C1");
        needle = Rect(tunerStrip.transform,"Needle","#FFFFFF",286,35,4,21);
    }

    internal void Tuner(string note, double hz, int cents)
    {
        if (tunerStrip == null) BuildTuner();
        showTuner = true;
        listTop += 87;
        bool valid = hz > 0 && Math.Abs(cents) <= 250;
        bool tuned = valid && Math.Abs(cents) <= 5;
        tuneNote.text = hz > 0 ? note : "—";
        tuneValue.text = hz > 0 ? $"{hz:F1} Hz" : "Listening";
        tuneDirection.text = hz <= 0 ? "Pick one open string" : !valid ? "Check string or tuning" :
            $"{(tuned ? "In tune" : cents < 0 ? "Tune up" : "Tune down")}    {cents:+0;-0;0} cents";
        tuneDirection.color = tuned ? TextColor("#69DCA5") : Color.white;
        needle.gameObject.SetActive(valid);
        if (valid) Place(needle.rectTransform,286+Math.Clamp(cents,-50,50)*3.48f,35,4,21);
    }
}
