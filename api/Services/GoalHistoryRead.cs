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
        return Build(orderedPlans, await db.PhaseDecisions.AsNoTracking().ToListAsync(ct));
    }

    public static IReadOnlyList<GoalHistorySnapshot> Build(IReadOnlyList<AcceptedPlan> orderedPlans, IEnumerable<PhaseDecision> decisions)
    {
        var completed = decisions.Where(decision => !decision.Deleted && decision.Decision == "completed")
            .GroupBy(decision => decision.ProfileRevision)
            .ToDictionary(group => group.Key, group => (DateOnly?)group.Min(decision => decision.Date));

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
