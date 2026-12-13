using System.Collections.Concurrent;
using System.IO.Pipes;
using System.Security.Cryptography;
using System.Text;
using BepInEx;

namespace FeedForge.StageTour;

// Five request bytes: a four-bit change mask followed by guitar, bass, drums and vocals.
// Reply with the four saved percentages. Unity and ConfigFile access stay on the game thread.
internal static class MixConnection
{
    private static readonly ConcurrentQueue<(byte[] Data, TaskCompletionSource<byte[]> Reply)> pending = new();
    private static readonly CancellationTokenSource stopping = new();

    internal static void Start()
    {
        var directory = Path.Combine(Paths.GameRootPath, "FeedForge");
        if (File.Exists(Path.Combine(directory, ".unix-editor")))
        {
            _ = ServeFiles(directory, stopping.Token);
            return;
        }
        string root = Path.TrimEndingDirectorySeparator(Path.GetFullPath(Paths.GameRootPath)).ToLowerInvariant();
        string id = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(root))).ToLowerInvariant()[..24];
        _ = Serve("feedforge-stage-mix-" + id, stopping.Token);
    }
    internal static void Stop() => stopping.Cancel();

    private static async Task<byte[]> Dispatch(byte[] data, CancellationToken token)
    {
        if (data[0] > 15 || data.Skip(1).Any(v => v > 100)) throw new InvalidDataException("Invalid mixer request.");
        var reply = new TaskCompletionSource<byte[]>(TaskCreationOptions.RunContinuationsAsynchronously);
        using var cancel = token.Register(() => reply.TrySetCanceled());
        pending.Enqueue((data, reply));
        return await reply.Task.ConfigureAwait(false);
    }

    private static async Task ServeFiles(string dir, CancellationToken stop)
    {
        var active = Path.Combine(dir, ".mix-active");
        var request = Path.Combine(dir, ".mix-request");
        var response = Path.Combine(dir, ".mix-reply");
        long next = 0;
        try
        {
            await Task.Delay(1, stop).ConfigureAwait(false);
            File.Delete(request);
            File.Delete(active);
            using (File.Open(active, FileMode.CreateNew, FileAccess.Write)) { }
            while (!stop.IsCancellationRequested)
            {
                if (Environment.TickCount64 >= next)
                {
                    File.SetLastWriteTimeUtc(active, DateTime.UtcNow);
                    next = Environment.TickCount64 + 3000;
                }
                await Task.Delay(90, stop).ConfigureAwait(false);
                if (!File.Exists(request)) continue;
                try
                {
                    var info = new FileInfo(request);
                    if (info.Length != 21 || (DateTime.UtcNow - info.LastWriteTimeUtc).Duration().TotalSeconds > 4)
                    { File.Delete(request); continue; }
                    var packet = File.ReadAllBytes(request);
                    File.Delete(request);
                    if (packet.Length != 21) continue;
                    using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stop);
                    timeout.CancelAfter(TimeSpan.FromSeconds(3));
                    var levels = await Dispatch(packet[16..], timeout.Token);
                    var temp = response + "." + Guid.NewGuid().ToString("N");
                    try
                    {
                        File.WriteAllBytes(temp, packet[..16].Concat(levels).ToArray());
                        File.Move(temp, response, true);
                    }
                    finally { File.Delete(temp); }
                }
                catch (IOException) { /* A client can close or replace its request while we poll. */ }
                catch (InvalidDataException) { }
                catch (OperationCanceledException) when (!stop.IsCancellationRequested) { }
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception e) { Plugin.Logger.LogWarning("Desktop mixer: " + e.Message); }
        finally { try { File.Delete(active); } catch (IOException) { } }
    }
    private static async Task Serve(string name, CancellationToken stop)
    {
        while (!stop.IsCancellationRequested)
        {
            try
            {
                using var pipe = new NamedPipeServerStream(name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte,
                    PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
                await pipe.WaitForConnectionAsync(stop).ConfigureAwait(false);
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stop);
                timeout.CancelAfter(TimeSpan.FromSeconds(4));
                var data = new byte[5];
                for (int offset = 0; offset < data.Length;)
                {
                    int n = await pipe.ReadAsync(data.AsMemory(offset), timeout.Token);
                    if (n == 0) throw new EndOfStreamException();
                    offset += n;
                }
                if (data[0] > 15 || data.Skip(1).Any(v => v > 100)) continue;
                await pipe.WriteAsync(await Dispatch(data, timeout.Token), timeout.Token);
            }
            catch (OperationCanceledException) { }
            catch (IOException) { if (!stop.IsCancellationRequested) await Task.Delay(100).ConfigureAwait(false); }
            catch (Exception e) { Plugin.Logger.LogWarning("Live mixer connection: " + e.Message); return; }
        }
    }
    internal static void Update()
    {
        while (pending.TryDequeue(out var request))
        {
            if (request.Reply.Task.IsCompleted) continue;
            try
            {
                var levels = new byte[4];
                for (int i = 0; i < levels.Length; i++)
                {
                    if ((request.Data[0] & (1 << i)) != 0) InstrumentMix.Set(i, request.Data[i + 1]);
                    levels[i] = (byte)InstrumentMix.Level(i);
                }
                request.Reply.TrySetResult(levels);
            }
            catch (Exception e) { request.Reply.TrySetException(e); }
        }
    }
}
