using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;
using Nutrition.Api.Endpoints;
using Nutrition.Api.Domain;

namespace Nutrition.Api.Services;

/// The account row with the two facts about Workout that a bootstrap shows, read together.
internal sealed record BootstrapAccount(AppUser User, bool WorkoutConnected, bool WorkoutFailing)
{
    public DateOnly Today => ProfileClock.Today(User.ProfileJson);
    public bool WorkoutWarning => WorkoutConnected && WorkoutFailing;
    public string Validator => ReadValidators.Bootstrap(User, Today, WorkoutConnected, WorkoutWarning);

    public static Task<BootstrapAccount> Read(AppDb db, IQueryable<AppUser> users, CancellationToken ct)
        => users.Where(user => user.Id == db.CurrentUser).Select(user => new BootstrapAccount(user,
            db.IntegrationGrants.Any(grant => grant.Peer == "workout" && grant.Status == "active"
                && grant.CentralConnectionId != null && grant.CentralGeneration != null),
            db.WorkoutSummaries.Any(cache => cache.LastErrorAt != null && cache.LastError.Trim() != ""))).SingleAsync(ct);
}

public sealed class BootstrapReadService(AppDb db, ExpenditureTrajectoryService trajectory)
{
    public async Task<IResult> Get(HttpContext http, CancellationToken ct)
    {
        using var timing = PerformanceMetrics.Measure("bootstrap.read");
        var account = await BootstrapAccount.Read(db, db.Users.AsNoTracking(), ct);
        var user = account.User;
        var today = account.Today;
        var etag = account.Validator;
        if (ReadValidators.Matches(http.Request, etag))
        {
            http.Response.Headers.ETag = etag;
            return Results.StatusCode(StatusCodes.Status304NotModified);
        }
        var snapshots = await trajectory.EnsureThroughToday(ct, user);
        var start = today.AddDays(-89);
        var diaryEnd = today.AddDays(1);
        var energySnapshots = snapshots.Where(s => s.Date >= start && s.Date <= today).ToList();
        var preceding = snapshots.Where(s => s.Date < start).OrderByDescending(s => s.Date).FirstOrDefault();
        if (preceding != null) energySnapshots.Insert(0, preceding);
        var orderedPlans = await db.Plans.AsNoTracking().Where(p => !p.Deleted).OrderBy(p => p.Date).ThenBy(p => p.Revision)
            .Select(p => new AcceptedPlan {Date = p.Date, Revision = p.Revision, ProfileRevision = p.ProfileRevision, ResultJson = p.ResultJson, Deleted = p.Deleted}).ToListAsync(ct);
        var decisions = await db.PhaseDecisions.AsNoTracking().OrderByDescending(d => d.Revision).ToListAsync(ct);
        // The weigh-ins before the window only seed the trend, so a removed one is left out of them.
        var weights = await db.Weights.AsNoTracking()
            .Where(w => w.Date >= start.AddDays(-56) && w.Date <= today && (w.Date >= start || !w.Deleted))
            .OrderBy(w => w.Date).ToListAsync(ct);
        // This span includes reader iteration/materialization. SQL execution is measured independently.
        object payload;
        using (PerformanceMetrics.Measure("bootstrap.materialization"))
        {
            payload = new {
                user.Id, displayName = user.DisplayName, user.Revision, user.ProfileRevision,
                diaryRevision = user.DiaryRevision, trajectoryRevision = user.TrajectoryRevision, bodyRevision = user.BodyRevision, foodRevision = user.FoodRevision,
                settings = new {checkInWeekday=user.CheckInWeekday,revision=user.CoachingSettingsRevision,changedDate=user.CoachingSettingsChangedDate,cadenceRevision=user.CadenceRevision,cadenceChangedDate=user.CadenceChangedDate,
                    weightUnit=user.WeightUnit,energyUnit=user.EnergyUnit,heightUnit=user.HeightUnit,missingDayAction=user.MissingDayAction ?? "ask",weightGoalMetric=user.WeightGoalMetric ?? "scale",
                    progressTab=user.ProgressTab,weightChartView=user.WeightChartView,activityView=user.ActivityView,energyChartView=user.EnergyChartView,todayNutritionView=user.TodayNutritionView,weightPeriod=user.WeightPeriod,energyPeriod=user.EnergyPeriod},
                profile = user.ProfileJson.Length == 0 ? null : Json.Read<Profile>(user.ProfileJson),
                start, end = diaryEnd,
                energyEstimates = energySnapshots.Select(s => new {date=s.Date,revision=s.SourceRevision,expenditure=s.Expenditure,suggestedCalories=s.SuggestedCalories,
                    confidence=s.Confidence,holdReason=s.HoldReason,algorithmVersion=s.AlgorithmVersion,trendWeightKg=s.TrendWeightKg}),
                acceptedTargetIntervals = RecordEndpoints.BuildAcceptedTargetIntervals(orderedPlans,today),
                goalHistory = GoalHistoryRead.Build(orderedPlans, decisions),
                entries = await db.Entries.AsNoTracking().Where(e => e.Date >= start && e.Date <= diaryEnd).OrderBy(e => e.Date).ThenBy(e => e.Id).ToListAsync(ct),
                weights = weights.Where(w => w.Date >= start),
                weightTrendSeed = weights.Where(w => w.Date < start),
                days = await db.Days.AsNoTracking().Where(d => d.Date >= start && d.Date <= diaryEnd).ToListAsync(ct),
                plans = await db.Plans.AsNoTracking().OrderByDescending(p => p.Revision).Take(12).ToListAsync(ct),
                checkIns = await db.CheckIns.AsNoTracking().OrderByDescending(c => c.Revision).Take(12).ToListAsync(ct),
                phaseDecisions = decisions.Take(12),
                workoutConnected = account.WorkoutConnected,
                workoutWarning = account.WorkoutWarning ? "Workout training summaries are temporarily unavailable. Try again later." : null
            };
        }
        // A concurrent write may have changed collections during this read. Do not
        // attach a reusable validator to a response that crossed a revision boundary.
        var finalRevision = await db.Users.AsNoTracking().Where(u => u.Id == user.Id).Select(u => u.Revision).SingleAsync(ct);
        if (finalRevision == user.Revision) http.Response.Headers.ETag = etag;
        return Results.Ok(payload);
    }
}
