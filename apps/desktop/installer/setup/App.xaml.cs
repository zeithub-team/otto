using System.Windows;

namespace OttoSetup;

public partial class App : Application
{
    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
        // the copy in the install folder runs with --uninstall (Apps & features)
        Window w = e.Args.Contains("--uninstall") ? new UninstallWindow() : new SetupWindow();
        w.Show();
    }
}
