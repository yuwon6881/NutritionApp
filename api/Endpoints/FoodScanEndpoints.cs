using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;
using Nutrition.Api.Services;

namespace Nutrition.Api.Endpoints;

internal static class FoodScanEndpoints
{
    internal sealed record ScanWork(Guid UserId, Guid ScanId);
    private sealed record ScanView(Guid Id, string Status, string? ResultJson, string? Error, bool Background);

    internal static void MapFoodScans(this WebApplication app)
    {
        app.MapPost("/api/scans", async (ScanInput input, ScanService scans, IFoodScanQueue queue, IHostApplicationLifetime host) =>
        {
            // ASP.NET has already read the whole photo. A dropped client connection must not
            // interrupt storage or handoff after that point.
            using var uploadBudget = CancellationTokenSource.CreateLinkedTokenSource(host.ApplicationStopping);
            uploadBudget.CancelAfter(TimeSpan.FromSeconds(60));
            var scan = await scans.Create(input, uploadBudget.Token);
            var background = scan.Status == "queued" && await queue.EnsureScanAsync(scan.UserId, scan.Id, null, uploadBudget.Token);
            return View(scan, background);
        }).RequireRateLimiting("scans");

        app.MapPost("/api/scans/{id:guid}/process", async (Guid id, ScanService scans, CancellationToken ct) =>
            View(await scans.Process(id, ct))).RequireRateLimiting("scans");

        app.MapGet("/api/scans/{id:guid}", async (Guid id, AppDb db, CancellationToken ct) =>
            await db.Scans.AsNoTracking().SingleOrDefaultAsync(scan => scan.Id == id, ct) is { } scan
                ? Results.Ok(View(scan)) : Results.NotFound());

        // Program's internal-call gate checks the task's service identity before choosing its account.
        app.MapPost(CloudTasksNutritionWakeQueue.ScanWorkerPath, RunAsync);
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
