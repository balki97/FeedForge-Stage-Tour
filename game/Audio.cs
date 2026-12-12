using System.Collections.Concurrent;
using System.Runtime.InteropServices;
using FMOD;
using FMOD.Studio;
using FMODUnity;
using RebirthClient.Common.Audio;

namespace FeedForge.StageTour;

// FMOD invokes programmer-instrument callbacks on its mixer thread. Keep Unity
// and IL2CPP calls on the game thread and transfer only native FMOD sound handles.
internal static class LocalAudio
{
    private const string Fmod = "fmodstudio";
    [UnmanagedFunctionPointer(CallingConvention.Winapi)]
    private delegate int EventCallback(EVENT_CALLBACK_TYPE type, IntPtr instance, IntPtr properties);
    [DllImport(Fmod)] private static extern int FMOD_Studio_EventInstance_SetCallback(IntPtr instance, EventCallback callback, EVENT_CALLBACK_TYPE mask);
    [DllImport(Fmod)] private static extern int FMOD_Sound_Release(IntPtr sound);
    private static readonly ConcurrentDictionary<IntPtr, Dictionary<string, IntPtr>> Streams = new();
    private static readonly EventCallback Callback = OnEvent;
    private static readonly bool verify = Environment.GetEnvironmentVariable("FEEDFORGE_VERIFY_LOCAL_SONGS") == "1";
    private static readonly ConcurrentDictionary<IntPtr, ConcurrentDictionary<string, byte>> routed = new();
    internal static string[] RoutedSlots(IntPtr instance) => routed.TryGetValue(instance, out var slots) ? slots.Keys.ToArray() : Array.Empty<string>();
    private static int OnEvent(EVENT_CALLBACK_TYPE type, IntPtr instance, IntPtr data)
    {
        try
        {
            if (type == EVENT_CALLBACK_TYPE.DESTROYED)
            {
                if (verify) routed.TryRemove(instance, out _);
                if (Streams.TryRemove(instance, out var owned)) foreach (var sound in owned.Values) FMOD_Sound_Release(sound);
            }
            else if (type == EVENT_CALLBACK_TYPE.CREATE_PROGRAMMER_SOUND && Streams.TryGetValue(instance, out var handles))
            {
                var slot = Marshal.PtrToStringUTF8(Marshal.ReadIntPtr(data));
                if (slot != null && handles.TryGetValue(slot, out var sound))
                {
                    if (verify) routed.GetOrAdd(instance, _ => new()).TryAdd(slot, 0);
                    Marshal.WriteIntPtr(data, IntPtr.Size, sound);
                    Marshal.WriteInt32(data, 2 * IntPtr.Size, -1);
                }
            }
            return 0;
        }
        catch { return (int)RESULT.ERR_INTERNAL; }
    }
    private static void Check(RESULT r) { if (r != RESULT.OK) throw new IOException("FMOD " + r); }
    internal static SongAudio Create(LocalSong song, float speed)
    {
        var core = RuntimeManager.CoreSystem;
        var description = RuntimeManager.GetEventDescription("event:/Music/SongInstance");
        Check(description.createInstance(out var instance));
        var sounds = new Dictionary<string, IntPtr>(StringComparer.OrdinalIgnoreCase);
        int length = song.LengthMs;
        bool attached = false;
        try
        {
            foreach (var stem in song.Stems)
            {
                Check(core.createStream(stem.Value, MODE._2D | MODE.LOOP_OFF, out var sound));
                sounds.Add(stem.Key, sound.handle);
                Check(sound.getLength(out var ms, TIMEUNIT.MS)); length = Math.Max(length, checked((int)ms));
            }
            if (!Streams.TryAdd(instance.handle, sounds)) throw new InvalidOperationException("Duplicate audio instance");
            Check((RESULT)FMOD_Studio_EventInstance_SetCallback(instance.handle, Callback, EVENT_CALLBACK_TYPE.CREATE_PROGRAMMER_SOUND | EVENT_CALLBACK_TYPE.DESTROYED));
            attached = true;
            Check(instance.setPaused(true));
            Check(instance.start());
            return new SongAudio(instance, song.Name, length, speed);
        }
        catch
        {
            if (!attached) { Streams.TryRemove(instance.handle, out _); foreach (var h in sounds.Values) FMOD_Sound_Release(h); }
            instance.release(); throw;
        }
    }
}

