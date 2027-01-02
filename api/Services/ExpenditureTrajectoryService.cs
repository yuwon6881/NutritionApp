using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;

namespace Nutrition.Api.Services;

public sealed class ExpenditureTrajectoryService(AppDb db)
{
    public const int BackfillDays = 90;

    /// <paramref name="account"/> is the row a caller has just read, so it is not read twice.
    public async Task<IReadOnlyList<DailyExpenditureEstimate>> EnsureThroughToday(CancellationToken ct, AppUser? account = null)
    {
        // The common path is a read of the already complete 90-day window. Avoid
        // taking the account mutation lock (and its connection) for that case;
        // only a missing/stale window needs a serialized rebuild.
        account ??= await db.Users.AsNoTracking().SingleAsync(item => item.Id == db.CurrentUser, ct);
        if (string.IsNullOrWhiteSpace(account.ProfileJson)) return [];
        var today = Today(Json.Read<Profile>(account.ProfileJson));
        var start = today.AddDays(-(BackfillDays - 1));
        var window = await ReadWindow(start, today, ct);
        if (RebuildStart(window, start, today, SourceRevision(account)) is null) return window;
        await using var gate = await MutationLock.Acquire(db, db.CurrentUser, ct);
        var snapshots = await EnsureThroughTodayUnderLock(ct);
        await gate.Commit(ct);
        return snapshots;
    }

    internal async Task<IReadOnlyList<DailyExpenditureEstimate>> EnsureThroughTodayUnderLock(CancellationToken ct)
    {
        var user = await Account(ct);
        if (string.IsNullOrWhiteSpace(user.ProfileJson)) return [];
        var today = Today(Json.Read<Profile>(user.ProfileJson));
        var start = today.AddDays(-(BackfillDays - 1));
        var sourceRevision = SourceRevision(user);
        var window = await ReadWindow(start, today, ct);
        if (RebuildStart(window, start, today, sourceRevision) is not { } from) return window;
        await RebuildFromUnderLock(from, sourceRevision, ct);
        await db.SaveChangesAsync(ct);
        return await ReadWindow(start, today, ct);
    }

    /// <summary>
    /// The day a rebuild has to start from, or null when the window is complete. Every rebuild ends on the
    /// current day, in the transaction that advances the revision, so the newest snapshot alone shows whether
    /// the latest change is included; earlier days keep the revision they were computed at.
    /// </summary>
    private static DateOnly? RebuildStart(IReadOnlyList<DailyExpenditureEstimate> rows, DateOnly start, DateOnly today, long sourceRevision)
    {
        var window = rows.Where(row => row.Date >= start).ToList();
        if (window.Count == 0) return start;
        var newest = window[^1];
        var unbroken = window[0].Date == start
            && window.Count == newest.Date.DayNumber - start.DayNumber + 1
            && window.All(row => row.AlgorithmVersion == ExpenditureTrajectory.AlgorithmVersion);
        if (!unbroken || newest.SourceRevision != sourceRevision) return start;
        // A new day adds to the window. Only the newest snapshot was computed while its day was still open.
        return newest.Date < today ? newest.Date : null;
    }

    /// The window in date order, led by the one snapshot before it when there is one.
    private Task<List<DailyExpenditureEstimate>> ReadWindow(DateOnly start, DateOnly end, CancellationToken ct)
        => db.ExpenditureEstimates.AsNoTracking()
            .Where(item => item.Date <= end && item.Date >= (db.ExpenditureEstimates
                .Where(earlier => earlier.Date < start).Max(earlier => (DateOnly?)earlier.Date) ?? start))
            .OrderBy(item => item.Date).ToListAsync(ct);

    /// The caller's own tracked row when it has one: a lookup by key would return that same instance.
    private async Task<AppUser> Account(CancellationToken ct)
        => db.Users.Local.FirstOrDefault(item => item.Id == db.CurrentUser)
            ?? await db.Users.SingleAsync(item => item.Id == db.CurrentUser, ct);

    public async Task RebuildFrom(DateOnly from, long sourceRevision, CancellationToken ct)
    {
        await using var gate = await MutationLock.Acquire(db, db.CurrentUser, ct);
        await RebuildFromUnderLock(from, sourceRevision, ct);
        await db.SaveChangesAsync(ct);
        await gate.Commit(ct);
    }

    /// <summary>
    /// Food logged for today or tomorrow changes no estimate: a day is read only once it is over (`LoggingDay.Status`).
    /// When today's snapshot holds everything up to <paramref name="before"/>, this moves it on to the new revision
    /// instead of reading two months of food and weigh-ins to arrive at the same figure. False means that the caller
    /// has to rebuild: the day has just begun, the snapshot is missing or behind, or the calculation has changed.
    /// </summary>
    internal async Task<bool> CarryTodayUnderLock(DateOnly from, long before, long sourceRevision, CancellationToken ct)
    {
        var user = await Account(ct);
        if (string.IsNullOrWhiteSpace(user.ProfileJson)) return false;
        var today = Today(Json.Read<Profile>(user.ProfileJson));
        if (from < today) return false;
        var newest = await db.ExpenditureEstimates.OrderByDescending(item => item.Date).FirstOrDefaultAsync(ct);
        if (newest is null || newest.Date != today || newest.SourceRevision != before
            || newest.AlgorithmVersion != ExpenditureTrajectory.AlgorithmVersion) return false;
        newest.SourceRevision = sourceRevision;
        return true;
    }

    internal async Task RebuildFromUnderLock(DateOnly from, long sourceRevision, CancellationToken ct, bool profileChanged = false)
    {
        // The day totals and weights below are database queries; they cannot see entries or weigh-ins
        // the caller has only staged. Flush them inside the caller's lock transaction first, or the
        // rebuild is stamped with the new revision while missing the change that caused it.
        await db.SaveChangesAsync(ct);
        var user = await Account(ct);
        if (string.IsNullOrWhiteSpace(user.ProfileJson)) return;
        var profile = Json.Read<Profile>(user.ProfileJson);
        var today = Today(profile);
        // Only the backfill window is retained, so a mutation on a much older date rebuilds the
        // window rather than replaying every year since that date.
        var floor = today.AddDays(-(BackfillDays - 1));
        var start = from > today ? today : from < floor ? floor : from;
        var before = await db.ExpenditureEstimates.AsNoTracking()
            .Where(item => item.Date < start && item.AlgorithmVersion == ExpenditureTrajectory.AlgorithmVersion)
            .OrderByDescending(item => item.Date).Take(2)
            .Select(item => new { Snapshot = item, Newest = !db.ExpenditureEstimates.Any(later => later.Date >= start) })
            .ToListAsync(ct);
        var preceding = before.FirstOrDefault()?.Snapshot;
        // The first change of a new day can arrive before anything has read the window: continue from the
        // newest snapshot, computed while its day was still open, so that day is settled and none is skipped.
        if (!profileChanged && before.Count == 2 && before[0].Newest && before[0].Snapshot.Date >= floor)
        {
            start = before[0].Snapshot.Date;
            preceding = before[1].Snapshot;
        }
        // A snapshot computed before the current profile carries the pre-correction expenditure; seeding
        // from it would quietly revert a correction, so such a rebuild starts the way a correction does.
        var resetSeed = profileChanged || preceding?.SourceRevision < user.ProfileRevision;
        var seed = resetSeed ? null : preceding;
        var days = await LoadDays(start.AddDays(-Expenditure.HistoryDays), today, today, ct);
        var weights = await db.Weights
            .Where(weight => !weight.Deleted && weight.Date >= start.AddDays(-120) && weight.Date <= today)
            .OrderBy(weight => weight.Date)
            .Select(weight => new WeightPoint(weight.Date, weight.Kg, weight.Context))
            .ToListAsync(ct);
        var previous = seed?.Expenditure ?? await StartingExpenditure(profile, start, weights, ct, resetSeed);
        // Keep historical suggested calories aligned with the goal that was active on each past day
        // when only goal/pace changed, instead of repainting past cuts as bulks (or vice versa).
        var historicalPlans = await db.Plans.AsNoTracking()
            .Where(plan => !plan.Deleted && plan.Date < today)
            .OrderBy(plan => plan.Date).ThenBy(plan => plan.Revision)
            .Select(plan => new { plan.Date, plan.Revision, plan.ProfileJson })
            .ToListAsync(ct);
        var planCursor = 0;
        Profile? activePlanProfile = null;

        foreach (var tracked in db.ChangeTracker.Entries<DailyExpenditureEstimate>().ToList())
            tracked.State = EntityState.Detached;
        // Window days before the rebuild start saw none of the change, so they stay as they are.
        await db.ExpenditureEstimates.Where(item => item.Date >= start).ExecuteDeleteAsync(ct);
        for (var date = start; date <= today; date = date.AddDays(1))
        {
            while (planCursor < historicalPlans.Count && historicalPlans[planCursor].Date <= date)
            {
                var planJson = historicalPlans[planCursor++].ProfileJson;
                activePlanProfile = string.IsNullOrWhiteSpace(planJson) ? null : Json.Read<Profile>(planJson);
            }
            var evidence = ExpenditureTrajectory.Read(date, days, weights, previous);
            var point = ExpenditureTrajectory.Calculate(profile, evidence);
            if (date < today && activePlanProfile is { } historical && SameEquationInputs(historical, profile))
            {
                var historicalGuidance = ExpenditureTrajectory.Calculate(historical, evidence);
                point = point with
                {
                    SuggestedCalories = historicalGuidance.SuggestedCalories,
                    EffectiveGoal = historicalGuidance.EffectiveGoal,
                    GoalRatePercent = historicalGuidance.GoalRatePercent
                };
            }
            db.ExpenditureEstimates.Add(new DailyExpenditureEstimate
            {
                UserId = user.Id,
                Date = date,
                Expenditure = point.Expenditure,
                SuggestedCalories = point.SuggestedCalories,
                Confidence = point.Confidence,
                HoldReason = point.HoldReason,
                SourceRevision = sourceRevision,
                AlgorithmVersion = ExpenditureTrajectory.AlgorithmVersion,
                Observed = point.Observed,
                Gain = point.Gain,
                TrendWeightKg = point.TrendWeightKg,
                EffectiveGoal = point.EffectiveGoal,
                GoalRatePercent = point.GoalRatePercent
            });
            previous = point.Expenditure;
        }
    }

    private static bool SameEquationInputs(Profile before, Profile after)
        => before.Maintenance == after.Maintenance
        && before.HeightCm == after.HeightCm
        && before.WeightKg == after.WeightKg
        && before.Sex == after.Sex
        && before.DateOfBirth == after.DateOfBirth
        && (after.DateOfBirth is not null || before.Age == after.Age)
        && before.Activity == after.Activity
        && before.ActivityLevel == after.ActivityLevel;

    public async Task<DailyExpenditureEstimate?> Latest(CancellationToken ct)
    {
        await using var gate = await MutationLock.Acquire(db, db.CurrentUser, ct);
        var latest = await LatestUnderLock(ct);
        await gate.Commit(ct);
        return latest;
    }

    internal async Task<DailyExpenditureEstimate?> LatestUnderLock(CancellationToken ct)
    {
        await EnsureThroughTodayUnderLock(ct);
        return await db.ExpenditureEstimates.AsNoTracking().OrderByDescending(item => item.Date).FirstOrDefaultAsync(ct);
    }

    private async Task<double> StartingExpenditure(Profile profile, DateOnly before, IReadOnlyList<WeightPoint> weights,
        CancellationToken ct, bool profileChanged = false)
    {
        var query = db.Plans.AsQueryable();
        if (!profileChanged) query = query.Where(item => item.Date < before);
        var plan = await query
            .OrderByDescending(item => item.Date).ThenByDescending(item => item.Revision).FirstOrDefaultAsync(ct);
        if (plan != null)
        {
            var result = Json.Read<CoachResult>(plan.ResultJson);
            var carried = GoalPolicy.CarryExpenditure(Json.Read<Profile>(plan.ProfileJson), profile, result.Expenditure);
            if (carried is {} expenditure && double.IsFinite(expenditure)) return expenditure;
        }
        // A corrected profile starts from today's equation inputs, just like Coach.Calculate.
        // Diary trend weight takes precedence over the profile's starting weight.
        var referenceDate = profileChanged ? Today(profile) : before;
        var equationProfile = profile with
        {
            Age = Coach.AgeAt(profile, referenceDate),
            WeightKg = WeightSignal.CleanTrend(weights, referenceDate).LastOrDefault()?.Kg ?? profile.WeightKg
        };
        return profile.Maintenance ?? Coach.Resting(equationProfile) * profile.Activity;
    }

    private async Task<List<NutritionDay>> LoadDays(DateOnly start, DateOnly end, DateOnly current, CancellationToken ct)
    {
        var statuses = await db.Days.Where(day => !day.Deleted && day.Date >= start && day.Date <= end)
            .ToListAsync(ct);
        var totals = await db.Entries.Where(entry => !entry.Deleted && entry.Date >= start && entry.Date <= end)
            .GroupBy(entry => entry.Date)
            .Select(group => new { Date = group.Key, Calories = group.Sum(entry => entry.Calories) })
            .ToDictionaryAsync(item => item.Date, item => item.Calories, ct);
        var dates = statuses.Select(day => day.Date).Union(totals.Keys).OrderBy(date => date);
        return dates.Select(date =>
        {
            var status = statuses.LastOrDefault(day => day.Date == date);
            return new NutritionDay(date, LoggingDay.Status(date, current, status?.Status, totals.ContainsKey(date)), totals.GetValueOrDefault(date));
        }).ToList();
    }

    internal static long SourceRevision(AppUser user)
        => user.TrajectoryRevision != 0 ? user.TrajectoryRevision : user.ProfileRevision;

    private static DateOnly Today(Profile profile)
        => DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow,
            TimeZoneInfo.FindSystemTimeZoneById(profile.TimeZone)));
}
