using System.Net;
using Microsoft.Extensions.DependencyInjection;

namespace Nutrition.Api.Services;

/// Lease rules shared by the weight, nutrition, and body-fat upload queues.
internal static class GoogleHealthSyncLeases
{
    /// A scheduled sweep may spend this long per queue before leaving the rest for the next one.
    public static readonly TimeSpan ScheduledBudget = TimeSpan.FromSeconds(45);

    /// States a scheduled run may lease. A "processing" row whose lease has expired belongs to a
    /// run that stopped mid-upload: an instance shutdown, the scheduler deadline, or an
    /// unclassified error. Without it here that row would never be picked up again.
    public static readonly string[] Claimable = ["pending", "processing", "awaiting_operation", GoogleHealthLostCreates.Verifying];

    /// One record's own deadline. A pass budget only stops further records from starting: cutting off a
    /// request that has already left loses Google's answer and leaves the upload uncertain. Kept well
    /// inside the lease so a running record is never leased twice.
    public static readonly TimeSpan RecordDeadline = TimeSpan.FromSeconds(40);

    /// An interrupted create may already exist in Google Health, so it is looked up rather than sent again.
    public static bool IsInterruptedCreate(string state, string resourceName, string operationName, bool deleted)
        => state == "processing" && !deleted
            && string.IsNullOrWhiteSpace(resourceName) && string.IsNullOrWhiteSpace(operationName);

    /// A create sent to Google whose resource name is not known yet: its request is leased or was
    /// interrupted, Google accepted it as a long-running operation, or it is being looked up. A delete
    /// queued now must wait for that name instead of cancelling the work, or the created record is
    /// orphaned in Google Health.
    public static bool IsCreateInFlight(string state, string resourceName, string operationName)
        => string.IsNullOrWhiteSpace(resourceName)
            && (state is "processing" or GoogleHealthLostCreates.Verifying
                || (state == "awaiting_operation" && !string.IsNullOrWhiteSpace(operationName)));

    /// Work an edit must not restart: a request is under way or its outcome is still open, and resetting the
    /// row would drop the resource name it is about to learn. The edit is kept on the row and sent afterwards.
    /// An "unknown" row waits for the person, who must accept the duplicate risk first.
    public static bool MustSettleFirst(string state, string operationName)
        => state is "processing" or "unknown" or GoogleHealthLostCreates.Verifying
            || (state == "awaiting_operation" && !string.IsNullOrWhiteSpace(operationName));

    /// The leased request was a create (or its operation poll) for work the user has since deleted.
    /// Once Google reports the created resource, the work must go round again to delete it.
    public static bool DeleteFollowsCreate(bool deleted, string leasedResourceName, string? createdResourceName)
        => deleted && string.IsNullOrWhiteSpace(leasedResourceName) && !string.IsNullOrWhiteSpace(createdResourceName);

    /// Deleted work with no known Google resource and no operation to finish has nothing to delete.
    public static bool HasNothingToDelete(bool deleted, string resourceName, string operationName)
        => deleted && string.IsNullOrWhiteSpace(resourceName) && string.IsNullOrWhiteSpace(operationName);
}

/// Classifies a create request's transport failure so only a genuinely ambiguous one becomes "unknown".
internal static class GoogleHealthCreateFailure
{
    /// These errors happen before any application data crosses the wire (name resolution, TCP
    /// connect, TLS handshake, proxy tunnel): Google's server never saw the request, so there is no
    /// duplicate-create risk and the attempt is an ordinary transient failure, not an unknown one.
    public static bool NeverReachedServer(HttpRequestException ex)
        => ex.HttpRequestError is HttpRequestError.NameResolutionError or HttpRequestError.ConnectionError
            or HttpRequestError.SecureConnectionError or HttpRequestError.ProxyTunnelError;

    /// Answers that do not say whether the record was saved. A 429 or 503 refuses the request outright.
    public static bool MayHaveBeenCommitted(HttpStatusCode status)
        => status is HttpStatusCode.RequestTimeout or HttpStatusCode.InternalServerError
            or HttpStatusCode.BadGateway or HttpStatusCode.GatewayTimeout;
}

public sealed record GoogleHealthOutboundSyncResult(
    GoogleHealthWeightSyncProcessResult Weight,
    GoogleHealthNutritionSyncProcessResult Nutrition,
    GoogleHealthBodyFatSyncProcessResult BodyFat);

/// Runs the three outbound queues together. Uploads are sent while their user is active, when the
/// API and database are already awake, so the scheduled sweep can stay infrequent enough to let
/// both scale to zero between runs.
public static class GoogleHealthOutboundSync
{
    /// Bounds the flush that rides on a user's own request: no further record starts after this long.
    public static readonly TimeSpan ActiveUserBudget = TimeSpan.FromSeconds(6);

    public static async Task<GoogleHealthOutboundSyncResult> RunAsync(
        IServiceScopeFactory scopes, Guid? userId, TimeSpan? budget, CancellationToken ct)
    {
        // Each queue gets its own scope because a DbContext is not thread-safe; they run in
        // parallel so the whole call stays within one queue's budget.
        var weight = InScope<GoogleHealthWeightSyncService, GoogleHealthWeightSyncProcessResult>(scopes, s => s.ProcessDueAsync(ct, userId, budget));
        var nutrition = InScope<GoogleHealthNutritionSyncService, GoogleHealthNutritionSyncProcessResult>(scopes, s => s.ProcessDueAsync(ct, userId, budget));
        var bodyFat = InScope<GoogleHealthBodyFatSyncService, GoogleHealthBodyFatSyncProcessResult>(scopes, s => s.ProcessDueAsync(ct, userId, budget));
        await Task.WhenAll(weight, nutrition, bodyFat);
        return new(weight.Result, nutrition.Result, bodyFat.Result);
    }

    /// Sends one user's queued uploads right after their own request queued them (or when they open
    /// the app), best effort. Whatever a bounded pass leaves waits for the next visit or the daily
    /// maintenance sweep; it must never fail the request that triggered it.
    public static async Task FlushForActiveUserAsync(IServiceScopeFactory scopes, Guid? userId, ILogger logger, CancellationToken ct)
    {
        if (userId is null) return;
        try { await RunAsync(scopes, userId, ActiveUserBudget, ct); }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            logger.LogWarning("Google Health uploads were left queued for the next visit or daily sweep: {FailureType}.", ex.GetType().Name);
        }
    }

    private static async Task<TResult> InScope<TService, TResult>(IServiceScopeFactory scopes, Func<TService, Task<TResult>> process)
        where TService : notnull
    {
        await using var scope = scopes.CreateAsyncScope();
        return await process(scope.ServiceProvider.GetRequiredService<TService>());
    }
}
