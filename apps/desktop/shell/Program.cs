using Avalonia;

namespace Otto.Shell;

static class Program
{
    [STAThread]
    public static void Main(string[] args)
    {
        if (!SingleInstance.TryBecomeFirst()) return; // the running otto shows its window
        BuildAvaloniaApp().StartWithClassicDesktopLifetime(args, Avalonia.Controls.ShutdownMode.OnExplicitShutdown);
    }

    public static AppBuilder BuildAvaloniaApp() => AppBuilder.Configure<App>().UsePlatformDetect();
}
