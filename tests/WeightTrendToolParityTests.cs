using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Logging.Abstractions;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;
using Nutrition.Api.Services;
using Nutrition.Api.Services.AI;
using Nutrition.Api.Services.AI.Tools;
using Xunit;

namespace Nutrition.Tests;

/// F-NUT-1: Ask AI's weight trend is the chart trend (the Progress screen's series), never the stored
/// coach snapshot, so an agent and the app show the same number for the same date.
public sealed class WeightTrendToolParityTests
{
    private sealed record Seeded(AppDb Db, AppUser User, DateOnly Today);

    private static async Task<Seeded> Seed(Microsoft.Data.Sqlite.SqliteConnection connection)
    {
        var db = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var user = await TestUsers.CreateAsync(db, "trend-user");
        user.ProfileJson = Json.Write(new Profile
        {
            Age = 30, DateOfBirth = new DateOnly(1996, 1, 1), HeightCm = 175, WeightKg = 80, Sex = "male",
            Activity = 1.4, Goal = "maintain", Maintenance = 2400, TimeZone = "UTC"
        });
        user.Revision = 1;
        db.CurrentUser = user.Id;
        var today = ProfileClock.Today(user.ProfileJson);
        // A spike in the middle changes the outlier verdict of its neighbours only with hindsight.
        for (var i = 0; i < 60; i += 2)
            db.Weights.Add(new Weight
            {
                Id = Guid.NewGuid(), UserId = user.Id, Date = today.AddDays(-59 + i),
                Kg = 82 - i * .04 + (i == 30 ? 3.5 : i % 4 == 0 ? .3 : -.2)
            });
        // The latest weigh-in lands on today so the stored and chart series both end on it.
        db.Weights.Add(new Weight { Id = Guid.NewGuid(), UserId = user.Id, Date = today, Kg = 79.6 });
        await db.SaveChangesAsync();
        return new Seeded(db, user, today);
    }

    private static async Task<JsonElement> RunTool(Seeded seeded, int days)
    {
        var registry = new AiToolRegistry([new GetWeightTrendTool(seeded.Db)]);
        var executor = new AiToolExecutor(registry, NullLogger<AiToolExecutor>.Instance);
        var context = new AiToolContext("kcal", "kg", seeded.Today, new AiTurnBudget(1, 100_000, 100_000), "UTC");
        var result = await executor.ExecuteAsync(new AiFunctionCall("c1", "get_weight_trend", $"{{\"days\":{days}}}"), context, default);
        Assert.True(result.Succeeded, result.Output);
        return JsonDocument.Parse(result.Output).RootElement.GetProperty("data").Clone();
    }

    [Fact]
    public async Task Tool_trend_ignores_the_stored_coach_snapshot()
    {
        await using var connection = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        var seeded = await Seed(connection);
        await using var db = seeded.Db;
        // A sentinel no real trend can equal proves which source the tool reads.
        for (var offset = 0; offset < 60; offset++)
            db.ExpenditureEstimates.Add(new DailyExpenditureEstimate
            {
                UserId = seeded.User.Id, Date = seeded.Today.AddDays(-offset), Expenditure = 2400, SuggestedCalories = 2400,
                SourceRevision = 1, AlgorithmVersion = ExpenditureTrajectory.AlgorithmVersion, TrendWeightKg = 999
            });
        await db.SaveChangesAsync();

        var data = await RunTool(seeded, 30);

        Assert.DoesNotContain(data.GetProperty("points").EnumerateArray(),
            point => point.TryGetProperty("trendWeight", out var value) && value.ValueKind == JsonValueKind.Number && value.GetDouble() > 200);
        Assert.True(data.GetProperty("currentTrendWeight").GetDouble() < 200);
    }

    [Fact]
    public async Task Tool_trend_equals_the_progress_summary_trend_and_snapshot_agrees_on_the_latest_date()
    {
        await using var connection = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        var seeded = await Seed(connection);
        await using var db = seeded.Db;
        var trajectory = new ExpenditureTrajectoryService(db);
        var snapshots = await trajectory.EnsureThroughToday(default);
        using var cache = new MemoryCache(new MemoryCacheOptions { SizeLimit = 32 });
        var summary = await new ProgressSummaryService(db, trajectory, cache).Get("six-months", default);
        var chart = summary.Weight.Series.ToDictionary(point => point.Date);

        var data = await RunTool(seeded, 30);
        var points = data.GetProperty("points").EnumerateArray().ToList();

        Assert.NotEmpty(points);
        foreach (var point in points)
        {
            var date = DateOnly.Parse(point.GetProperty("date").GetString()!);
            var expected = chart[date].TrendKg;
            var actual = point.TryGetProperty("trendWeight", out var value) && value.ValueKind == JsonValueKind.Number
                ? (double?)value.GetDouble() : null;
            Assert.Equal(expected is null ? null : Math.Round(expected.Value, 1), actual);
        }
        var latestChart = chart.Values.Where(point => point.TrendKg.HasValue).MaxBy(point => point.Date)!;
        Assert.Equal(Math.Round(latestChart.TrendKg!.Value, 1), data.GetProperty("currentTrendWeight").GetDouble());
        Assert.Equal(summary.Weight.Statistics.LatestTrendKg!.Value, latestChart.TrendKg.Value, 9);

        // The stored coach snapshot and the chart agree where it matters: the latest weigh-in date.
        var latestWeighIn = chart.Keys.Max();
        var stored = snapshots.Single(item => item.Date == latestWeighIn);
        Assert.Equal(stored.TrendWeightKg!.Value, chart[latestWeighIn].TrendKg!.Value, 6);
    }
}
