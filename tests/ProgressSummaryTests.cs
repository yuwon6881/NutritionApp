using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;
using Nutrition.Api.Services;
using Xunit;

namespace Nutrition.Tests;

public sealed class ProgressSummaryTests
{
    [Theory]
    [InlineData(120)]
    [InlineData(121)]
    [InlineData(241)]
    [InlineData(360)]
    public void Long_history_preserves_calendar_months_and_known_balances(int months)
    {
        var start=new DateOnly(2000,1,1);
        var end=start.AddMonths(months);
        var days=Enumerable.Range(0,end.DayNumber-start.DayNumber).Select(i=>{
            var date=start.AddDays(i);
            var known=date.Day!=1;
            return new ProgressEnergyBucket(date,date,1800,2000,known?-200:null,known,1,1);
        }).ToArray();
        var rows=ProgressSummaryService.GroupEnergy(days,"monthly");
        Assert.Equal(months,rows.Count);
        Assert.All(rows,row=>{
            Assert.Equal(row.Date.Month,row.End.Month);
            Assert.Null(row.Balance);
            Assert.Equal(row.Days-1,row.BalanceDays);
            Assert.Equal(-200d*(row.Days-1),row.RecordedBalance);
        });
    }

    [Fact]
    public void Historical_range_is_inclusive_and_rejects_reversed_dates()
    {
        var today=new DateOnly(2026,1,1);
        Assert.Equal((new DateOnly(2024,2,1),new DateOnly(2024,2,29)),ProgressSummaryService.ResolveRange("range:2024-02-01:2024-02-29",today));
        Assert.Throws<DomainException>(()=>ProgressSummaryService.ResolveRange("range:2024-03-01:2024-02-29",today));
    }

    [Fact]
    public void Calendar_periods_include_the_end_date_and_clamp_month_subtraction()
    {
        var month=ProgressSummaryService.ResolveRange("month",new DateOnly(2026,3,31));
        var week=ProgressSummaryService.ResolveRange("week",new DateOnly(2026,3,31));
        var halfYear=ProgressSummaryService.ResolveRange("six-months",new DateOnly(2026,3,31));

        Assert.Equal(new DateOnly(2026,3,1),month.Start);
        Assert.Equal(new DateOnly(2026,3,31),month.End);
        Assert.Equal(7,week.End.DayNumber-week.Start.DayNumber+1);
        Assert.Equal(new DateOnly(2025,10,1),halfYear.Start);
        Assert.Equal("daily",ProgressSummaryService.EnergyGrouping("month",month.Start,month.End));
        Assert.Equal("weekly",ProgressSummaryService.EnergyGrouping("six-months",halfYear.Start,halfYear.End));
        Assert.Equal("monthly",ProgressSummaryService.EnergyGrouping("year",new DateOnly(2025,4,1),new DateOnly(2026,3,31)));
    }

    [Fact]
    public async Task Summary_reads_the_whole_history_and_returns_bounded_weight_series()
    {
        await using var connection=new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db=new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var user=await TestUsers.CreateAsync(db, "progress-user");
        var profile=new Profile{Age=30,DateOfBirth=new DateOnly(1996,1,1),HeightCm=175,WeightKg=80,Sex="male",Activity=1.4,Goal="maintain",Maintenance=2400,TimeZone="Asia/Kuala_Lumpur"};
        user.ProfileJson=Json.Write(profile);user.Revision=1;db.CurrentUser=user.Id;
        var current=ProfileClock.Today(user.ProfileJson);
        for(var i=0;i<450;i++)db.Weights.Add(new Weight{Id=Guid.NewGuid(),UserId=user.Id,Date=current.AddDays(-449+i),Kg=80+i%9*.1});
        var oldest=current.AddDays(-450);
        db.Days.Add(new DayStatus{Id=Guid.NewGuid(),UserId=user.Id,Date=oldest,Status="complete"});
        db.Entries.AddRange(new DiaryEntry{Id=Guid.NewGuid(),UserId=user.Id,Date=oldest,Name="Breakfast",Calories=1000},new DiaryEntry{Id=Guid.NewGuid(),UserId=user.Id,Date=oldest,Name="Dinner",Calories=1300});
        await db.SaveChangesAsync();
        using var cache=new MemoryCache(new MemoryCacheOptions{SizeLimit=32});
        var service=new ProgressSummaryService(db,new ExpenditureTrajectoryService(db),cache);

        var summary=await service.Get("all",default);

        Assert.Equal(oldest,summary.Start);
        Assert.Equal(current,summary.End);
        Assert.Equal("monthly",summary.Grouping.Energy);
        Assert.True(summary.Weight.Series.Count<=400);
        Assert.Equal(current.AddDays(-449),summary.Weight.Series[0].Date);
        Assert.Equal(current,summary.Weight.Series[^1].Date);
        Assert.Contains(summary.Energy.Series,bucket=>bucket.Date==oldest&&bucket.Intake==2300);
        Assert.Equal(10,summary.Weight.EditableWeighIns.Count);
        var historicalEnd=current.AddDays(-30);
        var historical=await service.Get($"range:{current.AddDays(-60):yyyy-MM-dd}:{historicalEnd:yyyy-MM-dd}",default);
        Assert.Equal(31,historical.Weight.Series.Count);
        Assert.Equal(historicalEnd,historical.Weight.Series[^1].Date);
        Assert.All(historical.Energy.Estimates,p=>Assert.True(p.Date<=historicalEnd));
        foreach(var point in summary.Weight.Series.Where(p=>p.Date>=historical.Start&&p.Date<=historicalEnd))
            Assert.Equal(point.TrendKg!.Value,historical.Weight.Series.Single(p=>p.Date==point.Date).TrendKg!.Value,9);
        var week=await service.Get("week",default);
        // The week reads a bounded warm-up, so it agrees with the full read to well below display precision.
        Assert.Equal(summary.Weight.Statistics.LatestTrendKg!.Value,week.Weight.Statistics.LatestTrendKg!.Value,9);
        var expected=Coach.Trend((await db.Weights.OrderBy(w=>w.Date).ToListAsync()).Select(w=>new WeightPoint(w.Date,w.Kg)).ToList());
        Assert.Equal(expected[^1].Kg,week.Weight.Statistics.LatestTrendKg!.Value,9);
    }

    [Fact]
    public async Task Energy_maintenance_starts_from_the_plan_in_effect_before_the_period()
    {
        await using var connection=new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db=new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var user=await TestUsers.CreateAsync(db, "progress-user");
        user.ProfileJson=Json.Write(new Profile{Age=30,HeightCm=175,WeightKg=80,Sex="male",Activity=1.4,Goal="maintain",Maintenance=2400,TimeZone="Asia/Kuala_Lumpur"});
        user.Revision=1;db.CurrentUser=user.Id;
        var current=ProfileClock.Today(user.ProfileJson);
        AcceptedPlan Plan(int daysAgo,long revision,double expenditure,bool deleted=false)=>new(){Id=Guid.NewGuid(),UserId=user.Id,Date=current.AddDays(-daysAgo),
            Revision=revision,Deleted=deleted,ResultJson=Json.Write(new CoachResult(true,false,expenditure,expenditure,150,80,300,"accepted")),ProfileJson=user.ProfileJson};
        // The same-date later revision wins, and a deleted plan never applies.
        // Place the 2400 plan at least two full months before historicalDate so one whole calendar month always reflects it.
        db.Plans.AddRange(Plan(500,1,1900),Plan(400,2,2000),Plan(400,3,2050),Plan(390,4,9999,deleted:true),Plan(215,5,2400));
        var historicalDate=current.AddDays(-150);
        db.ExpenditureEstimates.AddRange(new DailyExpenditureEstimate{
            UserId=user.Id,Date=historicalDate,SourceRevision=6,AlgorithmVersion=ExpenditureTrajectory.AlgorithmVersion,
            Expenditure=2350,SuggestedCalories=2280,HoldReason="Holding: need at least 21 logged days"
        },new DailyExpenditureEstimate{
            UserId=user.Id,Date=current.AddDays(-125),SourceRevision=7,AlgorithmVersion=ExpenditureTrajectory.AlgorithmVersion,
            Expenditure=2350,SuggestedCalories=2280
        });
        await db.SaveChangesAsync();
        using var cache=new MemoryCache(new MemoryCacheOptions{SizeLimit=32});
        var service=new ProgressSummaryService(db,new ExpenditureTrajectoryService(db),cache);

        var year=await service.Get("year",default);
        var sixMonths=await service.Get("six-months",default);
        var all=await service.Get("all",default);
        foreach(var period in new[]{year,sixMonths,all,await service.Get("month",default)})
        {
            Assert.All(period.Energy.Estimates,point=>Assert.InRange(point.Date,period.Start,period.End));
        }
        foreach(var period in new[]{year,sixMonths,all})
        {
            var historic=Assert.Single(period.Energy.Estimates,point=>point.Date==historicalDate);
            Assert.Equal(2350,historic.Expenditure);
            Assert.Equal(2280,historic.SuggestedCalories);
            Assert.NotNull(historic.HoldReason);
        }
        Assert.DoesNotContain((await service.Get("month",default)).Energy.Estimates,point=>point.Date==historicalDate);

        // Monthly buckets carry the sum over their days.
        double? Daily(ProgressEnergyBucket bucket)=>bucket.Maintenance/bucket.Days;
        Assert.Equal(2050,Daily(year.Energy.Series[0]));
        Assert.Contains(year.Energy.Series,bucket=>Daily(bucket)==2400);
        Assert.Contains(year.Energy.Series,bucket=>Daily(bucket)==2350);
        Assert.DoesNotContain(year.Energy.Series,bucket=>Daily(bucket)>=9999);
    }

    [Fact]
    public async Task Historical_maintenance_gaps_stay_null_without_carrying_snapshots_forward()
    {
        await using var connection=new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db=new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var user=await TestUsers.CreateAsync(db,"gap-user");
        user.ProfileJson=Json.Write(new Profile{Age=30,HeightCm=175,WeightKg=80,Sex="male",Activity=1.4,Goal="maintain",Maintenance=2400,TimeZone="Asia/Kuala_Lumpur"});
        user.Revision=1;db.CurrentUser=user.Id;
        var current=ProfileClock.Today(user.ProfileJson);
        var day150=current.AddDays(-150);
        var day149=current.AddDays(-149);
        var day148=current.AddDays(-148);
        var day145=current.AddDays(-145);
        db.ExpenditureEstimates.AddRange(
            new DailyExpenditureEstimate{UserId=user.Id,Date=day150,SourceRevision=1,AlgorithmVersion=ExpenditureTrajectory.AlgorithmVersion,Expenditure=2350,SuggestedCalories=2350},
            new DailyExpenditureEstimate{UserId=user.Id,Date=day148,SourceRevision=1,AlgorithmVersion=ExpenditureTrajectory.AlgorithmVersion,Expenditure=2360,SuggestedCalories=2360});
        foreach(var date in new[]{day150,day149,day148,day145})
        {
            db.Days.Add(new DayStatus{Id=Guid.NewGuid(),UserId=user.Id,Date=date,Status="complete",Revision=1});
            db.Entries.Add(new DiaryEntry{Id=Guid.NewGuid(),UserId=user.Id,Date=date,Name="Meal",Calories=1800,Revision=1});
        }
        await db.SaveChangesAsync();
        using var cache=new MemoryCache(new MemoryCacheOptions{SizeLimit=32});
        var service=new ProgressSummaryService(db,new ExpenditureTrajectoryService(db),cache);

        var span=await service.Get($"range:{day150:yyyy-MM-dd}:{day145:yyyy-MM-dd}",default);
        Assert.Equal(2350,span.Energy.Series.Single(b=>b.Date==day150).Maintenance);
        Assert.Equal(-550,span.Energy.Series.Single(b=>b.Date==day150).Balance);
        Assert.Null(span.Energy.Series.Single(b=>b.Date==day149).Maintenance);
        Assert.Null(span.Energy.Series.Single(b=>b.Date==day149).Balance);
        Assert.Equal(2360,span.Energy.Series.Single(b=>b.Date==day148).Maintenance);
        Assert.Null(span.Energy.Series.Single(b=>b.Date==day145).Maintenance);
        Assert.Equal(2,span.Energy.Statistics.BalanceDays);
        Assert.Equal(-1110,span.Energy.Statistics.TotalBalance);

        // Starting directly on a gap day must not import a snapshot from before the range.
        var fromGap=await service.Get($"range:{day149:yyyy-MM-dd}:{day145:yyyy-MM-dd}",default);
        Assert.Null(fromGap.Energy.Series.Single(b=>b.Date==day149).Maintenance);
        Assert.Null(fromGap.Energy.Series.Single(b=>b.Date==day149).Balance);
        Assert.All(fromGap.Energy.Estimates,point=>Assert.InRange(point.Date,fromGap.Start,fromGap.End));
    }

    [Fact]
    public async Task Historical_weight_trends_do_not_shift_when_recent_weigh_ins_are_noisy()
    {
        await using var connection=new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db=new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var user=await TestUsers.CreateAsync(db,"weight-noise-user");
        user.ProfileJson=Json.Write(new Profile{Age=30,HeightCm=175,WeightKg=80,Sex="male",Activity=1.4,Goal="maintain",Maintenance=2400,TimeZone="Asia/Kuala_Lumpur"});
        user.Revision=1;db.CurrentUser=user.Id;
        var current=ProfileClock.Today(user.ProfileJson);
        var earlyStart=current.AddDays(-365);
        for(var i=0;i<30;i++)
            db.Weights.Add(new Weight{Id=Guid.NewGuid(),UserId=user.Id,Date=earlyStart.AddDays(i),Kg=i==20?81.4:80,Revision=1});
        // Add noisy current weigh-ins a year later; historical range and trends must stay unchanged.
        for(var i=0;i<30;i++)
            db.Weights.Add(new Weight{Id=Guid.NewGuid(),UserId=user.Id,Date=current.AddDays(-29+i),Kg=80+(i%2==0?1.2:-1.2),Revision=2});
        await db.SaveChangesAsync();
        using var cache=new MemoryCache(new MemoryCacheOptions{SizeLimit=32});
        var service=new ProgressSummaryService(db,new ExpenditureTrajectoryService(db),cache);

        var historical=await service.Get($"range:{earlyStart:yyyy-MM-dd}:{earlyStart.AddDays(29):yyyy-MM-dd}",default);
        var all=await service.Get("all",default);
        Assert.Null(historical.Weight.Series.Single(p=>p.Date==earlyStart.AddDays(20)).TrendKg);
        Assert.Equal(80,historical.Weight.Series.Single(p=>p.Date==earlyStart.AddDays(29)).TrendKg!.Value,9);
        Assert.Equal(historical.Weight.Series.Single(p=>p.Date==earlyStart.AddDays(29)).TrendKg!.Value,
            all.Weight.Series.Single(p=>p.Date==earlyStart.AddDays(29)).TrendKg!.Value,9);
    }

    [Fact]
    public async Task Summary_returns_closest_weigh_in_before_the_period_including_beyond_warmup()
    {
        await using var connection=new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db=new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var user=await TestUsers.CreateAsync(db,"prior-weight-user");
        user.ProfileJson=Json.Write(new Profile{Age=30,HeightCm=175,WeightKg=80,Sex="male",Activity=1.4,Goal="maintain",Maintenance=2400,TimeZone="Asia/Kuala_Lumpur"});
        user.Revision=1;db.CurrentUser=user.Id;
        var current=ProfileClock.Today(user.ProfileJson);
        var distant=current.AddDays(-500);
        db.Weights.AddRange(
            new Weight{Id=Guid.NewGuid(),UserId=user.Id,Date=distant,Kg=72.4,Revision=1},
            new Weight{Id=Guid.NewGuid(),UserId=user.Id,Date=current.AddDays(-3),Kg=68.1,Revision=1},
            new Weight{Id=Guid.NewGuid(),UserId=user.Id,Date=current,Kg=68.0,Revision=1});
        await db.SaveChangesAsync();
        using var cache=new MemoryCache(new MemoryCacheOptions{SizeLimit=32});
        var service=new ProgressSummaryService(db,new ExpenditureTrajectoryService(db),cache);

        var week=await service.Get("week",default);
        Assert.Equal(new ProgressWeightPoint(distant,72.4,null),week.Weight.Previous);
        var all=await service.Get("all",default);
        Assert.Null(all.Weight.Previous);
    }

    [Theory]
    [InlineData("poor_sleep","poor_sleep")]
    [InlineData(null,WeightSignal.OutlierReason)]
    [InlineData("genuine_change",WeightSignal.OutlierReason)]
    public async Task A_newest_weigh_in_outside_the_trend_says_why_and_keeps_the_latest_trend(string? context,string reason)
    {
        await using var connection=new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db=new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var user=await TestUsers.CreateAsync(db,"outside-trend-user");
        user.ProfileJson=Json.Write(new Profile{Age=30,HeightCm=175,WeightKg=68,Sex="male",Activity=1.4,Goal="maintain",Maintenance=2400,TimeZone="Asia/Kuala_Lumpur"});
        user.Revision=1;db.CurrentUser=user.Id;
        var current=ProfileClock.Today(user.ProfileJson);
        // The period's first day is outside the trend as well: the change is measured between known trend values.
        for(var i=20;i>0;i--)
            db.Weights.Add(new Weight{Id=Guid.NewGuid(),UserId=user.Id,Date=current.AddDays(-i),Kg=68-i*.02,Context=i==6?"stress":null,Revision=1});
        db.Weights.Add(new Weight{Id=Guid.NewGuid(),UserId=user.Id,Date=current,Kg=69.8,Context=context,Revision=1});
        await db.SaveChangesAsync();
        using var cache=new MemoryCache(new MemoryCacheOptions{SizeLimit=32});
        var weight=(await new ProgressSummaryService(db,new ExpenditureTrajectoryService(db),cache).Get("week",default)).Weight;

        var newest=weight.Series[^1];
        Assert.Equal((69.8,(double?)null,reason),(newest.ScaleKg,newest.TrendKg,newest.OutsideTrend));
        Assert.Equal(69.8,weight.Statistics.LatestKg);
        Assert.Equal(weight.Series[^2].TrendKg!.Value,weight.Statistics.LatestTrendKg!.Value,9);
        var known=weight.Series.Where(point=>point.TrendKg.HasValue).ToArray();
        Assert.All(known,point=>Assert.Null(point.OutsideTrend));
        Assert.Equal(known[^1].TrendKg!.Value-known[0].TrendKg!.Value,weight.Statistics.TrendChangeKg!.Value,9);
    }
}
