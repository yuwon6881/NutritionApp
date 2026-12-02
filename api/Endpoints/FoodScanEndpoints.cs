using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;
using Nutrition.Api.Services;

namespace Nutrition.Api.Endpoints;

internal static class FoodScanEndpoints
{
    internal sealed record ScanWork(Guid UserId, Guid ScanId);
    internal sealed record ScanView(Guid Id, string Status, string? ResultJson, string? Error, bool Background);

    internal static void MapFoodScans(this WebApplication app)
    {
        app.MapPost("/api/scans", SubmitAsync).RequireRateLimiting("scans");

        app.MapPost("/api/scans/{id:guid}/process", async (Guid id, ScanService scans, CancellationToken ct) =>
            View(await scans.Process(id, ct))).RequireRateLimiting("scans");

        app.MapGet("/api/scans/{id:guid}", async (Guid id, AppDb db, CancellationToken ct) =>
            await db.Scans.AsNoTracking().SingleOrDefaultAsync(scan => scan.Id == id, ct) is { } scan
                ? Results.Ok(View(scan)) : Results.NotFound());

        // Program's internal-call gate checks the task's service identity before choosing its account.
        app.MapPost(CloudTasksNutritionWakeQueue.ScanWorkerPath, RunAsync);
    }

    internal static async Task<ScanView> SubmitAsync(ScanInput input, ScanService scans, IFoodScanQueue queue,
        IServiceScopeFactory scopes, IHostApplicationLifetime host, bool? inline = null)
    {
        // The whole input has arrived. Closing the app must not interrupt storage, processing, or handoff.
        // Older clients expect a quick acknowledgement and poll the background job.
        var inlineDescription = inline == true && input.Mode == "description" && input.ImageBase64 is null;
        using var budget = CancellationTokenSource.CreateLinkedTokenSource(host.ApplicationStopping);
        budget.CancelAfter(TimeSpan.FromSeconds(inlineDescription ? 110 : 60));
        var scan = await scans.Create(input, budget.Token);
        if (scan.Status != "queued") return View(scan);

        if (inlineDescription)
        {
            // Read the lease from a fresh context in case a retry or recovery worker claimed it after creation.
            await using var worker = scopes.CreateAsyncScope();
            worker.ServiceProvider.GetRequiredService<AppDb>().CurrentUser = scan.UserId;
            return View(await worker.ServiceProvider.GetRequiredService<ScanService>().Process(scan.Id, budget.Token));
        }

        return View(scan, await queue.EnsureScanAsync(scan.UserId, scan.Id, null, budget.Token));
    }

    internal static async Task<IResult> RunAsync(ScanWork work, AppDb db, ScanService scans, CancellationToken ct)
    {
        db.CurrentUser = work.UserId;
        try
        {
            var scan = await scans.Process(work.ScanId, ct);
            return scan.Status is "complete" or "failed" ? Results.NoContent() : Results.StatusCode(503);
        }
        catch (Nutrition.Api.Domain.DomainException ex) when (ex.Status == 404)
        {
            // A task can outlive account deletion or the scan's retention window.
            return Results.NoContent();
        }
    }

    private static ScanView View(ScanJob job, bool background = false)
        => new(job.Id, job.Status, job.ResultJson, job.Error, background);
}
