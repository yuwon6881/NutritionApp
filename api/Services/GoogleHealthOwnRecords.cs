using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;

namespace Nutrition.Api.Services;

/// One data point this app wrote, and whether it carries exactly what the lost request sent.
internal sealed record GoogleHealthOwnRecord(string ResourceName, bool Matches);

internal sealed class GoogleHealthOwnRecordsException(
    string providerStatus, bool transient = false, bool authenticationFailure = false, TimeSpan? retryAfter = null)
    : Exception("Google Health could not list this app's records.")
{
    /// HTTP status and Google's error status (never the request or response body), for diagnosis in logs.
    public string ProviderStatus { get; } = providerStatus;
    public bool Transient { get; } = transient;
    public bool AuthenticationFailure { get; } = authenticationFailure;
    public TimeSpan? RetryAfter { get; } = retryAfter;
}

/// Lists the data points written with this app's own OAuth client. A write scope is enough for these:
/// Google restricts such a caller to the "self-sources" family, which is also asked for explicitly so a
/// connection that may read scale weigh-ins never matches somebody else's reading.
internal static class GoogleHealthOwnRecords
{
    private const string OwnSources = "users/me/dataSourceFamilies/self-sources";
    private const int PageSize = 1000;
    private const int MaxPages = 5;

    /// The days searched around a record's own moment. One day either side absorbs any time zone.
    public static (DateOnly From, DateOnly ToExclusive) Window(string moment, DateTime? alsoCovering = null)
    {
        var day = DateOnly.FromDateTime(DateTimeOffset.Parse(moment, CultureInfo.InvariantCulture).UtcDateTime);
        var other = alsoCovering is { } also ? DateOnly.FromDateTime(also) : day;
        return ((day < other ? day : other).AddDays(-1), (day > other ? day : other).AddDays(2));
    }

    public static string SampleFilter(string field, DateOnly from, DateOnly toExclusive)
        => $"{field}.sample_time.physical_time >= \"{Day(from)}T00:00:00Z\" AND {field}.sample_time.physical_time < \"{Day(toExclusive)}T00:00:00Z\"";

    public static string SessionFilter(string field, DateOnly from, DateOnly toExclusive)
        => $"{field}.interval.civil_start_time >= \"{Day(from)}\" AND {field}.interval.civil_start_time < \"{Day(toExclusive)}\"";

    public static async Task<IReadOnlyList<GoogleHealthOwnRecord>> ListAsync(
        HttpClient http, string token, string dataType, string filter, Func<JsonElement, bool> matches, CancellationToken ct)
    {
        var records = new List<GoogleHealthOwnRecord>();
        string? pageToken = null;
        for (var page = 0; page < MaxPages; page++)
        {
            var url = $"https://health.googleapis.com/v4/users/me/dataTypes/{dataType}/dataPoints?pageSize={PageSize}"
                + $"&dataSourceFamily={Uri.EscapeDataString(OwnSources)}&filter={Uri.EscapeDataString(filter)}"
                + (pageToken is null ? "" : $"&pageToken={Uri.EscapeDataString(pageToken)}");
            using var request = new HttpRequestMessage(HttpMethod.Get, url);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var response = await http.SendAsync(request, ct);
            var body = await response.Content.ReadAsStringAsync(ct);
            if (!response.IsSuccessStatusCode) throw Failure(response, body);

            using var document = JsonDocument.Parse(body);
            var root = document.RootElement;
            if (root.TryGetProperty("dataPoints", out var points) && points.ValueKind == JsonValueKind.Array)
                foreach (var point in points.EnumerateArray())
                    if (point.TryGetProperty("name", out var name) && name.GetString() is { Length: > 0 } resourceName)
                        records.Add(new(resourceName, matches(point)));
            pageToken = root.TryGetProperty("nextPageToken", out var next) ? next.GetString() : null;
            if (string.IsNullOrEmpty(pageToken)) return records;
        }
        // An incomplete list cannot prove that a record is missing.
        throw new GoogleHealthOwnRecordsException("too many pages");
    }

    public static bool SameInstant(JsonElement parent, string property, string expected)
        => parent.TryGetProperty(property, out var value) && value.ValueKind == JsonValueKind.String
            && TryInstant(value.GetString(), out var actual) && TryInstant(expected, out var sent)
            && actual.ToUnixTimeSeconds() == sent.ToUnixTimeSeconds();

    /// Google may return a value at another precision than it was sent with.
    public static bool Near(JsonElement parent, string property, double expected, double tolerance)
        => parent.TryGetProperty(property, out var value) && GoogleHealthWeightReadProvider.TryReadNumber(value, out var actual)
            && Math.Abs(actual - expected) <= tolerance;

    private static bool TryInstant(string? text, out DateTimeOffset instant)
        => DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out instant);

    private static string Day(DateOnly date) => date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static GoogleHealthOwnRecordsException Failure(HttpResponseMessage response, string body)
        => new(
            $"HTTP {(int)response.StatusCode} {GoogleHealthNutritionProvider.ErrorStatus(body)}".TrimEnd(),
            transient: response.StatusCode is HttpStatusCode.RequestTimeout or HttpStatusCode.TooManyRequests || (int)response.StatusCode >= 500,
            authenticationFailure: response.StatusCode == HttpStatusCode.Unauthorized,
            retryAfter: response.Headers.RetryAfter?.Delta);
}
