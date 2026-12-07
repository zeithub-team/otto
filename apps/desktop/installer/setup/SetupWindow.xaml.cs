using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Threading;
using Microsoft.Win32;

namespace OttoSetup;

/// <summary>
/// Installs zeithub.otto per user into %LOCALAPPDATA%\Programs\zeithub.otto (where the old NSIS
/// installer put it), and writes %APPDATA%\zeithub.otto\setup.json with the chosen stack, UI language
/// and color scheme, which the app applies on first launch (src/server/setup.ts).
/// An existing install is updated in place: the stack and look steps are skipped and settings kept.
/// </summary>
public partial class SetupWindow : Window
{
    record SlideData(string Icon, string Title, string Text, string[] Tags);
    record Profile(string Name, string[] Tools);
    record Theme(string Id, string Name, string Bg, string Accent);

    readonly SlideData[] _slides =
    {
        new("", "An agent that gets work done", "Writes and edits code, runs commands and checks pages in a real browser. Big jobs go stage by stage on the task board.", new[] { "Chat", "Tasks", "Agents", "Schedule" }),
        new("", "Local and cloud models", "Ollama on your computer, cloud APIs, or Claude and Codex on your subscription — in one window.", new[] { "Ollama", "Claude", "Codex", "API" }),
        new("", "Editor, preview and Git", "File tree, editor with search, app preview in a phone frame and Git accounts.", new[] { "Editor", "Preview", "Git", "PR and CI" }),
        new("", "Databases, SSH and services", "Data, SSH/SFTP, Docker, PHP versions and project services — no extra apps.", new[] { "Postgres", "MySQL", "SSH", "Docker" }),
        new("", "Remembers your project", "Instructions from OTTO.md, memory across chats and project hooks.", new[] { "OTTO.md", "Memory", "Hooks" }),
    };

    static readonly Profile[] Profiles =
    {
        new("Web (JS / TS)", new[] { "node", "git", "ollama", "docker" }),
        new("PHP / Laravel", new[] { "node", "php", "git", "ollama", "docker" }),
        new("Python", new[] { "python", "git", "ollama", "docker" }),
        new("Go / Rust", new[] { "go", "rust", "git", "ollama", "docker" }),
        new("Java / .NET", new[] { "java", "dotnet", "git", "ollama", "docker" }),
        new("Nothing", Array.Empty<string>()),
    };

    static readonly (string Id, string Name)[] LangTools =
    {
        ("node", "JavaScript / TypeScript"), ("python", "Python"), ("php", "PHP (Laravel)"), ("go", "Go"),
        ("rust", "Rust"), ("java", "Java (JDK)"), ("dotnet", "C# / .NET"),
    };

    static readonly (string Id, string Name)[] OtherTools =
    {
        ("git", "Git"), ("gh", "GitHub CLI"), ("ollama", "Ollama — local models"), ("docker", "Docker Desktop"),
    };

    static readonly (string Id, string Name)[] Locales =
    {
        ("ru", "Русский"), ("en", "English"), ("az", "Azərbaycanca"), ("ge", "ქართული"), ("it", "Italiano"), ("sp", "Español"),
    };

    static readonly Theme[] Themes =
    {
        new("emerald", "Emerald", "#0d1117", "#00f5a0"), new("ocean", "Ocean", "#0d1424", "#38bdf8"),
        new("violet", "Violet", "#140d1f", "#c084fc"), new("amber", "Amber", "#17130c", "#fbbf24"),
        new("light", "Light", "#f4f6f8", "#0a7d59"), new("dracula", "Dracula", "#282a36", "#bd93f9"),
        new("nord", "Nord", "#2e3440", "#88c0d0"), new("tokyo", "Tokyo Night", "#1a1b26", "#7aa2f7"),
        new("onedark", "One Dark", "#282c34", "#61afef"), new("gruvbox", "Gruvbox", "#282828", "#fabd2f"),
        new("catppuccin", "Catppuccin", "#1e1e2e", "#cba6f7"), new("solarized", "Solarized Dark", "#002b36", "#2aa198"),
        new("solarized-light", "Solarized Light", "#fdf6e3", "#1f6fa8"),
    };

    public const string ExeName = "zeithub.otto.exe";
    public const string UninstallerName = "Uninstall zeithub.otto.exe";
    public const string RegKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\zeithub.otto";

    readonly Dictionary<string, CheckBox> _tools = new();
    readonly DispatcherTimer _timer = new() { Interval = TimeSpan.FromSeconds(5) };
    readonly string _setupJson = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "zeithub.otto", "setup.json");
    readonly bool _updating;
    string _dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "zeithub.otto");
    string _locale = "ru";
    string _theme = "emerald";
    int _slide;
    int _step; // 0 stack, 1 look, 2 options, 3 installing, 4 done

    static string Version => Assembly.GetExecutingAssembly().GetName().Version is { } v ? $"{v.Major}.{v.Minor}.{v.Build}" : "";

    public SetupWindow()
    {
        InitializeComponent();
        VersionText.Text = $"version {Version} · zeithub.team";
        _updating = File.Exists(Path.Combine(_dir, ExeName)) || File.Exists(_setupJson);
        PathText.Text = _dir;

        // stack
        for (int i = 0; i < Profiles.Length; i++)
        {
            var p = Profiles[i];
            var rb = new RadioButton { Content = p.Name, GroupName = "profile", Style = (Style)FindResource("Choice"), IsChecked = i == 0 };
            rb.Checked += (_, _) => { foreach (var (id, box) in _tools) box.IsChecked = p.Tools.Contains(id); };
            ProfilesPanel.Children.Add(rb);
        }
        foreach (var (id, name) in LangTools) Langs.Children.Add(_tools[id] = new CheckBox { Content = name, Style = (Style)FindResource("Chip") });
        foreach (var (id, name) in OtherTools) Tools.Children.Add(_tools[id] = new CheckBox { Content = name, Style = (Style)FindResource("Chip") });
        foreach (var (id, box) in _tools) box.IsChecked = Profiles[0].Tools.Contains(id);

        // look
        foreach (var (id, name) in Locales)
        {
            var rb = new RadioButton { Content = name, GroupName = "locale", Style = (Style)FindResource("Choice"), IsChecked = id == _locale };
            rb.Checked += (_, _) => _locale = id;
            LocalesPanel.Children.Add(rb);
        }
        foreach (var t in Themes)
        {
            var swatch = new StackPanel { Orientation = Orientation.Horizontal };
            swatch.Children.Add(new Border { Width = 18, Height = 18, CornerRadius = new CornerRadius(5), Margin = new Thickness(0, 0, 8, 0), Background = Brush(t.Bg), BorderBrush = Brush(t.Accent), BorderThickness = new Thickness(3, 0, 0, 0) });
            swatch.Children.Add(new TextBlock { Text = t.Name, VerticalAlignment = VerticalAlignment.Center });
            var rb = new RadioButton { Content = swatch, GroupName = "theme", Style = (Style)FindResource("Choice"), IsChecked = t.Id == _theme };
            rb.Checked += (_, _) => _theme = t.Id;
            ThemesPanel.Children.Add(rb);
        }

        for (int i = 0; i < _slides.Length; i++)
        {
            int idx = i;
            var dot = new Border { Height = 6, Width = 6, CornerRadius = new CornerRadius(3), Margin = new Thickness(0, 0, 8, 0), Cursor = Cursors.Hand };
            dot.MouseLeftButtonDown += (_, e) => { e.Handled = true; ShowSlide(idx); _timer.Stop(); _timer.Start(); };
            Dots.Children.Add(dot);
        }
        ShowSlide(0, animate: false);
        _timer.Tick += (_, _) => ShowSlide((_slide + 1) % _slides.Length);
        _timer.Start();

        // an update keeps the stack and look the user chose before
        GoTo(_updating ? 2 : 0);
    }

    static SolidColorBrush Brush(string hex) => new((Color)ColorConverter.ConvertFromString(hex));

    void GoTo(int step)
    {
        _step = step;
        StackStep.Visibility = step == 0 ? Visibility.Visible : Visibility.Collapsed;
        LookPanel.Visibility = step == 1 ? Visibility.Visible : Visibility.Collapsed;
        OptionsPanel.Visibility = step == 2 ? Visibility.Visible : Visibility.Collapsed;
        ProgressPanel.Visibility = step >= 3 ? Visibility.Visible : Visibility.Collapsed;
        BackBtn.Visibility = (step == 1 || (step == 2 && !_updating)) ? Visibility.Visible : Visibility.Collapsed;
        (StepTitle.Text, StepHint.Text, MainBtn.Content) = step switch
        {
            0 => ("Your dev stack", "otto installs what you pick on first launch. Later: Services → Tools.", (object)"Next"),
            1 => ("Appearance", "Interface language and color scheme. You can change them in Settings.", "Next"),
            2 => (_updating ? "Update otto" : "Where to install", _updating ? "otto is already installed: the app is updated, your settings and projects stay." : "No administrator rights needed.", _updating ? "Update" : "Install"),
            3 => (_updating ? "Updating" : "Installing", "", "Please wait…"),
            _ => ("Done", "", LaunchBox.IsChecked == true ? "Open otto" : "Close"),
        };
        MainBtn.IsEnabled = step != 3;
    }

    // Slide in from the right with a fade; the active dot stretches into a pill
    void ShowSlide(int i, bool animate = true)
    {
        _slide = i;
        var s = _slides[i];
        SlideIcon.Text = s.Icon;
        SlideTitle.Text = s.Title;
        SlideText.Text = s.Text;
        SlideTags.Children.Clear();
        foreach (var tag in s.Tags)
            SlideTags.Children.Add(new Border
            {
                CornerRadius = new CornerRadius(12), Padding = new Thickness(12, 5, 12, 5), Margin = new Thickness(0, 0, 8, 8),
                Background = new SolidColorBrush(Color.FromArgb(0x1A, 0x00, 0xF5, 0xA0)),
                BorderBrush = new SolidColorBrush(Color.FromArgb(0x55, 0x00, 0xF5, 0xA0)), BorderThickness = new Thickness(1),
                Child = new TextBlock { Text = tag, FontSize = 12 },
            });
        for (int d = 0; d < Dots.Children.Count; d++)
        {
            var dot = (Border)Dots.Children[d];
            dot.Background = d == i ? (Brush)FindResource("Mint") : (Brush)FindResource("Stroke");
            dot.BeginAnimation(WidthProperty, new DoubleAnimation(d == i ? 26 : 6, TimeSpan.FromMilliseconds(250)));
        }
        if (!animate) return;
        var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
        Slide.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(450)));
        SlideShift.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(30, 0, TimeSpan.FromMilliseconds(450)) { EasingFunction = ease });
    }

    void Back_Click(object s, RoutedEventArgs e)
    {
        if (_step is 1 or 2) GoTo(_step - 1);
    }

    void Browse_Click(object s, RoutedEventArgs e)
    {
        var dlg = new OpenFolderDialog { InitialDirectory = Directory.Exists(_dir) ? _dir : Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData) };
        if (dlg.ShowDialog() == true) { _dir = Path.Combine(dlg.FolderName, "zeithub.otto"); PathText.Text = _dir; }
    }

    async void Main_Click(object s, RoutedEventArgs e)
    {
        if (_step < 2) { GoTo(_step + 1); return; }
        if (_step == 4)
        {
            if (LaunchBox.IsChecked == true) Process.Start(new ProcessStartInfo(Path.Combine(_dir, ExeName)) { UseShellExecute = true, WorkingDirectory = _dir });
            Close();
            return;
        }
        if (_step != 2) return;
        GoTo(3);
        try
        {
            await Task.Run(Install);
            GoTo(4);
            Status("Done!", 1, "otto is installed. You will find it in the Start menu.");
        }
        catch (Exception ex)
        {
            GoTo(2);
            ProgressPanel.Visibility = Visibility.Visible;
            Status("Installation failed", 0, ex.Message);
            MainBtn.Content = "Try again";
        }
    }

    void Status(string title, double progress, string detail = "") => Dispatcher.Invoke(() =>
    {
        StatusText.Text = title;
        PercentText.Text = $"{progress * 100:0}%";
        DetailText.Text = detail;
        var w = ((FrameworkElement)Bar.Parent).ActualWidth * progress;
        Bar.BeginAnimation(WidthProperty, new DoubleAnimation(w, TimeSpan.FromMilliseconds(200)));
    });

    void Install()
    {
        var (dir, desktop) = Dispatcher.Invoke(() => (_dir, DesktopBox.IsChecked == true));
        var exe = Path.Combine(dir, ExeName);
        Status("Preparing…", 0.02);
        // otto (and its helpers) must not hold files open while they are replaced
        for (int i = 0; i < 10 && Process.GetProcessesByName("zeithub.otto").Length > 0; i++)
        {
            foreach (var p in Process.GetProcessesByName("zeithub.otto")) { try { p.Kill(true); p.WaitForExit(3000); } catch { } }
            Thread.Sleep(500);
        }

        // the old version's files go first, so nothing stale stays behind (user data lives elsewhere)
        if (Directory.Exists(dir))
        {
            Status("Removing the old version…", 0.04);
            foreach (var entry in Directory.EnumerateFileSystemEntries(dir))
            {
                if (Path.GetFileName(entry).Equals(UninstallerName, StringComparison.OrdinalIgnoreCase)) continue;
                for (int i = 0; ; i++)
                {
                    try { if (Directory.Exists(entry)) Directory.Delete(entry, true); else File.Delete(entry); break; }
                    catch (IOException) when (i < 10) { Thread.Sleep(700); }
                    catch (UnauthorizedAccessException) when (i < 10) { Thread.Sleep(700); }
                }
            }
        }
        Directory.CreateDirectory(dir);

        using (var src = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip") ?? throw new InvalidOperationException("The installer has no payload (build it with npm run dist:win)."))
        using (var zip = new ZipArchive(src, ZipArchiveMode.Read))
        {
            long total = zip.Entries.Sum(x => x.Length), done = 0;
            var root = Path.GetFullPath(dir) + Path.DirectorySeparatorChar;
            foreach (var entry in zip.Entries)
            {
                var target = Path.GetFullPath(Path.Combine(dir, entry.FullName));
                if (!target.StartsWith(root, StringComparison.OrdinalIgnoreCase)) continue;
                if (entry.FullName.EndsWith('/')) { Directory.CreateDirectory(target); continue; }
                Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                entry.ExtractToFile(target, true);
                done += entry.Length;
                Status("Copying files…", 0.05 + 0.8 * done / Math.Max(1, total), $"{done / 1048576} / {total / 1048576} MB");
            }
        }

        Status("Creating shortcuts…", 0.88);
        File.Copy(Environment.ProcessPath!, Path.Combine(dir, UninstallerName), true);
        Shortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "zeithub.otto.lnk"), exe);
        var desktopLnk = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "zeithub.otto.lnk");
        if (desktop) Shortcut(desktopLnk, exe);
        else if (File.Exists(desktopLnk)) File.Delete(desktopLnk);

        Status("Registering the app…", 0.94);
        RemoveOldNsisEntries();
        using (var k = Registry.CurrentUser.CreateSubKey(RegKey))
        {
            k.SetValue("DisplayName", "zeithub.otto");
            k.SetValue("DisplayVersion", Version);
            k.SetValue("Publisher", "zeithub.team");
            k.SetValue("DisplayIcon", exe);
            k.SetValue("InstallLocation", dir);
            k.SetValue("UninstallString", $"\"{Path.Combine(dir, UninstallerName)}\" --uninstall");
            k.SetValue("EstimatedSize", (int)(DirSize(dir) / 1024), RegistryValueKind.DWord);
            k.SetValue("NoModify", 1, RegistryValueKind.DWord);
            k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
        }

        if (!_updating) WriteSetupJson();
        Thread.Sleep(300);
    }

    /// <summary>Entries the old NSIS installer left in Apps &amp; features (its files are replaced above).</summary>
    static void RemoveOldNsisEntries()
    {
        using var root = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall", true);
        if (root == null) return;
        foreach (var name in root.GetSubKeyNames())
        {
            if (name == "zeithub.otto") continue;
            using var k = root.OpenSubKey(name);
            if (k?.GetValue("DisplayName") is string dn && dn.StartsWith("zeithub.otto", StringComparison.OrdinalIgnoreCase))
            {
                k.Dispose();
                try { root.DeleteSubKeyTree(name); } catch { }
            }
        }
    }

    void WriteSetupJson()
    {
        var (tools, locale, theme) = Dispatcher.Invoke(() => (string.Concat(_tools.Where(t => t.Value.IsChecked == true).Select(t => t.Key + ",")), _locale, _theme));
        Directory.CreateDirectory(Path.GetDirectoryName(_setupJson)!);
        File.WriteAllText(_setupJson, JsonSerializer.Serialize(new { version = 1, locale, theme, tools }));
    }

    static long DirSize(string dir) => new DirectoryInfo(dir).EnumerateFiles("*", SearchOption.AllDirectories).Sum(f => f.Length);

    public static void Shortcut(string lnk, string target)
    {
        var shell = Type.GetTypeFromProgID("WScript.Shell")!;
        dynamic ws = Activator.CreateInstance(shell)!;
        var sc = ws.CreateShortcut(lnk);
        sc.TargetPath = target;
        sc.WorkingDirectory = Path.GetDirectoryName(target);
        sc.IconLocation = target + ",0";
        sc.Description = "zeithub.otto — AI coding studio";
        sc.Save();
    }

    void Close_Click(object s, RoutedEventArgs e)
    {
        if (_step != 3) Close();
    }

    void Drag(object s, MouseButtonEventArgs e)
    {
        if (e.ButtonState == MouseButtonState.Pressed) DragMove();
    }
}
