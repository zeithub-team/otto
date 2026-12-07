using System.Net.Http.Json;
using System.Text.Json;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Interactivity;
using Avalonia.Media;
using Avalonia.Threading;
using Otto.Shell.Server;

namespace Otto.Shell;

/// <summary>grunner's tray card for otto: status, numbers, quick actions, recent projects.</summary>
public partial class TrayFlyout : Window
{
    Button OpenBtn => this.FindControl<Button>("OpenBtn")!;
    Avalonia.Controls.Shapes.Ellipse StatusDot => this.FindControl<Avalonia.Controls.Shapes.Ellipse>("StatusDot")!;
    TextBlock StatusLine => this.FindControl<TextBlock>("StatusLine")!;
    TextBlock ProjectsText => this.FindControl<TextBlock>("ProjectsText")!;
    TextBlock ProjectsLabel => this.FindControl<TextBlock>("ProjectsLabel")!;
    TextBlock ChatsText => this.FindControl<TextBlock>("ChatsText")!;
    TextBlock ChatsLabel => this.FindControl<TextBlock>("ChatsLabel")!;
    TextBlock AgentsText => this.FindControl<TextBlock>("AgentsText")!;
    TextBlock AgentsLabel => this.FindControl<TextBlock>("AgentsLabel")!;
    ToggleSwitch PhoneSwitch => this.FindControl<ToggleSwitch>("PhoneSwitch")!;
    TextBlock PhoneTitle => this.FindControl<TextBlock>("PhoneTitle")!;
    TextBlock PhoneLine => this.FindControl<TextBlock>("PhoneLine")!;
    TextBlock NewChatText => this.FindControl<TextBlock>("NewChatText")!;
    TextBlock DataText => this.FindControl<TextBlock>("DataText")!;
    TextBlock RestartText => this.FindControl<TextBlock>("RestartText")!;
    StackPanel RecentBox => this.FindControl<StackPanel>("RecentBox")!;
    TextBlock RecentLabel => this.FindControl<TextBlock>("RecentLabel")!;
    StackPanel RecentList => this.FindControl<StackPanel>("RecentList")!;
    Button QuitBtn => this.FindControl<Button>("QuitBtn")!;
    CheckBox AutoStartBox => this.FindControl<CheckBox>("AutoStartBox")!;
    void InitializeComponent() => Avalonia.Markup.Xaml.AvaloniaXamlLoader.Load(this);
    static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(3) };
    bool _loading, _syncing;

    public TrayFlyout()
    {
        InitializeComponent();
        OpenBtn.Content = Loc.T("Открыть", "Open");
        NewChatText.Text = Loc.T("Новый чат", "New chat");
        DataText.Text = Loc.T("Данные", "Data");
        RestartText.Text = Loc.T("Перезапуск", "Restart");
        QuitBtn.Content = Loc.T("Выход", "Quit");
        AutoStartBox.Content = Loc.T("Запуск с системой", "Start with the system");
        ProjectsLabel.Text = Loc.T("ПРОЕКТЫ", "PROJECTS");
        ChatsLabel.Text = Loc.T("ЧАТЫ", "CHATS");
        AgentsLabel.Text = Loc.T("АГЕНТЫ", "AGENTS");
        PhoneTitle.Text = Loc.T("Доступ с телефона", "Phone access");
        PhoneLine.Text = "—";
        RecentLabel.Text = Loc.T("НЕДАВНИЕ ЧАТЫ", "RECENT CHATS");
        Deactivated += (_, _) => Hide();
    }

    public void ShowNearTray()
    {
        AutoStartBox.IsChecked = AutoStart.Enabled;
        Show();
        Place();
        Dispatcher.UIThread.Post(Place, DispatcherPriority.Render); // again once the card has its height
        Activate();
        _ = RefreshAsync();
    }

    /// <summary>Bottom-right above the taskbar on Windows; top-right under the panel on Linux.</summary>
    void Place()
    {
        var screen = Screens.ScreenFromWindow(this) ?? Screens.Primary;
        if (screen == null) return;
        var area = screen.WorkingArea;
        var w = (int)(Bounds.Width * screen.Scaling);
        var h = (int)(Bounds.Height * screen.Scaling);
        Position = new PixelPoint(area.Right - w, OperatingSystem.IsWindows() ? Math.Max(area.Y, area.Bottom - h) : area.Y);
    }

    async Task RefreshAsync()
    {
        var app = App.Current;
        StatusLine.Text = app.Running ? $"{app.Status} · v{App.Version}" : app.Status;
        StatusDot.Fill = (IBrush)app.Resources[app.Running ? "Good" : "Muted"]!;
        if (_loading || app.Host == null) return;
        _loading = true;
        try
        {
            var projects = await Get("/api/projects/");
            if (projects is { ValueKind: JsonValueKind.Array } p)
            {
                ProjectsText.Text = p.GetArrayLength().ToString();
                var rows = new List<(string chat, string project, string when)>();
                var total = 0;
                foreach (var item in p.EnumerateArray().Take(8))
                {
                    var name = item.GetProperty("name").GetString() ?? "";
                    var chats = await Get($"/api/chats?project_id={item.GetProperty("id").GetInt32()}");
                    if (chats is not { ValueKind: JsonValueKind.Array } c) continue;
                    total += c.GetArrayLength();
                    foreach (var chat in c.EnumerateArray())
                        rows.Add((chat.TryGetProperty("title", out var t) ? t.ToString() : "", name,
                                  chat.TryGetProperty("updated_at", out var u) ? (u.ValueKind == JsonValueKind.Number ? DateTimeOffset.FromUnixTimeMilliseconds(u.GetInt64()).UtcDateTime.ToString("o") : u.ToString()) : ""));
                }
                ChatsText.Text = total.ToString();
                RecentList.Children.Clear();
                foreach (var r in rows.OrderByDescending(r => r.when).Take(5))
                {
                    var when = new TextBlock { Text = Ago(r.when), FontSize = 11, Foreground = (IBrush)app.Resources["Muted"]!, VerticalAlignment = Avalonia.Layout.VerticalAlignment.Center, Margin = new Thickness(8, 0, 0, 0) };
                    DockPanel.SetDock(when, Dock.Right);
                    var row = new Button { Classes = { "row" }, Content = new DockPanel { Children = {
                        when,
                        new StackPanel { Spacing = 1, Children = {
                            new TextBlock { Text = r.chat, FontSize = 13, TextTrimming = TextTrimming.CharacterEllipsis },
                            new TextBlock { Text = r.project, FontSize = 11, Foreground = (IBrush)app.Resources["Accent"]!, TextTrimming = TextTrimming.CharacterEllipsis },
                        } },
                    } } };
                    row.Click += (_, _) => App.Current.ShowWindow();
                    RecentList.Children.Add(row);
                }
                RecentBox.IsVisible = RecentList.Children.Count > 0;
                Dispatcher.UIThread.Post(Place, DispatcherPriority.Render);
            }
            var agents = await Get("/api/agents");
            AgentsText.Text = agents is { ValueKind: JsonValueKind.Array } a
                ? a.EnumerateArray().Count(x => x.TryGetProperty("running", out var r) && r.ValueKind == JsonValueKind.True
                                               || x.TryGetProperty("status", out var s) && s.GetString() == "running").ToString()
                : "0";
            var remote = await Get("/api/remote");
            _syncing = true;
            if (remote is { ValueKind: JsonValueKind.Object } r2)
            {
                var on = r2.TryGetProperty("enabled", out var en) && en.ValueKind == JsonValueKind.True;
                PhoneSwitch.IsChecked = on;
                var url = r2.TryGetProperty("urls", out var urls) && urls.GetArrayLength() > 0 ? urls[0].GetString() ?? "" : "";
                PhoneLine.Text = on ? (url.Length > 0 ? url.Split('?')[0] : Loc.T("включено", "on")) : Loc.T("выключено", "off");
            }
            _syncing = false;
        }
        catch (Exception exc) { File.AppendAllText(Path.Combine(App.DataDir, "shell.log"), $"{DateTime.Now:o} tray: {exc}{Environment.NewLine}"); }
        finally { _loading = false; }
    }

    static async Task<JsonElement?> Get(string path)
    {
        var host = App.Current.Host;
        if (host == null) return null;
        using var req = new HttpRequestMessage(HttpMethod.Get, $"http://127.0.0.1:{host.Port}{path}");
        req.Headers.Add(OttoHost.TokenHeader, App.Token);
        using var res = await Http.SendAsync(req);
        if (!res.IsSuccessStatusCode) return null;
        return await res.Content.ReadFromJsonAsync<JsonElement>();
    }

    static string Ago(string iso)
    {
        if (!DateTime.TryParse(iso, null, System.Globalization.DateTimeStyles.AssumeUniversal, out var t)) return "";
        var d = DateTime.UtcNow - t.ToUniversalTime();
        if (d.TotalMinutes < 1) return Loc.T("сейчас", "now");
        if (d.TotalHours < 1) return $"{(int)d.TotalMinutes} {Loc.T("мин", "min")}";
        if (d.TotalDays < 1) return $"{(int)d.TotalHours} {Loc.T("ч", "h")}";
        return $"{(int)d.TotalDays} {Loc.T("д", "d")}";
    }

    async void Phone_Changed(object? s, RoutedEventArgs e)
    {
        if (_syncing || App.Current.Host is not { } host) return;
        using var req = new HttpRequestMessage(HttpMethod.Put, $"http://127.0.0.1:{host.Port}/api/app-settings")
        { Content = JsonContent.Create(new { values = new Dictionary<string, object> { ["remote.enabled"] = PhoneSwitch.IsChecked == true } }) };
        req.Headers.Add(OttoHost.TokenHeader, App.Token);
        try { (await Http.SendAsync(req)).Dispose(); } catch { }
        await Task.Delay(400);
        _ = RefreshAsync();
    }

    void Open_Click(object? s, RoutedEventArgs e) => App.Current.ShowWindow();
    void NewChat_Click(object? s, RoutedEventArgs e) => App.Current.NewChat();
    void Data_Click(object? s, RoutedEventArgs e) { App.OpenFolder(App.DataDir); Hide(); }
    void Restart_Click(object? s, RoutedEventArgs e) => App.Current.Relaunch();
    void Quit_Click(object? s, RoutedEventArgs e) => App.Current.Quit();
    void AutoStart_Changed(object? s, RoutedEventArgs e) { if (IsVisible) AutoStart.Enabled = AutoStartBox.IsChecked == true; }
}
