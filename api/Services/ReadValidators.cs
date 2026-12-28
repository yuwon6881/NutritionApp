using Microsoft.Net.Http.Headers;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;

namespace Nutrition.Api.Services;

internal static class ReadValidators
{
    // A device keeps its bootstrap validator between launches, so one build's answer never vouches for another's.
    private static readonly string Build = typeof(ReadValidators).Module.ModuleVersionId.ToString("N");

    /// Covers everything the bootstrap payload holds, including the account's name, which changes without a revision.
    /// Training summaries are read separately.
    public static string Bootstrap(AppUser user, DateOnly day, bool connected, bool warning)
        => $"\"bootstrap:v3:{Build}:{user.Id:N}:{user.Revision}:{user.ProfileRevision}:{user.CoachingSettingsRevision}:{user.DiaryRevision}:{user.TrajectoryRevision}:{user.BodyRevision}:{user.FoodRevision}:{AuthService.Hash(user.DisplayName)[..12]}:{day:yyyy-MM-dd}:{connected}:{warning}\"";

    public static string Progress(AppUser user, string period, DateOnly day)
        => $"\"progress:v3:{ExpenditureTrajectory.AlgorithmVersion}:{user.Id:N}:{period}:{day:yyyy-MM-dd}:{user.Revision}:{user.ProfileRevision}:{user.DiaryRevision}:{user.TrajectoryRevision}\"";

    /// A proxy that compresses a response marks its validator weak; the content it names is the same.
    public static bool Matches(HttpRequest request, string etag)
    {
        var current = EntityTagHeaderValue.Parse(etag);
        return request.GetTypedHeaders().IfNoneMatch.Any(sent => sent.Compare(current, useStrongComparison: false));
    }
}
