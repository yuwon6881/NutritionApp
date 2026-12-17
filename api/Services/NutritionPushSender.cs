using System.Net.Http.Headers;
using System.Text.Json;
using Google.Apis.Auth.OAuth2;

namespace Nutrition.Api.Services;

public sealed record NutritionPushContent(string Title, string Body, string Tag, string Route, TimeSpan TimeToLive, string Platform = "web", string Kind = NutritionPushKinds.CheckIn);

/// <summary>What a push is about. Each kind has its own Android channel, so either can be silenced alone.</summary>
public static class NutritionPushKinds
{
    public const string CheckIn = "check-in";
    public const string FoodEstimate = "food-estimate";

    public static string Channel(string kind) => kind == FoodEstimate ? "nutrition-estimates" : "nutrition-reminders";
}

public enum NutritionPushSendStatus
{
    Sent,
    InvalidOrUnregistered,
    TransientFailure
}

public sealed record NutritionPushSendResult(NutritionPushSendStatus Status);

public interface INutritionPushSender
{
    Task<NutritionPushSendResult> SendAsync(string token, NutritionPushContent content, CancellationToken ct);
}

/// <summary>Sends generic browser notifications through the FCM HTTP v1 API and runtime ADC.</summary>
public sealed class NutritionFcmPushSender(
    HttpClient httpClient,
    IConfiguration configuration,
    ILogger<NutritionFcmPushSender> logger) : INutritionPushSender
{
    private const string MessagingScope = "https://www.googleapis.com/auth/firebase.messaging";
    private GoogleCredential? scopedCredential;

    public async Task<NutritionPushSendResult> SendAsync(string token, NutritionPushContent content, CancellationToken ct)
    {
        var projectId = configuration["Fcm:ProjectId"];
        if (string.IsNullOrWhiteSpace(projectId) || string.Equals(projectId, "__not_configured__", StringComparison.Ordinal))
            return new(NutritionPushSendStatus.TransientFailure);

        string accessToken;
        try
        {
            scopedCredential ??= await BuildScopedCredentialAsync(ct);
            accessToken = await scopedCredential.UnderlyingCredential.GetAccessTokenForRequestAsync(cancellationToken: ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogWarning(ex, "Could not obtain Application Default Credentials for Nutrition push.");
            return new(NutritionPushSendStatus.TransientFailure);
        }

        var payload = BuildMessagePayload(token, content);

        using var request = new HttpRequestMessage(
            HttpMethod.Post,
            $"https://fcm.googleapis.com/v1/projects/{projectId}/messages:send")
        {
            Content = JsonContent.Create(payload)
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);

        HttpResponseMessage response;
        try
        {
            response = await httpClient.SendAsync(request, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogWarning(ex, "Nutrition FCM send failed before a response was received.");
            return new(NutritionPushSendStatus.TransientFailure);
        }

        using (response)
        {
            if (response.IsSuccessStatusCode) return new(NutritionPushSendStatus.Sent);
            var responseBody = await response.Content.ReadAsStringAsync(ct);
            if (IsInvalidOrUnregistered(responseBody))
                return new(NutritionPushSendStatus.InvalidOrUnregistered);

            logger.LogWarning("Nutrition FCM send failed with status {StatusCode}.", response.StatusCode);
            return new(NutritionPushSendStatus.TransientFailure);
        }
    }

    internal static bool IsInvalidOrUnregistered(string body)
    {
        try
        {
            using var document = JsonDocument.Parse(body);
            if (!document.RootElement.TryGetProperty("error", out var error) ||
                !error.TryGetProperty("details", out var details) || details.ValueKind != JsonValueKind.Array)
                return false;

            foreach (var detail in details.EnumerateArray())
            {
                if (!detail.TryGetProperty("@type", out var type) ||
                    type.GetString() is not string typeName ||
                    !typeName.EndsWith("google.firebase.fcm.v1.FcmError", StringComparison.Ordinal))
                    continue;

                if (detail.TryGetProperty("errorCode", out var errorCode) &&
                    errorCode.GetString() is string code &&
                    code is "UNREGISTERED" or "INVALID_ARGUMENT")
                    return true;
            }
        }
        catch (JsonException)
        {
            // Unstructured responses are transient and must not retire a working device token.
        }

        return false;
    }

    internal static object BuildMessagePayload(string token, NutritionPushContent content)
    {
        var message = new Dictionary<string, object>
        {
            ["token"] = token,
            ["data"] = new Dictionary<string, string>
            {
                ["kind"] = content.Kind,
                ["title"] = content.Title,
                ["body"] = content.Body,
                ["tag"] = content.Tag,
                ["route"] = content.Route
            }
        };

        if (content.Platform == "android")
        {
            message["notification"] = new { title = content.Title, body = content.Body };
            message["android"] = new
            {
                priority = "HIGH",
                ttl = $"{Math.Max(1, (long)content.TimeToLive.TotalSeconds).ToString(System.Globalization.CultureInfo.InvariantCulture)}s",
                notification = new
                {
                    channel_id = NutritionPushKinds.Channel(content.Kind),
                    tag = content.Tag
                }
            };
        }
        else
        {
            message["webpush"] = new
            {
                headers = new Dictionary<string, string>
                {
                    ["TTL"] = Math.Max(1, (long)content.TimeToLive.TotalSeconds).ToString(System.Globalization.CultureInfo.InvariantCulture)
                }
            };
        }

        return new { message };
    }

    private static async Task<GoogleCredential> BuildScopedCredentialAsync(CancellationToken ct)
    {
        var credential = await GoogleCredential.GetApplicationDefaultAsync(ct);
        return credential.IsCreateScopedRequired ? credential.CreateScoped(MessagingScope) : credential;
    }
}
