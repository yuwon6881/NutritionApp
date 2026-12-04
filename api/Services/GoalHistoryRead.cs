using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;

namespace Nutrition.Api.Services;

internal sealed record GoalHistorySnapshot(DateOnly Date, long ProfileRevision, string Goal,
    double? StartKg, double? ScaleKg, double? TrendKg, bool Complete, DateOnly? CompletedOn);

internal static class GoalHistoryRead
{
    public static async Task<IReadOnlyList<GoalHistorySnapshot>> Get(
        AppDb db, IReadOnlyList<AcceptedPlan> orderedPlans, CancellationToken ct)
    {
        if (orderedPlans.Count == 0) return [];

        var completed = await db.PhaseDecisions.AsNoTracking()
            .Where(decision => !decision.Deleted && decision.Decision == "completed")
            .GroupBy(decision => decision.ProfileRevision)
            .Select(group => new { Revision = group.Key, Date = group.Min(decision => decision.Date) })
            .ToDictionaryAsync(decision => decision.Revision, decision => (DateOnly?)decision.Date, ct);

        return orderedPlans.Where(plan => !plan.Deleted).Select(plan =>
        {
            var result = Json.Read<CoachResult>(plan.ResultJson);
            var progress = result.GoalProgress;
            return new GoalHistorySnapshot(plan.Date, plan.ProfileRevision, progress?.Goal ?? result.EffectiveGoal,
                progress?.StartWeight, progress?.ScaleWeight, progress?.TrendWeight,
                result.PhaseComplete || progress?.Complete == true, completed.GetValueOrDefault(plan.ProfileRevision));
        }).ToArray();
    }
}
