using Nutrition.Api.Data;
using System.Text.Json;
using Nutrition.Api.Domain;
using Xunit;
namespace Nutrition.Tests;
public sealed class GoalPhaseTests
{
    private static readonly DateOnly Today=new(2026,9,8);
    private static Profile P(string goal="lose")=>new(){Age=30,HeightCm=175,WeightKg=80,Sex="male",Activity=1.4,Goal=goal,Maintenance=2500};
    private static NutritionDay[] Days(double calories)=>Enumerable.Range(1,28).Select(i=>new NutritionDay(Today.AddDays(-i),"complete",calories)).ToArray();
    private static WeightPoint[] Weights(double kg=80)=>Enumerable.Range(1,28).Select(i=>new WeightPoint(Today.AddDays(-i),kg)).OrderBy(w=>w.Date).ToArray();
    [Fact] public void Plateau_at_lower_intake_gradually_lowers_estimated_maintenance()
    {
        var first=Coach.Calculate(P(),Days(2000),Weights(),new(2000,2500),Today);
        var second=Coach.Calculate(P(),Days(2000),Weights(),new(first.Calories!.Value,first.Expenditure!.Value),Today);
        Assert.Equal(2375,first.Expenditure);Assert.Equal(2281.25,second.Expenditure);
        Assert.InRange(2000-first.Calories!.Value,0,100);Assert.True(second.Calories<first.Calories);
        var bulk=Coach.Calculate(P("gain"),Days(2000),Weights(),null,Today,startingExpenditure:2000);
        Assert.True(bulk.Calories>bulk.Expenditure);
    }
    [Fact] public void Duration_reaches_a_review_point_without_completing_the_phase()
    {
        var profile=P() with {PhaseMode="duration",PhaseStart=Today.AddDays(-28),DurationWeeks=4};
        var result=Coach.Calculate(profile,[],Weights(),new(2000,2500),Today);
        Assert.False(result.PhaseComplete);Assert.Equal("lose",result.EffectiveGoal);Assert.Equal(2000,result.Calories);
        Assert.True(result.GoalProgress!.DurationReached);
        var weightGoal=P() with {PhaseMode="weight",TargetWeightKg=75};
        var accepted=Coach.Calculate(weightGoal,[],Weights(74),new(2000,2500),Today);
        Assert.False(accepted.PhaseComplete);Assert.True(accepted.GoalProgress!.TrendReached);
        var completed=Coach.Calculate(weightGoal,[],Weights(74),new(2000,2500),Today,
            phaseDecision:new PhaseDecision {Decision="completed",ReachedBy="trend"});
        Assert.True(completed.PhaseComplete);Assert.Equal("maintain",completed.EffectiveGoal);Assert.Equal(2500,completed.Calories);
    }
    [Fact] public void One_low_scale_weight_does_not_finish_a_weight_goal()
    {
        var points=Weights();points[^1]=points[^1] with {Kg=74};
        var result=Coach.Calculate(P() with {PhaseMode="weight",TargetWeightKg=75},Days(2000),points,new(2000,2500),Today);
        Assert.False(result.PhaseComplete);
    }
    [Fact] public void Chosen_pace_is_applied_and_excessive_deficits_are_rejected()
    {
        var p=P() with {EnergyAdjustmentPercent=20};
        var result=Coach.Calculate(p,[],[],null,Today);
        Assert.Equal(2000,result.Calories);Assert.Contains("20%",result.Explanation);
        Assert.Throws<DomainException>(()=>Validation.Profile(p with {EnergyAdjustmentPercent=30}));
        Assert.Equal(2300,GoalPolicy.CarryExpenditure(P(),P("gain"),2300));
    }
    [Fact] public void Finish_date_uses_observed_pace_and_disappears_during_a_plateau()
    {
        var profile=P() with {PhaseMode="weight",TargetWeightKg=75,PhaseStartWeightKg=80};
        var points=Enumerable.Range(0,28).Select(i=>new WeightPoint(Today.AddDays(-28+i),80-i*.03)).ToArray();
        var progress=GoalPolicy.Evaluate(profile,points,Today);
        Assert.NotNull(progress.EstimatedFinish);Assert.InRange(progress.Percent!.Value,0.1,100);
        Assert.Null(GoalPolicy.Evaluate(profile,Weights(),Today).EstimatedFinish);
        Assert.Null(GoalPolicy.Evaluate(profile,points.Take(3).ToArray(),Today).EstimatedFinish);
    }
    [Fact] public void Weight_goal_reports_its_starting_position_target_and_remaining_distance()
    {
        var profile=P() with {PhaseMode="weight",TargetWeightKg=75,PhaseStartWeightKg=80};
        var halfway=GoalPolicy.Evaluate(profile,Weights(77.5),Today);
        Assert.Equal("lose",halfway.Goal);Assert.Equal(80,halfway.StartWeight);Assert.Equal(75,halfway.TargetWeight);
        Assert.Equal(50,halfway.Percent!.Value,3);Assert.Equal(2.5,halfway.Remaining!.Value,3);Assert.False(halfway.Complete);
        var reached=GoalPolicy.Evaluate(profile,Weights(74),Today);
        Assert.False(reached.Complete);Assert.True(reached.ScaleReached);Assert.True(reached.TrendReached);
        Assert.Equal(100,reached.Percent);Assert.Equal(0,reached.Remaining);
        var completed=GoalPolicy.Evaluate(profile,Weights(74),Today,
            new PhaseDecision {Decision="completed",ReachedBy="trend"});
        Assert.True(completed.Complete);Assert.Equal(0,completed.Remaining);
        // A goal completed earlier keeps its reached state even after the weight drifts back.
        var latched=GoalPolicy.Evaluate(profile,Weights(79),Today,alreadyComplete:true);
        Assert.True(latched.Complete);Assert.Equal(0,latched.Remaining);
        var gain=GoalPolicy.Evaluate(P("gain") with {PhaseMode="weight",TargetWeightKg=85,PhaseStartWeightKg=80},Weights(82),Today);
        Assert.Equal(40,gain.Percent!.Value,3);Assert.Equal(3,gain.Remaining!.Value,3);
        var open=GoalPolicy.Evaluate(P(),Weights(),Today);
        Assert.Null(open.Percent);Assert.Null(open.TargetWeight);Assert.Null(open.Remaining);Assert.Equal(80,open.StartWeight);
    }
    [Fact] public void Weight_goal_respects_metric_setting_and_computes_optimistic_finish()
    {
        var profile=P() with {PhaseMode="weight",TargetWeightKg=75,PhaseStartWeightKg=80,GoalRatePercent=0.5};
        var plateau=Weights(78.5);
        // Latest day scale weight is 77.0
        plateau[^1]=plateau[^1] with {Kg=77.0};

        var scaleProg=GoalPolicy.Evaluate(profile,plateau,Today,weightGoalMetric:"scale");
        Assert.Equal(60,scaleProg.Percent!.Value,1);
        Assert.Equal(2.0,scaleProg.Remaining!.Value,1);

        var trendProg=GoalPolicy.Evaluate(profile,plateau,Today,weightGoalMetric:"trend");
        Assert.True(trendProg.Percent < scaleProg.Percent);
        Assert.True(trendProg.Remaining > scaleProg.Remaining);

        // OptimisticFinish is populated from planned rate even when plateau makes EstimatedFinish null
        Assert.Null(trendProg.EstimatedFinish);
        Assert.NotNull(trendProg.OptimisticFinish);

        // Empty weigh-ins still yields 0% percent and OptimisticFinish
        var emptyProg=GoalPolicy.Evaluate(profile,[],Today);
        Assert.Equal(0,emptyProg.Percent);
        Assert.Equal(5,emptyProg.Remaining);
        Assert.NotNull(emptyProg.OptimisticFinish);
    }
    [Fact] public void A_goal_that_follows_the_trend_reports_the_scale_reaching_the_target_and_goes_on_counting()
    {
        var profile=P() with {PhaseMode="weight",TargetWeightKg=75,PhaseStartWeightKg=80,GoalRatePercent=-0.5};
        var points=Weights(78.5);points[^1]=points[^1] with {Kg=74.8};
        var waiting=new PhaseDecision {Decision="await-trend",ReachedBy="scale"};
        // Following the trend is a setting, or a choice for this goal alone: both read the same way.
        foreach(var progress in new[]{GoalPolicy.Evaluate(profile,points,Today,weightGoalMetric:"trend"),GoalPolicy.Evaluate(profile,points,Today,waiting),GoalPolicy.Evaluate(profile,points,Today,waiting,"trend")})
        {
            Assert.True(progress.ScaleReached);Assert.False(progress.TrendReached);
            Assert.InRange(progress.Percent!.Value,1,99);Assert.True(progress.Remaining>1);
        }
        Assert.Contains("Waiting for trend weight",GoalPolicy.Evaluate(profile,points,Today,waiting).Explanation);
        var scale=GoalPolicy.Evaluate(profile,points,Today);
        Assert.Equal(100,scale.Percent);Assert.Equal(0,scale.Remaining);
    }
    [Fact] public void A_goal_reads_100_percent_only_once_enough_weigh_ins_confirm_it()
    {
        var profile=P() with {PhaseMode="weight",TargetWeightKg=75,PhaseStartWeightKg=80};
        var two=GoalPolicy.Evaluate(profile,[new(Today.AddDays(-1),74.5),new(Today,74.5)],Today);
        Assert.False(two.ScaleReached);Assert.Equal(0,two.Remaining);Assert.InRange(two.Percent!.Value,99,99.95);
        Assert.Equal(100,GoalPolicy.Evaluate(profile,Weights(74.5),Today).Percent);
    }
    [Fact] public void Finish_date_is_measured_by_the_weight_the_goal_follows()
    {
        var profile=P() with {PhaseMode="weight",TargetWeightKg=75,PhaseStartWeightKg=80};
        // Falling 0.1 kg a day the trend runs about a kilogram behind the scale.
        var points=Enumerable.Range(0,28).Select(i=>new WeightPoint(Today.AddDays(i-27),78.7-i*.1)).ToArray();
        var scale=GoalPolicy.Evaluate(profile,points,Today);
        var trend=GoalPolicy.Evaluate(profile,points,Today,weightGoalMetric:"trend");
        Assert.InRange(scale.EstimatedFinish!.Value.DayNumber-Today.DayNumber,10,11);
        Assert.True(trend.EstimatedFinish>scale.EstimatedFinish);
    }
    private static JsonElement ReachedFixture([System.Runtime.CompilerServices.CallerFilePath] string source="")
    {
        // The source path keeps the lookup working when tests build outside the repository.
        var directory=new DirectoryInfo(Path.GetDirectoryName(source)??AppContext.BaseDirectory);
        while(directory!=null&&!File.Exists(Path.Combine(directory.FullName,"tests","fixtures","goal-reached.json")))directory=directory.Parent;
        Assert.NotNull(directory);
        return JsonDocument.Parse(File.ReadAllText(Path.Combine(directory!.FullName,"tests","fixtures","goal-reached.json"))).RootElement;
    }
    [Fact] public void Reached_milestones_match_the_shared_fixture_the_web_mirror_also_follows()
    {
        var fixture=ReachedFixture();
        var today=DateOnly.Parse(fixture.GetProperty("today").GetString()!);
        foreach(var item in fixture.GetProperty("cases").EnumerateArray())
        {
            var name=item.GetProperty("name").GetString();
            var profile=P(item.GetProperty("goal").GetString()!) with {PhaseMode="weight",TargetWeightKg=item.GetProperty("targetKg").GetDouble(),PhaseStartWeightKg=item.GetProperty("startKg").GetDouble()};
            var weights=item.GetProperty("weights").EnumerateArray()
                .Select(w=>new WeightPoint(today.AddDays(-w.GetProperty("daysAgo").GetInt32()),w.GetProperty("kg").GetDouble())).ToArray();
            var progress=GoalPolicy.Evaluate(profile,weights,today);
            Assert.True(item.GetProperty("scaleReached").GetBoolean()==progress.ScaleReached,$"{name}: scaleReached");
            Assert.True(item.GetProperty("trendReached").GetBoolean()==progress.TrendReached,$"{name}: trendReached");
        }
    }
    [Fact] public void Blocked_macro_message_names_the_protein_override_only_when_one_was_set()
    {
        // A heavy body weight at the 1000 kcal floor leaves no calories for carbs, with or without an override.
        var heavy=P() with {WeightKg=150,Maintenance=1400,GoalRatePercent=-1.5,EnergyAdjustmentPercent=null};
        var automatic=Coach.Calculate(heavy,[],[],null,Today);
        Assert.False(automatic.Eligible);
        Assert.DoesNotContain("override",automatic.Explanation);
        Assert.Contains("body weight",automatic.Explanation);
        var overridden=Coach.Calculate(heavy with {ProteinGrams=300},[],[],null,Today);
        Assert.False(overridden.Eligible);
        Assert.Contains("protein override",overridden.Explanation);
    }
}
