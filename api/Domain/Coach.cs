using Nutrition.Api.Data;

namespace Nutrition.Api.Domain;

public sealed record Profile
{
    public int Age { get; init; }
    public DateOnly? DateOfBirth { get; init; }
    public double HeightCm { get; init; }
    public double WeightKg { get; init; }
    public string Sex { get; init; } = "";
    public double Activity { get; init; }
    /// One of ActivityLevels; when set it decides Activity and ResistanceTraining.
    public string? ActivityLevel { get; init; }
    public string Goal { get; init; } = "";
    public double? Maintenance { get; init; }
    public double? ProteinGrams { get; init; }
    public double? ProteinPercent { get; init; }
    public double? CarbsPercent { get; init; }
    public double? FatPercent { get; init; }
    public string? MacroPreset { get; init; }
    public string PhaseMode { get; init; } = "open";
    public DateOnly? PhaseStart { get; init; }
    public int? DurationWeeks { get; init; }
    public double? TargetWeightKg { get; init; }
    public double? PhaseStartWeightKg { get; init; }
    public double? GoalRatePercent { get; init; }
    public double? EnergyAdjustmentPercent { get; init; }
    public IReadOnlyList<double>? DistributionShares { get; init; }
    public bool ResistanceTraining { get; init; }
    public bool PregnancyOrBreastfeeding { get; init; }
    public bool MedicalNutrition { get; init; }
    public string TimeZone { get; init; } = "Asia/Kuala_Lumpur";
}
public record WeightPoint(DateOnly Date, double Kg, string? Context = null);
public record NutritionDay(DateOnly Date, string Status, double Calories);
public record PreviousPlan(double Calories, double Expenditure, bool PhaseComplete = false)
{
    public double? GoalRatePercent { get; init; }
    public string? TargetLimit { get; init; }
}
/// A weekly change too small to apply: how far the target would have moved (negative is down) and how far it must be to move.
public record HeldChange(double Kcal, double Threshold);
public record CoachResult(bool Eligible, bool Adaptive, double? Calories, double? Expenditure,
    double? Protein, double? Fat, double? Carbs, string Explanation, string Version = Coach.Version)
{
    public double? WeeklyCalories { get; init; }
    public IReadOnlyList<int>? DailyCalories { get; init; }
    public double? GoalRatePercent { get; init; }
    public string EffectiveGoal { get; init; } = "maintain";
    public bool PhaseComplete { get; init; }
    public GoalProgress? GoalProgress { get; init; }
    public EnergyEvidence? Evidence { get; init; }
    public bool ProteinFixed { get; init; }
    /// Coach.LimitWeeklyStep or Coach.LimitMinimum when that limit set the target; null when it was free.
    public string? TargetLimit { get; init; }
    /// Set when the estimate was free to move the target and the change was too small to apply.
    public HeldChange? Held { get; init; }
}

public static class Coach
{
    public const string Version = "2.7.0";
    public const string LimitWeeklyStep = "weekly_step";
    public const string LimitMinimum = "minimum";
    private const double WeeklyStepKcal = 100;
    /// The smallest weekly change worth making. The estimate itself moves only about 5-20 kcal a week, so a
    /// wider band hides most of a phase's learning until the next phase starts and absorbs it.
    private const double DeadBandKcal = 25;
    /// Holding a weight has its own correction outside a band around it, so expenditure drift waits for more.
    private const double MaintenanceDeadBandKcal = 50;
    private const double MinimumPaceTargetKcal = 1000;
    public static double Resting(Profile p) => 10 * p.WeightKg + 6.25 * p.HeightCm - 5 * p.Age + (p.Sex == "male" ? 5 : -161);

    /// A stored date of birth is authoritative so age advances with the calendar; Age remains the fallback for profiles saved before it existed.
    public static int AgeAt(Profile p, DateOnly today)
    {
        if (p.DateOfBirth is not {} birth) return p.Age;
        var age = today.Year - birth.Year;
        if (birth.AddYears(age) > today) age--;
        return age;
    }

    public static CoachResult Calculate(Profile p, IReadOnlyList<NutritionDay> days,
        IReadOnlyList<WeightPoint> weights, PreviousPlan? previous, DateOnly today, double? startingExpenditure = null,
        bool allowAdaptation = true, PhaseDecision? phaseDecision = null, string weightGoalMetric = "scale",
        bool? adaptiveOverride = null, string? estimateReason = null)
    {
        p = p with { Age = AgeAt(p, today) };
        if (p.Age < 18 || p.PregnancyOrBreastfeeding || p.MedicalNutrition)
            return Blocked("Automated targets are unavailable for this profile. You can still keep a food and weight diary.");
        var calorieWeights = WeightContextPolicy.ForCalorieEstimation(weights);
        var progress = GoalPolicy.Evaluate(p, calorieWeights, today, phaseDecision, weightGoalMetric);
        var currentWeight = WeightSignal.CleanTrend(weights, today).LastOrDefault()?.Kg ?? p.WeightKg;
        p = p with { WeightKg = currentWeight };
        var effectiveGoal = progress.Complete ? "maintain" : p.Goal;
        if (effectiveGoal == "lose" && p.WeightKg / Math.Pow(p.HeightCm / 100, 2) < 18.5)
            return Blocked("Weight-loss coaching is unavailable at an underweight BMI.");
        var expenditure = startingExpenditure ?? previous?.Expenditure ?? p.Maintenance ?? Resting(p) * p.Activity;
        // The estimator resolves marked days itself; pre-resolved weights would bypass its share cap and settle weighting.
        var estimate = Expenditure.Estimate(days, weights, expenditure, today, allowAdaptation);
        var adaptive = adaptiveOverride ?? estimate.Adaptive;
        var reason = p.Maintenance is not null
            ? "Starting from your supplied maintenance estimate. Log complete days and weigh regularly to calibrate it."
            : $"Estimated resting energy: {Math.Round(Resting(p))} kcal/day using Mifflin–St Jeor. {(p.ActivityLevel is { } level ? $"Activity: {ActivityLevels.Label(level)} (multiplier {p.Activity})." : $"Your approximate activity multiplier is {p.Activity}.")} This is a starting estimate, not a metabolic measurement. Log complete days and weigh regularly to calibrate it.";
        // An override marks a result adaptive that was computed with adaptation off (the trajectory
        // already adapted), so the estimate's "holding the accepted estimate" note does not apply.
        if (adaptive || previous != null || startingExpenditure != null)
            reason = adaptiveOverride == true && !allowAdaptation ? estimate.Reason.Replace(Expenditure.HoldAccepted, "") : estimate.Reason;
        // The trajectory decided the estimate, so its own hold reason replaces the one computed here.
        reason = estimateReason ?? reason;
        if (adaptive) expenditure = estimate.Expenditure;

        var maintenanceTarget = p.Goal == "maintain" ? p.TargetWeightKg : null;
        var maintenanceTrend = maintenanceTarget.HasValue
            ? MaintenanceGoal.RecentTrend(WeightSignal.CleanTrend(weights.Where(point => point.Date <= today).ToArray(), today), today) : null;
        var rate = effectiveGoal == "maintain" ? MaintenanceGoal.Rate(p with { TargetWeightKg = maintenanceTarget }, maintenanceTrend)
            : EffectiveGoalRate(p, effectiveGoal);
        var change = p.GoalRatePercent is not null || maintenanceTarget.HasValue
            ? (maintenanceTrend ?? p.WeightKg) * rate / 100 * 7700 / 7
            : effectiveGoal switch
            {
                "lose" => p.EnergyAdjustmentPercent is {} deficit
                    ? -expenditure * deficit / 100
                    : -Math.Min(expenditure * .20, p.WeightKg * .005 * 7700 / 7),
                "gain" => p.EnergyAdjustmentPercent is {} surplus
                    ? expenditure * surplus / 100
                    : Math.Min(expenditure * .10, p.WeightKg * .0015 * 7700 / 7),
                _ => 0
            };
        // A selected pace resolves to the nearest kcal; the legacy percentage path keeps 25 kcal steps.
        var targetStep = p.GoalRatePercent is not null || maintenanceTarget.HasValue ? 1 : 25;
        var target = Math.Round((expenditure + change) / targetStep, MidpointRounding.AwayFromZero) * targetStep;
        // Safety boundaries take precedence over the ordinary weekly step limit.
        var minimum = p.GoalRatePercent is null || maintenanceTarget.HasValue
            ? Math.Ceiling(Math.Max(1500, expenditure * .75) / 25) * 25
            : MinimumPaceTargetKcal;
        string? limit = null;
        HeldChange? held = null;
        // A finished cut or bulk moves straight to maintenance; a finished maintenance phase simply continues,
        // so its weekly limits still apply until the next goal is chosen.
        if (previous != null && (!progress.Complete || p.Goal == "maintain"))
        {
            // A maintenance correction is itself close to the dead band, so it is followed exactly while it
            // starts, ends or is still being stepped in; ordinary expenditure drift is not.
            var correctionMoved = maintenanceTarget.HasValue && (previous.GoalRatePercent is not {} previousRate
                || Math.Abs(previousRate - rate) > 1e-9 || previous.TargetLimit == LimitWeeklyStep);
            var band = effectiveGoal == "maintain" ? MaintenanceDeadBandKcal : DeadBandKcal;
            // Measured before the 25 kcal rounding, or a 2 kcal drift across a rounding edge would count as 25.
            var gap = Math.Round(expenditure + change - previous.Calories, MidpointRounding.AwayFromZero);
            if (!adaptive) target = previous.Calories;
            else if (!correctionMoved && Math.Abs(gap) < band)
            {
                if (target < minimum && previous.Calories <= minimum) limit = LimitMinimum;
                else held = new(gap, band);
                target = previous.Calories;
            }
            else
            {
                var stepped = Math.Clamp(target, previous.Calories - WeeklyStepKcal, previous.Calories + WeeklyStepKcal);
                if (stepped != target) limit = LimitWeeklyStep;
                target = stepped;
            }
        }
        if (target < minimum)
        {
            target = minimum;
            limit = LimitMinimum;
            held = null;
        }
        reason += limit switch
        {
            LimitWeeklyStep => " Targets move by at most 100 kcal a week, so more of this change may follow at later check-ins.",
            LimitMinimum => $" This is the lowest target Coach sets for this plan ({target:0} kcal/day), so weight may change more slowly than planned.",
            _ => ""
        };
        if (held is { Kcal: not 0 })
            reason += $" Your target would move {(held.Kcal < 0 ? "down" : "up")} by {Math.Abs(held.Kcal):0} kcal. Coach waits until the change reaches {held.Threshold:0} kcal, so it stays the same this week.";
        if (progress.Complete)
            reason += p.Goal == "maintain"
                ? " Phase complete: Coach keeps you at maintenance until you choose your next goal."
                : " Phase complete: review a maintenance target before accepting the transition.";
        if (maintenanceTarget is {} anchor && (previous == null || adaptive))
            reason += " " + MaintenanceGoal.Explanation(maintenanceTrend, rate, anchor);
        if (p.GoalRatePercent is {} selectedRate && effectiveGoal != "maintain")
        {
            var deficitRatio = expenditure > 0 ? (expenditure - target) / expenditure : 0;
            if (deficitRatio > 0.25) reason += $" Selected {Math.Abs(selectedRate):0.###}% bodyweight per week. This is an aggressive pace ({Math.Round(deficitRatio * 100)}% deficit); monitor recovery.";
            else reason += $" Selected {Math.Abs(selectedRate):0.###}% bodyweight per week.";
        }
        else if (p.EnergyAdjustmentPercent is {} percent && effectiveGoal != "maintain") reason += $" Selected {percent}% {(effectiveGoal == "lose" ? "deficit" : "surplus")}; weekly limits and the calorie floor may moderate this target.";
        double protein, fat, carbs;
        bool proteinFixed;
        if (p.ProteinPercent is {} proteinShare && p.FatPercent is {} fatShare && p.CarbsPercent is {} carbShare)
        {
            protein = Math.Round(target * proteinShare / 100 / 4);
            fat = target * fatShare / 100 / 9;
            carbs = target * carbShare / 100 / 4;
            proteinFixed = false;
        }
        else
        {
            // Lifters get 2.0 g/kg on every goal, inside the 1.6–2.2 g/kg range where added protein
            // stops increasing lean-mass gain (Morton et al. 2018); others get the 1.6 g/kg breakpoint.
            protein = p.ProteinGrams ?? Math.Round(p.WeightKg * (p.ResistanceTraining ? 2 : 1.6));
            fat = target * .3 / 9;
            carbs = (target - protein * 4 - fat * 9) / 4;
            proteinFixed = true;
        }
        if (carbs < 0) return Blocked(p.ProteinGrams is null
            ? "Protein and fat for your body weight exceed the calorie target. Choose a gentler pace or a higher calorie target."
            : "Protein and fat exceed the calorie target. Review your protein override.");
        var weekly = target * 7;
        return new(true, adaptive, target, expenditure, protein, Math.Round(fat, 1), Math.Round(carbs, 1), reason)
        {
            EffectiveGoal=effectiveGoal,
            PhaseComplete=progress.Complete,
            GoalProgress=progress,
            Evidence=estimate.Evidence,
            WeeklyCalories=weekly,
            DailyCalories=p.GoalRatePercent is not null || p.DistributionShares is not null
                ? DailyTargets.Allocate(weekly, p.DistributionShares)
                : null,
            GoalRatePercent=rate,
            ProteinFixed=proteinFixed,
            TargetLimit=limit,
            Held=held
        };
    }

    public static double EffectiveGoalRate(Profile profile, string goal)
    {
        if (goal == "maintain") return 0;
        if (profile.GoalRatePercent is {} selected) return selected;
        return goal == "lose" ? -.5 : .15;
    }

    private static CoachResult Blocked(string reason) => new(false, false, null, null, null, null, null, reason);
    public static double Slope(IReadOnlyList<WeightPoint> weights)
    {
        var slopes = new List<double>();
        for (var i = 0; i < weights.Count; i++)
            for (var j = i + 1; j < weights.Count; j++)
                if (weights[j].Date != weights[i].Date)
                    slopes.Add((weights[j].Kg - weights[i].Kg) / (weights[j].Date.DayNumber - weights[i].Date.DayNumber));
        slopes.Sort(); if (slopes.Count == 0) return 0;
        return slopes.Count % 2 == 1 ? slopes[slopes.Count / 2] : (slopes[slopes.Count / 2 - 1] + slopes[slopes.Count / 2]) / 2;
    }
    public static IReadOnlyList<WeightPoint> Trend(IReadOnlyList<WeightPoint> weights)
    {
        var result = new List<WeightPoint>();
        foreach (var point in weights.OrderBy(w => w.Date))
        {
            var last = result.LastOrDefault();
            var smoothed = last == null ? point.Kg : last.Kg + (1 - Math.Pow(.5, (point.Date.DayNumber - last.Date.DayNumber) / 7d)) * (point.Kg - last.Kg);
            result.Add(point with { Kg = smoothed });
        }
        return result;
    }
}
