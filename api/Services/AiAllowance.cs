using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;

namespace Nutrition.Api.Services;

/// Records request and token accounting for paid food estimates.
public static class AiAllowance
{
    /// Counts one request against today's usage. The caller must hold the global MutationLock.
    public static async Task<DateOnly> ReserveUnderLock(AppDb db,CancellationToken ct)
    {
        var day=DateOnly.FromDateTime(DateTime.UtcNow);
        var usage=await db.Usage.SingleOrDefaultAsync(u=>u.Date==day,ct)??new AiUsage {UserId=db.CurrentUser!.Value,Date=day};
        if(db.Entry(usage).State==EntityState.Detached)db.Usage.Add(usage);
        usage.Requests++;
        return day;
    }

    public static Task RecordTokens(AppDb db,DateOnly day,long inputTokens,long cachedInputTokens,long outputTokens)
        =>db.Usage.Where(u=>u.Date==day).ExecuteUpdateAsync(s=>s
            .SetProperty(u=>u.InputTokens,u=>u.InputTokens+inputTokens)
            .SetProperty(u=>u.CachedInputTokens,u=>u.CachedInputTokens+cachedInputTokens)
            .SetProperty(u=>u.OutputTokens,u=>u.OutputTokens+outputTokens),CancellationToken.None);
}
