using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;

namespace Nutrition.Api.Services;

/// What a create request carried and when it was sent. Kept on the queue row until Google's answer is
/// saved, because a later edit replaces the row's desired values.
internal sealed record GoogleHealthSubmittedCreate<TPoint>(DateTime SentAt, TPoint Point) where TPoint : class;

/// The leased row whose create may or may not have reached Google Health. <c>SentAt</c> is null for a row
/// that became uncertain before sent requests were recorded.
internal sealed record GoogleHealthLostCreateLease(
    Guid UserId, Guid WorkId, string LeaseId, long ConnectionGeneration, string GoogleIdHash, DateTime? SentAt);

/// <summary>
/// Settles a create whose answer was lost. Google Health has no idempotency key, so sending it again could
/// add a second copy; but it lets an app read back the records it wrote itself. The queue row therefore
/// waits in <see cref="Verifying"/> while the app looks for its record: found, it is linked; still missing
/// once <see cref="SettledAfter"/> has passed, it never arrived and is sent again. Only when Google Health
/// refuses the lookup does the row become "unknown" for the person to decide.
/// </summary>
internal static class GoogleHealthLostCreates
{
    public const string Verifying = "verifying";

    private static readonly TimeSpan FirstCheck = TimeSpan.FromSeconds(15);
    private static readonly TimeSpan NextCheck = TimeSpan.FromMinutes(2);

    /// No request outlives this, so a record still missing afterwards was never created.
    internal static readonly TimeSpan SettledAfter = TimeSpan.FromMinutes(10);

    public static void Remember<TPoint>(IGoogleHealthSyncWork work, TPoint? point) where TPoint : class
        => work.SubmittedCreateJson = point is null
            ? ""
            : JsonSerializer.Serialize(new GoogleHealthSubmittedCreate<TPoint>(DateTime.UtcNow, point), Json.Options);

    public static GoogleHealthSubmittedCreate<TPoint>? Read<TPoint>(IGoogleHealthSyncWork work) where TPoint : class
        => work.SubmittedCreateJson == ""
            ? null
            : JsonSerializer.Deserialize<GoogleHealthSubmittedCreate<TPoint>>(work.SubmittedCreateJson, Json.Options);

    /// A due row that must be looked up rather than sent. A "processing" row is only due once its lease has
    /// expired, which means the run stopped somewhere around its request.
    public static bool NeedsCheck(IGoogleHealthSyncWork work)
        => work.ProcessingState == Verifying
            || (work.ProcessingState == "processing" && work.SubmittedCreateJson != "")
            || GoogleHealthSyncLeases.IsInterruptedCreate(work.ProcessingState, work.GoogleResourceName, work.GoogleOperationName, work.DesiredDeleted);

    public static void Begin(IGoogleHealthSyncWork work)
        => Release(work, Verifying, DateTime.UtcNow.Add(FirstCheck), "upload_checking",
            "Google Health did not confirm the upload. The app is checking whether it arrived.");

    /// Returns the pass result: "succeeded" (linked), "retry" (sent again or checked later), "failed"
    /// (no longer this connection's work) or "unknown" (the person has to decide).
    public static async Task<string> CheckAsync<TWork>(
        AppDb db,
        GoogleHealthService google,
        IQueryable<TWork> queue,
        GoogleHealthLostCreateLease lease,
        string scope,
        Func<GoogleHealthConnection, bool> canDispatch,
        Func<string, CancellationToken, Task<IReadOnlyList<GoogleHealthOwnRecord>>> listOwn,
        Func<TWork, bool> sentIsStillWanted,
        ILogger? logger,
        CancellationToken ct) where TWork : class, IGoogleHealthSyncWork
    {
        Task<string> Save(Func<TWork, CancellationToken, Task<string>> update) => SaveAsync(db, queue, lease, update);

        IReadOnlyList<GoogleHealthOwnRecord> records;
        bool maySend;
        try
        {
            db.ChangeTracker.Clear();
            db.CurrentUser = lease.UserId;
            var connection = await db.GoogleHealthConnections.AsNoTracking().SingleOrDefaultAsync(ct);
            if (connection is null || connection.ConnectionGeneration != lease.ConnectionGeneration || connection.GoogleIdHash != lease.GoogleIdHash)
                return await Save((work, _) => Done(work, "failed", w => Release(w, "cancelled", DateTime.MaxValue)));
            maySend = canDispatch(connection);

            var token = await google.GetAccessTokenAsync(lease.UserId, scope, ct);
            if (string.IsNullOrWhiteSpace(token)) return await Save((work, _) => Done(work, "retry", HoldForReconnect));
            records = await listOwn(token, ct);
        }
        catch (GoogleHealthOwnRecordsException ex) when (ex.AuthenticationFailure)
        {
            await google.MarkReconnectRequiredAsync(lease.UserId, ct);
            return await Save((work, _) => Done(work, "retry", HoldForReconnect));
        }
        catch (GoogleHealthOwnRecordsException ex) when (!ex.Transient)
        {
            logger?.LogWarning("Google Health refused the lookup of an unconfirmed upload: {ProviderStatus}.", ex.ProviderStatus);
            return await Save((work, _) => Done(work, "unknown", w => Ask(w, "Google Health did not let the app check whether this upload arrived.")));
        }
        catch (Exception ex) when (ex is GoogleHealthOwnRecordsException or HttpRequestException or OperationCanceledException or JsonException)
        {
            logger?.LogWarning("Looking up an unconfirmed Google Health upload was postponed: {FailureType}.", ex.GetType().Name);
            var after = (ex as GoogleHealthOwnRecordsException)?.RetryAfter ?? NextCheck;
            return await Save((work, _) => Done(work, "retry", w => CheckAgain(w, DateTime.UtcNow.Add(after))));
        }

        return await Save((work, saveCt) => SettleAsync(queue, work, lease, records, sentIsStillWanted(work), maySend, logger, saveCt));
    }

    private static async Task<string> SettleAsync<TWork>(
        IQueryable<TWork> queue, TWork work, GoogleHealthLostCreateLease lease, IReadOnlyList<GoogleHealthOwnRecord> records,
        bool sentIsStillWanted, bool maySend, ILogger? logger, CancellationToken ct) where TWork : class, IGoogleHealthSyncWork
    {
        // A record already linked to a queue row is that row's, however alike it looks: two identical
        // foods at one time are two records. The same record may be named users/me/… or users/{id}/…, so
        // only its last part identifies it.
        var ids = records.Select(record => RecordId(record.ResourceName)).ToList();
        var linked = (await queue.Where(x => ids.Any(id => x.GoogleResourceName.EndsWith(id))).Select(x => x.GoogleResourceName).ToListAsync(ct))
            .Select(RecordId).ToHashSet(StringComparer.Ordinal);
        var unlinked = records.Where(record => !linked.Contains(RecordId(record.ResourceName))).ToList();
        var now = DateTime.UtcNow;

        if (unlinked.FirstOrDefault(record => record.Matches) is { } found)
        {
            logger?.LogInformation("An unconfirmed Google Health upload had arrived and is now linked.");
            work.GoogleResourceName = found.ResourceName;
            work.LastSuccessfulSyncAt = now;
            if (work.DesiredDeleted || !sentIsStillWanted) Release(work, "pending", now);
            else Release(work, "succeeded", DateTime.MaxValue);
            work.SubmittedCreateJson = "";
            work.RetryCount = 0;
            return "succeeded";
        }

        // Without a sent copy an edited row may no longer describe what was sent, so only an empty window proves absence.
        if (lease.SentAt is null && unlinked.Count > 0)
        {
            Ask(work, "Google Health has a similar entry that the app could not match to this upload.");
            return "unknown";
        }
        if (lease.SentAt is { } sentAt && now - sentAt < SettledAfter)
        {
            var settled = sentAt.Add(SettledAfter);
            CheckAgain(work, now.Add(NextCheck) < settled ? now.Add(NextCheck) : settled);
            return "retry";
        }

        logger?.LogInformation("An unconfirmed Google Health upload never arrived; it will be sent again.");
        work.SubmittedCreateJson = "";
        var nothingToSend = work.DesiredDeleted && work.GoogleResourceName == "";
        if (nothingToSend || !maySend) Release(work, "cancelled", DateTime.MaxValue);
        else Release(work, "pending", now);
        return "retry";
    }

    /// "/{id}", the part of a resource name that does not depend on how the account is written.
    private static string RecordId(string resourceName) => resourceName[Math.Max(0, resourceName.LastIndexOf('/'))..];

    private static async Task<string> SaveAsync<TWork>(
        AppDb db, IQueryable<TWork> queue, GoogleHealthLostCreateLease lease, Func<TWork, CancellationToken, Task<string>> update)
        where TWork : class, IGoogleHealthSyncWork
    {
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        db.ChangeTracker.Clear();
        db.CurrentUser = lease.UserId;
        await using var gate = await MutationLock.Acquire(db, lease.UserId, deadline.Token);
        var work = await queue.SingleOrDefaultAsync(x => x.Id == lease.WorkId, deadline.Token);
        if (work is null || work.LeaseId != lease.LeaseId) return "retry";
        var result = await update(work, deadline.Token);
        await db.SaveChangesAsync(deadline.Token);
        await gate.Commit(deadline.Token);
        return result;
    }

    private static Task<string> Done<TWork>(TWork work, string result, Action<TWork> update) where TWork : class, IGoogleHealthSyncWork
    {
        update(work);
        return Task.FromResult(result);
    }

    private static void CheckAgain(IGoogleHealthSyncWork work, DateTime next)
    {
        Begin(work);
        work.NextAttemptAt = next;
    }

    private static void HoldForReconnect(IGoogleHealthSyncWork work)
        => Release(work, Verifying, DateTime.UtcNow.AddHours(1), "reconnect_required", "Reconnect Google Health to finish checking this upload.");

    private static void Ask(IGoogleHealthSyncWork work, string reason)
        => Release(work, "unknown", DateTime.MaxValue, "upload_status_unknown", reason);

    private static void Release(IGoogleHealthSyncWork work, string state, DateTime next, string category = "", string message = "")
    {
        work.ProcessingState = state;
        work.NextAttemptAt = next;
        work.LeaseUntil = null;
        work.LeaseId = "";
        work.GoogleOperationName = "";
        work.LastErrorCategory = category;
        work.LastErrorMessage = message;
        work.UpdatedAt = DateTime.UtcNow;
    }
}
