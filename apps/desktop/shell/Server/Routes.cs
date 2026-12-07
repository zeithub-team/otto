using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;

namespace Otto.Shell.Server;

/// <summary>Routes already answered in C# (docs/csharp-server.md); the rest is forwarded to Node.</summary>
static class Routes
{
    record RevealBody(string? Path);
    record WindowBody(string? Action);

    public static void Map(WebApplication app, HostOptions o)
    {
        app.MapGet("/health", () => Results.Json(new { status = "ok" }));
        app.MapGet("/api/host", () => Results.Json(new { server = "csharp", version = o.Version }));
        app.MapPost("/api/host/reveal", (RevealBody b) => Results.Json(new { error = o.Bridge.RevealPath(b.Path ?? "") }));
        app.MapPost("/api/host/window", (WindowBody b) => { o.Bridge.WindowControl(b.Action ?? ""); return Results.Json(new { ok = true }); });
        app.MapGet("/api/host/update", () => Results.Json(Updater.Last));
        app.MapPost("/api/host/update/check", async () => Results.Json(await Updater.CheckAsync()));
        app.MapPost("/api/host/update/open", () => { if (Updater.Last.Url is { } u) App.OpenUrl(u); return Results.Json(new { ok = true }); });
        app.MapPost("/api/host/relaunch", () => { o.Bridge.Relaunch(); return Results.Json(new { ok = true }); });
    }
}
