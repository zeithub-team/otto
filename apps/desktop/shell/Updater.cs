using System.Net.Http.Json;
using System.Text.Json;

namespace Otto.Shell;

/// <summary>
/// Looks for a newer otto on GitHub releases (at start, then every 6 hours, or on demand from
/// Settings → About). Microsoft Store installs get their updates from the Store instead.
/// </summary>
static class Updater
{
    public const string Repo = "zeithub-team/otto";
    public record Info(string Current, string? Latest, bool Available, string? Url, string? Notes, string? Checked, string? Error);

    static readonly HttpClient Http = CreateClient();
    static Info _last = new(App.Version, null, false, null, null, null, null);
    static Timer? _timer;
    public static Info Last => _last;
    public static event Action<Info>? Changed;

    static HttpClient CreateClient()
    {
        var c = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
        c.DefaultRequestHeaders.UserAgent.ParseAdd("zeithub-otto-updater");
        c.DefaultRequestHeaders.Accept.ParseAdd("application/vnd.github+json");
        return c;
    }

    public static void Start() => _timer ??= new Timer(_ => _ = CheckAsync(), null, TimeSpan.FromSeconds(20), TimeSpan.FromHours(6));

    public static async Task<Info> CheckAsync()
    {
        try
        {
            var rel = await Http.GetFromJsonAsync<JsonElement>($"https://api.github.com/repos/{Repo}/releases/latest");
            var tag = (rel.GetProperty("tag_name").GetString() ?? "").TrimStart('v', 'V');
            var newer = Version.TryParse(tag, out var l) && Version.TryParse(App.Version, out var c) && l > c;
            _last = new Info(App.Version, tag, newer, rel.GetProperty("html_url").GetString(),
                rel.TryGetProperty("body", out var b) ? b.GetString() : null, DateTime.UtcNow.ToString("o"), null);
        }
        catch (Exception exc)
        {
            _last = _last with { Checked = DateTime.UtcNow.ToString("o"), Error = exc.Message };
        }
        Changed?.Invoke(_last);
        return _last;
    }
}
