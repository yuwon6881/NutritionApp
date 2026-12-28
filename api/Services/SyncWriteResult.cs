using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;
namespace Nutrition.Api.Services;
/// <param name="BootstrapEtag">The validator a bootstrap would carry right after this write, for a device that already holds its result.</param>
public sealed record SyncWriteResult(long Revision,IReadOnlyList<DayStatus>? Days=null,IReadOnlyList<Weight>? Weights=null,
    IReadOnlyList<DiaryEntry>? Entries=null,string? BootstrapEtag=null);
public static class SyncWriteResults
{
    // Called inside the account transaction after flushing the changed rows.
    public static async Task<SyncWriteResult> Capture(AppDb db,Mutation mutation,long revision,CancellationToken ct){
        var date=mutation.Data.ValueKind==JsonValueKind.Object&&mutation.Data.TryGetProperty("date",out var value)&&value.ValueKind==JsonValueKind.String
            ?value.Deserialize<DateOnly>(): (DateOnly?)null;
        var days=mutation.Kind=="day"?await db.Days.AsNoTracking().Where(d=>d.Id==mutation.RecordId||d.Date==date).ToListAsync(ct):null;
        var weights=mutation.Kind is "weight" or "weight_move"
            ?await db.Weights.AsNoTracking().Where(w=>w.Id==mutation.RecordId||w.Date==date).ToListAsync(ct):null;
        return new(revision,days,weights);
    }
    public static async Task<SyncWriteResult> Replay(AppDb db,Mutation mutation,MutationReceipt receipt,CancellationToken ct)
        =>receipt.CanonicalJson is {} json?Json.Read<SyncWriteResult>(json):await Capture(db,mutation,receipt.Revision,ct);
    public static MutationReceipt Receipt(Mutation mutation,Guid userId,string hash,SyncWriteResult result)
        =>new(){Id=mutation.Id,UserId=userId,Hash=hash,Revision=result.Revision,
            CanonicalJson=result.Days!=null||result.Weights!=null?Json.Write(result):null};
}
