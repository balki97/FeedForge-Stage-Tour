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
        string root = Path.TrimEndingDirectorySeparator(Path.GetFullPath(Paths.GameRootPath)).ToLowerInvariant();
        string id = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(root))).ToLowerInvariant()[..24];
        _ = Serve("feedforge-stage-mix-" + id, stopping.Token);
    }
    internal static void Stop() => stopping.Cancel();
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
                var reply = new TaskCompletionSource<byte[]>(TaskCreationOptions.RunContinuationsAsynchronously);
                using var cancel = timeout.Token.Register(() => reply.TrySetCanceled());
                pending.Enqueue((data, reply));
                await pipe.WriteAsync(await reply.Task, timeout.Token);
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
