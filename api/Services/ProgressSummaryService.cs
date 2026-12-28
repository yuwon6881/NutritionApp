using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;

namespace Nutrition.Api.Services;

public sealed record ProgressGrouping(string Weight, string Energy);
/// <summary>A weigh-in and its trend. <c>OutsideTrend</c> says why a reading has none: its temporary context, or "outlier".</summary>
public sealed record ProgressWeightPoint(DateOnly Date, double ScaleKg, double? TrendKg, string? OutsideTrend = null);
public sealed record ProgressWeightStatistics(int Count, double? AverageKg, double? MinimumKg, double? MaximumKg, double? FirstKg, double? LatestKg, double? LatestTrendKg, double? TrendChangeKg);
public sealed record ProgressWeightSummary(ProgressWeightStatistics Statistics, IReadOnlyList<ProgressWeightPoint> Series, IReadOnlyList<Weight> EditableWeighIns, ProgressWeightPoint? Previous = null);
public sealed record ProgressEnergyBucket(DateOnly Date, DateOnly End, double? Intake, double? Maintenance, double? Balance, bool Complete, int Days, int LoggedDays, int BalanceDays = 0, double? RecordedBalance = null);
public sealed record ProgressEnergyStatistics(int Days, int LoggedDays, int CompleteDays, double? TotalIntake, double? AverageIntake, double? AverageMaintenance, double? TotalBalance, int SurplusDays, int DeficitDays, int BalanceDays = 0);
public sealed record ProgressEstimatePoint(DateOnly Date, long Revision, double? Expenditure, int? SuggestedCalories, string? HoldReason);
public sealed record ProgressEnergySummary(ProgressEnergyStatistics Statistics, IReadOnlyList<ProgressEnergyBucket> Series, IReadOnlyList<ProgressEstimatePoint> Estimates);
public sealed record ProgressSummaryResponse(string Period, DateOnly Start, DateOnly End, long Revision, ProgressGrouping Grouping, ProgressWeightSummary Weight, ProgressEnergySummary Energy, bool AwaitingSynchronization = false);

/// <summary>
/// Builds the long-range progress contract without loading diary meal detail.
/// Grouped database aggregates are sufficient for energy history; the shared trend uses all preceding weigh-ins before reducing its display series.
/// </summary>
public sealed class ProgressSummaryService(AppDb db, ExpenditureTrajectoryService trajectory, IMemoryCache cache)
{
    public static readonly string[] Periods = ["week", "month", "six-months", "year", "all"];

    /// <paramref name="account"/> is the row a caller has just read, so it is not read twice.
    public async Task<ProgressSummaryResponse> Get(string? requestedPeriod, CancellationToken ct, AppUser? account = null)
    {
        using var timing = PerformanceMetrics.Measure("progress.read");
        var user = account ?? await db.Users.AsNoTracking().SingleAsync(item => item.Id == db.CurrentUser, ct);
        var profile = string.IsNullOrWhiteSpace(user.ProfileJson) ? null : Json.Read<Profile>(user.ProfileJson);
        var current = ProfileClock.Today(user.ProfileJson);
        var period = NormalizePeriod(requestedPeriod);
        var earliest = period == "all" ? await EarliestRelevantDate(current, ct) : current;
        var (start, end) = ResolveRange(period, current, earliest);
        var key = $"progress:{user.Id:N}:{period}:{start:yyyyMMdd}:{end:yyyyMMdd}:{user.Revision}:{user.TrajectoryRevision}";
        if (cache.TryGetValue(key, out ProgressSummaryResponse? cached) && cached is not null) return cached;
        using var gate = await ReadGate.Enter(key,ct);
        if (cache.TryGetValue(key, out cached) && cached is not null) return cached;

        var snapshots = profile is null ? [] : await ReadEstimates(user, start, end, ct);
        var weight = await BuildWeightSummary(start, end, current, ct);
        var energy = await BuildEnergySummary(period, start, end, current, snapshots, ct);
        var result = new ProgressSummaryResponse(
            period,
            start,
            end,
            user.Revision,
            new ProgressGrouping("daily", EnergyGrouping(period, start, end)),
            weight,
            energy);
        cache.Set(key, result, new MemoryCacheEntryOptions
        {
            AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(2),
            Size = 1
        });
        return result;
    }

    public static string NormalizePeriod(string? value, bool requireKnown = false)
    {
        if (value?.StartsWith("range:", StringComparison.Ordinal) == true)
        {
            ParseRange(value, DateOnly.MaxValue);
            return value;
        }
        return value?.Trim().ToLowerInvariant() switch
        {
            "week" or "last-week" or "7" => "week",
            "month" or "last-month" or "recent" or "28" or "30" => "month",
            "six-months" or "six-month" or "6-months" or "half-year" or "six" => "six-months",
            "year" or "one-year" or "12-months" => "year",
            "all" or "full" => "all",
            null => "month",
            _ when requireKnown => throw new Nutrition.Api.Domain.DomainException("Choose a supported progress period."),
            _ => "month"
        };
    }

    private static (DateOnly Start, DateOnly End) ParseRange(string value, DateOnly today)
    {
        var parts = value.Split(':');
        if (parts.Length != 3 ||
            !DateOnly.TryParseExact(parts[1], "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var start) ||
            !DateOnly.TryParseExact(parts[2], "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var end) ||
            start < new DateOnly(2000, 1, 1) || end < start || end > today)
            throw new DomainException("Choose an ordered date range from 2000 through today.");
        return (start, end);
    }

    public static (DateOnly Start, DateOnly End) ResolveRange(string period, DateOnly today, DateOnly? earliest = null)
    {
        var normalized = NormalizePeriod(period);
        if (normalized.StartsWith("range:", StringComparison.Ordinal)) return ParseRange(normalized, today);
        var end = today;
        var start = normalized switch
        {
            "week" => end.AddDays(-6),
            // A month is a calendar interval: subtract a clamped month, then
            // start on the following day. This keeps March 31 -> March 1.
            "month" => end.AddMonths(-1).AddDays(1),
            "six-months" => end.AddMonths(-6).AddDays(1),
            "year" => end.AddYears(-1).AddDays(1),
            "all" => earliest ?? end,
            _ => end.AddMonths(-1).AddDays(1)
        };
        return (start < new DateOnly(2000, 1, 1) ? new DateOnly(2000, 1, 1) : start, end);
    }

    public static string EnergyGrouping(string period, DateOnly start, DateOnly end)
    {
        var normalized = NormalizePeriod(period);
        if (normalized is "week" or "month") return "daily";
        if (normalized == "six-months") return "weekly";
        if (normalized == "year") return "monthly";
        var days = end.DayNumber - start.DayNumber + 1;
        return days <= 31 ? "daily" : days <= 186 ? "weekly" : "monthly";
    }

    private async Task<IReadOnlyList<ProgressEstimatePoint>> ReadEstimates(AppUser user, DateOnly start, DateOnly end, CancellationToken ct)
    {
        var recent = await trajectory.EnsureThroughToday(ct, user);
        if (recent.Count == 0) return [];

        var oldestRecent = recent[0].Date;
        var points = new List<ProgressEstimatePoint>();
        if (start < oldestRecent)
        {
            // Older estimates remain stored even though only the recent backfill window is recalculated.
            var older = db.ExpenditureEstimates.AsNoTracking()
                .Where(item => item.Date >= start && item.Date < oldestRecent && item.Date <= end);
            points.AddRange(await older.OrderBy(item => item.Date)
                .Select(item => new ProgressEstimatePoint(item.Date, item.SourceRevision, item.Expenditure, item.SuggestedCalories, item.HoldReason))
                .ToListAsync(ct));
        }
        points.AddRange(recent
            .Where(item => item.Date >= start && item.Date <= end)
            .Select(item => new ProgressEstimatePoint(item.Date, item.SourceRevision, item.Expenditure, item.SuggestedCalories, item.HoldReason)));
        return points;
    }

    private async Task<DateOnly> EarliestRelevantDate(DateOnly fallback, CancellationToken ct)
    {
        // One indexed minimum per table rather than sorting the union of every dated row.
        var first = await db.Users.Where(item => item.Id == db.CurrentUser).Select(_ => new
        {
            Entry = db.Entries.Where(item => !item.Deleted).Min(item => (DateOnly?)item.Date),
            Day = db.Days.Where(item => !item.Deleted).Min(item => (DateOnly?)item.Date),
            Weight = db.Weights.Where(item => !item.Deleted).Min(item => (DateOnly?)item.Date),
            Plan = db.Plans.Where(item => !item.Deleted).Min(item => (DateOnly?)item.Date)
        }).SingleAsync(ct);
        DateOnly?[] earliest = [first.Entry, first.Day, first.Weight, first.Plan];
        return earliest.Where(date => date <= fallback).Min() ?? fallback;
    }

    private async Task<ProgressWeightSummary> BuildWeightSummary(DateOnly start, DateOnly end, DateOnly current, CancellationToken ct)
    {
        // Smooth with a warm-up before the period rather than from the period's first weigh-in:
        // a raw seed would change the trend whenever the chart window changes.
        // Confirmation and local outlier neighbours look up to one week after a weigh-in.
        var lookaheadDays = Math.Max(WeightSignal.WideHalfWindowDays, WeightContextPolicy.ConfirmationDays);
        var readEnd = end < current ? DateOnly.FromDayNumber(Math.Min(current.DayNumber, end.DayNumber + lookaheadDays)) : current;
        var (points, previous) = await WeightHistory.Compute(db, start, readEnd, history =>
        {
            var prior = history.LastOrDefault(point => point.Date < start);
            var inRange = WeightPoints(history, start).Where(point => point.Date <= end).ToList();
            return ((inRange, prior is null ? null : new ProgressWeightPoint(prior.Date, prior.Kg, null)), (DateOnly?)start);
        }, ct);
        if (previous is null)
        {
            previous = await db.Weights.AsNoTracking()
                .Where(item => !item.Deleted && item.Date < start)
                .OrderByDescending(item => item.Date)
                .Select(item => new ProgressWeightPoint(item.Date, item.Kg, null))
                .FirstOrDefaultAsync(ct);
        }
        var values = points.Select(item => item.ScaleKg).ToArray();
        // A newest or oldest reading outside the trend leaves the trend where the others put it; it is not unknown.
        var trends = points.Where(item => item.TrendKg.HasValue).Select(item => item.TrendKg!.Value).ToArray();
        var statistics = new ProgressWeightStatistics(
            values.Length,
            values.Length == 0 ? null : values.Average(),
            values.Length == 0 ? null : values.Min(),
            values.Length == 0 ? null : values.Max(),
            values.Length == 0 ? null : values[0],
            values.Length == 0 ? null : values[^1],
            trends.Length == 0 ? null : trends[^1],
            trends.Length < 2 ? null : trends[^1] - trends[0]);
        var editable = await db.Weights.AsNoTracking()
            .Where(item => !item.Deleted && item.Date >= start && item.Date <= end)
            .OrderByDescending(item => item.Date)
            .Take(10)
            .ToListAsync(ct);
        return new ProgressWeightSummary(statistics, ReduceWeightSeries(points), editable, previous);
    }

    private async Task<ProgressEnergySummary> BuildEnergySummary(
        string period,
        DateOnly start,
        DateOnly end,
        DateOnly current,
        IReadOnlyList<ProgressEstimatePoint> snapshots,
        CancellationToken ct)
    {
        var statuses = await db.Days.AsNoTracking()
            .Where(item => !item.Deleted && item.Date >= start && item.Date <= end)
            .ToDictionaryAsync(item => item.Date, ct);
        var totals = await db.Entries.AsNoTracking()
            .Where(item => !item.Deleted && item.Date >= start && item.Date <= end)
            .GroupBy(item => item.Date)
            .Select(group => new EntryTotal(group.Key, group.Sum(item => item.Calories), group.Count()))
            .ToDictionaryAsync(item => item.Date, ct);

        // Only the plan in effect when the period opens matters from before it.
        var plans = db.Plans.AsNoTracking().Where(item => !item.Deleted);
        var planRows = await plans.Where(item => item.Date >= start && item.Date <= end)
            .OrderBy(item => item.Date).ThenBy(item => item.Revision)
            .Select(item => new PlanPoint(item.Date, item.Revision, item.ResultJson))
            .ToListAsync(ct);
        var opening = await plans.Where(item => item.Date < start)
            .OrderByDescending(item => item.Date).ThenByDescending(item => item.Revision)
            .Select(item => new PlanPoint(item.Date, item.Revision, item.ResultJson))
            .FirstOrDefaultAsync(ct);
        if (opening != null) planRows.Insert(0, opening);
        var planMaintenance = planRows.Select(item =>
        {
            var result = Json.Read<CoachResult>(item.ResultJson);
            return new MaintenancePoint(item.Date, item.Revision, result.Expenditure);
        }).OrderBy(item => item.Date).ThenBy(item => item.Revision).ToList();
        var snapshotByDate = new Dictionary<DateOnly, ProgressEstimatePoint>();
        foreach (var point in snapshots)
        {
            if (point.Date < start || point.Date > end || point.Expenditure is null) continue;
            if (!snapshotByDate.TryGetValue(point.Date, out var existing) || point.Revision >= existing.Revision)
                snapshotByDate[point.Date] = point;
        }

        var daily = new List<ProgressEnergyBucket>();
        var cursor = 0;
        double? activePlanMaintenance = null;
        for (var date = start; date <= end; date = date.AddDays(1))
        {
            while (cursor < planMaintenance.Count && planMaintenance[cursor].Date <= date)
                activePlanMaintenance = planMaintenance[cursor++].Value;
            // Match daily summary semantics: an exact-date snapshot applies only to that day;
            // gaps without a snapshot fall back to the active plan rather than carrying a stale estimate forward.
            var dayMaintenance = snapshotByDate.TryGetValue(date, out var snapshot)
                ? snapshot.Expenditure
                : activePlanMaintenance;
            statuses.TryGetValue(date, out var status);
            var resolved = LoggingDay.Status(date, current, status?.Status, totals.ContainsKey(date));
            var complete = resolved is "complete" or "fasting";
            double? intake = totals.TryGetValue(date, out var total) ? total.Calories : complete ? 0 : null;
            double? balance = complete && intake is not null && dayMaintenance is not null ? intake - dayMaintenance : null;
            daily.Add(new ProgressEnergyBucket(date, date, intake, dayMaintenance,
                balance,
                complete, 1, intake is null ? 0 : 1, balance.HasValue ? 1 : 0, balance));
        }

        var knownIntake = daily.Where(item => item.Intake is not null).Select(item => item.Intake!.Value).ToArray();
        var completeIntake = daily.Where(item => item.Complete && item.Intake is not null).Select(item => item.Intake!.Value).ToArray();
        var knownMaintenance = daily.Where(item => item.Maintenance is not null).Select(item => item.Maintenance!.Value).ToArray();
        var balances = daily.Where(item => item.Balance is not null).Select(item => item.Balance!.Value).ToArray();
        var stats = new ProgressEnergyStatistics(
            daily.Count,
            daily.Sum(item => item.LoggedDays),
            daily.Count(item => item.Complete),
            knownIntake.Length == 0 ? null : knownIntake.Sum(),
            completeIntake.Length == 0 ? null : completeIntake.Average(),
            knownMaintenance.Length == 0 ? null : knownMaintenance.Average(),
            balances.Length == 0 ? null : balances.Sum(),
            balances.Count(value => value > 0),
            balances.Count(value => value < 0), balances.Length);
        var grouped = GroupEnergy(daily, EnergyGrouping(period, start, end));
        var estimates = snapshots.Where(item => item.Date >= start && item.Date <= end && (item.Expenditure.HasValue || item.SuggestedCalories.HasValue)).ToArray();
        return new ProgressEnergySummary(stats, grouped, estimates);
    }

    private static IReadOnlyList<ProgressWeightPoint> ReduceWeightSeries(IReadOnlyList<ProgressWeightPoint> points)
    {
        if (points.Count <= 400) return points;
        // Keep local peaks and troughs on their actual dates. A shorter selected range
        // returns the original readings, including days omitted from this overview.
        var span = points[^1].Date.DayNumber - points[0].Date.DayNumber + 1;
        var width = (int)Math.Ceiling(span / 99d);
        var keep = new HashSet<ProgressWeightPoint> { points[0], points[^1] };
        // The chart holds this value through newer readings outside the trend, so it must match the figure above it.
        if (points.LastOrDefault(p => p.TrendKg.HasValue) is { } latestTrend) keep.Add(latestTrend);
        foreach (var window in points.GroupBy(p => (p.Date.DayNumber - points[0].Date.DayNumber) / width))
        {
            keep.Add(window.MinBy(p => p.ScaleKg)!);
            keep.Add(window.MaxBy(p => p.ScaleKg)!);
            var trends = window.Where(p => p.TrendKg.HasValue).ToArray();
            if (trends.Length == 0) continue;
            keep.Add(trends.MinBy(p => p.TrendKg)!);
            keep.Add(trends.MaxBy(p => p.TrendKg)!);
        }
        return keep.OrderBy(p => p.Date).ToList();
    }

    internal static IReadOnlyList<ProgressEnergyBucket> GroupEnergy(IReadOnlyList<ProgressEnergyBucket> daily, string grouping)
    {
        if (grouping == "daily") return daily;
        var buckets = new List<List<ProgressEnergyBucket>>();
        var current = new List<ProgressEnergyBucket>();
        string? key = null;
        foreach (var item in daily)
        {
            var itemKey = grouping == "weekly" ? Monday(item.Date).ToString("yyyy-MM-dd") : $"{item.Date.Year:0000}-{item.Date.Month:00}";
            if (key is not null && itemKey != key) { buckets.Add(current); current = []; }
            key = itemKey; current.Add(item);
        }
        if (current.Count > 0) buckets.Add(current);
        return buckets.Select(Combine).ToList();
    }

    private static ProgressEnergyBucket Combine(IReadOnlyList<ProgressEnergyBucket> items)
    {
        var intakes = items.Where(item => item.Intake is not null).Select(item => item.Intake!.Value).ToArray();
        var maintenance = items.Where(item => item.Maintenance is not null).Select(item => item.Maintenance!.Value).ToArray();
        var balances = items.Where(item => item.Balance is not null).Select(item => item.Balance!.Value).ToArray();
        return new ProgressEnergyBucket(
            items[0].Date,
            items[^1].End,
            intakes.Length == 0 ? null : intakes.Sum(),
            maintenance.Length == items.Count ? maintenance.Sum() : null,
            balances.Length == items.Count ? balances.Sum() : null,
            items.All(item => item.Complete),
            items.Sum(item => item.Days),
            items.Sum(item => item.LoggedDays), balances.Length, balances.Length == 0 ? null : balances.Sum());
    }

    private static DateOnly Monday(DateOnly date) => date.AddDays(-(((int)date.DayOfWeek + 6) % 7));

    /// Show every scale reading, with a trend value only on dates that contribute to it and the reason on the others.
    internal static List<ProgressWeightPoint> WeightPoints(IReadOnlyList<WeightPoint> history, DateOnly start)
    {
        if (history.Count == 0) return [];
        using var timing = PerformanceMetrics.Measure("progress.trend");
        var trend = WeightSignal.CleanTrend(history, history[^1].Date).ToDictionary(point => point.Date, point => point.Kg);
        return history.Where(point => point.Date >= start).Select(point => trend.TryGetValue(point.Date, out var kilograms)
            ? new ProgressWeightPoint(point.Date, point.Kg, kilograms)
            : new ProgressWeightPoint(point.Date, point.Kg, null, WeightSignal.ReasonOutsideTrend(point))).ToList();
    }
    private sealed record EntryTotal(DateOnly Date, double Calories, int Count);
    private sealed record PlanPoint(DateOnly Date, long Revision, string ResultJson);
    private sealed record MaintenancePoint(DateOnly Date, long Revision, double? Value);
}
