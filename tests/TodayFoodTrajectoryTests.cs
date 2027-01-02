using System.Data.Common;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;
using Nutrition.Api.Services;
using Xunit;

namespace Nutrition.Tests;

/// <summary>Food for a day that is still open leaves the expenditure estimate as it is, and must cost no rebuild.</summary>
public sealed class TodayFoodTrajectoryTests : IAsyncLifetime
{
    private readonly SqliteConnection connection = new("Data Source=:memory:");
    private readonly CommandLog commands = new();
    private AppDb db = null!;
    private AppUser user = null!;
    private SyncService sync = null!;
    private ExpenditureTrajectoryService trajectory = null!;
    private DateOnly today;

    public async Task InitializeAsync()
    {
        await connection.OpenAsync();
        db = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).AddInterceptors(commands).Options);
        await db.Database.EnsureCreatedAsync();
        user = await TestUsers.CreateAsync(db, "today-food");
        db.CurrentUser = user.Id;
        trajectory = new ExpenditureTrajectoryService(db);
        sync = new SyncService(db, trajectory: trajectory);
        await Apply("profile", user.Id, 0, new Profile
        {
            Age = 30, HeightCm = 175, WeightKg = 80, Sex = "male", Activity = 1.4,
            Goal = "maintain", Maintenance = 2500, TimeZone = "UTC"
        });
        today = ProfileClock.Today(user.ProfileJson);
        for (var back = 30; back > 0; back--)
        {
            await Food(today.AddDays(-back), 2300 + back * 7);
            if (back % 3 == 0) await Apply("weight", Guid.NewGuid(), 0, new { date = today.AddDays(-back), kg = 80 - back * .02 });
        }
    }

    public async Task DisposeAsync()
    {
        await db.DisposeAsync();
        await connection.DisposeAsync();
    }

    private Task<long> Apply(string kind, Guid id, long expected, object data, bool delete = false)
        => sync.Apply(new(Guid.NewGuid(), kind, id, expected, JsonSerializer.SerializeToElement(data, Json.Options), delete), default)
            .ContinueWith(applied => (long)applied.GetAwaiter().GetResult(), TaskScheduler.Default);

    private async Task<(Guid Id, long Revision)> Food(DateOnly date, double calories, Guid? id = null, long expected = 0)
    {
        var record = id ?? Guid.NewGuid();
        return (record, await Apply("entry", record, expected, new { date, time = "12:00", name = "Rice", calories, quantity = 1, unit = "serving", source = "manual" }));
    }

    private Task<List<DailyExpenditureEstimate>> Estimates() => db.ExpenditureEstimates.AsNoTracking().OrderBy(item => item.Date).ToListAsync();
    private static object Figures(DailyExpenditureEstimate item) => new { item.Date, item.Expenditure, item.SuggestedCalories, item.Confidence, item.HoldReason, item.Observed, item.Gain, item.TrendWeightKg, item.EffectiveGoal, item.GoalRatePercent };

    [Fact]
    public async Task Logging_editing_and_deleting_food_today_or_tomorrow_keeps_every_figure_without_a_rebuild()
    {
        var before = await Estimates();
        commands.Clear();

        var (id, revision) = await Food(today, 900);
        revision = (await Food(today, 1400, id, revision)).Revision;
        await Apply("entry", id, revision, new { }, delete: true);
        var (_, last) = await Food(today.AddDays(1), 700);

        Assert.DoesNotContain(commands.Texts, Rebuild);
        var after = await Estimates();
        Assert.Equal(before.Select(Figures), after.Select(Figures));
        Assert.Equal(last, after[^1].SourceRevision);

        // What was carried over is what a full rebuild arrives at, and the next read finds nothing to redo.
        await trajectory.RebuildFrom(today.AddDays(-(ExpenditureTrajectoryService.BackfillDays - 1)), last, default);
        Assert.Equal(after.Select(Figures), (await Estimates()).Select(Figures));
    }

    [Fact]
    public async Task Food_moved_from_a_past_day_to_today_still_rebuilds_from_the_day_it_left()
    {
        var past = await db.Entries.AsNoTracking().SingleAsync(entry => entry.Date == today.AddDays(-1));
        commands.Clear();
        await Food(today, past.Calories, past.Id, past.Revision);
        Assert.Contains(commands.Texts, Rebuild);
    }

    [Fact]
    public async Task The_first_food_of_a_new_day_settles_the_day_before_it()
    {
        // Yesterday's snapshot is the newest, as it is when nothing has been read since midnight.
        await db.ExpenditureEstimates.Where(item => item.Date == today).ExecuteDeleteAsync();
        await Food(today, 500);
        Assert.Equal(today, (await Estimates())[^1].Date);
    }

    [Fact]
    public async Task A_snapshot_that_is_behind_or_from_an_older_calculation_is_rebuilt()
    {
        await db.ExpenditureEstimates.Where(item => item.Date == today).ExecuteUpdateAsync(set => set.SetProperty(item => item.SourceRevision, 1));
        db.ChangeTracker.Clear();
        commands.Clear();
        var (_, revision) = await Food(today, 500);
        Assert.Contains(commands.Texts, Rebuild);
        Assert.Equal(revision, (await Estimates())[^1].SourceRevision);

        await db.ExpenditureEstimates.Where(item => item.Date == today).ExecuteUpdateAsync(set => set.SetProperty(item => item.AlgorithmVersion, "older"));
        db.ChangeTracker.Clear();
        await Food(today, 400);
        Assert.Equal(ExpenditureTrajectory.AlgorithmVersion, (await Estimates())[^1].AlgorithmVersion);
    }

    /// A rebuild always starts by clearing the snapshots it is about to write.
    private static bool Rebuild(string command) => command.StartsWith("DELETE FROM \"DailyExpenditureEstimates\"", StringComparison.Ordinal);

    private sealed class CommandLog : DbCommandInterceptor
    {
        private readonly List<string> texts = [];
        public IReadOnlyList<string> Texts => texts;
        public void Clear() => texts.Clear();
        public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(DbCommand command, CommandEventData data, InterceptionResult<int> result, CancellationToken ct = default)
        {
            texts.Add(command.CommandText);
            return base.NonQueryExecutingAsync(command, data, result, ct);
        }
    }
}
