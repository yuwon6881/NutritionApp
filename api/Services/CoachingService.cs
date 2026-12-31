using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;

namespace Nutrition.Api.Services;

public record PlanDiff(double? PreviousCalories, double? ProposedCalories, double? PreviousExpenditure,
    double? ProposedExpenditure, double? PreviousProtein, double? ProposedProtein,
    double? PreviousCarbs, double? ProposedCarbs, double? PreviousFat, double? ProposedFat,
    string PreviousEffectiveGoal, string ProposedEffectiveGoal);

public record CoachingPreview(long Revision, CoachResult Result, bool CanAccept, string? HoldReason,
    DateOnly WeekStart, DateOnly NextCheckIn, PlanDiff? Changes, EnergyEvidence? Evidence);

public sealed class CoachingService(AppDb db, ExpenditureTrajectoryService? trajectory = null)
{
    internal const string LearnedThisWeek = "Today's update is on hold, so this uses what Coach learned before it.";

    /// A read: it waits for the account lock only when the trajectory must be rebuilt. Without the
    /// lock a concurrent write can land between its reads, but the user revision is read first, so
    /// such a preview carries an older revision and Accept, which recomputes under the lock, rejects it.
    public async Task<CoachingPreview> Preview(CancellationToken ct)
    {
        if (trajectory != null) await trajectory.EnsureThroughToday(ct);
        return await PreviewCore(ct, rebuildTrajectory: false);
    }

    private async Task<CoachingPreview> PreviewCore(CancellationToken ct, bool rebuildTrajectory = true)
    {
        var user = await db.Users.SingleAsync(u => u.Id == db.CurrentUser, ct);
        Validation.Require(user.ProfileJson.Length > 0, "Complete your coaching profile first.");
        var profile = Json.Read<Profile>(user.ProfileJson);
        var today = Today(profile);
        var since = today.AddDays(-Expenditure.WindowDays);
        // Intake-step detection reads history before the window; the window statistics filter to their own dates.
        var history = today.AddDays(-Expenditure.HistoryDays);
        var statuses = await db.Days.Where(d => d.Date >= history && d.Date < today && !d.Deleted).ToListAsync(ct);
        var totals = await db.Entries.Where(e => e.Date >= history && e.Date < today && !e.Deleted)
            .GroupBy(e => e.Date).Select(g => new { Date = g.Key, Calories = g.Sum(e => e.Calories) })
            .ToDictionaryAsync(x => x.Date, x => x.Calories, ct);
        var dates = statuses.Select(d => d.Date).Union(totals.Keys);
        var days = dates.Select(date =>
        {
            var d = statuses.Find(item => item.Date == date);
            return new NutritionDay(date, LoggingDay.Status(date, today, d?.Status, totals.ContainsKey(date)), totals.GetValueOrDefault(date));
        }).ToList();
        var weights = await db.Weights.Where(w => w.Date >= since.AddDays(-56) && w.Date <= today && !w.Deleted)
            .OrderBy(w => w.Date).Select(w => new WeightPoint(w.Date, w.Kg, w.Context)).ToListAsync(ct);
        var last = await db.Plans.OrderByDescending(p => p.Revision).FirstOrDefaultAsync(ct);
        var accepted = last == null ? null : Json.Read<CoachResult>(last.ResultJson);
        var previous = last?.ProfileRevision == user.ProfileRevision ? accepted : null;
        var seed = last != null && previous == null
            ? GoalPolicy.CarryExpenditure(Json.Read<Profile>(last.ProfileJson), profile, accepted?.Expenditure)
            : null;
        var phaseDecision = await db.PhaseDecisions
            .SingleOrDefaultAsync(d => d.ProfileRevision == user.ProfileRevision && !d.Deleted, ct);
        var weekday = user.CheckInWeekday is >= 0 and <= 6 ? user.CheckInWeekday : CheckInWeek.Monday;
        var weekStart = CheckInWeek.PeriodStart(today, weekday);
        var declined = await db.CheckIns.AnyAsync(d => d.WeekStart == weekStart && d.CheckInWeekday == weekday && d.Decision == "declined" && !d.Deleted, ct);
        // A check-in needs a full week of data after the plan it would replace.
        var newWeek = last != null && today >= CheckInWeek.NextCheckIn(last.Date, weekday);
        var adaptationDue = last == null || last.ProfileRevision != user.ProfileRevision || newWeek;
        var previousPlan = previous?.Calories is {} calories && previous.Expenditure is {} expenditure
            ? new PreviousPlan(calories, expenditure)
            : null;
        var result = Coach.Calculate(profile, days, weights, previousPlan, today, seed, adaptationDue, phaseDecision, user.WeightGoalMetric ?? "scale");
        var trajectoryPoint = trajectory == null ? null
            : rebuildTrajectory ? await trajectory.LatestUnderLock(ct)
            : await db.ExpenditureEstimates.AsNoTracking().OrderByDescending(item => item.Date).FirstOrDefaultAsync(ct);
        if (trajectoryPoint != null)
        {
            // The learned expenditure replaces the accepted seed, but the calorie target and
            // everything derived from it — macros, the weekly budget, and the seven dated targets —
            // must come from one calculation. The advisory snapshot contributes only its adaptation
            // state and hold reason: its own suggestion reads profile.Goal directly and would both
            // desynchronise the macros and reinstate a deficit on a completed phase.
            // A check-in covers the week, not only its last day: when today's update is on hold, what the
            // estimate learned since the accepted plan still counts. Holding on today alone would skip it.
            var updatedToday = trajectoryPoint.SuggestedCalories != null;
            var learned = previousPlan != null && trajectoryPoint.Expenditure is {} estimated && Math.Abs(estimated - previousPlan.Expenditure) >= 1;
            var adaptive = updatedToday || learned;
            var estimateReason = !updatedToday && learned
                ? $"{LearnedThisWeek} {trajectoryPoint.HoldReason}"
                : trajectoryPoint.HoldReason;
            var provisional = Coach.Calculate(profile, days, weights, previousPlan, today, trajectoryPoint.Expenditure, false, phaseDecision, user.WeightGoalMetric ?? "scale",
                adaptive, estimateReason);
            // An ineligible result keeps its own reason: the trajectory's adaptation state and hold
            // reason describe a target this profile cannot be given.
            result = provisional.Eligible
                ? provisional with { Adaptive = adaptive }
                : provisional;
        }
        // Explicit completion makes the next-plan review due separately from the check-in cadence.
        var completionDue = result.PhaseComplete && phaseDecision?.Decision == "completed" && accepted?.PhaseComplete != true;
        var cadenceChanged = last != null && last.ProfileRevision == user.ProfileRevision &&
            (last.CheckInWeekday != weekday || last.CadenceRevision != user.CadenceRevision);
        var cadenceNext = user.CadenceChangedDate is {} changedDate
            ? CheckInWeek.NextOccurrenceAfter(changedDate, weekday)
            : CheckInWeek.NextOccurrenceAfter(last?.Date ?? today, weekday);
        var cadenceDue = cadenceChanged && today >= cadenceNext;
        var due = last == null || last.ProfileRevision != user.ProfileRevision ||
            (!cadenceChanged && newWeek && !declined) || (cadenceDue && !declined) || completionDue;
        var nextCheckIn = last == null
            ? weekStart
            : cadenceChanged ? cadenceNext : CheckInWeek.NextCheckIn(last.Date, weekday);
        if(declined)nextCheckIn=CheckInWeek.NextOccurrenceAfter(today,weekday);
        var changes = accepted == null ? null : new PlanDiff(
            accepted.Calories, result.Calories, accepted.Expenditure, result.Expenditure,
            accepted.Protein, result.Protein, accepted.Carbs, result.Carbs,
            accepted.Fat, result.Fat, accepted.EffectiveGoal, result.EffectiveGoal);
        var hold = due ? null : declined
            ? $"You kept your current targets this week. The next check-in is available on {nextCheckIn:yyyy-MM-dd}."
            : cadenceChanged
                ? $"Your check-in day changed. The next check-in is available on {nextCheckIn:yyyy-MM-dd}."
            : $"Your next check-in is available on {nextCheckIn:yyyy-MM-dd}.";
        // A trajectory hold keeps the advisory estimate unknown, but it does not
        // block the user from explicitly accepting an otherwise valid equation-
        // based proposal. Continuous guidance and active targets have separate
        // lifecycles.
        var needsMaintenanceWeight = completionDue && profile.Goal != "maintain";
        if (needsMaintenanceWeight) hold = "Choose your next goal in Coach. For maintenance, confirm the weight you want to maintain.";
        var canAccept = result.Eligible && due && !needsMaintenanceWeight;
        return new(user.Revision, result, canAccept, hold, weekStart, nextCheckIn, changes, result.Evidence);
    }

    private static bool CoachingDataUnchanged(AppUser user, PhaseDecision? phaseDecision, AcceptedPlan? last, long inputRevision)
        => user.ProfileRevision <= inputRevision
        && user.WeightGoalMetricRevision <= inputRevision
        && user.CadenceRevision <= inputRevision
        && user.TrajectoryRevision <= inputRevision
        && user.DiaryRevision <= inputRevision
        && user.BodyRevision <= inputRevision
        && (phaseDecision == null || phaseDecision.Revision <= inputRevision)
        && (last == null || last.Revision <= inputRevision);

    public async Task<AcceptedPlan> Accept(Guid id, long inputRevision, CancellationToken ct)
    {
        await using var gate = await MutationLock.Acquire(db, db.CurrentUser, ct);
        var duplicate = await db.Plans.SingleOrDefaultAsync(p => p.Id == id, ct);
        if (duplicate != null)
        {
            Validation.Require(duplicate.InputRevision == inputRevision, "Acceptance identity was reused.", 409);
            return duplicate;
        }
        var preview = await PreviewCore(ct);
        var user = await db.Users.SingleAsync(u => u.Id == db.CurrentUser, ct);
        var last = await db.Plans.AsNoTracking().OrderByDescending(p => p.Date).ThenByDescending(p => p.Revision).FirstOrDefaultAsync(ct);
        var phaseDecision = await db.PhaseDecisions.AsNoTracking().OrderByDescending(d => d.Date).ThenByDescending(d => d.Revision).FirstOrDefaultAsync(ct);
        var fresh = preview.Revision == inputRevision || (inputRevision <= preview.Revision && CoachingDataUnchanged(user, phaseDecision, last, inputRevision));
        Validation.Require(fresh, "Your data changed. Refresh this proposal before accepting.", 409);
        Validation.Require(preview.CanAccept, preview.HoldReason ?? preview.Result.Explanation, 409);
        var profile = Json.Read<Profile>(user.ProfileJson);
        var today = Today(profile);
        var plan = new AcceptedPlan
        {
            Id = id,
            UserId = user.Id,
            Revision = ++user.Revision,
            Date = today,
            InputRevision = inputRevision,
            ProfileRevision = user.ProfileRevision,
            CoachingSettingsRevision = user.CoachingSettingsRevision,
            CadenceRevision=user.CadenceRevision,CadenceChangedDate=user.CadenceChangedDate,
            CheckInWeekday = user.CheckInWeekday,
            ResultJson = Json.Write(preview.Result),
            ProfileJson = user.ProfileJson
        };
        db.Plans.Add(plan);
        await db.SaveChangesAsync(ct);
        await gate.Commit(ct);
        return plan;
    }

    public async Task<CheckInDecision> Decline(Guid id, long inputRevision, CancellationToken ct)
    {
        await using var gate = await MutationLock.Acquire(db, db.CurrentUser, ct);
        var duplicate = await db.CheckIns.SingleOrDefaultAsync(d => d.Id == id, ct);
        if (duplicate != null)
        {
            Validation.Require(duplicate.InputRevision == inputRevision, "Decline identity was reused.", 409);
            return duplicate;
        }
        var preview = await PreviewCore(ct);
        var user = await db.Users.SingleAsync(u => u.Id == db.CurrentUser, ct);
        var last = await db.Plans.AsNoTracking().OrderByDescending(p => p.Date).ThenByDescending(p => p.Revision).FirstOrDefaultAsync(ct);
        var phaseDecision = await db.PhaseDecisions.AsNoTracking().OrderByDescending(d => d.Date).ThenByDescending(d => d.Revision).FirstOrDefaultAsync(ct);
        var fresh = preview.Revision == inputRevision || (inputRevision <= preview.Revision && CoachingDataUnchanged(user, phaseDecision, last, inputRevision));
        Validation.Require(fresh, "Your data changed. Refresh this proposal before declining.", 409);
        Validation.Require(preview.CanAccept, preview.HoldReason ?? preview.Result.Explanation, 409);
        var profile = Json.Read<Profile>(user.ProfileJson);
        var decision = new CheckInDecision
        {
            Id = id,
            UserId = user.Id,
            Revision = ++user.Revision,
            WeekStart = preview.WeekStart,
            CheckInWeekday = user.CheckInWeekday,
            Date = Today(profile),
            Decision = "declined",
            InputRevision = inputRevision,
            ResultJson = Json.Write(preview.Result)
        };
        db.CheckIns.Add(decision);
        await db.SaveChangesAsync(ct);
        await gate.Commit(ct);
        return decision;
    }

    public async Task<PhaseDecision> CompleteGoal(Guid id, long inputRevision, string decision, CancellationToken ct)
    {
        Validation.Require(decision is "completed" or "await-trend", "Choose a supported goal decision.");
        await using var gate = await MutationLock.Acquire(db, db.CurrentUser, ct);
        var hash = AuthService.Hash(Json.Write(new { id, inputRevision, decision }));
        var receipt = await db.Receipts.SingleOrDefaultAsync(r => r.Id == id, ct);
        if (receipt != null)
        {
            Validation.Require(receipt.Hash == hash, "Goal decision identity was reused.", 409);
            var replay = await db.PhaseDecisions.IgnoreQueryFilters()
                .SingleOrDefaultAsync(d => d.UserId == db.CurrentUser && d.Revision == receipt.Revision, ct);
            Validation.Require(replay != null, "The previous goal decision is no longer available.", 409);
            return replay!;
        }
        var user = await db.Users.SingleAsync(u => u.Id == db.CurrentUser, ct);
        Validation.Require(user.Revision == inputRevision, "Your data changed. Refresh the goal before deciding.", 409);
        Validation.Require(user.ProfileJson.Length > 0, "Complete your coaching profile first.");
        var profile = Json.Read<Profile>(user.ProfileJson);
        var today = Today(profile);
        // A withdrawn wait keeps its row, since each saved profile has one decision at most.
        var saved = await db.PhaseDecisions.SingleOrDefaultAsync(d => d.ProfileRevision == user.ProfileRevision, ct);
        var current = saved is { Deleted: false } ? saved : null;
        var metric = GoalPolicy.Metric(user.WeightGoalMetric, current);
        // Later weigh-ins can confirm a marked day, so future-dated rows stay in the read.
        var progress = await WeightHistory.Compute(db, today.AddDays(-28), DateOnly.MaxValue,
            weights => GoalWeights(profile, weights, today, current, metric), ct);
        var reached = decision == "await-trend" ? progress.ScaleReached : GoalPolicy.CanComplete(progress, metric);
        Validation.Require(reached, "The matching goal milestone has not been reached yet.", 409);
        var reachedBy = decision == "await-trend"
            ? "scale"
            : progress.TrendReached ? "trend" : progress.DurationReached ? "duration" : "scale";
        var next = saved ?? new PhaseDecision { Id = id, UserId = user.Id };
        next.Date = today;
        next.ProfileRevision = user.ProfileRevision;
        next.ReachedBy = reachedBy;
        next.Decision = decision;
        next.Revision = ++user.Revision;
        next.Deleted = false;
        if (saved == null) db.PhaseDecisions.Add(next);
        db.Receipts.Add(new MutationReceipt { Id = id, UserId = user.Id, Hash = hash, Revision = user.Revision });
        await db.SaveChangesAsync(ct);
        await gate.Commit(ct);
        return next;
    }

    /// Goal progress over counted weigh-ins; its trend check reads the last three of them (see WeightHistory).
    internal static (GoalProgress Result, DateOnly? Earliest) GoalWeights(Profile profile, IReadOnlyList<WeightPoint> weights,
        DateOnly today, PhaseDecision? decision, string metric)
    {
        var counted = WeightContextPolicy.ForCalorieEstimation(weights);
        var dated = counted.Where(w => w.Date <= today).ToArray();
        var progress = GoalPolicy.Evaluate(profile, counted, today, decision, metric);
        return (progress, dated.Length < 3 ? null : new[] { today.AddDays(-28), dated[^3].Date }.Min());
    }

    private static DateOnly Today(Profile profile)
        => DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow,
            TimeZoneInfo.FindSystemTimeZoneById(profile.TimeZone)));
}
