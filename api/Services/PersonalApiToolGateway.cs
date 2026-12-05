using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;
using Nutrition.Api.Services.AI;
using Nutrition.Api.Services.AI.Tools;

namespace Nutrition.Api.Services;

public sealed record PersonalApiTool(string Name, string Description, JsonObject Parameters);

/// <summary>An HTTP status and the JSON body to send with it.</summary>
public sealed record PersonalApiToolResponse(int Status, string Json);

/// <summary>
/// Runs an allowlisted, read-only Ask AI tool for a personal API token. The context is built fresh
/// and is never sensitive; evidence is discarded because no proposal can follow a token call.
/// </summary>
public sealed class PersonalApiToolGateway(AiToolRegistry registry, AiToolExecutor executor, AppDb db)
{
    public const int Version = 1;
    public const int MaxResultCharacters = 100_000;
    public const int MaxArgumentCharacters = 16_384;

    /// <summary>Tools an external agent may run. A new tool is unavailable until it is added here.</summary>
    public static readonly IReadOnlyList<string> Allowed =
    [
        "get_body_fat_history", "get_coaching_history", "get_coaching_recommendation", "get_daily_summary",
        "get_expenditure_trend", "get_food_log", "get_weight_trend", "search_food_database"
    ];

    /// <summary>Registered tools deliberately kept off the gateway, with the reason.</summary>
    public static readonly IReadOnlyDictionary<string, string> Excluded = new Dictionary<string, string>
    {
        ["get_steps"] = "Calls the Google Health provider on demand.",
        ["get_workout_summary"] = "Calls the peer Workout app on the user's behalf."
    };

    public IReadOnlyList<PersonalApiTool> List() => registry.Tools
        .Where(tool => Allowed.Contains(tool.Name))
        .OrderBy(tool => tool.Name, StringComparer.Ordinal)
        .Select(tool => new PersonalApiTool(tool.Name, tool.Description, tool.ParametersSchema))
        .ToList();

    public async Task<PersonalApiToolResponse> Run(string name, string? argumentsJson, CancellationToken ct)
    {
        if (!Allowed.Contains(name) || registry.Find(name) is null) return Error(404, $"Unknown tool '{name}'.");
        var context = await BuildContext(ct);
        var result = await executor.ExecuteAsync(new AiFunctionCall("personal-api", name, argumentsJson ?? "{}"), context, ct);
        if (result.Succeeded) return new PersonalApiToolResponse(200, result.Output);
        return result.FailureKind switch
        {
            AiToolFailureKind.UnknownTool => Error(404, $"Unknown tool '{name}'."),
            AiToolFailureKind.InvalidArguments => Error(400, ErrorText(result.Output)),
            AiToolFailureKind.TooLarge => Error(422, "That result is too large. Narrow the request (a shorter date range, a smaller limit or a specific search) and try again."),
            _ => Error(500, "This lookup failed on the server. Try again later.")
        };
    }

    // Mirrors the Ask AI turn's context (units, local today and zone) but with a budget of one call.
    private async Task<AiToolContext> BuildContext(CancellationToken ct)
    {
        var user = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == db.CurrentUser, ct);
        var profile = string.IsNullOrWhiteSpace(user?.ProfileJson) ? null : Json.Read<Profile>(user.ProfileJson);
        return new AiToolContext(
            user?.EnergyUnit ?? "kcal",
            user?.WeightUnit ?? "kg",
            ProfileClock.Today(user?.ProfileJson),
            new AiTurnBudget(maxToolCalls: 1, maxResultCharacters: MaxResultCharacters, maxCharactersPerResult: MaxResultCharacters),
            profile?.TimeZone ?? "UTC");
    }

    private static string ErrorText(string output) =>
        JsonNode.Parse(output)?["error"]?.GetValue<string>() ?? "The request was not valid.";

    private static PersonalApiToolResponse Error(int status, string message) =>
        new(status, new JsonObject { ["message"] = message }.ToJsonString());
}
