using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;
using Nutrition.Api.Services;
using System.Text.Json;
using Xunit;
namespace Nutrition.Tests;

/// <summary>
/// A day decision is one row per date. A device that queued a decision without seeing the saved
/// one (another device decided first, or its cached diary was stale) must not be left holding an
/// unresolvable conflict, and it must never replace the saved decision.
/// </summary>
public class DayDecisionSyncTests
{
    private static async Task<(AppDb db,Microsoft.Data.Sqlite.SqliteConnection connection,AppUser user)> Open()
    {
        var connection=new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");await connection.OpenAsync();
        var db=new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);await db.Database.EnsureCreatedAsync();
        var user=await TestUsers.CreateAsync(db,"alice");db.CurrentUser=user.Id;
        return (db,connection,user);
    }

    private static Mutation Day(Guid recordId,long expected,DateOnly date,string status)
        =>new(Guid.NewGuid(),"day",recordId,expected,JsonSerializer.SerializeToElement(new{date,status}));

    [Fact] public async Task A_second_device_deciding_the_same_date_is_accepted_without_a_duplicate_row()
    {
        var (db,connection,_)=await Open();await using var _db=db;await using var _connection=connection;
        var sync=new SyncService(db);var date=ProfileClock.Today("").AddDays(-1);
        var first=Guid.NewGuid();
        await sync.Apply(Day(first,0,date,"not_logged"),default);
        var revision=await sync.Apply(Day(Guid.NewGuid(),0,date,"not_logged"),default);
        var day=await db.Days.SingleAsync();
        Assert.Equal(first,day.Id);Assert.Equal("not_logged",day.Status);Assert.Equal(revision,day.Revision);
    }

    [Fact] public async Task A_decision_queued_without_seeing_the_saved_one_keeps_the_saved_decision()
    {
        var (db,connection,user)=await Open();await using var _db=db;await using var _connection=connection;
        var sync=new SyncService(db);var date=ProfileClock.Today("").AddDays(-1);
        await sync.Apply(Day(Guid.NewGuid(),0,date,"fasting"),default);
        var revision=await sync.Apply(Day(Guid.NewGuid(),0,date,"not_logged"),default);
        var day=await db.Days.SingleAsync();
        Assert.Equal("fasting",day.Status);
        // Re-stamped so the queuing device's conditional refresh returns the saved row.
        Assert.Equal(revision,day.Revision);Assert.Equal(revision,user.DiaryRevision);
    }

    [Fact] public async Task A_stale_revision_on_a_known_day_keeps_the_saved_decision()
    {
        var (db,connection,_)=await Open();await using var _db=db;await using var _connection=connection;
        var sync=new SyncService(db);var date=ProfileClock.Today("").AddDays(-1);var id=Guid.NewGuid();
        var saved=await sync.Apply(Day(id,0,date,"not_logged"),default);
        await sync.Apply(Day(id,saved,date,"fasting"),default);
        var revision=await sync.Apply(Day(id,saved,date,"incomplete"),default);
        var day=await db.Days.SingleAsync();
        Assert.Equal("fasting",day.Status);Assert.Equal(revision,day.Revision);
    }

    [Fact] public async Task A_removed_row_for_the_date_accepts_the_new_decision()
    {
        var (db,connection,user)=await Open();await using var _db=db;await using var _connection=connection;
        var date=ProfileClock.Today("").AddDays(-1);var saved=Guid.NewGuid();
        db.Days.Add(new DayStatus{Id=saved,UserId=user.Id,Date=date,Status="fasting",Deleted=true,Revision=3});
        await db.SaveChangesAsync();
        await new SyncService(db).Apply(Day(Guid.NewGuid(),0,date,"not_logged"),default);
        var day=await db.Days.SingleAsync();
        Assert.Equal(saved,day.Id);Assert.Equal("not_logged",day.Status);Assert.False(day.Deleted);
    }

    [Fact] public async Task A_current_decision_still_updates_the_saved_day()
    {
        var (db,connection,_)=await Open();await using var _db=db;await using var _connection=connection;
        var sync=new SyncService(db);var date=ProfileClock.Today("").AddDays(-1);var id=Guid.NewGuid();
        var saved=await sync.Apply(Day(id,0,date,"not_logged"),default);
        await sync.Apply(Day(id,saved,date,"fasting"),default);
        Assert.Equal("fasting",(await db.Days.SingleAsync()).Status);
    }
    [Fact] public async Task A_units_or_unlogged_day_edit_that_omits_the_weight_goal_basis_keeps_the_saved_basis()
    {
        var (db,connection,user)=await Open();await using var _db=db;await using var _connection=connection;
        var sync=new SyncService(db);
        var revision=await sync.Apply(new(Guid.NewGuid(),"settings",user.Id,user.CoachingSettingsRevision,
            JsonSerializer.SerializeToElement(new{checkInWeekday=1,weightGoalMetric="trend"},Json.Options)),default);
        // Coach's unit toggles and the unlogged-day shortcut send their own fields only.
        await sync.Apply(new(Guid.NewGuid(),"settings",user.Id,revision,
            JsonSerializer.SerializeToElement(new{checkInWeekday=1,weightUnit="lb",missingDayAction="fasting"},Json.Options)),default);
        var saved=await db.Users.SingleAsync(item=>item.Id==user.Id);
        Assert.Equal("trend",saved.WeightGoalMetric);
        Assert.Equal("lb",saved.WeightUnit);
    }

    [Fact] public async Task Deleting_all_entries_from_a_partially_logged_Sunday_reclassifies_it_unlogged_and_shifts_maintenance_while_accepted_target_stays_fixed()
    {
        var (db,connection,user)=await Open();await using var _db=db;await using var _connection=connection;
        var trajectory=new ExpenditureTrajectoryService(db);
        var sync=new SyncService(db,trajectory:trajectory);
        var coach=new CoachingService(db,trajectory);
        using var cache=new Microsoft.Extensions.Caching.Memory.MemoryCache(new Microsoft.Extensions.Caching.Memory.MemoryCacheOptions{SizeLimit=32});
        var progress=new ProgressSummaryService(db,trajectory,cache);

        var profile=new Nutrition.Api.Domain.Profile
        {
            Age=30,HeightCm=175,WeightKg=80,Sex="male",Activity=1.4,
            Goal="lose",Maintenance=2500,GoalRatePercent=-.5,TimeZone="UTC"
        };
        await sync.Apply(new(Guid.NewGuid(),"profile",user.Id,0,JsonSerializer.SerializeToElement(profile,Json.Options)),default);
        var initialPreview=await coach.Preview(default);
        await coach.Accept(Guid.NewGuid(),initialPreview.Revision,default);
        var acceptedBefore=await db.Plans.AsNoTracking().SingleAsync();
        var today=ProfileClock.Today(user.ProfileJson);
        var targetBefore=NutritionDailySummaryService.Targets(acceptedBefore,today);
        Assert.NotNull(targetBefore);

        // Pick the most recent strictly past Sunday so it sits inside the active 28-day window.
        var daysSinceSunday=(int)today.DayOfWeek;
        var sunday=today.AddDays(daysSinceSunday==0?-7:-daysSinceSunday);
        Assert.Equal(DayOfWeek.Sunday,sunday.DayOfWeek);
        Assert.True(sunday<today);

        // Seed 28 days of stable 80 kg weigh-ins and complete 2500 kcal diary days except Sunday.
        for(var offset=28;offset>=1;offset--)
        {
            var date=today.AddDays(-offset);
            db.Weights.Add(new Weight{Id=Guid.NewGuid(),UserId=user.Id,Date=date,Kg=80,Revision=1});
            if(date!=sunday)
                db.Entries.Add(new DiaryEntry{Id=Guid.NewGuid(),UserId=user.Id,Date=date,Name="Meals",Calories=2500,Quantity=1,Unit="serving",Revision=1});
        }
        db.Weights.Add(new Weight{Id=Guid.NewGuid(),UserId=user.Id,Date=today,Kg=80,Revision=1});
        await db.SaveChangesAsync();

        // Log two partial entries on Sunday (600 kcal total) via SyncService so trajectory rebuilds.
        var firstEntryId=Guid.NewGuid();
        var secondEntryId=Guid.NewGuid();
        var firstRev=await sync.Apply(new(Guid.NewGuid(),"entry",firstEntryId,0,
            JsonSerializer.SerializeToElement(new{date=sunday,name="Coffee and toast",calories=350,quantity=1,unit="serving"},Json.Options)),default);
        var secondRev=await sync.Apply(new(Guid.NewGuid(),"entry",secondEntryId,0,
            JsonSerializer.SerializeToElement(new{date=sunday,name="Snack",calories=250,quantity=1,unit="serving"},Json.Options)),default);

        var estimateBefore=await db.ExpenditureEstimates.AsNoTracking().SingleAsync(item=>item.Date==today);
        var summaryBefore=await progress.Get("month",default);
        var sundayBefore=summaryBefore.Energy.Series.Single(item=>item.Date==sunday);
        var previewBefore=await coach.Preview(default);
        Assert.True(sundayBefore.Complete);
        Assert.Equal(600,sundayBefore.Intake);
        Assert.Equal(1,previewBefore.Evidence!.LowLoggedDays);
        Assert.Equal(0,previewBefore.Evidence.UnloggedDays);
        Assert.True(estimateBefore.Expenditure<2500);

        // Bulk-delete / held-delete both entries on Sunday; the second omits data.date to prove
        // server-side storedDate lookup still rebuilds from Sunday through today.
        var afterFirstDeleteRev=await sync.Apply(new(Guid.NewGuid(),"entry",firstEntryId,firstRev,
            JsonSerializer.SerializeToElement(new{date=sunday},Json.Options),Delete:true),default);
        var afterFirstDeleteSummary=await progress.Get("month",default);
        var sundayAfterFirstDelete=afterFirstDeleteSummary.Energy.Series.Single(item=>item.Date==sunday);
        Assert.True(sundayAfterFirstDelete.Complete);
        Assert.Equal(250,sundayAfterFirstDelete.Intake);

        var finalRev=await sync.Apply(new(Guid.NewGuid(),"entry",secondEntryId,secondRev,
            JsonSerializer.SerializeToElement(new{},Json.Options),Delete:true),default);
        Assert.True(finalRev>afterFirstDeleteRev);

        // Sunday is now reclassified as unlogged and trajectory snapshots from Sunday through today are rebuilt.
        var summaryAfter=await progress.Get("month",default);
        var sundayAfter=summaryAfter.Energy.Series.Single(item=>item.Date==sunday);
        Assert.False(sundayAfter.Complete);
        Assert.Null(sundayAfter.Intake);
        Assert.Null(sundayAfter.Balance);

        var rebuiltFromSunday=await db.ExpenditureEstimates.AsNoTracking()
            .Where(item=>item.Date>=sunday&&item.Date<=today)
            .OrderBy(item=>item.Date)
            .ToListAsync();
        Assert.All(rebuiltFromSunday,row=>Assert.Equal(finalRev,row.SourceRevision));
        var estimateAfter=rebuiltFromSunday.Single(item=>item.Date==today);
        Assert.True(estimateAfter.Expenditure>estimateBefore.Expenditure,
            $"expected maintenance to shift up after deleting partial Sunday ({estimateAfter.Expenditure:0.##} > {estimateBefore.Expenditure:0.##})");
        Assert.True(estimateAfter.SuggestedCalories>estimateBefore.SuggestedCalories,
            $"expected suggested calories to shift up ({estimateAfter.SuggestedCalories} > {estimateBefore.SuggestedCalories})");

        var previewAfter=await coach.Preview(default);
        Assert.Equal(0,previewAfter.Evidence!.LowLoggedDays);
        Assert.Equal(1,previewAfter.Evidence.UnloggedDays);
        Assert.True(previewAfter.Result.Expenditure>previewBefore.Result.Expenditure);

        // Accepted calorie target stays fixed until check-in; only maintenance/suggested target shifts.
        var acceptedAfter=await db.Plans.AsNoTracking().SingleAsync();
        var targetAfter=NutritionDailySummaryService.Targets(acceptedAfter,today);
        Assert.Equal(acceptedBefore.ResultJson,acceptedAfter.ResultJson);
        Assert.Equal(targetBefore,targetAfter);
    }
}
