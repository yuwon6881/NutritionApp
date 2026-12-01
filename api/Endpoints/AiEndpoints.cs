using Nutrition.Api.Data;
using Nutrition.Api.Services;
using Nutrition.Api.Services.FoodLookup;
namespace Nutrition.Api.Endpoints;
public static class AiEndpoints
{
    public static void MapAi(this WebApplication app)
    {
        app.MapGet("/api/foods/search",async(string q,FoodCatalog foods,AppDb db,CancellationToken ct)=>await foods.Search(q,db,ct)).RequireRateLimiting("food-lookup");
        app.MapGet("/api/foods/barcode/{code}",async(string code,FoodCatalog foods,AppDb db,CancellationToken ct)=>await foods.Barcode(code,db,ct)).RequireRateLimiting("food-lookup");
        app.MapFoodScans();
        app.MapGet("/api/storage",async(StorageService storage,CancellationToken ct)=>await storage.Overview(ct));
        // Photo cleanup must run before database tombstone purging. It keeps the
        // object path as a durable retry marker until GCS confirms deletion; the
        // storage sweep may then safely remove only already-confirmed rows.
        app.MapPost("/internal/cleanup",async(StorageService storage,PhotoService photos,NutritionNotificationService notifications,ScanService scans,IFoodScanQueue scanQueue,IServiceScopeFactory scopes,IConfiguration config,CancellationToken ct)=>
        {
            using var budget=new CancellationTokenSource(TimeSpan.FromSeconds(Math.Clamp(config.GetValue("Maintenance:MaxSeconds",45),5,120)));
            using var linked=CancellationTokenSource.CreateLinkedTokenSource(ct,budget.Token);
            var cleanupCt=linked.Token;
            var deletedPhotos=await photos.Cleanup(cleanupCt);
            var deleted=await storage.Cleanup(cleanupCt);
            var expiredNotificationDeliveries=await notifications.CleanupAsync(DateTime.UtcNow,cleanupCt);
            using var recoveryBudget=CancellationTokenSource.CreateLinkedTokenSource(cleanupCt);
            recoveryBudget.CancelAfter(TimeSpan.FromSeconds(5));
            var repairedScans=await scans.RequeueUnfinished(scanQueue,recoveryBudget.Token);
            // Daily backstop for Google Health uploads that neither their own request nor a later visit sent. It
            // uses the request token, not the cleanup budget: cancelling mid-create would mark an upload uncertain.
            var googleHealth=await GoogleHealthOutboundSync.RunAsync(scopes,null,TimeSpan.FromSeconds(30),ct);
            return new { deleted,deletedPhotos,repairedScans,expiredNotificationDeliveries,googleHealth };
        });
    }
}
