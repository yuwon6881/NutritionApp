using Nutrition.Api.Services;

namespace Nutrition.Api.Endpoints;

// Token-only gateway to an allowlisted subset of the Ask AI tools. The routes carry the gateway
// marker (the only one that admits a POST) and refuse cookie sessions, so the browser app never uses them.
public static class PersonalApiToolEndpoints
{
    private const string VersionHeader = "X-Personal-Api-Tools-Version";

    public static void MapPersonalApiTools(this WebApplication app)
    {
        var group = app.MapGroup("/api/personal-api/tools");
        group.AddEndpointFilter(async (context, next) =>
        {
            var http = context.HttpContext;
            http.Response.Headers[VersionHeader] = PersonalApiToolGateway.Version.ToString(System.Globalization.CultureInfo.InvariantCulture);
            if (!PersonalApiTokenEndpoints.IsTokenAuthenticated(http))
                return Results.Json(new { message = "The tool gateway accepts personal API tokens only." }, statusCode: StatusCodes.Status403Forbidden);
            return await next(context);
        });
        group.MapGet("", (PersonalApiToolGateway gateway) => Results.Json(new
        {
            version = PersonalApiToolGateway.Version,
            tools = gateway.List().Select(tool => new { tool.Name, tool.Description, parameters = tool.Parameters })
        })).AllowPersonalToolGateway();
        group.MapPost("/{name}", async (string name, HttpRequest request, PersonalApiToolGateway gateway, CancellationToken ct) =>
        {
            var arguments = await ReadArguments(request, ct);
            if (arguments is null) return Message(400, "Tool arguments are too large.");
            var result = await gateway.Run(name, arguments, ct);
            return Results.Content(result.Json, "application/json", System.Text.Encoding.UTF8, result.Status);
        }).RequireRateLimiting("progress").AllowPersonalToolGateway();
    }

    private static IResult Message(int status, string message) => Results.Json(new { message }, statusCode: status);

    // An empty body means no arguments. Null means the body exceeded the bound.
    private static async Task<string?> ReadArguments(HttpRequest request, CancellationToken ct)
    {
        using var reader = new StreamReader(request.Body, System.Text.Encoding.UTF8);
        var buffer = new char[PersonalApiToolGateway.MaxArgumentCharacters + 1];
        var read = await reader.ReadBlockAsync(buffer.AsMemory(), ct);
        return read > PersonalApiToolGateway.MaxArgumentCharacters ? null : new string(buffer, 0, read);
    }
}
