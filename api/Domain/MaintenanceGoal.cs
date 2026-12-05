namespace Nutrition.Api.Domain;

internal static class MaintenanceGoal
{
    internal const double BandKg = 1.5 / 2.2046226218;
    internal const double CorrectionPercent = 0.15;

    internal static double? RecentTrend(IReadOnlyList<WeightPoint> cleanedTrend, DateOnly today)
    {
        var recent = cleanedTrend.Where(point => point.Date >= today.AddDays(-14) && point.Date <= today).ToArray();
        return recent.Length >= 3 && recent[^1].Date >= today.AddDays(-7)
            && recent[^1].Date.DayNumber - recent[0].Date.DayNumber >= 2 ? recent[^1].Kg : null;
    }

    internal static double Rate(Profile profile, double? trendKg)
    {
        if (profile.TargetWeightKg is not {} target || trendKg is not {} trend) return 0;
        if (trend < target - BandKg) return CorrectionPercent;
        return trend > target + BandKg && target / Math.Pow(profile.HeightCm / 100, 2) >= 18.5
            ? -CorrectionPercent : 0;
    }

    internal static string Explanation(double? trendKg, double rate, double target)
        => trendKg is null ? "Coach needs recent weigh-ins before adjusting calories toward your maintenance weight."
            : rate < 0 ? "Your trend weight is above your maintenance range. Coach is aiming for a small calorie deficit."
            : rate > 0 ? "Your trend weight is below your maintenance range. Coach is aiming for a small calorie surplus."
            : Math.Abs(trendKg.Value - target) <= BandKg ? "Your trend weight is within your maintenance range. Coach is aiming to match estimated expenditure."
            : "Coach is holding the maintenance pace at zero to avoid a deficit that would target an underweight BMI.";
}
