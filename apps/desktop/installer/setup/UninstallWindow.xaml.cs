using System.Diagnostics;
using System.IO;
using System.Windows;
using System.Windows.Input;
using Microsoft.Win32;

namespace OttoSetup;

/// <summary>
/// "Uninstall zeithub.otto.exe --uninstall": removes the program, shortcuts and the Apps &amp; features
/// entry. User data (%APPDATA%\@otto\desktop, %APPDATA%\zeithub.otto) goes only when asked, and the
/// projects folder inside it (workspace) always stays.
/// </summary>
public partial class UninstallWindow : Window
{
    bool _done;

    public UninstallWindow() => InitializeComponent();

    void Main_Click(object s, RoutedEventArgs e)
    {
        if (_done) { Close(); return; }
        MainBtn.IsEnabled = CancelBtn.IsEnabled = false;
        try
        {
            Uninstall(DataBox.IsChecked == true);
            _done = true;
            Info.Text = "otto is uninstalled." + (DataBox.IsChecked == true ? " The workspace folder with your projects was kept." : " Settings and chats were kept.");
            DataBox.Visibility = Visibility.Collapsed;
            CancelBtn.Visibility = Visibility.Collapsed;
            MainBtn.Content = "Close";
        }
        catch (Exception ex)
        {
            Info.Text = "Could not uninstall: " + ex.Message;
            CancelBtn.IsEnabled = true;
        }
        MainBtn.IsEnabled = true;
    }

    static void Uninstall(bool data)
    {
        foreach (var p in Process.GetProcessesByName("zeithub.otto")) { try { p.Kill(true); p.WaitForExit(3000); } catch { } }

        foreach (var lnk in new[]
        {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "zeithub.otto.lnk"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "zeithub.otto.lnk"),
        })
            if (File.Exists(lnk)) File.Delete(lnk);
        Registry.CurrentUser.DeleteSubKeyTree(SetupWindow.RegKey, false);

        if (data)
        {
            var roaming = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            var setupDir = Path.Combine(roaming, "zeithub.otto");
            if (Directory.Exists(setupDir)) Directory.Delete(setupDir, true);
            var userData = Path.Combine(roaming, "@otto", "desktop");
            if (Directory.Exists(userData))
                foreach (var entry in Directory.EnumerateFileSystemEntries(userData))
                {
                    if (Path.GetFileName(entry).Equals("workspace", StringComparison.OrdinalIgnoreCase)) continue;
                    try { if (Directory.Exists(entry)) Directory.Delete(entry, true); else File.Delete(entry); } catch { /* a locked cache file */ }
                }
        }

    }

    // the program folder (with this exe in it) is removed by cmd once this window, and so this process, is gone
    protected override void OnClosed(EventArgs e)
    {
        base.OnClosed(e);
        var dir = Path.GetDirectoryName(Environment.ProcessPath!)!;
        if (_done && File.Exists(Path.Combine(dir, SetupWindow.ExeName)))
            Process.Start(new ProcessStartInfo("cmd.exe", $"/c timeout /t 3 /nobreak >nul & rmdir /s /q \"{dir}\"") { CreateNoWindow = true, UseShellExecute = false, WorkingDirectory = Path.GetTempPath() });
    }

    void Cancel_Click(object s, RoutedEventArgs e) => Close();

    void Drag(object s, MouseButtonEventArgs e)
    {
        if (e.ButtonState == MouseButtonState.Pressed && e.OriginalSource is not System.Windows.Controls.Button) DragMove();
    }
}
