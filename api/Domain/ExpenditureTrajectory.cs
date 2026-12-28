namespace Nutrition.Api.Domain;

public sealed record TrajectoryPoint(
    DateOnly Date,
    double Expenditure,
    int? SuggestedCalories,
    double Confidence,
    string? HoldReason,
    double? Observed,
    double Gain,
    double TrendWeightKg,
    string EffectiveGoal,
    double GoalRatePercent);

/// What the diary and the weigh-ins up to one day show. It is the same whichever goal the day is then read for.
public sealed record DayEvidence(DateOnly Date, ExpenditureEstimate Estimate, IReadOnlyList<WeightPoint> Trend);

public static class ExpenditureTrajectory
{
    public const string AlgorithmVersion = "v13-plan-scoped-guidance";

    public static DayEvidence Read(
        DateOnly date,
        IReadOnlyList<NutritionDay> days,
        IReadOnlyList<WeightPoint> weights,
        double previousExpenditure)
    {
        var available = weights.Where(weight => weight.Date <= date).ToArray();
        return new(date, Expenditure.EstimateDaily(days, available, previousExpenditure, date), WeightSignal.CleanTrend(available, date));
    }

    public static TrajectoryPoint Calculate(
        Profile profile,
        DateOnly date,
        IReadOnlyList<NutritionDay> days,
        IReadOnlyList<WeightPoint> weights,
        double previousExpenditure)
        => Calculate(profile, Read(date, days, weights, previousExpenditure));

    public static TrajectoryPoint Calculate(Profile profile, DayEvidence evidence)
    {
        var (date, estimate, trend) = evidence;
        var trendWeight = trend.LastOrDefault()?.Kg ?? profile.WeightKg;
        var maintenanceTrend = profile.Goal == "maintain" && profile.TargetWeightKg.HasValue
            ? MaintenanceGoal.RecentTrend(trend, date)
            : null;
        var rate = profile.Goal == "maintain" ? MaintenanceGoal.Rate(profile, maintenanceTrend)
            : Coach.EffectiveGoalRate(profile, profile.Goal);
        int? suggested = estimate.Adaptive
            ? SuggestedCalories(profile, estimate.Expenditure, maintenanceTrend ?? trendWeight, rate)
            : null;
        return new(
            date,
            estimate.Expenditure,
            suggested,
            estimate.Evidence.Confidence,
            estimate.Adaptive ? null : estimate.Reason,
            estimate.Observed,
            estimate.Gain,
            trendWeight,
            profile.Goal,
            rate);
    }

    public static int SuggestedCalories(Profile profile, double expenditure, double trendWeightKg, double? rate = null)
    {
        var change = profile.Goal == "maintain"
            ? (rate ?? MaintenanceGoal.Rate(profile, trendWeightKg)) * trendWeightKg / 100 * 7700 / 7
            : profile.GoalRatePercent is {} selectedRate
            ? trendWeightKg * selectedRate / 100 * 7700 / 7
            : profile.Goal switch
            {
                "lose" => profile.EnergyAdjustmentPercent is {} deficit
                    ? -expenditure * deficit / 100
                    : -Math.Min(expenditure * .20, trendWeightKg * .005 * 7700 / 7),
                "gain" => profile.EnergyAdjustmentPercent is {} surplus
                    ? expenditure * surplus / 100
                    : Math.Min(expenditure * .10, trendWeightKg * .0015 * 7700 / 7),
                _ => 0
            };
        var rounded = Math.Round(expenditure + change, MidpointRounding.AwayFromZero);
        var floor = profile.GoalRatePercent is not null && !(profile.Goal == "maintain" && profile.TargetWeightKg.HasValue)
            ? 1000 : Math.Ceiling(Math.Max(1500, expenditure * .75) / 25) * 25;
        return (int)Math.Max(rounded, floor);
    }
}
