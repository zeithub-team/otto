using System.Diagnostics;
using System.Net;
using System.Net.Sockets;

namespace Otto.Shell;

/// <summary>
/// The Node part of otto's server (dist/host/node-host.js), run until the C# port is finished
/// (docs/csharp-server.md). Listens on a private port; the C# server forwards to it.
/// </summary>
sealed class NodeServer : IDisposable
{
    Process? _p;
    public int Port { get; private set; }
    public event Action<string>? Stopped;

    public async Task StartAsync(string appDir, string dataDir, string token, string version)
    {
        Port = FreePort();
        var exe = Path.Combine(AppContext.BaseDirectory, "runtime", OperatingSystem.IsWindows() ? "node.exe" : "node");
        var psi = new ProcessStartInfo(File.Exists(exe) ? exe : "node")
        {
            UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = appDir,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
        };
        psi.ArgumentList.Add(Path.Combine(appDir, "dist", "host", "node-host.js"));
        psi.Environment["OTTO_SESSION_TOKEN"] = token;
        psi.Environment["OTTO_DATA"] = dataDir;
        psi.Environment["OTTO_APP"] = appDir;
        psi.Environment["OTTO_APP_VERSION"] = version;
        psi.Environment["OTTO_PORT"] = Port.ToString();
        psi.Environment["OTTO_FIXED_PORT"] = "1";
        var ready = new TaskCompletionSource();
        var errors = new System.Text.StringBuilder();
        _p = Process.Start(psi) ?? throw new InvalidOperationException("node did not start");
        if (OperatingSystem.IsWindows()) ChildJob.Attach(_p);
        _p.OutputDataReceived += (_, e) => { if (e.Data?.StartsWith("OTTO_READY ") == true) { Port = int.Parse(e.Data[11..]); ready.TrySetResult(); } };
        _p.ErrorDataReceived += (_, e) => { if (e.Data != null && errors.Length < 4000) errors.AppendLine(e.Data); };
        _p.EnableRaisingEvents = true;
        _p.Exited += (_, _) =>
        {
            var why = errors.ToString().Split('\n').FirstOrDefault(l => l.Contains("OTTO_FAILED") || l.Contains("Error"))?.Trim() ?? "server exited";
            ready.TrySetException(new Exception(why));
            Stopped?.Invoke(why);
        };
        _p.BeginOutputReadLine();
        _p.BeginErrorReadLine();
        await ready.Task.WaitAsync(TimeSpan.FromSeconds(60));
    }

    static int FreePort()
    {
        var l = new TcpListener(IPAddress.Loopback, 0);
        l.Start();
        var port = ((IPEndPoint)l.LocalEndpoint).Port;
        l.Stop();
        return port;
    }

    public void Dispose()
    {
        if (_p == null) return;
        try { _p.StandardInput.Close(); } catch { }
        try { if (!_p.HasExited && !_p.WaitForExit(4000)) _p.Kill(true); } catch { }
    }
}
