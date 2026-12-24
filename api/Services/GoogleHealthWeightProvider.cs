using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace Nutrition.Api.Services;

internal sealed record GoogleHealthOperationResult(
    bool Done,
    bool Success,
    string? OperationName = null,
    string? ResourceName = null,
    bool Transient = false,
    bool AuthenticationFailure = false,
    bool UnknownCreate = false,
    TimeSpan? RetryAfter = null,
    string? ErrorCategory = null,
    string? ErrorMessage = null);

internal sealed class GoogleHealthWeightProviderException(
    string category,
    string message,
    bool transient = false,
    bool unknownCreate = false,
    TimeSpan? retryAfter = null,
    bool authenticationFailure = false) : Exception(message), IGoogleHealthProviderFailure
{
    public string Category { get; } = category;
    public bool Transient { get; } = transient;
    public bool UnknownCreate { get; } = unknownCreate;
    public TimeSpan? RetryAfter { get; } = retryAfter;
    public bool AuthenticationFailure { get; } = authenticationFailure;
}

internal static class GoogleHealthWeightProvider
{
    public static Task<GoogleHealthOperationResult> CreateAsync(HttpClient http, string token, GoogleHealthWeightDataPoint data, CancellationToken ct)
        => SendOperationAsync(http, HttpMethod.Post, "https://health.googleapis.com/v4/users/me/dataTypes/weight/dataPoints", token, BuildDataPoint(data), true, ct);

    public static Task<GoogleHealthOperationResult> UpdateAsync(HttpClient http, string token, string resourceName, GoogleHealthWeightDataPoint data, CancellationToken ct)
        => SendOperationAsync(http, HttpMethod.Patch, ResourceUrl(resourceName), token, BuildDataPoint(data), false, ct);

    public static Task<GoogleHealthOperationResult> DeleteAsync(HttpClient http, string token, string resourceName, CancellationToken ct)
        => SendOperationAsync(http, HttpMethod.Post, "https://health.googleapis.com/v4/users/me/dataTypes/weight/dataPoints:batchDelete", token, new { names = new[] { resourceName } }, false, ct, deleteRequest: true);

    /// This app's own readings around the record's day, marking those that carry exactly `data`.
    public static Task<IReadOnlyList<GoogleHealthOwnRecord>> ListOwnAsync(
        HttpClient http, string token, GoogleHealthWeightDataPoint data, (DateOnly From, DateOnly ToExclusive) window, CancellationToken ct)
        => GoogleHealthOwnRecords.ListAsync(http, token, "weight",
            GoogleHealthOwnRecords.SampleFilter("weight", window.From, window.ToExclusive),
            point => point.TryGetProperty("weight", out var weight)
                && weight.TryGetProperty("sampleTime", out var sample) && GoogleHealthOwnRecords.SameInstant(sample, "physicalTime", data.SampleTime)
                && GoogleHealthOwnRecords.Near(weight, "weightGrams", data.WeightGrams, 1), ct);

    private static object BuildDataPoint(GoogleHealthWeightDataPoint data)
    {
        var timestamp = DateTimeOffset.Parse(data.SampleTime, System.Globalization.CultureInfo.InvariantCulture);
        var offsetSeconds = (long)timestamp.Offset.TotalSeconds;
        var utcOffset = $"{offsetSeconds}s";
        return new
        {
            weight = new
            {
                sampleTime = new
                {
                    physicalTime = data.SampleTime,
                    utcOffset
                },
                weightGrams = data.WeightGrams
            }
        };
    }

    public static async Task<GoogleHealthOperationResult> PollAsync(HttpClient http, string token, string operationName, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, ResourceUrl(operationName));
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using var response = await SendAsync(http, request, false, ct);
        return await ParseOperationAsync(response, operationName, false, ct);
    }

    private static async Task<GoogleHealthOperationResult> SendOperationAsync(HttpClient http, HttpMethod method, string url, string token, object body, bool create, CancellationToken ct, bool deleteRequest = false)
    {
        using var request = new HttpRequestMessage(method, url)
        {
            Content = new StringContent(JsonSerializer.Serialize(body, Json.Options), Encoding.UTF8, "application/json")
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        ct.ThrowIfCancellationRequested();
        try
        {
            using var response = await SendAsync(http, request, create, ct, deleteRequest);
            if (response.StatusCode == HttpStatusCode.NotFound && deleteRequest)
                return new(true, true);
            return await ParseOperationAsync(response, null, create, ct);
        }
        catch (GoogleHealthWeightProviderException)
        {
            throw;
        }
        catch (HttpRequestException ex) when (create)
        {
            if (GoogleHealthCreateFailure.NeverReachedServer(ex))
                throw new GoogleHealthWeightProviderException("provider_unavailable", "Google Health was unreachable; the upload will retry automatically.", true);
            throw new GoogleHealthWeightProviderException("upload_status_unknown", "The create response was lost.", unknownCreate: true);
        }
        catch (JsonException) when (create)
        {
            throw new GoogleHealthWeightProviderException("upload_status_unknown", "The create response was unreadable.", unknownCreate: true);
        }
        catch (OperationCanceledException) when (create)
        {
            throw new GoogleHealthWeightProviderException("upload_status_unknown", "The create response was lost.", unknownCreate: true);
        }
    }

    private static async Task<HttpResponseMessage> SendAsync(HttpClient http, HttpRequestMessage request, bool create, CancellationToken ct, bool allowMissing = false)
    {
        HttpResponseMessage response;
        try
        {
            response = await http.SendAsync(request, ct);
        }
        catch (HttpRequestException) when (create)
        {
            throw;
        }
        catch (OperationCanceledException) when (create)
        {
            throw;
        }
        if (response.IsSuccessStatusCode || (allowMissing && response.StatusCode == HttpStatusCode.NotFound)) return response;
        var retryAfter = ParseRetryAfter(response.Headers.RetryAfter);
        var transient = response.StatusCode is HttpStatusCode.RequestTimeout or HttpStatusCode.TooManyRequests or HttpStatusCode.BadGateway or HttpStatusCode.ServiceUnavailable or HttpStatusCode.GatewayTimeout or HttpStatusCode.InternalServerError;
        var authentication = response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden;
        var body = await response.Content.ReadAsStringAsync(ct);
        response.Dispose();
        if (authentication) throw new GoogleHealthWeightProviderException("reconnect_required", "Reconnect Google Health to resume weight uploads.", authenticationFailure: true);
        // Google may have committed a create before failing to answer it, so sending it again could add a copy.
        if (create && GoogleHealthCreateFailure.MayHaveBeenCommitted(response.StatusCode))
            throw new GoogleHealthWeightProviderException("upload_status_unknown", "The create response was lost.", unknownCreate: true);
        if (transient) throw new GoogleHealthWeightProviderException("provider_unavailable", "Google Health temporarily rejected the upload.", true, retryAfter: retryAfter);
        throw new GoogleHealthWeightProviderException("provider_validation", SanitizeProviderMessage(body));
    }

    private static async Task<GoogleHealthOperationResult> ParseOperationAsync(HttpResponseMessage response, string? fallbackName, bool create, CancellationToken ct)
    {
        var json = await response.Content.ReadAsStringAsync(ct);
        using var document = JsonDocument.Parse(json);
        var root = document.RootElement;
        var operationName = root.TryGetProperty("name", out var name) && name.ValueKind == JsonValueKind.String ? name.GetString() : fallbackName;
        var done = root.TryGetProperty("done", out var doneValue) && doneValue.ValueKind == JsonValueKind.True;
        if (!done) return new(false, false, operationName);
        if (root.TryGetProperty("error", out var error) && error.ValueKind == JsonValueKind.Object)
        {
            var category = error.TryGetProperty("status", out var status) ? status.GetString() : "provider_validation";
            var message = error.TryGetProperty("message", out var errorMessage) ? errorMessage.GetString() : "Google Health rejected the operation.";
            var authentication = category is "UNAUTHENTICATED" or "PERMISSION_DENIED";
            var transient = category is "UNAVAILABLE" or "RESOURCE_EXHAUSTED" or "ABORTED" or "DEADLINE_EXCEEDED" or "INTERNAL";
            return new(true, false, operationName, AuthenticationFailure: authentication, Transient: transient, ErrorCategory: category, ErrorMessage: SanitizeProviderMessage(message));
        }
        var resourceName = FindResourceName(root);
        if (create && string.IsNullOrWhiteSpace(resourceName))
            return new(true, false, operationName, UnknownCreate: true, ErrorCategory: "provider_response_invalid", ErrorMessage: "Google Health did not return a resource mapping.");
        return new(true, true, operationName, resourceName);
    }

    private static string? FindResourceName(JsonElement element)
    {
        if (element.ValueKind == JsonValueKind.Object)
        {
            if (element.TryGetProperty("name", out var name) && name.ValueKind == JsonValueKind.String && name.GetString()?.Contains("/dataPoints/", StringComparison.Ordinal) == true)
                return name.GetString();
            foreach (var property in element.EnumerateObject())
            {
                var found = FindResourceName(property.Value);
                if (found is not null) return found;
            }
        }
        else if (element.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in element.EnumerateArray())
            {
                var found = FindResourceName(item);
                if (found is not null) return found;
            }
        }
        return null;
    }

    private static string ResourceUrl(string name)
        => name.StartsWith("http", StringComparison.OrdinalIgnoreCase) ? name : $"https://health.googleapis.com/v4/{name.TrimStart('/')}";

    private static TimeSpan? ParseRetryAfter(RetryConditionHeaderValue? header)
    {
        if (header?.Delta is { } delta) return delta;
        if (header?.Date is { } date)
        {
            var delay = date - DateTimeOffset.UtcNow;
            if (delay > TimeSpan.Zero) return delay;
        }
        return null;
    }

    private static string SanitizeProviderMessage(string? message)
        => string.IsNullOrWhiteSpace(message) ? "Google Health rejected this weight upload." : "Google Health rejected this weight upload.";
}
