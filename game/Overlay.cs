using Il2CppInterop.Runtime;
using TMPro;
using UnityEngine;
using UnityEngine.UI;
using UnityEngine.InputSystem;

namespace FeedForge.StageTour;

internal sealed partial class Overlay
{
    private readonly Canvas canvas;
    private readonly Image panel, captionPlate;
    private readonly TextMeshProUGUI heading, lyrics, upcoming, detail, context, navigation;
    private readonly List<(Image Surface, Image Stripe, TextMeshProUGUI Label, Image Cap, TextMeshProUGUI Value)> cells = new();
    private const float Width = 510, Left = 24, Top = 20, Header = 75, RowHeight = 32;
    private float listTop;
    private Vector2 pointer;
    private readonly Image detailPlate;
    private readonly Image[] playingLanes = new Image[5];
    private readonly TextMeshProUGUI close;
    private int row, selected;
    private readonly HashSet<int> labels = new();
    private bool confirm;
    private float scale;
    internal Overlay()
    {
        var root = new GameObject("FeedForge overlay", new[] { Il2CppType.Of<RectTransform>() });
        UnityEngine.Object.DontDestroyOnLoad(root);
        canvas = root.AddComponent<Canvas>(); canvas.renderMode = RenderMode.ScreenSpaceOverlay; canvas.sortingOrder = 32000;
        panel = Child("Menu background", root.transform).AddComponent<Image>();
        panel.color = new Color(.067f, .071f, .082f, .985f); panel.raycastTarget = false;
        var accent = Box("Accent",panel.transform);
        accent.color = TextColor("#BCE7F7");
        Place(accent.rectTransform,0,0,Width,2);
        try { AddBrand(); }
        catch (Exception e) { Plugin.Logger.LogWarning("Menu icon: " + e.Message); }
        close = Label("Close menu",panel.transform,13);
        close.alignment = TextAlignmentOptions.MidlineRight;
        Place(close.rectTransform,Width-100,12,82,28);
        heading = Label("FeedForge Stage Tour", panel.transform, 20); heading.text = "FeedForge Stage Tour";
        heading.fontStyle = FontStyles.Bold;
        context = Label("Current layout", panel.transform, 14);
        context.enableAutoSizing = true;
        context.fontSizeMin = 11;
        context.fontSizeMax = 14;
        context.color = new Color(.66f, .77f, .82f);
        navigation = Label("Navigation", panel.transform, 13);
        navigation.color = context.color;
        navigation.text = "↑ ↓   Move          ← →   Adjust          Enter   Select          Esc   Back";
        captionPlate = Child("Caption background", root.transform).AddComponent<Image>();
        captionPlate.color = new Color(.024f, .03f, .043f, .88f); captionPlate.raycastTarget = false;
        upcoming = Label("Phrase", captionPlate.transform, 26);
        lyrics = Label("Sung syllables", captionPlate.transform, 26);
        lyrics.alignment = upcoming.alignment = TextAlignmentOptions.Center;
        lyrics.fontStyle = upcoming.fontStyle = FontStyles.Bold;
        upcoming.color = new Color(.66f, .70f, .74f);
        heading.color = TextColor(Session.HeadingColor.Value);
        lyrics.color = TextColor(Session.LyricColor.Value);
        detailPlate = Box("Status background",root.transform);
        detailPlate.color = new Color(.045f,.05f,.065f,.92f);
        detail = Label("Status", detailPlate.transform, 15);
        for (int i = 0; i < playingLanes.Length; i++)
            playingLanes[i] = Rect(detailPlate.transform,"String "+(i+1),"#333940",12+42*i,9,38,4);
        panel.transform.SetAsLastSibling();
    }
    private void AddBrand()
    {
        using var stream = typeof(Overlay).Assembly.GetManifestResourceStream("FeedForge.Icon.rgba");
        if (stream == null) return;
        using var reader = new BinaryReader(stream);
        var bytes = reader.ReadBytes((int)stream.Length);
        var logo = Child("FeedForge",panel.transform).AddComponent<RawImage>();
        logo.texture = Session.Texture(96,96,bytes);
        logo.raycastTarget = false;
        Place(logo.rectTransform,14,14,46,46);
    }

    private static Image Box(string title, Transform parent)
    {
        var image = Child(title,parent).AddComponent<Image>();
        image.raycastTarget = false;
        return image;
    }

    private static GameObject Child(string name, Transform parent)
    {
        var item = new GameObject(name, new[] { Il2CppType.Of<RectTransform>() });
        item.transform.SetParent(parent, false); return item;
    }
    private static TextMeshProUGUI Label(string name, Transform parent, int size)
    {
        var t = Child(name, parent).AddComponent<TextMeshProUGUI>();
        t.fontSize = size; t.richText = false; t.raycastTarget = false;
        t.color = Color.white; t.alignment = TextAlignmentOptions.MidlineLeft; return t;
    }
    internal static Color TextColor(string hex)
    {
        if (hex == null || hex.Length != 7 || hex[0] != '#' ||
            !uint.TryParse(hex.AsSpan(1), System.Globalization.NumberStyles.AllowHexSpecifier,
                System.Globalization.CultureInfo.InvariantCulture, out uint rgb)) return Color.white;
        return new Color(((rgb >> 16) & 255) / 255f, ((rgb >> 8) & 255) / 255f, (rgb & 255) / 255f, 1f);
    }
    private static void Place(RectTransform t, float x, float y, float w, float h)
    {
        t.anchorMin = t.anchorMax = t.pivot = new Vector2(0, 1);
        t.anchoredPosition = new Vector2(x, -y); t.sizeDelta = new Vector2(w, h);
    }
    private (string Text, int Size, int X, int Y, float W, float H) captionLayout;
    internal void Begin(bool open, string words, int size, int x, int y, string status, int sung = 0)
    {
        scale = Math.Min(Screen.width / (Width + Left * 2), Math.Clamp(Screen.height / 640f, .55f, 1.65f));
        canvas.scaleFactor = scale;
        float w = Screen.width / scale, h = Screen.height / scale;
        panel.gameObject.SetActive(open);
        listTop = Header;
        showStrings = showTuner = false;
        Place(heading.rectTransform, 72, 9, Width - 165, 31);
        Place(context.rectTransform, 72, 36, Width - 84, 28);
        string subtitle = status.Length == 0 ? "Game tools" : status;
        if (open && context.text != subtitle) context.text = subtitle;
        bool visible = words.Length > 0;
        if (captionPlate.gameObject.activeSelf != visible) captionPlate.gameObject.SetActive(visible);
        if (visible && captionLayout != (words, size, x, y, w, h))
        {
            captionLayout = (words, size, x, y, w, h);
            float fontSize = size * Math.Clamp(h / 780f, .85f, 2f);
            lyrics.fontSize = upcoming.fontSize = fontSize;
            lyrics.text = upcoming.text = words;
            float max = Math.Max(80, w * .84f - 32);
            float width = Math.Min(max, Mathf.Ceil(upcoming.GetPreferredValues(words).x) + 4);
            float height = Mathf.Ceil(upcoming.GetPreferredValues(words, width, float.PositiveInfinity).y) + 6;
            float left = Math.Clamp(w * (.5f + x / 100f) - (width + 32) / 2, 8, Math.Max(8, w - width - 40));
            Place(captionPlate.rectTransform, left, Math.Clamp(h * y / 100f, 8, Math.Max(8, h - height - 24)), width + 32, height + 16);
            Place(upcoming.rectTransform, 16, 8, width, height);
            Place(lyrics.rectTransform, 16, 8, width, height);
        }
        if (visible && lyrics.maxVisibleCharacters != sung) lyrics.maxVisibleCharacters = sung;
        bool showDetail = !open && status.Length > 0;
        detailPlate.gameObject.SetActive(showDetail);
        if (showDetail)
        {
            bool playing = Session.Gameplay != null;
            for (int i = 0; i < playingLanes.Length; i++)
            {
                var lane = playingLanes[i];
                lane.gameObject.SetActive(playing);
                if (playing) lane.color = i == RealGuitar.ActiveLane ? TextColor(GuitarColors.Hex(i)) : TextColor("#424950");
            }
            float width = playing ? 230 : Math.Min(w-40,Mathf.Ceil(detail.GetPreferredValues(status).x)+30);
            float inset = playing ? 13 : 0;
            float height = Mathf.Ceil(detail.GetPreferredValues(status,width-24,float.PositiveInfinity).y)+18+inset;
            Place(detailPlate.rectTransform,18,h-height-18,width,height);
            Place(detail.rectTransform,12,inset,width-24,height-inset);
            if (detail.text != status) detail.text = status;
        }
        if (open)
        {
            var keys = Keyboard.current; var pad = Gamepad.current;
            var mouse = Mouse.current;
            var pos = mouse == null ? Vector2.zero : mouse.position.ReadValue();
            pointer = new Vector2(pos.x/scale-Left,(Screen.height-pos.y)/scale-Top);
            bool overClose = pointer.x >= Width-100 && pointer.x < Width && pointer.y >= 5 && pointer.y < 38;
            close.text = Session.Shortcut + "   Close";
            close.color = overClose ? Color.white : TextColor("#A8AFB7");
            if (overClose && mouse?.leftButton.wasPressedThisFrame == true)
            {
                Session.CloseMenu();
                panel.gameObject.SetActive(false);
                return;
            }
            int total = Math.Max(1, row);
            int move = keys?.downArrowKey.wasPressedThisFrame == true || pad?.dpad.down.wasPressedThisFrame == true ? 1 :
                keys?.upArrowKey.wasPressedThisFrame == true || pad?.dpad.up.wasPressedThisFrame == true ? -1 : 0;
            if (move != 0 && labels.Count < total)
            {
                do { selected = (selected + move + total) % total; } while (labels.Contains(selected));
            }
            confirm = keys?.enterKey.wasPressedThisFrame == true || pad?.buttonSouth.wasPressedThisFrame == true;
        }
        labels.Clear();
        row = 0;
    }
    internal void Title(string title) { if (heading.text != title) heading.text = title; }
    internal Color LyricTint => lyrics.color;
    internal Color HeadingTint => heading.color;
    internal string MenuText => string.Join(" ", cells.Take(row).Select(c => c.Label.text + " " + c.Value.text));
    internal void ResetSelection() { selected = 0; confirm = false; }
    internal void Line(string text, string value = "", string lane = "")
    {
        DrawRow(text, value, lane, false);
    }
    private void DrawRow(string name, string value, string lane, bool selectable, bool device = false)
    {
        int i = row++;
        bool over = selectable && pointer.x >= 12 && pointer.x < Width-12 &&
                    pointer.y >= listTop+i*RowHeight && pointer.y < listTop+(i+1)*RowHeight;
        if (!selectable) labels.Add(i);
        if (i == cells.Count)
        {
            var surface = Box("Option", panel.transform);
            var stripe = Box("Lane", surface.transform);
            var label = Label("Action", surface.transform, 16);
            var cap = Box("Binding", surface.transform);
            var key = Label("Value", cap.transform, 15); key.alignment = TextAlignmentOptions.Center;

            Place(stripe.rectTransform, 0, 4, 4, RowHeight - 10);
            label.enableAutoSizing = true;
            label.fontSizeMin = 11;
            cells.Add((surface,stripe,label,cap,key));
        }
        var cell = cells[i];
        bool active = selectable && selected == i;
        Place(cell.Surface.rectTransform,12,listTop+i*RowHeight,Width-24,RowHeight-2);
        cell.Surface.gameObject.SetActive(true);
        cell.Surface.color = active ? TextColor("#243941") : over ? TextColor("#282D33") :
            selectable ? TextColor("#1C1E22") : Color.clear;
        cell.Label.color = selectable ? Color.white : TextColor("#B8C2CB");
        cell.Label.fontSizeMax = selectable && !device ? 16 : 14;
        float capWidth = device ? 96 : 155;
        Place(cell.Cap.rectTransform,Width-39-capWidth,3,capWidth,RowHeight-8);
        Place(cell.Value.rectTransform,2,0,capWidth-4,RowHeight-8);
        cell.Stripe.color = lane.Length > 0 ? TextColor(lane) : active ? TextColor("#BCE7F7") : Color.clear;
        cell.Cap.gameObject.SetActive(value.Length > 0);
        cell.Cap.color = value == "On" ? TextColor("#193A31") : active ? TextColor("#35515B") : TextColor("#292C32");
        cell.Value.color = value == "On" ? TextColor("#82E6B7") : value == "Off" ? TextColor("#A8AFB7") :
            lane.Length > 0 ? TextColor(lane) : active ? TextColor("#BCE7F7") : Color.white;
        Place(cell.Label.rectTransform, 13, 0, value.Length > 0 ? Width - capWidth - 55 : Width - 51, RowHeight - 2);
        if (cell.Label.text != name) cell.Label.text = name;
        if (cell.Value.text != value) cell.Value.text = value;
    }
    internal bool Device(string name,string value,bool active) =>
        Option(name,true,value,active ? "#69DCA5" : "",true);

    internal bool Option(string name, bool confirmWithDevice = true, string value = "", string lane = "", bool device = false)
    {
        int i = row;
        DrawRow(name, value, lane, true, device);
        if (confirmWithDevice && confirm && i == selected) return true;
        if (Mouse.current == null || !Mouse.current.leftButton.wasPressedThisFrame) return false;
        bool hit = pointer.x >= 12 && pointer.x < Width-12 &&
            pointer.y >= listTop+i*RowHeight && pointer.y < listTop+(i+1)*RowHeight;
        if (hit) selected = i;
        return hit;
    }
    internal int Level(string name,int value, string unit = "%") =>
        5 * Adjust(name,value + unit);

    internal int Adjust(string name,string value,string color = "")
    {
        int index = row;
        if (Option(name, false, "‹   " + value + "   ›", color))
            return pointer.x < Width - 182 ? 0 : pointer.x < Width - 105 ? -1 : 1;
        if (index != selected) return 0;
        if (confirm) return 1;
        if (Keyboard.current?.leftArrowKey.wasPressedThisFrame == true || Gamepad.current?.dpad.left.wasPressedThisFrame == true) return -1;
        if (Keyboard.current?.rightArrowKey.wasPressedThisFrame == true || Gamepad.current?.dpad.right.wasPressedThisFrame == true) return 1;
        return 0;
    }
    internal bool End()
    {
        for (int i = row; i < cells.Count; i++) cells[i].Surface.gameObject.SetActive(false);
        if (stringStrip != null) stringStrip.gameObject.SetActive(showStrings);
        if (tunerStrip != null) tunerStrip.gameObject.SetActive(showTuner);
        Place(navigation.rectTransform, 18, listTop + row * RowHeight + 3, Width - 36, 25);
        Place(panel.rectTransform, Left, Top, Width, listTop + 34 + row * RowHeight);
        return row > 0 && cells[0].Label.isActiveAndEnabled;
    }
}

