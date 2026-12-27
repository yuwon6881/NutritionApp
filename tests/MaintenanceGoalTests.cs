using Nutrition.Api.Data;
using Nutrition.Api.Domain;
using Xunit;

namespace Nutrition.Tests;

public sealed class MaintenanceGoalTests
{
    private static readonly DateOnly Today = new(2026, 12, 6);
    private static readonly Profile Profile = new()
    {
        Age = 30, HeightCm = 175, WeightKg = 75, Goal = "maintain", Maintenance = 2500,
        TargetWeightKg = 75, GoalRatePercent = 0, PhaseMode = "open"
    };

    [Theory]
    [InlineData(75.6, 2500)]
    [InlineData(76, 2375)]
    [InlineData(74, 2622)]
    public void Uses_the_same_correction_for_proposals_and_guidance(double trendKg, double expected)
    {
        var weights = Weights(trendKg);
        var proposal = Coach.Calculate(Profile, [], weights, null, Today);
        var guidance = ExpenditureTrajectory.SuggestedCalories(Profile, 2500, trendKg);
        Assert.Equal(expected, proposal.Calories);
        Assert.Equal(expected, guidance);
        Assert.Equal(2500, proposal.Expenditure);
    }

    [Fact]
    public void An_old_or_isolated_weigh_in_and_a_legacy_plan_do_not_trigger_a_correction()
    {
        Assert.Equal(2500, Coach.Calculate(Profile, [], [new(Today, 77)], null, Today).Calories);
        Assert.Equal(2500, Coach.Calculate(Profile, [], Weights(77, 8), null, Today).Calories);
        Assert.Equal(2500, Coach.Calculate(Profile with { TargetWeightKg = null }, [], Weights(77), null, Today).Calories);
    }

    [Fact]
    public void Cannot_recommend_a_deficit_to_maintain_an_underweight_target()
    {
        Assert.Equal(2500, Coach.Calculate(Profile with { TargetWeightKg = 55 }, [], Weights(58), null, Today).Calories);
    }

    [Fact]
    public void Weekly_changes_remain_bounded_and_return_to_expenditure_inside_the_band()
    {
        var cut = Coach.Calculate(Profile, [], Weights(76), new(2500, 2500), Today, adaptiveOverride: true);
        Assert.Equal(2400, cut.Calories);
        var hold = Coach.Calculate(Profile, [], Weights(75), new(2475, 2500), Today, adaptiveOverride: true);
        Assert.Equal(2500, hold.Calories);
        Assert.Equal(75, hold.GoalProgress!.TargetWeight);
    }

    [Theory]
    [InlineData(2520, 2500)] // drift inside the 50 kcal dead band is noise, as it already is for a cut or bulk
    [InlineData(2465, 2500)]
    [InlineData(2560, 2560)]
    public void Small_expenditure_drift_keeps_the_maintenance_target(double expenditure, double expected)
    {
        var result = Coach.Calculate(Profile, [], Weights(75), new(2500, 2500) { GoalRatePercent = 0 }, Today,
            expenditure, adaptiveOverride: true);
        Assert.Equal(expected, result.Calories);
        Assert.Equal(expected == 2500 ? new HeldChange(expenditure - 2500, 50) : null, result.Held);
    }

    [Fact]
    public void A_finished_maintenance_phase_keeps_its_weekly_limits_until_the_next_goal()
    {
        var finished = Profile with { PhaseMode = "duration", PhaseStart = Today.AddDays(-56), DurationWeeks = 8 };
        var decision = new PhaseDecision { Decision = "completed", ReachedBy = "duration", Date = Today };

        var stepped = Coach.Calculate(finished, [], Weights(75), new(2500, 2500) { GoalRatePercent = 0 }, Today,
            2700, adaptiveOverride: true, phaseDecision: decision);
        var steady = Coach.Calculate(finished, [], Weights(75), new(2500, 2500) { GoalRatePercent = 0 }, Today,
            2520, adaptiveOverride: true, phaseDecision: decision);

        Assert.True(stepped.PhaseComplete);
        Assert.Equal((2600d, Coach.LimitWeeklyStep), (stepped.Calories!.Value, stepped.TargetLimit));
        Assert.Contains("until you choose your next goal", stepped.Explanation);
        Assert.Equal(2500, steady.Calories);
    }

    [Fact]
    public void Phase_progress_describes_holding_a_weight_rather_than_a_deficit_or_surplus()
    {
        var open = GoalPolicy.Evaluate(Profile, Weights(75), Today);
        var timed = GoalPolicy.Evaluate(Profile with { PhaseMode = "duration", PhaseStart = Today.AddDays(-14), DurationWeeks = 8 }, Weights(75), Today);

        Assert.All([open, timed], progress =>
        {
            Assert.Contains("near the weight you chose", progress.Explanation);
            Assert.DoesNotContain("deficit", progress.Explanation);
            Assert.Equal(75, progress.TargetWeight);
        });
        Assert.Equal(25, timed.Percent);
    }

    [Fact]
    public void A_correction_that_ends_or_is_still_stepping_reaches_its_exact_target()
    {
        var ended = Coach.Calculate(Profile, [], Weights(75), new(2475, 2500) { GoalRatePercent = -.15 }, Today, 2500, adaptiveOverride: true);
        Assert.Equal(2500, ended.Calories);

        var firstStep = Coach.Calculate(Profile, [], Weights(76), new(2500, 2500) { GoalRatePercent = 0 }, Today, 2500, adaptiveOverride: true);
        Assert.Equal((2400d, Coach.LimitWeeklyStep), (firstStep.Calories!.Value, firstStep.TargetLimit));
        var secondStep = Coach.Calculate(Profile, [], Weights(76), new(firstStep.Calories!.Value, 2500)
        {
            GoalRatePercent = firstStep.GoalRatePercent, TargetLimit = firstStep.TargetLimit
        }, Today, 2500, adaptiveOverride: true);
        Assert.Equal((2375d, (string?)null), (secondStep.Calories!.Value, secondStep.TargetLimit));
    }

    private static WeightPoint[] Weights(double kg, int latestDaysAgo = 0) =>
        Enumerable.Range(latestDaysAgo, 7).Select(daysAgo => new WeightPoint(Today.AddDays(-daysAgo), kg)).ToArray();
}
