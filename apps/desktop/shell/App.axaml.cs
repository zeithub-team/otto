using System.Diagnostics;
using System.Security.Cryptography;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Markup.Xaml;
using Avalonia.Media.Imaging;
using Avalonia.Platform;
using Avalonia.Threading;
using Otto.Shell.Server;

namespace Otto.Shell;

/// <summary>
/// Starts otto: the Node part (until ported), the C# server in this process, the window and the tray
/// icon with grunner's flyout. Closing the window hides it; only Quit ends the app.
/// </summary>
public partial class App : Application, IShellBridge
{
    public static readonly string DataDir = Environment.GetEnvironmentVariable("OTTO_DATA")
        ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "@otto", "desktop");
    public static readonly string AppDir = Environment.GetEnvironmentVariable("OTTO_APP") ?? Path.Combine(AppContext.BaseDirectory, "app");
    public static readonly string Version = typeof(App).Assembly.GetName().Version?.ToString(3) ?? "0.0.0";
    public static string Token { get; } = Convert.ToHexString(RandomNumberGenerator.GetBytes(24)).ToLowerInvariant();

    public static new App Current => (App)Application.Current!;
    public OttoHost? Host { get; private set; }
    public string Status { get; private set; } = Loc.T("Запускается…", "Starting…");
    public bool Running { get; private set; }

    readonly NodeServer _node = new();
    MainWindow? _window;
    TrayFlyout? _flyout;
    TrayIcon? _tray;
    bool _quitting;

    public override void Initialize() => AvaloniaXamlLoader.Load(this);

    public override void OnFrameworkInitializationCompleted()
    {
        if (ApplicationLifetime is IClassicDesktopStyleApplicationLifetime desktop)
        {
            _window = new MainWindow();
            _window.Closing += (_, e) => { if (!_quitting) { e.Cancel = true; _window.Hide(); HintOnce(); } };
            if (!(desktop.Args ?? []).Contains("--hidden")) _window.Show();
            SetupTray();
            SingleInstance.Activated += () => Dispatcher.UIThread.Post(ShowWindow);
            _ = StartAsync();
        }
        base.OnFrameworkInitializationCompleted();
    }

    async Task StartAsync()
    {
        try
        {
            Directory.CreateDirectory(DataDir);
            _node.Stopped += why => Dispatcher.UIThread.Post(() => { if (!_quitting) { Running = false; Status = Loc.T("Сервер остановился", "Server stopped"); _window?.ShowError(Loc.T("Сервер otto остановился: ", "otto's server stopped: ") + why); } });
            await _node.StartAsync(AppDir, DataDir, Token, Version);
            Host = await OttoHost.StartAsync(new HostOptions(Token, PreferredPort(), _node.Port, DataDir, AppDir, Version, this));
            Running = true;
            Status = Loc.T("Работает", "Running");
            if (Environment.GetEnvironmentVariable("OTTO_PRINT_BOOT") == "1") Console.WriteLine("BOOT " + Host.BootUrl);
            _window!.Open(Host.BootUrl);
            Updater.Changed += u => Dispatcher.UIThread.Post(() => { if (_tray != null) _tray.ToolTipText = u.Available ? $"zeithub.otto — {Loc.T("доступна", "available")} v{u.Latest}" : "zeithub.otto"; });
            Updater.Start();
            if (Environment.GetEnvironmentVariable("OTTO_SHOW_PANEL") == "1") ToggleFlyout(); // screenshots / testing
        }
        catch (Exception exc)
        {
            Status = Loc.T("Ошибка запуска", "Failed to start");
            _window?.ShowError(Loc.T("Не удалось запустить otto: ", "otto could not start: ") + exc.Message);
            _window?.Show();
        }
    }

    static int PreferredPort()
    {
        if (int.TryParse(Environment.GetEnvironmentVariable("OTTO_PORT"), out var p)) return p;
        try
        {
            using var doc = System.Text.Json.JsonDocument.Parse(File.ReadAllText(Path.Combine(DataDir, "config.json")));
            if (doc.RootElement.TryGetProperty("server.port", out var v) && v.TryGetInt32(out var port)) return port;
        }
        catch { }
        return 43117; // the UI's origin (and its localStorage) stays the same
    }

    // ------------------------------------------------------------------ tray

    void SetupTray()
    {
        using var icon = AssetLoader.Open(new Uri("avares://zeithub.otto/Assets/icon.ico"));
        _tray = new TrayIcon { Icon = new WindowIcon(icon), ToolTipText = "zeithub.otto", IsVisible = true };
        _tray.Clicked += (_, _) => ToggleFlyout();
        // right click opens the same card as left click (it has quit, restart and the data folder);
        // the menu stays empty, so only its Opening event is used
        var menu = new NativeMenu();
        menu.Opening += (_, _) => Dispatcher.UIThread.Post(ToggleFlyout);
        _tray.Menu = menu;
        TrayIcon.SetIcons(this, [_tray]);
    }

    void ToggleFlyout()
    {
        if (_flyout is { IsVisible: true }) { _flyout.Hide(); return; }
        _flyout ??= new TrayFlyout();
        _flyout.ShowNearTray();
    }

    bool _hinted;
    void HintOnce()
    {
        if (_hinted) return;
        _hinted = true;
        ToggleFlyout(); // grunner shows its card the first time it goes to the tray
    }

    public void ShowWindow()
    {
        if (_window == null) return;
        _window.Show();
        if (_window.WindowState == WindowState.Minimized) _window.WindowState = WindowState.Normal;
        _window.Activate();
        _flyout?.Hide();
    }

    public void NewChat()
    {
        ShowWindow();
        _window?.RunScript("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true }))");
    }

    public static void OpenFolder(string path)
    {
        try
        {
            if (OperatingSystem.IsWindows()) Process.Start(new ProcessStartInfo("explorer.exe", $"\"{path}\"") { UseShellExecute = true });
            else Process.Start(new ProcessStartInfo("xdg-open", path) { UseShellExecute = false });
        }
        catch { }
    }

    public static void OpenUrl(string url)
    {
        if (!(url.StartsWith("http://") || url.StartsWith("https://") || url.StartsWith("mailto:"))) return;
        try
        {
            if (OperatingSystem.IsWindows()) Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            else Process.Start(new ProcessStartInfo("xdg-open", url) { UseShellExecute = false });
        }
        catch { }
    }

    // ------------------------------------------------------------------ bridge (window.ottoDesktop)

    public string RevealPath(string path)
    {
        if (string.IsNullOrWhiteSpace(path) || !(Directory.Exists(path) || File.Exists(path))) return "invalid path";
        OpenFolder(path);
        return "";
    }

    public void Relaunch() => Dispatcher.UIThread.Post(() =>
    {
        Shutdown();
        Process.Start(new ProcessStartInfo(Environment.ProcessPath!) { UseShellExecute = false });
        Environment.Exit(0);
    });

    public void WindowControl(string action) => Dispatcher.UIThread.Post(() => _window?.Control(action));

    public void Quit() => Dispatcher.UIThread.Post(() => { Shutdown(); Environment.Exit(0); });

    void Shutdown()
    {
        _quitting = true;
        if (_tray != null) _tray.IsVisible = false;
        try { Host?.DisposeAsync().AsTask().Wait(3000); } catch { }
        _node.Dispose();
    }
}
