using Nutrition.Api.Domain;
using Xunit;

namespace Nutrition.Tests;

/// <summary>
/// Whether weekly check-ins move the target. The estimate learns slowly, so a rule that ignores each small step
/// can hold a whole phase while the estimate walks away from the accepted plan. Every change applies instead.
/// </summary>
public sealed class WeeklyAdjustmentTests
{
    private static readonly DateOnly Today = new(2026, 9, 7);
    private static readonly double[] WeightNoise = [.2, -.1, .15, -.25, .05, .1, -.15, .25, -.05, -.2, .1, 0, .15, -.1];
    private static readonly double[] IntakeNoise = [60, -120, 90, -30, 150, -80, 20, -150, 100, -40];
    // 80 kg at -0.5% a week is 440 kcal under maintenance.
    private static readonly Profile Cut = new()
    {
        Age = 30, HeightCm = 175, WeightKg = 80, Sex = "male", Activity = 1.4, Goal = "lose", Maintenance = 2500, GoalRatePercent = -.5
    };

    private sealed record CheckIn(int Day, double Before, double After);

    /// A fully logged diary in which the person eats exactly what each accepted plan says, give or take a day's noise.
    private static List<CheckIn> Follow(Profile profile, double trueExpenditure, double startingEstimate, int weeks)
    {
        const int lead = 28;
        var first = Today.AddDays(-lead);
        var days = new List<NutritionDay>();
        var weights = new List<WeightPoint>();
        var checkIns = new List<CheckIn>();
        double tissue = profile.WeightKg, expenditure = startingEstimate;
        PreviousPlan? plan = null;
        for (var day = 0; day <= lead + weeks * 7; day++)
        {
            var date = first.AddDays(day);
            weights.Add(new WeightPoint(date, Math.Round(tissue + WeightNoise[day % WeightNoise.Length], 2)));
            if (day >= lead)
            {
                var estimate = Expenditure.EstimateDaily(days, weights, expenditure, date);
                expenditure = estimate.Expenditure;
                if ((day - lead) % 7 == 0)
                {
                    var result = Coach.Calculate(profile, days, weights, plan, date, expenditure,
                        allowAdaptation: false, adaptiveOverride: estimate.Adaptive);
                    if (plan != null) checkIns.Add(new(day - lead, plan.Calories, result.Calories!.Value));
                    plan = new(result.Calories!.Value, result.Expenditure!.Value);
                }
            }
            var eaten = (plan?.Calories ?? trueExpenditure) + IntakeNoise[day % IntakeNoise.Length];
            days.Add(new NutritionDay(date, "complete", eaten));
            tissue += (eaten - trueExpenditure) / 7700;
        }
        return checkIns;
    }

    [Fact]
    public void A_cut_that_began_from_a_high_estimate_steps_down_every_week_and_settles()
    {
        // Maintenance is 2,700 and the plan starts from 2,850, an ordinary error for an activity multiplier.
        var checkIns = Follow(Cut with { Maintenance = 2850 }, 2700, 2850, 12);

        Assert.All(checkIns, item => Assert.InRange(item.Before - item.After, 0, 100));
        Assert.All(checkIns.Take(4), item => Assert.True(item.After < item.Before));
        Assert.InRange(checkIns[0].Before - checkIns[^1].After, 80, 150);
        Assert.All(checkIns.TakeLast(3), item => Assert.InRange(item.Before - item.After, 0, 5));
    }

    [Theory]
    [InlineData("lose", -.5)]
    [InlineData("maintain", 0)]
    public void A_target_that_already_fits_only_moves_by_a_few_calories(string goal, double rate)
    {
        var checkIns = Follow(Cut with { Goal = goal, GoalRatePercent = rate, TargetWeightKg = goal == "maintain" ? 80 : null }, 2700, 2700, 8);

        Assert.All(checkIns, item => Assert.InRange(Math.Abs(item.After - item.Before), 0, 15));
        Assert.InRange(Math.Abs(checkIns[^1].After - checkIns[0].Before), 0, 30);
    }

    [Theory]
    [InlineData(2500, 2060)]
    [InlineData(2499, 2059)]
    [InlineData(2502.4, 2062)]
    [InlineData(2476, 2036)]
    [InlineData(2524, 2084)]
    [InlineData(2300, 1960)]
    public void A_weekly_change_applies_to_the_nearest_calorie_within_one_hundred(double expenditure, double target)
    {
        var result = Coach.Calculate(Cut, [], [], new(2060, 2500), Today, expenditure, adaptiveOverride: true);

        Assert.Equal(target, result.Calories);
        Assert.Equal(expenditure == 2300 ? Coach.LimitWeeklyStep : null, result.TargetLimit);
    }

    [Fact]
    public void A_held_estimate_keeps_the_accepted_target()
    {
        var result = Coach.Calculate(Cut, [], [], new(2060, 2500), Today, 2476, adaptiveOverride: false);

        Assert.Equal(2060, result.Calories);
        Assert.Null(result.TargetLimit);
    }

    [Fact]
    public void A_plan_without_a_selected_pace_also_moves_by_single_calories()
    {
        // Half a percent of 80 kg a week is again 440 kcal under maintenance.
        var legacy = Cut with { GoalRatePercent = null };

        var result = Coach.Calculate(legacy, [], [], new(2060, 2500), Today, 2503, adaptiveOverride: true);

        Assert.Equal(2063, result.Calories);
    }

    [Fact]
    public void A_target_kept_at_the_minimum_names_the_minimum()
    {
        var result = Coach.Calculate(Cut, [], [], new(1000, 1440), Today, 1420, adaptiveOverride: true);

        Assert.Equal((1000d, Coach.LimitMinimum), (result.Calories!.Value, result.TargetLimit));
    }
}
