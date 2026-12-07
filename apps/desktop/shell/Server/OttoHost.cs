using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Yarp.ReverseProxy.Forwarder;

namespace Otto.Shell.Server;

/// <summary>What the page may ask of the desktop app (window.ottoDesktop).</summary>
public interface IShellBridge
{
    string RevealPath(string path);
    void Relaunch();
    void WindowControl(string action);
}

/// <summary>
/// otto's server in C# (docs/csharp-server.md). Listens on 127.0.0.1, serves the UI with the desktop
/// bridge built into the page, checks the session (the rules of server/session.ts; the app's own
/// window gets an HttpOnly cookie at start), answers the routes already ported and forwards every
/// other request, HTTP and WebSocket, to the Node server until the port is finished.
/// </summary>
public sealed class OttoHost : IAsyncDisposable
{
    public const string TokenHeader = "x-otto-token";
    const string Cookie = "otto_session";
    static readonly Regex LocalOrigin = new(@"^(https?://(127\.0\.0\.1|localhost|\[::1\])(:\d+)?|file://|null)$", RegexOptions.IgnoreCase);

    readonly WebApplication _app;
    public int Port { get; }
    /// <summary>Open this in the app window: it sets the session cookie and goes to the UI.</summary>
    public string BootUrl { get; }

    OttoHost(WebApplication app, int port, string token)
    {
        _app = app; Port = port;
        BootUrl = $"http://127.0.0.1:{port}/__boot?t={token}";
    }

    public static async Task<OttoHost> StartAsync(HostOptions o)
    {
        Exception? last = null;
        for (var port = o.PreferredPort; port <= o.PreferredPort + 15; port++)
        {
            try { return await StartOnAsync(o, port); }
            catch (IOException exc) { last = exc; }
        }
        throw new InvalidOperationException("No free port for otto's server", last);
    }

    static async Task<OttoHost> StartOnAsync(HostOptions o, int port)
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.Logging.ClearProviders();
        builder.WebHost.ConfigureKestrel(k => { k.Listen(IPAddress.Loopback, port); k.Limits.MaxRequestBodySize = null; });
        builder.Services.AddHttpForwarder();
        builder.Services.AddSingleton(o);
        var app = builder.Build();
        app.UseWebSockets();
        var token = o.Token;

        // the app window starts here once: the token becomes an HttpOnly cookie, the URL loses it
        app.MapGet("/__boot", (HttpContext ctx) =>
        {
            if (ctx.Request.Query["t"].ToString() != token) return Results.StatusCode(403);
            ctx.Response.Cookies.Append(Cookie, token, new CookieOptions { HttpOnly = true, SameSite = SameSiteMode.Strict, Path = "/" });
            return Results.Redirect("/");
        });

        app.Use(async (ctx, next) =>
        {
            var path = ctx.Request.Path.Value ?? "/";
            var apiZone = path == "/health" || path.StartsWith("/health/") || path == "/v1" || path.StartsWith("/v1/") || path == "/api" || path.StartsWith("/api/");
            var openPreview = HttpMethods.IsGet(ctx.Request.Method) && path.StartsWith("/api/site/");
            if (apiZone && path != "/health" && !HttpMethods.IsOptions(ctx.Request.Method) && !openPreview)
            {
                var denied = CheckAccess(ctx.Request, token);
                if (denied != null)
                {
                    ctx.Response.StatusCode = 403;
                    await ctx.Response.WriteAsJsonAsync(new { detail = $"Forbidden: {denied}" });
                    return;
                }
            }
            await next();
        });

        Routes.Map(app, o);
        MapUi(app, o);

        // everything not ported yet goes to the Node server, with the token it expects
        var forwarder = app.Services.GetRequiredService<IHttpForwarder>();
        var client = new HttpMessageInvoker(new SocketsHttpHandler { UseProxy = false, AllowAutoRedirect = false, UseCookies = false });
        var nodeBase = $"http://127.0.0.1:{o.NodePort}/";
        var transformer = new TokenTransformer(token);
        app.Map("/{**rest}", async (HttpContext ctx) =>
        {
            var error = await forwarder.SendAsync(ctx, nodeBase, client, ForwarderRequestConfig.Empty, transformer);
            if (error != ForwarderError.None && !ctx.Response.HasStarted)
            {
                ctx.Response.StatusCode = 502;
                await ctx.Response.WriteAsJsonAsync(new { detail = $"Node server: {error}" });
            }
        });

        await app.StartAsync();
        return new OttoHost(app, port, token);
    }

    /// <summary>The UI (Next export in app/renderer) with window.ottoDesktop added to every page.</summary>
    static void MapUi(WebApplication app, HostOptions o)
    {
        var root = Path.Combine(o.AppDir, "renderer");
        var types = new FileExtensionContentTypeProvider();
        var bridge = "<script>" + BridgeScript(o) + "</script>";
        app.MapMethods("/{**path}", ["GET", "HEAD"], async (HttpContext ctx, string? path) =>
        {
            var rel = (path ?? "").Replace('\\', '/').Trim('/');
            if (rel.StartsWith("api/") || rel == "api" || rel.StartsWith("v1/") || rel.StartsWith("s/")) { await Forward(ctx); return; }
            string? file = null;
            foreach (var c in rel.Length == 0 ? ["index.html"] : new[] { rel, rel + ".html", Path.Combine(rel, "index.html") })
            {
                var full = Path.GetFullPath(Path.Combine(root, c));
                if (full.StartsWith(Path.GetFullPath(root), StringComparison.OrdinalIgnoreCase) && File.Exists(full)) { file = full; break; }
            }
            if (file == null)
            {
                if (Path.HasExtension(rel)) { ctx.Response.StatusCode = 404; return; }
                file = Path.Combine(root, "index.html"); // client-side route
            }
            if (file.EndsWith(".html", StringComparison.OrdinalIgnoreCase))
            {
                var html = await File.ReadAllTextAsync(file);
                var at = html.IndexOf("<head>", StringComparison.OrdinalIgnoreCase);
                html = at >= 0 ? html.Insert(at + 6, bridge) : bridge + html;
                ctx.Response.ContentType = "text/html; charset=utf-8";
                ctx.Response.Headers.CacheControl = "no-store";
                await ctx.Response.WriteAsync(html);
                return;
            }
            ctx.Response.ContentType = types.TryGetContentType(file, out var t) ? t : "application/octet-stream";
            if (rel.StartsWith("_next/static/")) ctx.Response.Headers.CacheControl = "public, max-age=31536000, immutable";
            await ctx.Response.SendFileAsync(file);
        });

        async Task Forward(HttpContext ctx)
        {
            // /api/* GETs that are not ported fall through to the catch-all below
            ctx.SetEndpoint(null);
            var forwarder = ctx.RequestServices.GetRequiredService<IHttpForwarder>();
            using var client = new HttpMessageInvoker(new SocketsHttpHandler { UseProxy = false, AllowAutoRedirect = false, UseCookies = false });
            await forwarder.SendAsync(ctx, $"http://127.0.0.1:{o.NodePort}/", client, ForwarderRequestConfig.Empty, new TokenTransformer(o.Token));
        }
    }

    static string BridgeScript(HostOptions o) => $$"""
        (function () {
          var post = function (url, body) { return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }).then(function (r) { return r.json(); }); };
          window.ottoDesktop = {
            isDesktop: true, platform: {{JsonSerializer.Serialize(OperatingSystem.IsWindows() ? "win32" : OperatingSystem.IsMacOS() ? "darwin" : "linux")}}, apiBase: '', token: '',
            appVersion: {{JsonSerializer.Serialize(o.Version)}},
            revealPath: function (p) { return post('/api/host/reveal', { path: String(p) }).then(function (r) { return r.error || ''; }); },
            windowControl: function (a) { post('/api/host/window', { action: String(a) }); },
            relaunch: function () { return post('/api/host/relaunch').then(function () { return true; }); },
            versions: { shell: 'Avalonia', runtime: {{JsonSerializer.Serialize(System.Runtime.InteropServices.RuntimeInformation.FrameworkDescription)}} },
            updates: true
          };
        })();
        """;

    /// <summary>null = allowed; otherwise why (server/session.ts, plus the app window's cookie).</summary>
    public static string? CheckAccess(HttpRequest req, string token)
    {
        if (string.IsNullOrEmpty(token)) return null;
        var origin = req.Headers.Origin.ToString();
        if (origin.Length > 0 && !LocalOrigin.IsMatch(origin)) return "foreign origin";
        var given = req.Headers[TokenHeader].ToString();
        if (given.Length == 0) given = req.Query["otto_token"].ToString();
        if (given.Length == 0) given = req.Cookies[Cookie] ?? "";
        return given == token ? null : "missing or wrong session token";
    }

    sealed class TokenTransformer(string token) : HttpTransformer
    {
        public override async ValueTask TransformRequestAsync(HttpContext ctx, HttpRequestMessage proxy, string prefix, CancellationToken ct)
        {
            await base.TransformRequestAsync(ctx, proxy, prefix, ct);
            proxy.Headers.Remove(TokenHeader);
            proxy.Headers.TryAddWithoutValidation(TokenHeader, token);
        }
    }

    public async ValueTask DisposeAsync()
    {
        using (var cts = new CancellationTokenSource(TimeSpan.FromSeconds(3))) await _app.StopAsync(cts.Token);
        await _app.DisposeAsync();
    }
}

public sealed record HostOptions(string Token, int PreferredPort, int NodePort, string DataDir, string AppDir, string Version, IShellBridge Bridge);
