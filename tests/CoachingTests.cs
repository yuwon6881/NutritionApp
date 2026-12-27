using Nutrition.Api.Domain;
using Xunit;

namespace Nutrition.Tests;

public class CoachingTests
{
    private static readonly DateOnly Today = new(2026, 9, 7);
    private static Profile Profile(string goal = "maintain") => new() { Age = 30, HeightCm = 175, WeightKg = 80, Sex = "male", Activity = 1.4, Goal = goal, Maintenance = 2500 };
    private static List<NutritionDay> Days(int count = 28, double calories = 2500) => Enumerable.Range(1, count).Select(i => new NutritionDay(Today.AddDays(-i), "complete", calories)).OrderBy(d => d.Date).ToList();
    private static List<WeightPoint> Weights(double dailyChange = 0) => Enumerable.Range(1, 28).Select(i => new WeightPoint(Today.AddDays(-i), 80 - i * dailyChange)).OrderBy(w => w.Date).ToList();

    [Fact]
    public void An_adaptive_trajectory_proposal_does_not_claim_the_estimate_is_held()
    {
        // The preview recomputes targets from the trajectory's expenditure with adaptation off,
        // then marks the result adaptive when the trajectory itself adapted.
        var adaptive = Coach.Calculate(Profile(), Days(), Weights(), new PreviousPlan(2500, 2500), Today, 2400,
            allowAdaptation: false, adaptiveOverride: true);
        var held = Coach.Calculate(Profile(), Days(), Weights(), new PreviousPlan(2500, 2500), Today, 2400,
            allowAdaptation: false, adaptiveOverride: false);

        Assert.DoesNotContain("Holding", adaptive.Explanation);
        Assert.Contains("Holding the accepted estimate until the next check-in.", held.Explanation);
    }

    [Fact] public void Initial_targets_follow_goal_and_floor()
    {
        Assert.Equal(2500, Coach.Calculate(Profile(), [], [], null, Today).Calories);
        Assert.InRange(Coach.Calculate(Profile("lose"), [], [], null, Today).Calories!.Value, 2000, 2499);
        Assert.InRange(Coach.Calculate(Profile("gain"), [], [], null, Today).Calories!.Value, 2501, 2750);
        var p = Profile("lose") with { Maintenance = 1600 };
        Assert.Equal(1500, Coach.Calculate(p, [], [], null, Today).Calories);
    }
    [Fact] public void A_selected_pace_sets_the_target_to_the_nearest_kcal()
    {
        // 80 kg × 0.253% × 7,700 / 7 = 222.64 kcal over the 2,500 kcal maintenance.
        var paced = Profile("gain") with { GoalRatePercent = .253 };
        Assert.Equal(2723, Coach.Calculate(paced, [], [], null, Today).Calories);
        Assert.Equal(2723, ExpenditureTrajectory.SuggestedCalories(paced, 2500, 80));
        // Profiles without a selected pace resolve to the nearest kcal too: 80 kg × 0.15% a week is 132 kcal.
        Assert.Equal(2632, Coach.Calculate(Profile("gain"), [], [], null, Today).Calories);
        Assert.Equal(2632, ExpenditureTrajectory.SuggestedCalories(Profile("gain"), 2500, 80));
    }
    [Theory]
    [InlineData("lose", true, 160)]
    [InlineData("gain", true, 160)]
    [InlineData("maintain", true, 160)]
    [InlineData("gain", false, 128)]
    public void Default_protein_is_two_grams_per_kg_for_lifters_on_every_goal(string goal, bool lifts, double grams)
    {
        // 80 kg: lifters get 2.0 g/kg (mid of the 1.6–2.2 g/kg range, Morton et al. 2018), others 1.6 g/kg.
        var result = Coach.Calculate(Profile(goal) with { ResistanceTraining = lifts }, [], [], null, Today);
        Assert.Equal(grams, result.Protein);
    }
    [Fact] public void A_limited_target_says_which_limit_applied()
    {
        var pace = Profile("lose") with { GoalRatePercent = -.5 };
        var stepped = Coach.Calculate(pace, [], [], new(2500, 2500), Today, 2500, adaptiveOverride: true);
        Assert.Equal((2400d, Coach.LimitWeeklyStep), (stepped.Calories!.Value, stepped.TargetLimit));
        Assert.Contains("at most 100 kcal a week", stepped.Explanation);

        var minimum = Coach.Calculate(pace with { GoalRatePercent = -1.5 }, [], [], null, Today, 1500, adaptiveOverride: true);
        Assert.Equal((1000d, Coach.LimitMinimum), (minimum.Calories!.Value, minimum.TargetLimit));
        Assert.Contains("lowest target", minimum.Explanation);

        var free = Coach.Calculate(pace, [], [], null, Today, 2500, adaptiveOverride: true);
        Assert.Null(free.TargetLimit);
        Assert.DoesNotContain("at most 100 kcal", free.Explanation);
    }

    [Fact] public void Mifflin_equation_matches_reference_example() => Assert.Equal(1748.75, Coach.Resting(Profile()));
    [Fact] public void Starting_profile_requires_explicit_basic_information()
    {
        Assert.Throws<DomainException>(()=>Validation.Profile(new Profile()));
        var result=Coach.Calculate(Profile() with {Maintenance=null},[],[],null,Today);
        Assert.Contains("resting energy",result.Explanation);
        Assert.Equal(2448,result.Calories);
    }
    [Fact] public void Stable_weight_and_intake_hold_maintenance()
    {
        var result = Coach.Calculate(Profile(), Days(), Weights(), new PreviousPlan(2500, 2500), Today);
        Assert.True(result.Adaptive); Assert.Equal(2500, result.Calories); Assert.Equal(2500, result.Expenditure);
    }
    [Fact] public void Losing_weight_at_same_intake_increases_estimated_expenditure()
    {
        var r = Coach.Calculate(Profile(), Days(), Weights(-0.1), new PreviousPlan(2500, 2500), Today);
        Assert.True(r.Expenditure > 2500); Assert.Equal(2600, r.Calories);
    }
    [Fact] public void Gaining_weight_decreases_estimated_expenditure()
    {
        var r = Coach.Calculate(Profile(), Days(), Weights(0.1), new PreviousPlan(2500, 2500), Today);
        Assert.True(r.Expenditure < 2500); Assert.Equal(2400, r.Calories);
    }
    [Fact] public void A_missed_day_reduces_coverage_without_resetting_the_window()
    {
        var days = Days().Select(d => d.Date == Today.AddDays(-7) ? d with { Status = "incomplete", Calories = 200 } : d).ToList();
        var r = Coach.Calculate(Profile(), days, Weights(), new PreviousPlan(2400, 2400), Today);
        // The missed day counts at the current 2,400 kcal estimate (flat weights): (27 × 2,500 + 2,400) / 28.
        Assert.True(r.Adaptive); Assert.Equal(2400 + .25 * ((27 * 2500 + 2400) / 28d - 2400), r.Expenditure!.Value, 6); Assert.Equal(2424, r.Calories);
    }
    [Fact] public void Sparse_or_stale_weights_hold()
    {
        Assert.False(Coach.Calculate(Profile(), Days(), Weights().Take(5).ToList(), new(2500, 2500), Today).Adaptive);
        Assert.False(Coach.Calculate(Profile(), Days(), Weights().Where(w => w.Date < Today.AddDays(-4)).ToList(), new(2500, 2500), Today).Adaptive);
    }
    [Fact] public void One_water_spike_does_not_change_robust_slope()
    {
        var weights = Weights().Select((w, i) => i == 15 ? w with { Kg = 84 } : w).ToList();
        Assert.Equal(0, Coach.Slope(weights));
        Assert.Equal(2500, Coach.Calculate(Profile(), Days(), weights, new(2500,2500), Today).Calories);
    }
    [Fact] public void Smoothing_uses_elapsed_calendar_time()
    {
        var trend = Coach.Trend([new(Today.AddDays(-7), 80), new(Today, 82)]);
        Assert.Equal(81, trend.Last().Kg, 5);
    }
    [Theory] [InlineData(17, false, false)] [InlineData(30, true, false)] [InlineData(30, false, true)]
    public void Unsupported_populations_have_no_automated_prescription(int age, bool pregnancy, bool medical)
    {
        var r = Coach.Calculate(Profile() with { Age = age, PregnancyOrBreastfeeding = pregnancy, MedicalNutrition = medical }, [], [], null, Today);
        Assert.False(r.Eligible); Assert.Null(r.Calories);
    }
    [Fact] public void Underweight_loss_is_blocked() => Assert.False(Coach.Calculate(Profile("lose") with { WeightKg = 45 }, [], [], null, Today).Eligible);
    [Fact] public void Incompatible_protein_is_flagged() => Assert.False(Coach.Calculate(Profile() with { ProteinGrams = 800 }, [], [], null, Today).Eligible);
    [Fact] public void Fasting_is_explicit_and_counts_as_complete()
    {
        var days = Days().Select(d => d.Date == Today.AddDays(-10) ? d with { Status = "fasting", Calories = 0 } : d).ToList();
        Assert.True(Coach.Calculate(Profile(), days, Weights(), new(2500,2500), Today).Adaptive);
    }

    [Theory]
    [InlineData("lose", -1.5, true)]
    [InlineData("lose", -0.05, false)]
    [InlineData("gain", .25, true)]
    [InlineData("gain", .01, false)]
    [InlineData("gain", .75, true)]
    [InlineData("gain", .8, false)]
    [InlineData("maintain", 0, true)]
    public void Bodyweight_rates_are_direction_aware(string goal, double rate, bool valid)
    {
        var profile = Profile(goal) with { GoalRatePercent = rate };
        if (valid) Validation.Profile(profile);
        else Assert.Throws<DomainException>(() => Validation.Profile(profile));
    }

    [Fact]
    public void New_profiles_get_exactly_seven_weekly_targets()
    {
        var profile = Profile("lose") with { GoalRatePercent = -.5, DistributionShares = [10, 10, 10, 10, 10, 20, 20] };
        var result = Coach.Calculate(profile, [], [], null, Today);

        Assert.Equal(7, result.DailyCalories?.Count);
        Assert.Equal((int)result.WeeklyCalories!.Value, result.DailyCalories!.Sum());
    }
}
