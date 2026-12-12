using Il2CppInterop.Runtime;
using TMPro;
using UnityEngine;
using UnityEngine.UI;
using UnityEngine.InputSystem;

namespace FeedForge.StageTour;

internal sealed class Overlay
{
    private readonly Canvas canvas;
    private readonly Image panel, captionPlate;
    private readonly TextMeshProUGUI heading, lyrics, upcoming, detail, context, navigation;
    private readonly List<(Image Surface, Image Stripe, TextMeshProUGUI Label, Image Cap, TextMeshProUGUI Value)> cells = new();
    private const float Width = 506, Left = 24, Top = 28, ListTop = 78, RowHeight = 32;
    private int row, selected;
    private bool confirm;
    private float scale;
    internal Overlay()
    {
        var root = new GameObject("FeedForge overlay", new[] { Il2CppType.Of<RectTransform>() });
        UnityEngine.Object.DontDestroyOnLoad(root);
        canvas = root.AddComponent<Canvas>(); canvas.renderMode = RenderMode.ScreenSpaceOverlay; canvas.sortingOrder = 32000;
        panel = Child("Menu background", root.transform).AddComponent<Image>();
        panel.color = new Color(.045f, .055f, .065f, .98f); panel.raycastTarget = false;
        heading = Label("FeedForge Stage Tour", panel.transform, 20); heading.text = "FeedForge Stage Tour";
        heading.fontStyle = FontStyles.Bold;
        context = Label("Current layout", panel.transform, 14);
        context.color = new Color(.66f, .77f, .82f);
        navigation = Label("Navigation", panel.transform, 13);
        navigation.color = context.color;
        navigation.text = "↑ ↓   Navigate       Enter   Select       Esc   Back";
        captionPlate = Child("Caption background", root.transform).AddComponent<Image>();
        captionPlate.color = new Color(.024f, .03f, .043f, .88f); captionPlate.raycastTarget = false;
        upcoming = Label("Phrase", captionPlate.transform, 26);
        lyrics = Label("Sung syllables", captionPlate.transform, 26);
        lyrics.alignment = upcoming.alignment = TextAlignmentOptions.Center;
        lyrics.fontStyle = upcoming.fontStyle = FontStyles.Bold;
        upcoming.color = new Color(.66f, .70f, .74f);
        heading.color = TextColor(Session.HeadingColor.Value);
        lyrics.color = TextColor(Session.LyricColor.Value);
        detail = Label("Library status", root.transform, 18);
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
        Place(heading.rectTransform, 18, 8, Width - 36, 38);
        Place(context.rectTransform, 19, 43, Width - 38, 30);
        string subtitle = status.Length == 0 ? "Game tools" : status;
        if (context.text != subtitle) context.text = subtitle;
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
        detail.gameObject.SetActive(!open && status.Length > 0);
        if (status.Length > 0) { Place(detail.rectTransform, 25, h - 62, w - 50, 42); if (detail.text != status) detail.text = status; }
        if (open)
        {
            var keys = Keyboard.current; var pad = Gamepad.current;
            int total = Math.Max(1, row);
            if (keys?.downArrowKey.wasPressedThisFrame == true || pad?.dpad.down.wasPressedThisFrame == true) selected = (selected + 1) % total;
            if (keys?.upArrowKey.wasPressedThisFrame == true || pad?.dpad.up.wasPressedThisFrame == true) selected = (selected + total - 1) % total;
            confirm = keys?.enterKey.wasPressedThisFrame == true || pad?.buttonSouth.wasPressedThisFrame == true;
        }
        row = 0;
    }
    internal void Title(string title) { if (heading.text != title) heading.text = title; }
    internal Color LyricTint => lyrics.color;
    internal Color HeadingTint => heading.color;
    internal string MenuText => string.Join(" ", cells.Take(row).Select(c => c.Label.text + " " + c.Value.text));
    internal void ResetSelection() { selected = 0; confirm = false; }
    internal void Line(string text)
    {
        DrawRow(text, "", "", false);
    }
    private void DrawRow(string name, string value, string lane, bool selectable)
    {
        int i = row++;
        if (i == cells.Count)
        {
            Image Box(string title, Transform parent)
            {
                var image = Child(title, parent).AddComponent<Image>(); image.raycastTarget = false; return image;
            }
            var surface = Box("Option", panel.transform);
            var stripe = Box("Lane", surface.transform);
            var label = Label("Action", surface.transform, 16);
            var cap = Box("Binding", surface.transform);
            var key = Label("Value", cap.transform, 15); key.alignment = TextAlignmentOptions.Center;
            Place(surface.rectTransform, 10, ListTop + i * RowHeight, Width - 20, RowHeight - 2);
            Place(stripe.rectTransform, 0, 4, 4, RowHeight - 10);
            Place(cap.rectTransform, Width - 194, 3, 155, RowHeight - 8);
            Place(key.rectTransform, 2, 0, 151, RowHeight - 8);
            cells.Add((surface,stripe,label,cap,key));
        }
        var cell = cells[i];
        bool active = selectable && selected == i;
        cell.Surface.gameObject.SetActive(true);
        cell.Surface.color = active ? new Color(.16f,.24f,.28f) : new Color(.095f,.11f,.13f);
        cell.Stripe.color = lane.Length > 0 ? TextColor(lane) : active ? TextColor("#BCE7F7") : Color.clear;
        cell.Cap.gameObject.SetActive(value.Length > 0);
        cell.Cap.color = new Color(.18f,.21f,.24f);
        Place(cell.Label.rectTransform, 13, 0, value.Length > 0 ? Width - 210 : Width - 51, RowHeight - 2);
        if (cell.Label.text != name) cell.Label.text = name;
        if (cell.Value.text != value) cell.Value.text = value;
    }
    internal bool Option(string name, bool confirmWithDevice = true, string value = "", string lane = "")
    {
        int i = row;
        DrawRow(name, value, lane, true);
        if (confirmWithDevice && confirm && i == selected) return true;
        if (Mouse.current == null || !Mouse.current.leftButton.wasPressedThisFrame) return false;
        var pt = Mouse.current.position.ReadValue();
        float x = pt.x / scale, y = (Screen.height - pt.y) / scale;
        bool hit = x >= Left + 10 && x < Left + Width - 10 && y >= Top + ListTop + i * RowHeight && y < Top + ListTop + (i + 1) * RowHeight;
        if (hit) selected = i;
        return hit;
    }
    internal int Level(string name,int value, string unit = "%")
    {
        int index = row;
        if (Option(name, false, "−     " + value + unit + "     +"))
            return Mouse.current.position.ReadValue().x / scale < Left + Width - 110 ? -5 : 5;
        if (index != selected) return 0;
        if (Keyboard.current?.leftArrowKey.wasPressedThisFrame == true || Gamepad.current?.dpad.left.wasPressedThisFrame == true) return -5;
        if (Keyboard.current?.rightArrowKey.wasPressedThisFrame == true || Gamepad.current?.dpad.right.wasPressedThisFrame == true) return 5;
        return 0;
    }
    internal bool End()
    {
        for (int i = row; i < cells.Count; i++) cells[i].Surface.gameObject.SetActive(false);
        Place(navigation.rectTransform, 18, ListTop + row * RowHeight + 3, Width - 36, 25);
        Place(panel.rectTransform, Left, Top, Width, ListTop + 34 + row * RowHeight);
        return row > 0 && cells[0].Label.isActiveAndEnabled;
    }
}

