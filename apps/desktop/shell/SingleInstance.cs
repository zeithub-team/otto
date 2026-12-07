using System.IO.Pipes;

namespace Otto.Shell;

/// <summary>One otto per user: a second start asks the first to show its window and exits.</summary>
static class SingleInstance
{
    const string Pipe = "zeithub.otto.shell";
    static Mutex? _mutex;
    public static event Action? Activated;

    public static bool TryBecomeFirst()
    {
        _mutex = new Mutex(true, OperatingSystem.IsWindows() ? @"Local\zeithub.otto.shell" : "zeithub.otto.shell." + Environment.UserName, out var first);
        if (!first)
        {
            try { using var c = new NamedPipeClientStream(".", Pipe, PipeDirection.Out); c.Connect(1500); c.WriteByte(1); } catch { }
            return false;
        }
        _ = Task.Run(async () =>
        {
            while (true)
            {
                try
                {
                    using var s = new NamedPipeServerStream(Pipe, PipeDirection.In, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous);
                    await s.WaitForConnectionAsync();
                    Activated?.Invoke();
                }
                catch { await Task.Delay(1000); }
            }
        });
        return true;
    }
}
