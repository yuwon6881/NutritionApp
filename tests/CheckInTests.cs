using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;
using Nutrition.Api.Services;
using System.Text.Json;
using Xunit;

namespace Nutrition.Tests;

public sealed class CheckInTests
{
    [Theory]
    [InlineData("2026-09-07", "2026-09-07")]
    [InlineData("2026-09-08", "2026-09-07")]
    [InlineData("2026-09-13", "2026-09-07")]
    public void Week_start_is_monday(string input, string expected)
    {
        Assert.Equal(DateOnly.Parse(expected), CheckInWeek.WeekStart(DateOnly.Parse(input)));
    }

    [Theory]
    [InlineData(0, "2026-09-06", "2026-09-13")]
    [InlineData(1, "2026-09-07", "2026-09-14")]
    [InlineData(2, "2026-09-08", "2026-09-15")]
    [InlineData(3, "2026-09-09", "2026-09-16")]
    [InlineData(4, "2026-09-03", "2026-09-10")]
    [InlineData(5, "2026-09-04", "2026-09-11")]
    [InlineData(6, "2026-09-05", "2026-09-12")]
    public void Selected_weekday_periods_have_stable_boundaries(int weekday, string expectedStart, string expectedNext)
    {
        var date = new DateOnly(2026, 9, 9);
        Assert.Equal(DateOnly.Parse(expectedStart), CheckInWeek.PeriodStart(date, weekday));
        Assert.Equal(DateOnly.Parse(expectedNext), CheckInWeek.NextOccurrenceAfter(date, weekday));
    }

    [Theory]
    [InlineData("2026-09-06", "2026-09-14")] // Sunday activation: not the next day, the Monday after
    [InlineData("2026-09-07", "2026-09-14")] // Monday activation: one week later
    [InlineData("2026-09-09", "2026-09-21")] // Wednesday activation: the first Monday a full week on
    public void The_first_check_in_waits_a_full_week_after_a_plan(string planDate, string expected)
        => Assert.Equal(DateOnly.Parse(expected), CheckInWeek.NextCheckIn(DateOnly.Parse(planDate), CheckInWeek.Monday));

    [Fact]
    public async Task A_plan_activated_the_day_before_check_in_day_is_not_proposed_again_next_day()
    {
        await using var connection = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var user = await NewUser(db);
        var today = ProfileClock.Today(user.ProfileJson);
        var yesterday = today.AddDays(-1);
        db.Plans.Add(AddPlan(user, yesterday));
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        db.CurrentUser = user.Id;

        var preview = await new CoachingService(db, new ExpenditureTrajectoryService(db)).Preview(default);

        Assert.False(preview.CanAccept);
        Assert.Equal(CheckInWeek.NextCheckIn(yesterday), preview.NextCheckIn);
        Assert.True(preview.NextCheckIn >= yesterday.AddDays(7));
    }

    [Fact]
    public async Task Monday_check_in_is_available_and_a_decline_hides_it_until_the_next_week()
    {
        await using var connection = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var user = await NewUser(db);
        var today = ProfileClock.Today(user.ProfileJson);
        // Accepted on the previous check-in day, so this week's check-in is exactly due.
        var plan = AddPlan(user, CheckInWeek.WeekStart(today).AddDays(-7));
        db.Plans.Add(plan);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        db.CurrentUser = user.Id;

        var coach = new CoachingService(db, new ExpenditureTrajectoryService(db));
        var preview = await coach.Preview(default);

        Assert.Equal(CheckInWeek.WeekStart(today), preview.WeekStart);
        Assert.Equal(CheckInWeek.NextCheckIn(plan.Date), preview.NextCheckIn);
        Assert.True(preview.CanAccept);

        var id = Guid.NewGuid();
        var declined = await coach.Decline(id, preview.Revision, default);
        Assert.Equal(preview.WeekStart, declined.WeekStart);
        Assert.Equal("declined", declined.Decision);
        Assert.False((await coach.Preview(default)).CanAccept);

        var replay = await coach.Decline(id, preview.Revision, default);
        Assert.Equal(declined.Id, replay.Id);
        var conflict = await Assert.ThrowsAsync<DomainException>(() => coach.Decline(id, preview.Revision + 1, default));
        Assert.Equal(409, conflict.Status);
    }

    [Fact]
    public async Task A_profile_revision_change_keeps_the_proposal_available_immediately()
    {
        await using var connection = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var user = await NewUser(db);
        var today = ProfileClock.Today(user.ProfileJson);
        db.Plans.Add(AddPlan(user, CheckInWeek.WeekStart(today).AddDays(-7)));
        await db.SaveChangesAsync();
        db.CurrentUser = user.Id;
        var coach = new CoachingService(db, new ExpenditureTrajectoryService(db));
        var first = await coach.Preview(default);
        await coach.Decline(Guid.NewGuid(), first.Revision, default);

        user = await db.Users.SingleAsync(u => u.Id == user.Id);
        user.ProfileJson = Json.Write(Json.Read<Profile>(user.ProfileJson) with { Activity = 1.6 });
        user.ProfileRevision++;
        user.Revision++;
        await db.SaveChangesAsync();

        var changed = await coach.Preview(default);
        Assert.True(changed.CanAccept);
        Assert.NotEqual(first.Revision, changed.Revision);
    }

    [Fact]
    public async Task A_settings_only_change_waits_until_the_next_selected_occurrence()
    {
        await using var connection = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var user = await NewUser(db);
        var today = ProfileClock.Today(user.ProfileJson);
        db.Plans.Add(AddPlan(user, today));
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        db.CurrentUser = user.Id;

        Assert.Equal("ask", user.MissingDayAction);
        var sync = new SyncService(db);
        var settingsRevision = await sync.Apply(new(Guid.NewGuid(), "settings", user.Id, user.CoachingSettingsRevision,
            JsonSerializer.SerializeToElement(new { checkInWeekday = 5, weightUnit = "lb", energyUnit = "kj", heightUnit = "ft-in", missingDayAction = "fasting" }, Json.Options)), default);
        var savedSettings = await db.Users.SingleAsync(item => item.Id == user.Id);
        Assert.Equal(settingsRevision, savedSettings.CoachingSettingsRevision);
        Assert.Equal("lb", savedSettings.WeightUnit);
        Assert.Equal("kj", savedSettings.EnergyUnit);
        Assert.Equal("ft-in", savedSettings.HeightUnit);
        Assert.Equal("fasting", savedSettings.MissingDayAction);

        await Assert.ThrowsAsync<DomainException>(() => sync.Apply(new(Guid.NewGuid(), "settings", user.Id, savedSettings.CoachingSettingsRevision,
            JsonSerializer.SerializeToElement(new { missingDayAction = "invalid_choice" }, Json.Options)), default));

        var preview = await new CoachingService(db, new ExpenditureTrajectoryService(db)).Preview(default);
        Assert.False(preview.CanAccept);
        Assert.Equal(CheckInWeek.NextOccurrenceAfter(today, 5), preview.NextCheckIn);
        Assert.Contains("check-in day changed", preview.HoldReason);
    }

    [Fact]
    public async Task Goal_completion_waits_for_trend_and_replays_idempotently()
    {
        await using var connection = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var user = await NewUser(db);
        var profile = Json.Read<Profile>(user.ProfileJson) with
        {
            Goal = "lose", PhaseMode = "weight", PhaseStartWeightKg = 80, TargetWeightKg = 75,
            EnergyAdjustmentPercent = 15
        };
        user.ProfileJson = Json.Write(profile);
        user.ProfileRevision++;
        user.Revision++;
        var today = ProfileClock.Today(user.ProfileJson);
        db.Weights.AddRange(
            new Weight { Id = Guid.NewGuid(), UserId = user.Id, Date = today.AddDays(-3), Kg = 80 },
            new Weight { Id = Guid.NewGuid(), UserId = user.Id, Date = today.AddDays(-2), Kg = 80 },
            new Weight { Id = Guid.NewGuid(), UserId = user.Id, Date = today.AddDays(-1), Kg = 74.8 });
        await db.SaveChangesAsync();

        var coach = new CoachingService(db, new ExpenditureTrajectoryService(db));
        var waitId = Guid.NewGuid();
        var waitRevision = user.Revision;
        var waiting = await coach.CompleteGoal(waitId, waitRevision, "await-trend", default);
        Assert.Equal("await-trend", waiting.Decision);
        Assert.Equal("scale", waiting.ReachedBy);
        Assert.Equal(waiting.Id, (await coach.CompleteGoal(waitId, waitRevision, "await-trend", default)).Id);
        var conflict = await Assert.ThrowsAsync<DomainException>(() => coach.CompleteGoal(waitId, waitRevision, "completed", default));
        Assert.Equal(409, conflict.Status);

        foreach (var weight in db.Weights) weight.Kg = 74.8;
        await db.SaveChangesAsync();
        var currentRevision = (await db.Users.SingleAsync(u => u.Id == user.Id)).Revision;
        var completeId = Guid.NewGuid();
        var completed = await coach.CompleteGoal(completeId, currentRevision, "completed", default);
        Assert.Equal("completed", completed.Decision);
        Assert.Equal("trend", completed.ReachedBy);
        Assert.Equal(completed.Id, (await coach.CompleteGoal(completeId, currentRevision, "completed", default)).Id);
    }

    [Fact]
    public async Task Waiting_for_the_trend_works_when_the_trend_is_already_the_account_setting_and_ends_with_the_scale()
    {
        await using var connection = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var user = await NewUser(db);
        user.ProfileJson = Json.Write(Json.Read<Profile>(user.ProfileJson) with
        {
            Goal = "lose", PhaseMode = "weight", PhaseStartWeightKg = 80, TargetWeightKg = 75, EnergyAdjustmentPercent = 15
        });
        // The setting can reach the server before the decision it was saved with.
        user.WeightGoalMetric = "trend";
        var today = ProfileClock.Today(user.ProfileJson);
        db.Weights.AddRange(Enumerable.Range(1, 3).Select(ago => new Weight
            { Id = Guid.NewGuid(), UserId = user.Id, Date = today.AddDays(-ago), Kg = ago == 1 ? 74.8 : 80 }));
        await db.SaveChangesAsync();

        var coach = new CoachingService(db, new ExpenditureTrajectoryService(db));
        // A goal that follows the trend is not finished by the scale.
        Assert.Equal(409, (await Assert.ThrowsAsync<DomainException>(() => coach.CompleteGoal(Guid.NewGuid(), user.Revision, "completed", default))).Status);
        var waiting = await coach.CompleteGoal(Guid.NewGuid(), user.Revision, "await-trend", default);
        Assert.Equal("scale", waiting.ReachedBy);
        Assert.Equal(409, (await Assert.ThrowsAsync<DomainException>(() => coach.CompleteGoal(Guid.NewGuid(), user.Revision, "completed", default))).Status);

        // Going back to the scale withdraws the wait, so the reading that reached the target counts again.
        await new SyncService(db).Apply(new(Guid.NewGuid(), "settings", user.Id, user.CoachingSettingsRevision,
            JsonSerializer.SerializeToElement(new { weightGoalMetric = "scale" }, Json.Options)), default);
        Assert.Empty(await db.PhaseDecisions.Where(item => !item.Deleted).ToListAsync());
        var completed = await coach.CompleteGoal(Guid.NewGuid(), user.Revision, "completed", default);
        Assert.Equal("completed", completed.Decision);
        Assert.False(completed.Deleted);
        Assert.Equal(1, await db.PhaseDecisions.CountAsync());
    }

    [Fact]
    public async Task Preview_does_not_queue_behind_a_held_account_lock_once_the_trajectory_is_current()
    {
        await using var connection = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        await NewUser(db);
        var coach = new CoachingService(db, new ExpenditureTrajectoryService(db));
        var before = await coach.Preview(default);

        await using var other = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await other.OpenAsync();
        await using var writerDb = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(other).Options);
        await writerDb.Database.EnsureCreatedAsync();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        CoachingPreview during;
        await using (await MutationLock.Acquire(writerDb, null, timeout.Token))
            during = await coach.Preview(timeout.Token);

        Assert.Equal(Json.Write(before), Json.Write(during));
    }

    private static async Task<AppUser> NewUser(AppDb db)
    {
        var user = await TestUsers.CreateAsync(db, "checkin-user");
        db.CurrentUser = user.Id;
        user.ProfileJson = Json.Write(new Profile
        {
            Age = 30, HeightCm = 175, WeightKg = 80, Sex = "male", Activity = 1.4,
            Goal = "maintain", Maintenance = 2500, TimeZone = "UTC"
        });
        user.ProfileRevision = 1;
        user.Revision = 1;
        await db.SaveChangesAsync();
        return user;
    }

    private static AcceptedPlan AddPlan(AppUser user, DateOnly date)
    {
        var result = new CoachResult(true, false, 2500, 2500, 150, 83.3, 312.5, "accepted")
        {
            EffectiveGoal = "maintain"
        };
        return new AcceptedPlan
        {
            Id = Guid.NewGuid(), UserId = user.Id, Revision = 2, Date = date,
            InputRevision = 1, ProfileRevision = user.ProfileRevision,
            ResultJson = Json.Write(result), ProfileJson = user.ProfileJson
        };
    }
}
