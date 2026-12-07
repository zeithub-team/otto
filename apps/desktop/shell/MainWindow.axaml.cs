using Avalonia.Controls;
using Avalonia.Threading;

namespace Otto.Shell;

/// <summary>The app window: the system WebView (WebView2 / WebKitGTK) on otto's local server.</summary>
public partial class MainWindow : Window
{
    NativeWebView Web => this.FindControl<NativeWebView>("Web")!;
    StackPanel Splash => this.FindControl<StackPanel>("Splash")!;
    TextBlock SplashText => this.FindControl<TextBlock>("SplashText")!;
    ProgressBar SplashBar => this.FindControl<ProgressBar>("SplashBar")!;
    void InitializeComponent() => Avalonia.Markup.Xaml.AvaloniaXamlLoader.Load(this);
    string _origin = "";

    public MainWindow()
    {
        InitializeComponent();
        SplashText.Text = Loc.T("Запускаю сервер…", "Starting the server…");
        Web.NavigationCompleted += (_, _) => Dispatcher.UIThread.Post(() => { Splash.IsVisible = false; Web.IsVisible = true; });
        Web.NavigationStarted += (_, e) =>
        {
            var url = e.Request?.ToString() ?? "";
            if (_origin.Length == 0 || url.StartsWith(_origin, StringComparison.OrdinalIgnoreCase) || url.StartsWith("about:")) return;
            e.Cancel = true;
            App.OpenUrl(url);
        };
        Web.NewWindowRequested += (_, e) =>
        {
            e.Handled = true;
            var url = e.Request?.ToString() ?? "";
            // otto's own pages and local dev servers (the preview) open in an otto window
            if (url.StartsWith(_origin, StringComparison.OrdinalIgnoreCase) || IsLocal(url)) OpenChild(url);
            else App.OpenUrl(url);
        };
        Web.EnvironmentRequested += (_, a) =>
        {
            var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "zeithub.otto", "webview");
            // per-platform args types (WebView2 / WebKitGTK); set the profile folder by name
            void Set(string prop, string value) => a.GetType().GetProperty(prop)?.SetValue(a, value);
            Set("UserDataFolder", dir);
            Set("BaseDataDirectory", dir);
            Set("BaseCacheDirectory", Path.Combine(dir, "cache"));
        };
    }

    static bool IsLocal(string url) =>
        Uri.TryCreate(url, UriKind.Absolute, out var u) && (u.Host is "localhost" or "127.0.0.1" or "[::1]" || u.Host.EndsWith(".localhost"));

    readonly Dictionary<string, Window> _children = new();

    /// <summary>otto's own pop-ups (the documentation) get a window of their own, reused when open.</summary>
    void OpenChild(string url)
    {
        var key = new Uri(url).Query.Contains("docs=1") ? "docs" : url;
        if (_children.TryGetValue(key, out var open)) { open.Activate(); return; }
        var web = new NativeWebView();
        web.EnvironmentRequested += (_, a) =>
        {
            var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "zeithub.otto", "webview");
            a.GetType().GetProperty("UserDataFolder")?.SetValue(a, dir);
            a.GetType().GetProperty("BaseDataDirectory")?.SetValue(a, dir);
        };
        web.NavigationStarted += (_, e) =>
        {
            var u = e.Request?.ToString() ?? "";
            if (u.StartsWith(_origin, StringComparison.OrdinalIgnoreCase) || u.StartsWith("about:")) return;
            e.Cancel = true;
            App.OpenUrl(u);
        };
        var win = new Window { Title = "zeithub.otto", Width = 1120, Height = 820, Icon = Icon, Background = Background, Content = web, WindowStartupLocation = WindowStartupLocation.CenterOwner };
        win.Closed += (_, _) => _children.Remove(key);
        _children[key] = win;
        win.Show(this);
        web.Navigate(new Uri(url));
    }

    public void Open(string bootUrl)
    {
        _origin = new Uri(bootUrl).GetLeftPart(UriPartial.Authority);
        SplashText.Text = Loc.T("Открываю…", "Opening…");
        Web.Navigate(new Uri(bootUrl));
    }

    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool ReleaseCapture();
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, IntPtr l);

    /// <summary>The page's own title bar (window.ottoDesktop.windowControl).</summary>
    public void Control(string action)
    {
        switch (action)
        {
            case "min": WindowState = WindowState.Minimized; break;
            case "max": WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized; break;
            case "close": Close(); break;
            case "drag":
                if (OperatingSystem.IsWindows() && TryGetPlatformHandle()?.Handle is { } h)
                {
                    ReleaseCapture();
                    SendMessage(h, 0xA1 /* WM_NCLBUTTONDOWN */, (IntPtr)2 /* HTCAPTION */, IntPtr.Zero);
                }
                break;
        }
    }

    public void RunScript(string js) => _ = Web.InvokeScript(js);

    public void ShowError(string text)
    {
        Splash.IsVisible = true;
        Web.IsVisible = false;
        SplashBar.IsVisible = false;
        SplashText.Text = text;
        SplashText.Foreground = (Avalonia.Media.IBrush)App.Current.Resources["Bad"]!;
    }
}
