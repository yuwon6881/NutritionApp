using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace Nutrition.Api.Services;

public sealed record GoogleHealthNutritionDataPoint(
    string StartTime,
    string StartUtcOffset,
    string EndTime,
    string EndUtcOffset,
    string FoodDisplayName,
    string MealType,
    double CaloriesKcal,
    double? ProteinGrams,
    double? FatGrams,
    double? CarbsGrams,
    double? FiberGrams);

internal sealed class GoogleHealthNutritionProviderException(
    string category,
    string message,
    bool transient = false,
    bool unknownCreate = false,
    TimeSpan? retryAfter = null,
    bool authenticationFailure = false,
    string providerStatus = "") : Exception(message), IGoogleHealthProviderFailure
{
    public string Category { get; } = category;
    /// <summary>HTTP status and Google's error status (never the request or response body), for diagnosis in logs.</summary>
    public string ProviderStatus { get; } = providerStatus;
    public bool Transient { get; } = transient;
    public bool UnknownCreate { get; } = unknownCreate;
    public TimeSpan? RetryAfter { get; } = retryAfter;
    public bool AuthenticationFailure { get; } = authenticationFailure;
}

internal static class GoogleHealthNutritionProvider
{
    public static Task<GoogleHealthOperationResult> CreateAsync(HttpClient http, string token, GoogleHealthNutritionDataPoint data, CancellationToken ct)
        => SendOperationAsync(http, HttpMethod.Post, "https://health.googleapis.com/v4/users/me/dataTypes/nutrition-log/dataPoints", token, BuildPayload(data), true, ct);

    public static async Task<GoogleHealthOperationResult> UpdateAsync(HttpClient http, string token, string resourceName, GoogleHealthNutritionDataPoint data, CancellationToken ct)
    {
        // Nutrition logs cannot be patched, so an edit is delete-then-create. Creating before the old
        // copy is confirmed gone would leave both in Google Health.
        var deleted = await DeleteAsync(http, token, resourceName, ct);
        if (!deleted.Done)
            // The retry repeats the delete, which reports an already removed copy as success.
            return new(true, false, deleted.OperationName, Transient: true, ErrorCategory: "provider_unavailable",
                ErrorMessage: "Google Health is still removing the previous copy; the update will retry automatically.");
        if (!deleted.Success) return deleted;
        return await CreateAsync(http, token, data, ct);
    }

    public static Task<GoogleHealthOperationResult> DeleteAsync(HttpClient http, string token, string resourceName, CancellationToken ct)
        => SendOperationAsync(http, HttpMethod.Post, "https://health.googleapis.com/v4/users/me/dataTypes/nutrition-log/dataPoints:batchDelete", token, new { names = new[] { resourceName } }, false, ct, deleteRequest: true);

    /// This app's own nutrition logs around the record's day, marking those that carry exactly `data`.
    public static Task<IReadOnlyList<GoogleHealthOwnRecord>> ListOwnAsync(
        HttpClient http, string token, GoogleHealthNutritionDataPoint data, (DateOnly From, DateOnly ToExclusive) window, CancellationToken ct)
        => GoogleHealthOwnRecords.ListAsync(http, token, "nutrition-log",
            GoogleHealthOwnRecords.SessionFilter("nutrition_log", window.From, window.ToExclusive), point => IsSameLog(point, data), ct);

    private static bool IsSameLog(JsonElement point, GoogleHealthNutritionDataPoint data)
        => point.TryGetProperty("nutritionLog", out var log)
            && log.TryGetProperty("interval", out var interval) && GoogleHealthOwnRecords.SameInstant(interval, "startTime", data.StartTime)
            && log.TryGetProperty("foodDisplayName", out var name) && string.Equals(name.GetString()?.Trim(), DisplayName(data), StringComparison.Ordinal)
            && log.TryGetProperty("energy", out var energy) && GoogleHealthOwnRecords.Near(energy, "kcal", data.CaloriesKcal, 0.6);

    private static string DisplayName(GoogleHealthNutritionDataPoint data)
        => string.IsNullOrWhiteSpace(data.FoodDisplayName) ? "Food" : data.FoodDisplayName.Trim();

    public static Task<GoogleHealthOperationResult> PollAsync(HttpClient http, string token, string operationName, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, ResourceUrl(operationName));
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return PollInternalAsync(http, request, operationName, ct);
    }

    private static async Task<GoogleHealthOperationResult> PollInternalAsync(HttpClient http, HttpRequestMessage request, string operationName, CancellationToken ct)
    {
        using var response = await SendAsync(http, request, false, ct);
        return await ParseOperationAsync(response, operationName, false, ct);
    }

    public static object BuildPayload(GoogleHealthNutritionDataPoint data)
    {
        var nutrients = new List<object>();
        if (data.ProteinGrams is { } p)
            nutrients.Add(new { nutrient = "PROTEIN", quantity = new { grams = Math.Round(p, 2) } });
        if (data.FiberGrams is { } fib)
            nutrients.Add(new { nutrient = "DIETARY_FIBER", quantity = new { grams = Math.Round(fib, 2) } });

        var log = new Dictionary<string, object?>
        {
            ["interval"] = new
            {
                startTime = data.StartTime,
                startUtcOffset = data.StartUtcOffset,
                endTime = data.EndTime,
                endUtcOffset = data.EndUtcOffset
            },
            ["foodDisplayName"] = DisplayName(data),
            ["mealType"] = string.IsNullOrWhiteSpace(data.MealType) ? "LUNCH" : data.MealType,
            ["energy"] = new
            {
                kcal = Math.Round(data.CaloriesKcal, 1)
            }
        };

        if (data.CarbsGrams is { } c)
            log["totalCarbohydrate"] = new { grams = Math.Round(c, 2) };
        if (data.FatGrams is { } f)
            log["totalFat"] = new { grams = Math.Round(f, 2) };

        if (nutrients.Count > 0)
            log["nutrients"] = nutrients;

        return new { nutritionLog = log };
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
        catch (GoogleHealthNutritionProviderException)
        {
            throw;
        }
        catch (HttpRequestException ex) when (create)
        {
            if (GoogleHealthCreateFailure.NeverReachedServer(ex))
                throw new GoogleHealthNutritionProviderException("provider_unavailable", "Google Health was unreachable; the upload will retry automatically.", true);
            throw new GoogleHealthNutritionProviderException("upload_status_unknown", "The create response was lost.", unknownCreate: true);
        }
        catch (JsonException) when (create)
        {
            throw new GoogleHealthNutritionProviderException("upload_status_unknown", "The create response was unreadable.", unknownCreate: true);
        }
        catch (OperationCanceledException) when (create)
        {
            throw new GoogleHealthNutritionProviderException("upload_status_unknown", "The create response was lost.", unknownCreate: true);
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
        if (authentication) throw new GoogleHealthNutritionProviderException("reconnect_required", "Reconnect Google Health to resume nutrition uploads.", authenticationFailure: true);
        // Google may have committed a create before failing to answer it, so sending it again could add a copy.
        if (create && GoogleHealthCreateFailure.MayHaveBeenCommitted(response.StatusCode))
            throw new GoogleHealthNutritionProviderException("upload_status_unknown", "The create response was lost.", unknownCreate: true);
        if (transient) throw new GoogleHealthNutritionProviderException("provider_unavailable", "Google Health temporarily rejected the upload.", true, retryAfter: retryAfter);
        throw new GoogleHealthNutritionProviderException("provider_validation", "Google Health rejected this nutrition upload.",
            providerStatus: $"HTTP {(int)response.StatusCode} {ErrorStatus(body)}".TrimEnd());
    }

    internal static string ErrorStatus(string body)
    {
        try
        {
            using var document = JsonDocument.Parse(body);
            return document.RootElement.TryGetProperty("error", out var error)
                && error.ValueKind == JsonValueKind.Object
                && error.TryGetProperty("status", out var status)
                && status.ValueKind == JsonValueKind.String
                ? status.GetString() ?? ""
                : "";
        }
        catch (JsonException)
        {
            return "";
        }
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
            return new(true, false, operationName, AuthenticationFailure: authentication, Transient: transient, ErrorCategory: category, ErrorMessage: "Google Health rejected this nutrition upload.");
        }
        var resourceName = FindResourceName(root);
        if (create && string.IsNullOrWhiteSpace(resourceName))
            return new(true, false, operationName, UnknownCreate: true, ErrorCategory: "provider_response_invalid", ErrorMessage: "Google Health accepted the upload but did not return the new entry's name.");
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
}
