using Nutrition.Api.Data;
using Nutrition.Api.Services;

namespace Nutrition.Api.Endpoints;

// Year-long, read-only views for personal API tokens. Each read is bounded by an inclusive
// date range and shares the progress rate limit because a year of diary rows is a heavy read.
public static class PersonalApiReadEndpoints
{
    public static void MapPersonalApiReads(this WebApplication app)
    {
        var group = app.MapGroup("/api/personal-api");
        group.MapGet("/daily-totals", async (AppDb db, DateOnly? from, DateOnly? to, CancellationToken ct) =>
        {
            var range = await PersonalApiReads.Range(db, from, to, ct);
            var days = await PersonalApiReads.DailyTotals(db, range.From, range.To, range.Today, ct);
            return Results.Ok(new { from = range.From, to = range.To, today = range.Today, days });
        }).RequireRateLimiting("progress").AllowPersonalToken();
        group.MapGet("/target-history", async (AppDb db, DateOnly? from, DateOnly? to, CancellationToken ct) =>
        {
            var range = await PersonalApiReads.Range(db, from, to, ct);
            var plans = await PersonalApiReads.TargetHistory(db, range.From, range.To, ct);
            return Results.Ok(new { from = range.From, to = range.To, plans });
        }).RequireRateLimiting("progress").AllowPersonalToken();
        group.MapGet("/body-records", async (AppDb db, DateOnly? from, DateOnly? to, CancellationToken ct) =>
        {
            var range = await PersonalApiReads.Range(db, from, to, ct);
            var records = await PersonalApiReads.BodyRecords(db, range.From, range.To, ct);
            return Results.Ok(new { from = range.From, to = range.To, records });
        }).RequireRateLimiting("progress").AllowPersonalToken();
    }
}
