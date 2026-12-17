using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;

namespace Nutrition.Api.Services;

/// <summary>
/// Tells the device that started a scan that it has finished. The result is saved either way, so this is a
/// single best-effort notice: it is never retried and never fails the scan it reports.
/// </summary>
public sealed class ScanReadyNotifier(AppDb db, INutritionPushSender sender, ILogger<ScanReadyNotifier> logger)
{
    private static readonly TimeSpan TimeToLive = TimeSpan.FromHours(2);

    public async Task NotifyAsync(Guid userId, Guid scanId, CancellationToken ct)
    {
        try
        {
            db.CurrentUser = userId;
            var scan = await db.Scans.AsNoTracking()
                .Where(item => item.Id == scanId && item.NotifyDeviceId != null && (item.Status == "complete" || item.Status == "failed"))
                .Select(item => new { item.NotifyDeviceId, item.Status }).SingleOrDefaultAsync(ct);
            if (scan is null) return;

            // Clearing the device claims the notice, so a redelivered task cannot send it twice.
            var claimed = await db.Scans.Where(item => item.Id == scanId && item.NotifyDeviceId != null)
                .ExecuteUpdateAsync(update => update.SetProperty(item => item.NotifyDeviceId, (string?)null), ct);
            if (claimed == 0) return;

            var subscription = await db.NutritionPushSubscriptions.AsNoTracking()
                .SingleOrDefaultAsync(item => item.DeviceId == scan.NotifyDeviceId, ct);
            if (subscription is null) return;

            // The text stays generic: it can appear on a lock screen.
            var result = await sender.SendAsync(subscription.FcmToken, new NutritionPushContent(
                "Food estimate finished",
                "Open Nutrition to review it.",
                "nutrition-food-estimate",
                "/food-log",
                TimeToLive,
                subscription.Platform,
                NutritionPushKinds.FoodEstimate), ct);
            if (result.Status == NutritionPushSendStatus.InvalidOrUnregistered)
                await db.NutritionPushSubscriptions
                    .Where(item => item.Id == subscription.Id && item.FcmToken == subscription.FcmToken).ExecuteDeleteAsync(ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
        {
            logger.LogWarning(ex, "Scan {ScanId} finished but its device could not be notified.", scanId);
        }
        catch (OperationCanceledException) { /* Out of time or shutting down: the result is already saved. */ }
    }
}
