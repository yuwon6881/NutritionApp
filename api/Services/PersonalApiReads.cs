using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;

namespace Nutrition.Api.Services;

public sealed record PersonalApiNutrients(double? Calories, double? Protein, double? Carbs, double? Fat, double? Fiber);
public sealed record PersonalApiTargets(double? Calories, double? Protein, double? Carbs, double? Fat, DateOnly PlanDate);
public sealed record PersonalApiMissingEntries(int Calories, int Protein, int Carbs, int Fat, int Fiber);
public sealed record PersonalApiDay(DateOnly Date, string Status, int EntryCount, PersonalApiNutrients Logged,
    PersonalApiNutrients KnownLogged, PersonalApiMissingEntries MissingEntries, PersonalApiTargets? Targets);
public sealed record PersonalApiWeekdayTargets(string Weekday, double? Calories, double? Protein, double? Carbs, double? Fat);
public sealed record PersonalApiPlan(Guid Id, long Revision, DateOnly EffectiveFrom, DateOnly? EffectiveTo, string Goal,
    double? Calories, double? WeeklyCalories, double? Protein, double? Carbs, double? Fat, bool ProteinFixed,
    IReadOnlyList<PersonalApiWeekdayTargets> WeekdayTargets);
public sealed record PersonalApiWeight(double? ScaleKg, DateOnly? ScaleDate, double? TrendKg, DateOnly? TrendDate);
public sealed record PersonalApiBodyRecord(Guid Id, DateOnly Date, DateTime Created, DateTime Updated,
    BodyMeasurements Measurements, PersonalApiWeight Weight, string? BodyFatMethod);

// Read-only projections for personal API tokens. They reuse the app's day, target and body
// rules so an agent sees the same figures as the diary, Coach and Body views.
internal static class PersonalApiReads
{
    public const int MaxDays = 366;
    private static readonly string[] Weekdays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

    public static async Task<(DateOnly From, DateOnly To, DateOnly Today)> Range(AppDb db, DateOnly? from, DateOnly? to, CancellationToken ct)
    {
        Validation.Require(from is not null && to is not null, "Specify both 'from' and 'to' dates.");
        Validation.Require(from <= to, "The start date must be before or equal to the end date.");
        Validation.Require(to!.Value.DayNumber - from!.Value.DayNumber + 1 <= MaxDays, $"The date range cannot exceed {MaxDays} days.");
        var profile = await db.Users.AsNoTracking().Where(u => u.Id == db.CurrentUser).Select(u => u.ProfileJson).SingleAsync(ct);
        var today = ProfileClock.Today(profile);
        Validation.Require(from >= new DateOnly(2000, 1, 1) && to <= today.AddDays(1), "Choose supported dates.");
        return (from.Value, to.Value, today);
    }

    public static async Task<IReadOnlyList<PersonalApiDay>> DailyTotals(AppDb db, DateOnly from, DateOnly to, DateOnly today, CancellationToken ct)
    {
        var summaries = await new NutritionDailySummaryService(db).Read(from, to, today, ct);
        return summaries.Reverse().Select(detail =>
        {
            var day = detail.Summary;
            var entries = detail.Entries;
            (double? Known, int Missing) Coverage(Func<DiaryEntry, double?> select)
            {
                var missing = entries.Count(entry => select(entry) is null);
                double? sum = entries.Count == 0 && day.Status == "fasting" ? 0 :
                    missing == entries.Count ? null : entries.Sum(entry => select(entry));
                return (sum, missing);
            }

            var protein = Coverage(entry => entry.Protein);
            var carbs = Coverage(entry => entry.Carbs);
            var fat = Coverage(entry => entry.Fat);
            var fiber = Coverage(entry => entry.Fiber);
            return new PersonalApiDay(day.Date, day.Status, day.EntryCount,
                new(Round(day.Calories), Round(day.Protein), Round(day.Carbs), Round(day.Fat), Round(day.Fiber)),
                new(day.Calories, protein.Known, carbs.Known, fat.Known, fiber.Known),
                new(0, protein.Missing, carbs.Missing, fat.Missing, fiber.Missing),
                day.Targets is { } t ? new(t.Calories, t.Protein, t.Carbs, t.Fat, t.PlanDate) : null);
        }).ToList();
    }

    public static async Task<IReadOnlyList<PersonalApiPlan>> TargetHistory(AppDb db, DateOnly from, DateOnly to, CancellationToken ct)
    {
        var plans = db.Plans.AsNoTracking().Where(p => !p.Deleted);
        // The plan already in effect on 'from' and every plan accepted inside the range.
        var opening = await plans.Where(p => p.Date <= from).OrderByDescending(p => p.Date).ThenByDescending(p => p.Revision).FirstOrDefaultAsync(ct);
        var inRange = await plans.Where(p => p.Date > from && p.Date <= to).ToListAsync(ct);
        var next = await plans.Where(p => p.Date > to).OrderBy(p => p.Date).Select(p => (DateOnly?)p.Date).FirstOrDefaultAsync(ct);
        // A plan replaced on the same date was never in effect; the highest revision of a date wins,
        // matching how the diary and Coach resolve the target for a date.
        var effective = inRange.Append(opening).OfType<AcceptedPlan>()
            .GroupBy(p => p.Date).Select(g => g.OrderByDescending(p => p.Revision).First())
            .OrderBy(p => p.Date).ToList();
        var history = new List<PersonalApiPlan>();
        for (var index = 0; index < effective.Count; index++)
        {
            var plan = effective[index];
            var result = Read(plan);
            if (result == null) continue;
            var end = index + 1 < effective.Count ? effective[index + 1].Date.AddDays(-1) : next?.AddDays(-1);
            history.Add(new(plan.Id, plan.Revision, plan.Date, end, result.GoalProgress?.Goal ?? result.EffectiveGoal,
                result.Calories, result.WeeklyCalories, result.Protein, result.Carbs, result.Fat, result.ProteinFixed,
                WeekdayTargets(plan)));
        }
        return history;
    }

    public static async Task<IReadOnlyList<PersonalApiBodyRecord>> BodyRecords(AppDb db, DateOnly from, DateOnly to, CancellationToken ct)
    {
        var records = await db.BodyRecords.AsNoTracking().Where(r => !r.Deleted && r.Date >= from && r.Date <= to)
            .OrderBy(r => r.Date).ThenBy(r => r.CreationOrder).ToListAsync(ct);
        return records.Select(record =>
        {
            var context = string.IsNullOrWhiteSpace(record.WeightContextJson) ? new BodyWeightContext()
                : Json.Read<BodyWeightContext>(record.WeightContextJson);
            return new PersonalApiBodyRecord(record.Id, record.Date, record.Created, record.Updated, record.Measurements,
                new(context.ScaleKg, context.ScaleDate, context.TrendKg, context.TrendDate), record.BodyFatMethod);
        }).ToList();
    }

    private static IReadOnlyList<PersonalApiWeekdayTargets> WeekdayTargets(AcceptedPlan plan)
    {
        // Targets vary only by weekday within a plan, so one reference week describes every date it covers.
        var monday = plan.Date.AddDays(-(((int)plan.Date.DayOfWeek + 6) % 7));
        return Enumerable.Range(0, 7).Select(offset => (Day: Weekdays[offset], Targets: NutritionDailySummaryService.Targets(plan, monday.AddDays(offset))))
            .Where(item => item.Targets != null)
            .Select(item => new PersonalApiWeekdayTargets(item.Day, item.Targets!.Calories, item.Targets.Protein, item.Targets.Carbs, item.Targets.Fat))
            .ToList();
    }

    private static CoachResult? Read(AcceptedPlan plan)
    {
        try { return Json.Read<CoachResult>(plan.ResultJson); }
        catch (JsonException) { return null; }
    }

    private static double? Round(double? value) => value.HasValue ? Math.Round(value.Value, 1) : null;
}
