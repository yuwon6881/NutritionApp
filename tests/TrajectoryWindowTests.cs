using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;
using Nutrition.Api.Services;
using Xunit;

namespace Nutrition.Tests;

/// The 90-day window grows by a day at a time; these compare that with computing the whole window.
public sealed class TrajectoryWindowTests
{
    private static readonly Profile Cutting = new()
    {
        Age = 30, HeightCm = 175, WeightKg = 80, Sex = "male", Activity = 1.4,
        Goal = "lose", GoalRatePercent = -.5, Maintenance = 2500, TimeZone = "UTC"
    };

    private static async Task WithHistory(Func<AppDb, AppUser, ExpenditureTrajectoryService, DateOnly, Task> test)
    {
        await using var connection = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var user = await TestUsers.CreateAsync(db, "trajectory-window");
        db.CurrentUser = user.Id;
        user.ProfileJson = Json.Write(Cutting);
        user.ProfileRevision = user.TrajectoryRevision = user.Revision = 1;
        var today = ProfileClock.Today(user.ProfileJson);
        for (var offset = 150; offset >= 1; offset--)
        {
            var date = today.AddDays(-offset);
            db.Weights.Add(new Weight { Id = Guid.NewGuid(), UserId = user.Id, Date = date, Kg = 80 - (150 - offset) * .04 + offset % 3 * .15, Revision = 1 });
            db.Entries.Add(new DiaryEntry { Id = Guid.NewGuid(), UserId = user.Id, Date = date, Name = "Meals", Calories = 2050 + offset % 5 * 60, Quantity = 1, Unit = "serving", Revision = 1 });
        }
        await db.SaveChangesAsync();
        await test(db, user, new ExpenditureTrajectoryService(db), today);
    }

    private static Task<List<DailyExpenditureEstimate>> Rows(AppDb db)
        => db.ExpenditureEstimates.AsNoTracking().OrderBy(row => row.Date).ToListAsync();

    /// The table as the previous day left it: nothing for today, and yesterday computed while it was still open.
    private static async Task StepBackOneDay(AppDb db, DateOnly today)
    {
        await db.ExpenditureEstimates.Where(row => row.Date == today).ExecuteDeleteAsync();
        await db.ExpenditureEstimates.Where(row => row.Date == today.AddDays(-1))
            .ExecuteUpdateAsync(set => set.SetProperty(row => row.Expenditure, (double?)1).SetProperty(row => row.SuggestedCalories, (int?)1));
        await db.ExpenditureEstimates.Where(row => row.Date == today.AddDays(-40))
            .ExecuteUpdateAsync(set => set.SetProperty(row => row.HoldReason, "kept"));
        db.ChangeTracker.Clear();
    }

    private static void SameEstimates(IReadOnlyList<DailyExpenditureEstimate> expected, IReadOnlyList<DailyExpenditureEstimate> actual)
    {
        Assert.Equal(expected.Select(row => row.Date), actual.Select(row => row.Date));
        foreach (var (left, right) in expected.Zip(actual))
        {
            Assert.Equal(left.Expenditure!.Value, right.Expenditure!.Value, .01);
            Assert.Equal(left.TrendWeightKg!.Value, right.TrendWeightKg!.Value, .001);
            Assert.InRange(right.SuggestedCalories.GetValueOrDefault() - left.SuggestedCalories.GetValueOrDefault(), -1, 1);
            Assert.Equal(left.EffectiveGoal, right.EffectiveGoal);
        }
    }

    [Fact]
    public Task A_new_day_extends_the_window_and_matches_a_whole_rebuild() => WithHistory(async (db, _, trajectory, today) =>
    {
        await trajectory.EnsureThroughToday(default);
        var whole = await Rows(db);
        Assert.Equal(ExpenditureTrajectoryService.BackfillDays, whole.Count);
        Assert.Contains(whole, row => row.SuggestedCalories != null);
        await StepBackOneDay(db, today);

        var extended = await trajectory.EnsureThroughToday(default);

        SameEstimates(whole, extended);
        // Only the open day and the new one are computed again.
        Assert.Equal("kept", extended.Single(row => row.Date == today.AddDays(-40)).HoldReason);
    });

    [Fact]
    public Task The_first_save_of_a_new_day_settles_the_day_before_it() => WithHistory(async (db, user, trajectory, today) =>
    {
        await trajectory.EnsureThroughToday(default);
        var whole = await Rows(db);
        await StepBackOneDay(db, today);

        var revision = await new SyncService(db, trajectory: trajectory).Apply(new(Guid.NewGuid(), "entry", Guid.NewGuid(), 0,
            JsonSerializer.SerializeToElement(new { date = today, name = "Rice", calories = 500, quantity = 1, unit = "serving" }, Json.Options)), default);

        var saved = await Rows(db);
        SameEstimates(whole, saved);
        Assert.Equal(revision, saved[^1].SourceRevision);
        Assert.Equal("kept", saved.Single(row => row.Date == today.AddDays(-40)).HoldReason);
        // The window already includes the save, so reading it changes nothing.
        await trajectory.EnsureThroughToday(default);
        Assert.Equal("kept", (await Rows(db)).Single(row => row.Date == today.AddDays(-40)).HoldReason);
    });

    [Fact]
    public Task A_save_on_an_earlier_day_leaves_the_days_before_it_alone() => WithHistory(async (db, user, trajectory, today) =>
    {
        await trajectory.EnsureThroughToday(default);
        var revision = await new SyncService(db, trajectory: trajectory).Apply(new(Guid.NewGuid(), "entry", Guid.NewGuid(), 0,
            JsonSerializer.SerializeToElement(new { date = today.AddDays(-10), name = "Rice", calories = 900, quantity = 1, unit = "serving" }, Json.Options)), default);

        var saved = await Rows(db);
        Assert.All(saved, row => Assert.Equal(row.Date < today.AddDays(-10) ? 1 : revision, row.SourceRevision));
        await trajectory.RebuildFrom(today.AddDays(-(ExpenditureTrajectoryService.BackfillDays - 1)), revision, default);
        SameEstimates(await Rows(db), saved);
    });

    [Fact]
    public Task A_gap_in_the_window_is_rebuilt_from_the_start() => WithHistory(async (db, _, trajectory, today) =>
    {
        await trajectory.EnsureThroughToday(default);
        var whole = await Rows(db);
        await StepBackOneDay(db, today);
        await db.ExpenditureEstimates.Where(row => row.Date == today.AddDays(-20)).ExecuteDeleteAsync();

        var rebuilt = await trajectory.EnsureThroughToday(default);

        SameEstimates(whole, rebuilt);
        Assert.DoesNotContain(rebuilt, row => row.HoldReason == "kept");
    });
}
