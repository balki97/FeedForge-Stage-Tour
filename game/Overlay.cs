using Il2CppInterop.Runtime;
using TMPro;
using UnityEngine;
using UnityEngine.UI;
using UnityEngine.InputSystem;

namespace FeedForge.StageTour;

internal sealed class Overlay
{
    private readonly Canvas canvas;
    private readonly Image panel;
    private readonly TextMeshProUGUI heading, menu, lyrics, detail;
    private int row, selected;
    private bool confirm;
    private float scale;
    internal Overlay()
    {
        var root = new GameObject("FeedForge overlay", new[] { Il2CppType.Of<RectTransform>() });
        UnityEngine.Object.DontDestroyOnLoad(root);
        canvas = root.AddComponent<Canvas>(); canvas.renderMode = RenderMode.ScreenSpaceOverlay; canvas.sortingOrder = 32000;
        GameObject Child(string name, Transform parent)
        {
            var item = new GameObject(name, new[] { Il2CppType.Of<RectTransform>() });
            item.transform.SetParent(parent, false); return item;
        }
        panel = Child("Menu background", root.transform).AddComponent<Image>();
        panel.color = new Color(.045f, .055f, .065f, .98f); panel.raycastTarget = false;
        TextMeshProUGUI Label(string name, Transform parent, int size)
        {
            var t = Child(name, parent).AddComponent<TextMeshProUGUI>(); t.fontSize = size; t.richText = false; t.raycastTarget = false;
            t.color = Color.white; t.alignment = TextAlignmentOptions.MidlineLeft; return t;
        }
        heading = Label("FeedForge Stage Tour", panel.transform, 20); heading.text = "FeedForge Stage Tour";
        menu = Label("Options", panel.transform, 17); menu.alignment = TextAlignmentOptions.TopLeft;
        lyrics = Label("Lyrics", root.transform, 26); lyrics.alignment = TextAlignmentOptions.Center;
        heading.color = TextColor(Session.HeadingColor.Value);
        lyrics.color = TextColor(Session.LyricColor.Value);
        detail = Label("Library status", root.transform, 18);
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
    internal void Begin(bool open, string words, int size, int x, int y, string status)
    {
        scale = Math.Clamp(Screen.height / 640f, .55f, 1.2f);
        canvas.scaleFactor = scale;
        float w = Screen.width / scale, h = Screen.height / scale;
        panel.gameObject.SetActive(open);
        Place(heading.rectTransform, 14, 4, 355, 36);
        Place(menu.rectTransform, 14, 45, 360, 505);
        lyrics.gameObject.SetActive(words.Length > 0);
        if (words.Length > 0) { Place(lyrics.rectTransform, w * x / 100f, h * y / 100f, w, 75); lyrics.fontSize = size; if (lyrics.text != words) lyrics.text = words; }
        detail.gameObject.SetActive(status.Length > 0);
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
    private readonly List<string> rows = new();
    internal void Title(string title) { if (heading.text != title) heading.text = title; }
    internal Color LyricTint => lyrics.color;
    internal Color HeadingTint => heading.color;
    internal string MenuText => menu.text;
    internal void ResetSelection() { selected = 0; confirm = false; }
    internal void Line(string text)
    {
        if (row == 0) rows.Clear();
        row++;
        rows.Add(text);
    }
    internal bool Option(string name, bool confirmWithDevice = true)
    {
        if (row == 0) rows.Clear();
        int i = row++;
        rows.Add(i == selected ? "<color=#BCE7F7>›  " + name + "</color>" : "    " + name);
        if (confirmWithDevice && confirm && i == selected) return true;
        if (Mouse.current == null || !Mouse.current.leftButton.wasPressedThisFrame) return false;
        var pt = Mouse.current.position.ReadValue();
        float x = pt.x / scale, y = (Screen.height - pt.y) / scale;
        return x >= 27 && x < 397 && y >= 70 + i * 27 && y < 70 + (i + 1) * 27;
    }
    internal int Level(string name,int value)
    {
        int index = row;
        if (Option("<pos=24>−<pos=65>" + name + "<pos=196>" + value + "%<pos=308>+",false))
            return Mouse.current.position.ReadValue().x / scale < 210 ? -5 : 5;
        if (index != selected) return 0;
        if (Keyboard.current?.leftArrowKey.wasPressedThisFrame == true || Gamepad.current?.dpad.left.wasPressedThisFrame == true) return -5;
        if (Keyboard.current?.rightArrowKey.wasPressedThisFrame == true || Gamepad.current?.dpad.right.wasPressedThisFrame == true) return 5;
        return 0;
    }
    internal bool End()
    {
        Place(panel.rectTransform, 18, 25, 385, 58 + row * 27);
        var text = "<line-height=27px>" + string.Join("\n", rows) + "</line-height>";
        menu.richText = true;
        if (menu.text != text) menu.text = text;
        return menu.isActiveAndEnabled && menu.textInfo != null && menu.textInfo.characterCount > 0;
    }
}

