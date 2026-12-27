using System.Text.Json;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;
using Nutrition.Api.Services;
using Nutrition.Api.Services.AI;
using Nutrition.Api.Services.AI.Agent;
using Nutrition.Api.Services.AI.Tools;
using Xunit;

namespace Nutrition.Tests;

/// What the coaching, expenditure, weight and food-log tools tell a model: units it can trust, why a figure is
/// what it is, and enough evidence to act on.
public sealed class AskAiCoachingToolTests
{
    private const double KjPerKcal = 4.184, LbPerKg = 2.20462;

    private sealed class Account(SqliteConnection connection, AppDb db, DateOnly today) : IAsyncDisposable
    {
        public AppDb Db => db;
        public DateOnly Today => today;
        public ExpenditureTrajectoryService Trajectory => new(db);
        public CoachingService Coaching => new(db, Trajectory);
        public async ValueTask DisposeAsync() { await db.DisposeAsync(); await connection.DisposeAsync(); }

        public async Task<JsonElement> Run(IAiTool tool, string arguments = "{}", AiToolContext? context = null)
        {
            var executor = new AiToolExecutor(new AiToolRegistry([tool]), NullLogger<AiToolExecutor>.Instance);
            var result = await executor.ExecuteAsync(new AiFunctionCall("call", tool.Name, arguments),
                context ?? new AiToolContext("kj", "lb", today, timeZone: "UTC"), default);
            Assert.True(result.Succeeded, result.Output);
            return JsonDocument.Parse(result.Output).RootElement.GetProperty("data").Clone();
        }
    }

    /// Six weeks of steady logging and weigh-ins around a cut, with the last weigh-in as given.
    private static async Task<Account> Create(double lastKg = 79.9, string? lastContext = null)
    {
        var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        var db = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var user = await TestUsers.CreateAsync(db, "coaching-tools");
        user.ProfileJson = Json.Write(new Profile
        {
            Age = 30, HeightCm = 180, WeightKg = 80, Sex = "male", Activity = 1.4, Goal = "lose",
            GoalRatePercent = -.5, PhaseMode = "open", Maintenance = 2500, TimeZone = "UTC"
        });
        user.Revision = 1; user.ProfileRevision = 1;
        db.CurrentUser = user.Id;
        var today = ProfileClock.Today(user.ProfileJson);
        for (var day = 42; day > 0; day--)
        {
            db.Entries.Add(new DiaryEntry { Id = Guid.NewGuid(), UserId = user.Id, Date = today.AddDays(-day), Name = "Chicken rice", Calories = 2100 });
            db.Weights.Add(new Weight { Id = Guid.NewGuid(), UserId = user.Id, Date = today.AddDays(-day), Kg = 80 + day * .04 + (day % 2 == 0 ? .15 : -.15) });
        }
        db.Weights.Add(new Weight { Id = Guid.NewGuid(), UserId = user.Id, Date = today, Kg = lastKg, Context = lastContext });
        await db.SaveChangesAsync();
        return new Account(connection, db, today);
    }

    [Fact]
    public async Task Recommendation_reports_its_evidence_and_expenditure_in_the_account_units()
    {
        await using var account = await Create();
        var preview = await account.Coaching.Preview(default);
        var evidence = preview.Result.Evidence!;

        var data = await account.Run(new GetCoachingRecommendationTool(account.Coaching));

        Assert.Equal("kj", data.GetProperty("energyUnit").GetString());
        Assert.Equal("lb", data.GetProperty("weightUnit").GetString());
        Assert.Equal(Math.Round(preview.Result.Expenditure!.Value * KjPerKcal), data.GetProperty("estimatedExpenditure").GetDouble());
        var reported = data.GetProperty("evidence");
        Assert.Equal(evidence.LoggedDays, reported.GetProperty("loggedDays").GetInt32());
        Assert.Equal(Math.Round(evidence.MeanIntake * KjPerKcal), reported.GetProperty("meanIntake").GetDouble());
        Assert.Equal(Math.Round(evidence.SlopeKgPerDay * 7 * LbPerKg, 2), reported.GetProperty("weightTrendPerWeek").GetDouble());
        Assert.False(reported.TryGetProperty("slopeKgPerDay", out _));
    }

    [Fact]
    public async Task Recommendation_says_which_days_differ_and_which_limit_set_the_target()
    {
        await using var account = await Create();
        var user = await account.Db.Users.SingleAsync();
        user.ProfileJson = Json.Write(Json.Read<Profile>(user.ProfileJson!) with { GoalRatePercent = -1.5, DistributionShares = [10, 10, 10, 10, 10, 25, 25] });
        user.Revision++; user.ProfileRevision++;
        account.Db.Plans.Add(new AcceptedPlan
        {
            Id = Guid.NewGuid(), UserId = user.Id, Date = account.Today.AddDays(-14), ProfileJson = user.ProfileJson, ProfileRevision = user.ProfileRevision, CheckInWeekday = user.CheckInWeekday,
            ResultJson = Json.Write(new CoachResult(true, true, 2300, 2500, 150, 70, 200, "plan") { EffectiveGoal = "lose", GoalRatePercent = -.5 })
        });
        await account.Db.SaveChangesAsync();
        var result = (await account.Coaching.Preview(default)).Result;
        Assert.Equal(Coach.LimitWeeklyStep, result.TargetLimit);

        var data = await account.Run(new GetCoachingRecommendationTool(account.Coaching));

        Assert.Equal(Coach.LimitWeeklyStep, data.GetProperty("targetLimit").GetString());
        var days = data.GetProperty("dailyTargetCalories");
        Assert.Equal(Math.Round(result.DailyCalories![0] * KjPerKcal), days.GetProperty("monday").GetDouble());
        Assert.Equal(Math.Round(result.DailyCalories![6] * KjPerKcal), days.GetProperty("sunday").GetDouble());
        var changes = data.GetProperty("changes");
        Assert.Equal(Math.Round(2500 * KjPerKcal), changes.GetProperty("previousExpenditure").GetDouble());
        Assert.Equal(data.GetProperty("estimatedExpenditure").GetDouble(), changes.GetProperty("proposedExpenditure").GetDouble());
    }

    [Fact]
    public async Task Recommendation_applies_a_small_change()
    {
        await using var account = await Create();
        var user = await account.Db.Users.SingleAsync();
        var fresh = (await account.Coaching.Preview(default)).Result;
        account.Db.Plans.Add(new AcceptedPlan
        {
            Id = Guid.NewGuid(), UserId = user.Id, Date = account.Today.AddDays(-14), ProfileJson = user.ProfileJson!, ProfileRevision = user.ProfileRevision, CheckInWeekday = user.CheckInWeekday,
            ResultJson = Json.Write(fresh with { Calories = fresh.Calories + 10, Explanation = "plan" })
        });
        await account.Db.SaveChangesAsync();

        var data = await account.Run(new GetCoachingRecommendationTool(account.Coaching));

        var changes = data.GetProperty("changes");
        Assert.Equal(Math.Round((fresh.Calories!.Value + 10) * KjPerKcal), changes.GetProperty("previousCalories").GetDouble());
        Assert.Equal(Math.Round(fresh.Calories.Value * KjPerKcal), changes.GetProperty("proposedCalories").GetDouble());
        Assert.False(data.TryGetProperty("heldChange", out _));
        Assert.False(data.TryGetProperty("maintenance", out var maintenance) && maintenance.ValueKind == JsonValueKind.Object);
    }

    [Fact]
    public async Task Recommendation_gives_a_maintenance_plan_its_weight_and_range()
    {
        await using var account = await Create();
        var user = await account.Db.Users.SingleAsync();
        user.ProfileJson = Json.Write(Json.Read<Profile>(user.ProfileJson!) with { Goal = "maintain", GoalRatePercent = 0, TargetWeightKg = 75 });
        user.Revision++; user.ProfileRevision++;
        await account.Db.SaveChangesAsync();

        var data = await account.Run(new GetCoachingRecommendationTool(account.Coaching));

        var maintenance = data.GetProperty("maintenance");
        Assert.Equal(Math.Round(75 * LbPerKg, 1), maintenance.GetProperty("targetWeight").GetDouble());
        Assert.Equal("above_range", maintenance.GetProperty("standing").GetString());
        Assert.InRange(maintenance.GetProperty("rangeHigh").GetDouble() - maintenance.GetProperty("rangeLow").GetDouble(), 2.9, 3.1);
        Assert.Equal(-.15, data.GetProperty("goalRatePercent").GetDouble());
    }

    [Fact]
    public async Task Ninety_days_of_expenditure_fit_one_result_and_mark_the_days_the_estimate_was_held()
    {
        await using var account = await Create();
        var estimates = (await account.Trajectory.EnsureThroughToday(default)).ToDictionary(item => item.Date);

        var data = await account.Run(new GetExpenditureTrendTool(account.Trajectory), "{\"days\":90}");

        var history = data.GetProperty("history").EnumerateArray().ToList();
        Assert.Equal(90, history.Count);
        // Repeating the goal on every day pushed a kJ account at maintenance past the per-result limit.
        Assert.True(data.GetRawText().Length < AiTurnBudget.DefaultMaxCharactersPerResult * .8);
        Assert.Contains(history, IsHeld);
        Assert.Contains(history, point => !IsHeld(point));
        Assert.All(history, point => Assert.Equal(
            estimates[DateOnly.Parse(point.GetProperty("date").GetString()!)].HoldReason != null, IsHeld(point)));
        // The goal is stated where it starts or changes, not on all ninety days.
        Assert.Equal("lose", history[0].GetProperty("effectiveGoal").GetString());
        Assert.False(history[1].TryGetProperty("effectiveGoal", out _));

        static bool IsHeld(JsonElement point) => point.TryGetProperty("held", out var held) && held.GetBoolean();
    }

    [Theory]
    [InlineData(79.9, "poor_sleep", "poor_sleep")]
    [InlineData(83.5, null, WeightSignal.OutlierReason)]
    public async Task A_weigh_in_outside_the_trend_says_why(double lastKg, string? context, string reason)
    {
        await using var account = await Create(lastKg, context);

        var data = await account.Run(new GetWeightTrendTool(account.Db));

        var points = data.GetProperty("points").EnumerateArray().ToList();
        Assert.False(points[^1].TryGetProperty("trendWeight", out _));
        Assert.Equal(reason, points[^1].GetProperty("outsideTrend").GetString());
        Assert.False(points[^2].TryGetProperty("outsideTrend", out _));
        Assert.Equal(points[^2].GetProperty("trendWeight").GetDouble(), data.GetProperty("currentTrendWeight").GetDouble());
    }

    [Fact]
    public async Task A_food_named_in_the_log_can_be_proposed_for_logging_again()
    {
        await using var account = await Create();
        var context = new AiToolContext("kcal", "kg", account.Today);
        const string proposal = "{\"actions\":[{\"type\":\"openAddFoodDraft\",\"payload\":{\"query\":\"Chicken rice\"}}]}";
        var before = new AiActionProposer(context);
        await before.ProposeAsync(proposal, default);
        Assert.Empty(before.Accepted);

        await account.Run(new GetFoodLogTool(account.Db), $"{{\"date\":\"{account.Today.AddDays(-1):yyyy-MM-dd}\"}}", context);
        var after = new AiActionProposer(context);
        await after.ProposeAsync(proposal, default);

        Assert.Equal("Chicken rice", Assert.Single(after.Accepted).Payload["query"]);
    }
}
