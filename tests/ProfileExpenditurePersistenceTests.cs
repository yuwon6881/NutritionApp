using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;
using Nutrition.Api.Endpoints;
using Nutrition.Api.Services;
using Xunit;

namespace Nutrition.Tests;

public sealed class ProfileExpenditurePersistenceTests
{
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Corrected_profile_reseeds_the_proposal_without_rewriting_accepted_targets(bool diaryWeight)
    {
        await using var connection = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var user = await TestUsers.CreateAsync(db, "profile-correction");
        db.CurrentUser = user.Id;
        var trajectory = new ExpenditureTrajectoryService(db);
        var sync = new SyncService(db, trajectory: trajectory);
        var coach = new CoachingService(db, trajectory);
        var before = new Profile
        {
            Age = 25, HeightCm = 180, WeightKg = 80, Sex = "male", ActivityLevel = ActivityLevels.Lifting,
            Goal = "maintain", TimeZone = "UTC"
        };
        await sync.Apply(new(Guid.NewGuid(), "profile", user.Id, 0,
            JsonSerializer.SerializeToElement(before, Json.Options)), default);
        var proposal = await coach.Preview(default);
        await coach.Accept(Guid.NewGuid(), proposal.Revision, default);
        var accepted = await db.Plans.SingleAsync();
        var acceptedJson = accepted.ResultJson;
        var today = ProfileClock.Today(user.ProfileJson);
        if (diaryWeight)
            await sync.Apply(new(Guid.NewGuid(), "weight", Guid.NewGuid(), 0,
                JsonSerializer.SerializeToElement(new { date = today, kg = 66 }, Json.Options)), default);
        var after = before with { HeightCm = 173, WeightKg = diaryWeight ? 75 : 66 };
        await sync.Apply(new(Guid.NewGuid(), "profile", user.Id, user.ProfileRevision,
            JsonSerializer.SerializeToElement(after, Json.Options)), default);
        var corrected = await coach.Preview(default);
        Assert.Equal(2229.21875, corrected.Result.Expenditure);
        Assert.Equal(2229, corrected.Result.Calories);
        Assert.Equal(acceptedJson, (await db.Plans.SingleAsync()).ResultJson);
    }

    [Fact]
    public async Task A_later_window_rebuild_does_not_reseed_a_corrected_profile_from_the_pre_correction_snapshot()
    {
        await using var connection = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var user = await TestUsers.CreateAsync(db, "profile-correction-seed");
        db.CurrentUser = user.Id;
        var trajectory = new ExpenditureTrajectoryService(db);
        var sync = new SyncService(db, trajectory: trajectory);
        var before = new Profile
        {
            Age = 30, HeightCm = 175, WeightKg = 80, Sex = "male", Activity = 1.4,
            Goal = "maintain", Maintenance = 3500, TimeZone = "UTC"
        };
        await sync.Apply(new(Guid.NewGuid(), "profile", user.Id, 0,
            JsonSerializer.SerializeToElement(before, Json.Options)), default);
        var today = ProfileClock.Today(user.ProfileJson);
        var start = today.AddDays(-(ExpenditureTrajectoryService.BackfillDays - 1));
        // Yesterday's window left a snapshot just before today's, computed from the old profile.
        db.ExpenditureEstimates.Add(new DailyExpenditureEstimate
        {
            UserId = user.Id, Date = start.AddDays(-1), Expenditure = 3500,
            SourceRevision = user.TrajectoryRevision, AlgorithmVersion = ExpenditureTrajectory.AlgorithmVersion
        });
        await db.SaveChangesAsync();

        await sync.Apply(new(Guid.NewGuid(), "profile", user.Id, user.ProfileRevision,
            JsonSerializer.SerializeToElement(before with { Maintenance = 2500 }, Json.Options)), default);
        var corrected = await TodayExpenditure(db, today);
        Assert.Equal(2500, corrected);

        await trajectory.RebuildFrom(start, user.TrajectoryRevision, default);
        Assert.Equal(corrected, await TodayExpenditure(db, today));
    }

    [Fact]
    public async Task A_partial_rebuild_leaves_a_window_that_needs_no_further_rebuild()
    {
        await using var connection = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var user = await TestUsers.CreateAsync(db, "partial-rebuild-revision");
        db.CurrentUser = user.Id;
        var trajectory = new ExpenditureTrajectoryService(db);
        var sync = new SyncService(db, trajectory: trajectory);
        var profile = new Profile
        {
            Age = 30, HeightCm = 175, WeightKg = 80, Sex = "male", Activity = 1.4,
            Goal = "maintain", Maintenance = 2500, TimeZone = "UTC"
        };
        await sync.Apply(new(Guid.NewGuid(), "profile", user.Id, 0,
            JsonSerializer.SerializeToElement(profile, Json.Options)), default);
        var today = ProfileClock.Today(user.ProfileJson);
        var revision = await sync.Apply(new(Guid.NewGuid(), "entry", Guid.NewGuid(), 0,
            JsonSerializer.SerializeToElement(new { date = today.AddDays(-1), name = "Rice", calories = 500, quantity = 1, unit = "serving" }, Json.Options)), default);

        // Read straight from the table: EnsureThroughToday would hide a stale window by rebuilding it.
        var rows = await db.ExpenditureEstimates.AsNoTracking().OrderBy(row => row.Date).ToListAsync();
        Assert.Equal(ExpenditureTrajectoryService.BackfillDays, rows.Count);
        Assert.All(rows.Where(row => row.Date >= today.AddDays(-1)), row => Assert.Equal(revision, row.SourceRevision));
        var stamps = rows.Select(row => row.SourceRevision).ToArray();
        await trajectory.EnsureThroughToday(default);
        Assert.Equal(stamps, await db.ExpenditureEstimates.AsNoTracking().OrderBy(row => row.Date).Select(row => row.SourceRevision).ToArrayAsync());
    }

    [Fact]
    public void BuildAcceptedTargetIntervals_ignores_deleted_plans()
    {
        var today = new DateOnly(2026, 12, 19);
        var activeStart = today.AddDays(-10);
        var deletedDate = today.AddDays(-5);
        var active = new AcceptedPlan
        {
            Id = Guid.NewGuid(),
            Date = activeStart,
            ResultJson = JsonSerializer.Serialize(new CoachResult(true, false, 2000, 2500, 150, 65, 200, "cut") { WeeklyCalories = 14000, EffectiveGoal = "lose" }, Json.Options)
        };
        var deleted = new AcceptedPlan
        {
            Id = Guid.NewGuid(),
            Date = deletedDate,
            Deleted = true,
            ResultJson = JsonSerializer.Serialize(new CoachResult(true, false, 2800, 2500, 150, 80, 350, "bulk") { WeeklyCalories = 19600, EffectiveGoal = "gain" }, Json.Options)
        };
        var intervals = RecordEndpoints.BuildAcceptedTargetIntervals([active, deleted], today);
        var only = Assert.Single(intervals);
        Assert.Equal(activeStart, only.Start);
        Assert.Equal(today, only.End);
        Assert.Equal(2000, only.Calories);
    }

    [Fact]
    public async Task Goal_transition_keeps_historical_suggested_calories_on_the_earlier_plan()
    {
        await using var connection = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var user = await TestUsers.CreateAsync(db, "goal-transition-guidance");
        db.CurrentUser = user.Id;
        var trajectory = new ExpenditureTrajectoryService(db);
        var sync = new SyncService(db, trajectory: trajectory);
        var coach = new CoachingService(db, trajectory);
        var cut = new Profile
        {
            Age = 30, HeightCm = 175, WeightKg = 80, Sex = "male", Activity = 1.4,
            Goal = "lose", GoalRatePercent = -0.5, Maintenance = 2500, TimeZone = "UTC"
        };
        await sync.Apply(new(Guid.NewGuid(), "profile", user.Id, 0,
            JsonSerializer.SerializeToElement(cut, Json.Options)), default);
        var today = ProfileClock.Today(user.ProfileJson);
        for (var i = 1; i <= 28; i++)
        {
            db.Entries.Add(new DiaryEntry { Id = Guid.NewGuid(), UserId = user.Id, Date = today.AddDays(-i), Name = "Meals", Calories = 2500 });
            db.Weights.Add(new Weight { Id = Guid.NewGuid(), UserId = user.Id, Date = today.AddDays(-i), Kg = 80 });
        }
        await db.SaveChangesAsync();
        var proposal = await coach.Preview(default);
        await coach.Accept(Guid.NewGuid(), proposal.Revision, default);
        var plan = await db.Plans.SingleAsync();
        plan.Date = today.AddDays(-10);
        await db.SaveChangesAsync();

        var bulk = cut with { Goal = "gain", GoalRatePercent = 0.25 };
        await sync.Apply(new(Guid.NewGuid(), "profile", user.Id, user.ProfileRevision,
            JsonSerializer.SerializeToElement(bulk, Json.Options)), default);

        var yesterdayRow = await db.ExpenditureEstimates.AsNoTracking().SingleAsync(item => item.Date == today.AddDays(-1));
        var todayRow = await db.ExpenditureEstimates.AsNoTracking().SingleAsync(item => item.Date == today);
        Assert.Equal("lose", yesterdayRow.EffectiveGoal);
        Assert.NotNull(yesterdayRow.SuggestedCalories);
        Assert.True(yesterdayRow.SuggestedCalories < 2500);
        Assert.Equal("gain", todayRow.EffectiveGoal);
        Assert.NotNull(todayRow.SuggestedCalories);
        Assert.True(todayRow.SuggestedCalories > 2500);
    }

    private static async Task<double?> TodayExpenditure(AppDb db, DateOnly today)
        => (await db.ExpenditureEstimates.AsNoTracking().SingleAsync(item => item.Date == today)).Expenditure;
}
