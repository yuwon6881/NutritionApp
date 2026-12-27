using Nutrition.Api.Domain;
using Xunit;

namespace Nutrition.Tests;

/// <summary>
/// Whether weekly check-ins ever move the target. The estimate learns slowly, so a rule that ignores each small
/// step can hold a whole phase while the estimate walks away from the accepted plan.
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
                    plan = new(result.Calories!.Value, result.Expenditure!.Value)
                    {
                        GoalRatePercent = result.GoalRatePercent, TargetLimit = result.TargetLimit
                    };
                }
            }
            var eaten = (plan?.Calories ?? trueExpenditure) + IntakeNoise[day % IntakeNoise.Length];
            days.Add(new NutritionDay(date, "complete", eaten));
            tissue += (eaten - trueExpenditure) / 7700;
        }
        return checkIns;
    }

    [Fact]
    public void A_cut_that_began_from_a_high_estimate_steps_down_within_its_first_month_and_settles()
    {
        // Maintenance is 2,700 and the plan starts from 2,850, an ordinary error for an activity multiplier.
        var checkIns = Follow(Cut with { Maintenance = 2850 }, 2700, 2850, 12);
        var changes = checkIns.Where(item => item.After != item.Before).ToArray();

        Assert.InRange(changes.Length, 3, 7);
        Assert.InRange(changes[0].Day, 7, 28);
        Assert.All(changes, item => Assert.InRange(item.Before - item.After, 25, 100));
        Assert.All(checkIns.TakeLast(3), item => Assert.Equal(item.Before, item.After));
    }

    [Theory]
    [InlineData("lose", -.5)]
    [InlineData("maintain", 0)]
    public void A_target_that_already_fits_is_left_alone(string goal, double rate)
    {
        var checkIns = Follow(Cut with { Goal = goal, GoalRatePercent = rate, TargetWeightKg = goal == "maintain" ? 80 : null }, 2700, 2700, 8);

        Assert.All(checkIns, item => Assert.Equal(item.Before, item.After));
    }

    [Theory]
    [InlineData(2500, 2060, 0d)]
    [InlineData(2476, 2060, -24d)]
    [InlineData(2524, 2060, 24d)]
    [InlineData(2475, 2035, null)]
    [InlineData(2525, 2085, null)]
    [InlineData(2300, 1960, null)]
    public void A_weekly_change_applies_from_twenty_five_calories_and_a_smaller_one_says_its_size(double expenditure, double target, double? held)
    {
        var result = Coach.Calculate(Cut, [], [], new(2060, 2500) { GoalRatePercent = -.5 }, Today, expenditure, adaptiveOverride: true);

        Assert.Equal(target, result.Calories);
        Assert.Equal(held is {} kcal ? new HeldChange(kcal, 25) : null, result.Held);
        if (held is {} size && size != 0) Assert.Contains($"{(size < 0 ? "down" : "up")} by 24 kcal", result.Explanation);
        else Assert.DoesNotContain("Coach waits until", result.Explanation);
    }

    [Fact]
    public void A_held_estimate_does_not_claim_a_change_was_too_small()
    {
        var result = Coach.Calculate(Cut, [], [], new(2060, 2500) { GoalRatePercent = -.5 }, Today, 2476, adaptiveOverride: false);

        Assert.Equal(2060, result.Calories);
        Assert.Null(result.Held);
    }

    [Fact]
    public void A_small_drift_across_a_rounding_edge_is_not_a_change()
    {
        // Plans without a selected pace round to 25 kcal: 2,060 rounds to 2,050 and 2,063 to 2,075.
        var legacy = Cut with { GoalRatePercent = null };
        Assert.Equal(2050, Coach.Calculate(legacy, [], [], null, Today, 2500, adaptiveOverride: true).Calories);

        var result = Coach.Calculate(legacy, [], [], new(2050, 2500), Today, 2503, adaptiveOverride: true);

        Assert.Equal(2050, result.Calories);
        Assert.Equal(13, result.Held!.Kcal);
    }

    [Fact]
    public void A_target_kept_at_the_minimum_names_the_minimum()
    {
        var result = Coach.Calculate(Cut, [], [], new(1000, 1440) { GoalRatePercent = -.5 }, Today, 1420, adaptiveOverride: true);

        Assert.Equal((1000d, Coach.LimitMinimum), (result.Calories!.Value, result.TargetLimit));
        Assert.Null(result.Held);
    }
}
