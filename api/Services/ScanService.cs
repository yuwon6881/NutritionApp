using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;

namespace Nutrition.Api.Services;
public record ScanInput(Guid Id,string Mode,string Description,string? ImageBase64);
public sealed class ScanService(AppDb db,TemporaryImageStore images,NutritionAi ai,StorageService storage,ILogger<ScanService> logger)
{
    /// Every temporary scan image an account uploads lives under this prefix.
    public static string ObjectPrefix(Guid userId)=>$"nutrition-scans/{userId}/";
    /// The device to notify is delivery metadata, kept out of the input so a retry without it has the same identity.
    public async Task<ScanJob> Create(ScanInput input,CancellationToken ct,string? notifyDeviceId=null)
    {
        Validation.Require(notifyDeviceId is null or { Length: > 0 and <= 200 },"The device id is too long.");
        Validation.Require(input.Id!=Guid.Empty&&input.Mode is "photo" or "label" or "description","Invalid scan.");
        Validation.Require(input.Description is { Length: <= 3000 },"Description is too long.");
        Validation.Require(input.Mode!="description"||!string.IsNullOrWhiteSpace(input.Description),"Describe your meal.");
        byte[]? bytes=null;
        if(input.ImageBase64!=null)
        {
            Validation.Require(input.ImageBase64.Length<=2_000_000,"Photo is too large.");
            try { bytes=Convert.FromBase64String(input.ImageBase64); } catch { throw new DomainException("Invalid image."); }
            Validation.Require(bytes.Length>3&&bytes[0]==0xff&&bytes[1]==0xd8&&bytes[2]==0xff,"Use a processed JPEG photo.");
        }
        Validation.Require(input.Mode=="description"||bytes!=null,"Choose a photo first.");
        var hash=AuthService.Hash(Json.Write(input));
        ScanJob scan;
        var uploadRequired=false;
        await using(var gate=await MutationLock.Acquire(db,null,ct))
        {
            var duplicate=await db.Scans.SingleOrDefaultAsync(s=>s.Id==input.Id,ct);
            if(duplicate!=null)
            {
                Validation.Require(duplicate.RequestHash==hash,"Scan identity was reused.",409);
                if(!CanRetryExistingUpload(duplicate,hash,bytes!=null))return duplicate;
                if(bytes!=null)await storage.AllowOptional(ct);
                duplicate.Status=bytes==null?"queued":"uploading";
                duplicate.Error=null;
                duplicate.ResultJson=null;
                duplicate.LeaseUntil=null;
                duplicate.ObjectPath=bytes==null?null:$"{ObjectPrefix(db.CurrentUser!.Value)}{input.Id}.jpg";
                await db.SaveChangesAsync(ct);
                await gate.Commit(ct);
                scan=duplicate;
                uploadRequired=bytes!=null;
            }
            else
            {
                await storage.AllowOptional(ct);
                Validation.Require(await db.Scans.CountAsync(s=>s.Created>DateTime.UtcNow.AddDays(-1),ct)<40,"Too many AI requests today.",429);
                scan=new ScanJob { Id=input.Id,UserId=db.CurrentUser!.Value,RequestHash=hash,ImageBytes=bytes?.Length??0,Mode=input.Mode,Description=input.Description,NotifyDeviceId=notifyDeviceId,Status=bytes==null?"queued":"uploading",ObjectPath=bytes==null?null:$"{ObjectPrefix(db.CurrentUser!.Value)}{input.Id}.jpg" };
                db.Scans.Add(scan); await db.SaveChangesAsync(ct); await gate.Commit(ct);
                uploadRequired=bytes!=null;
            }
        }
        if(bytes!=null&&uploadRequired)
        {
            await using var uploadGate=await MutationLock.Acquire(db,db.CurrentUser,ct);
            await db.Entry(scan).ReloadAsync(ct);
            Validation.Require(db.Entry(scan).State!=EntityState.Detached,"The scan is no longer available.",404);
            if(scan.Status!="uploading")return scan;
            try { await images.Put(scan.ObjectPath!,bytes,ct); scan.Status="queued"; }
            catch(Exception ex)
            {
                // The client retries this state with the same identity, so the cause (for example a
                // storage permission the runtime account lacks) is visible only in this log.
                logger.LogWarning(ex,"Scan {ScanId} image upload to temporary storage failed.",scan.Id);
                scan.Status="failed";scan.Error="Upload interrupted. Try again.";
            }
            await db.SaveChangesAsync(CancellationToken.None);
            await uploadGate.Commit(CancellationToken.None);
        }
        return scan;
    }

    internal static bool CanRetryExistingUpload(ScanJob scan,string requestHash,bool hasImage)=>
        scan.RequestHash==requestHash&&hasImage&&scan.ImageBytes>0&&
        (scan.Status=="uploading"||(scan.Status=="failed"&&scan.Error=="Upload interrupted. Try again."));

    // The scan row itself is the durable record if task submission fails or the instance stops.
    internal async Task<int> RequeueUnfinished(IFoodScanQueue queue,CancellationToken ct)
    {
        var now=DateTimeOffset.UtcNow;
        var utc=now.UtcDateTime;
        var scheduled=0;
        try
        {
            var jobs=await db.Scans.IgnoreQueryFilters().AsNoTracking()
                .Where(scan=>scan.Created>=utc.AddHours(-24)&&scan.Created<utc.AddMinutes(-5)
                    &&(scan.Status=="queued"||(scan.Status=="processing"&&(scan.LeaseUntil==null||scan.LeaseUntil<=utc))))
                .OrderBy(scan=>scan.Created).ThenBy(scan=>scan.Id).Take(30)
                .Select(scan=>new {scan.UserId,scan.Id}).ToListAsync(ct);
            foreach(var job in jobs)
                if(await queue.EnsureScanAsync(job.UserId,job.Id,now,ct))scheduled++;
        }
        catch(OperationCanceledException) when(ct.IsCancellationRequested) { /* The remaining rows are still available to recover. */ }
        return scheduled;
    }

    public async Task<ScanJob> Process(Guid id,CancellationToken ct)
    {
        ScanJob scan; DateOnly usageDay;
        var lease=DateTime.UtcNow.AddMinutes(3);
        await using(var gate=await MutationLock.Acquire(db,null,ct))
        {
            scan=await db.Scans.SingleOrDefaultAsync(s=>s.Id==id,ct)??throw new DomainException("Scan not found.",404);
            if(scan.Status is "complete" or "failed" or "uploading"||scan.LeaseUntil>DateTime.UtcNow) return scan;
            usageDay=await AiAllowance.ReserveUnderLock(db,ct);
            scan.Status="processing";scan.LeaseUntil=lease;
            await db.SaveChangesAsync(ct); await gate.Commit(ct);
        }
        try
        {
            var bytes=scan.ObjectPath==null?null:await images.Get(scan.ObjectPath,ct);
            var result=await ai.Analyze(scan.Mode,scan.Description,bytes,ct);
            scan.ResultJson=Json.Write(result.Estimate);scan.Status="complete";scan.Error=null;
            await AiAllowance.RecordTokens(db,usageDay,result.InputTokens,result.CachedInputTokens,result.OutputTokens);
        }
        catch(OperationCanceledException) when(ct.IsCancellationRequested)
        {
            scan.Status="queued";
            throw;
        }
        catch(Exception ex) when(ex is DomainException or HttpRequestException or OperationCanceledException or System.Text.Json.JsonException or FormatException or InvalidOperationException or KeyNotFoundException)
        { scan.Status="failed";scan.Error=ex is DomainException?ex.Message:"AI processing was interrupted. Try again."; }
        finally
        {
            scan.LeaseUntil=null;
            await db.SaveChangesAsync(CancellationToken.None);
            if(scan.ObjectPath!=null&&scan.Status is "complete" or "failed")
            {
                try { await images.Delete(scan.ObjectPath,CancellationToken.None);scan.ObjectPath=null;await db.SaveChangesAsync(CancellationToken.None); }
                catch(Exception ex) when(ex is DomainException or HttpRequestException or TaskCanceledException) { /* Scheduled cleanup retries the durable object path. */ }
            }
        }
        return scan;
    }
}
