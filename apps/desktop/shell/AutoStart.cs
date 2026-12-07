using Microsoft.Win32;

namespace Otto.Shell;

/// <summary>Start with the system, hidden in the tray: the Run key on Windows, an autostart entry on Linux.</summary>
static class AutoStart
{
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    static string Exe => Environment.ProcessPath!;
    static string LinuxFile => Path.Combine(Environment.GetEnvironmentVariable("XDG_CONFIG_HOME") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".config"), "autostart", "zeithub-otto.desktop");

    public static bool Enabled
    {
        get
        {
            if (OperatingSystem.IsWindows()) { using var k = Registry.CurrentUser.OpenSubKey(RunKey); return k?.GetValue("zeithub.otto") != null; }
            return File.Exists(LinuxFile);
        }
        set
        {
            if (OperatingSystem.IsWindows())
            {
                using var k = Registry.CurrentUser.CreateSubKey(RunKey);
                if (value) k.SetValue("zeithub.otto", $"\"{Exe}\" --hidden"); else k.DeleteValue("zeithub.otto", false);
                return;
            }
            if (!value) { File.Delete(LinuxFile); return; }
            Directory.CreateDirectory(Path.GetDirectoryName(LinuxFile)!);
            File.WriteAllText(LinuxFile, $"[Desktop Entry]\nType=Application\nName=zeithub.otto\nExec=\"{Exe}\" --hidden\nX-GNOME-Autostart-enabled=true\n");
        }
    }
}
