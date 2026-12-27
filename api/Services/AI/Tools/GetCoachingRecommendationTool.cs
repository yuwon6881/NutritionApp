using System.Text.Json.Nodes;
using Nutrition.Api.Domain;
using Nutrition.Api.Services;

namespace Nutrition.Api.Services.AI.Tools;

public sealed class GetCoachingRecommendationTool : IAiTool
{
    private readonly CoachingService _coachingService;

    public GetCoachingRecommendationTool(CoachingService coachingService)
    {
        _coachingService = coachingService;
    }

    public string Name => "get_coaching_recommendation";
    public string Description => "Get current coaching status, the check-in proposal with its calorie/macro changes, estimated expenditure, and the evidence behind it. targetLimit says a limit set the target: weekly_step (at most 100 kcal a week, so more may follow) or minimum (the lowest target allowed). heldChange says the target stayed because the change was smaller than Coach applies. maintenance gives the weight being held, its range, and whether the trend is inside it.";

    public JsonObject ParametersSchema => new()
    {
        ["type"] = "object",
        ["properties"] = new JsonObject()
    };

    public string ProgressLabel(AiToolArgs args) => "Checking coaching recommendations...";

    public async Task<AiToolResult> ExecuteAsync(AiToolArgs args, AiToolContext context, CancellationToken cancellationToken)
    {
        CoachingPreview preview;
        try
        {
            preview = await _coachingService.Preview(cancellationToken);
        }
        catch (DomainException)
        {
            return AiToolResult.Of(new
            {
                available = false,
                message = "Complete your coaching profile before requesting a recommendation."
            });
        }

        context.Evidence.Record(AiEvidenceLedger.Coaching, "current");

        var result = preview.Result;
        var diff = preview.Changes;

        return AiToolResult.Of(new
        {
            available = true,
            eligible = result.Eligible,
            explanation = result.Explanation,
            evidence = Evidence(result.Evidence, context),
            adaptive = result.Adaptive,
            energyUnit = context.EnergyUnit,
            weightUnit = context.WeightUnit,
            estimatedExpenditure = AiNutritionValues.Energy(result.Expenditure, context),
            effectiveGoal = result.EffectiveGoal,
            goalRatePercent = result.GoalRatePercent,
            targetCalories = AiNutritionValues.Energy(result.Calories, context),
            targetLimit = result.TargetLimit,
            heldChange = result.Held is { Kcal: not 0 } held
                ? new { calories = AiNutritionValues.Energy(held.Kcal, context), appliedFrom = AiNutritionValues.Energy(held.Threshold, context) }
                : null,
            maintenance = Maintenance(result, context),
            dailyTargetCalories = Weekdays(result.DailyCalories, context),
            targetProtein = result.Protein.HasValue ? Math.Round(result.Protein.Value) : (double?)null,
            targetFat = result.Fat.HasValue ? Math.Round(result.Fat.Value) : (double?)null,
            targetCarbs = result.Carbs.HasValue ? Math.Round(result.Carbs.Value) : (double?)null,
            canAccept = preview.CanAccept,
            holdReason = preview.HoldReason,
            nextCheckIn = preview.NextCheckIn.ToString("yyyy-MM-dd"),
            hasChanges = diff != null,
            changes = diff == null ? null : new
            {
                previousCalories = AiNutritionValues.Energy(diff.PreviousCalories, context),
                proposedCalories = AiNutritionValues.Energy(diff.ProposedCalories, context),
                previousExpenditure = AiNutritionValues.Energy(diff.PreviousExpenditure, context),
                proposedExpenditure = AiNutritionValues.Energy(diff.ProposedExpenditure, context),
                previousProtein = diff.PreviousProtein.HasValue ? Math.Round(diff.PreviousProtein.Value) : (double?)null,
                proposedProtein = diff.ProposedProtein.HasValue ? Math.Round(diff.ProposedProtein.Value) : (double?)null,
                previousCarbs = diff.PreviousCarbs.HasValue ? Math.Round(diff.PreviousCarbs.Value) : (double?)null,
                proposedCarbs = diff.ProposedCarbs.HasValue ? Math.Round(diff.ProposedCarbs.Value) : (double?)null,
                previousFat = diff.PreviousFat.HasValue ? Math.Round(diff.PreviousFat.Value) : (double?)null,
                proposedFat = diff.ProposedFat.HasValue ? Math.Round(diff.ProposedFat.Value) : (double?)null
            }
        });
    }

    // Without the range a small deficit or surplus on a maintenance plan reads as a mistake.
    private static object? Maintenance(CoachResult result, AiToolContext context)
        => result.GoalProgress is not { Goal: "maintain", TargetWeight: {} target } progress ? null : new
        {
            targetWeight = AiNutritionValues.Weight(target, context),
            rangeLow = AiNutritionValues.Weight(target - MaintenanceGoal.BandKg, context),
            rangeHigh = AiNutritionValues.Weight(target + MaintenanceGoal.BandKg, context),
            trendWeight = AiNutritionValues.Weight(progress.TrendWeight, context),
            standing = progress.TrendWeight is not {} trend ? "unknown"
                : trend > target + MaintenanceGoal.BandKg ? "above_range"
                : trend < target - MaintenanceGoal.BandKg ? "below_range" : "in_range"
        };

    // Stored evidence is in kcal and kg; the model is told one unit pair, so every figure follows it.
    private static object? Evidence(EnergyEvidence? evidence, AiToolContext context) => evidence == null ? null : new
    {
        windowDays = evidence.WindowDays,
        loggedDays = evidence.LoggedDays,
        coverage = Math.Round(evidence.Coverage, 2),
        weighIns = evidence.WeighIns,
        weighInSpanDays = evidence.WeighInSpanDays,
        meanIntake = evidence.LoggedDays == 0 ? null : AiNutritionValues.Energy(evidence.MeanIntake, context),
        weightTrendPerWeek = AiNutritionValues.Weight(evidence.SlopeKgPerDay * 7, context, 2),
        weightNoise = AiNutritionValues.Weight(evidence.NoiseKg, context, 2),
        waterFlaggedDays = evidence.WaterFlaggedDays,
        confidence = Math.Round(evidence.Confidence, 2),
        contextExcluded = evidence.ContextExcluded,
        contextReinstated = evidence.ContextReinstated,
        contextSettling = evidence.ContextSettling,
        unloggedDays = evidence.UnloggedDays,
        unloggedMeanIntake = AiNutritionValues.Energy(evidence.UnloggedMeanIntake, context),
        unloggedTrendGap = AiNutritionValues.Energy(evidence.UnloggedTrendGap, context),
        lowLoggedDays = evidence.LowLoggedDays
    };

    // The coach stores seven targets from Monday; name them so a model cannot start the week on another day.
    private static object? Weekdays(IReadOnlyList<int>? daily, AiToolContext context) => daily is not { Count: 7 } ? null : new
    {
        monday = AiNutritionValues.Energy(daily[0], context),
        tuesday = AiNutritionValues.Energy(daily[1], context),
        wednesday = AiNutritionValues.Energy(daily[2], context),
        thursday = AiNutritionValues.Energy(daily[3], context),
        friday = AiNutritionValues.Energy(daily[4], context),
        saturday = AiNutritionValues.Energy(daily[5], context),
        sunday = AiNutritionValues.Energy(daily[6], context)
    };
}
