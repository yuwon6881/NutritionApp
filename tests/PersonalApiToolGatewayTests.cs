using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Nutrition.Api.Data;
using Nutrition.Api.Endpoints;
using Nutrition.Api.Services;
using Nutrition.Api.Services.AI;
using Nutrition.Api.Services.AI.Tools;
using Xunit;

namespace Nutrition.Tests;

public sealed class PersonalApiToolGatewayTests : IAsyncLifetime
{
    private const string Tools = "/api/personal-api/tools";
    private const string GoldenFile = "fixtures/personal-api-tools.golden.json";
    private readonly string file = Path.Combine(Path.GetTempPath(), $"personal-tools-{Guid.NewGuid():N}.db");
    private WebApplicationFactory<Program> factory = null!;
    private HttpClient browser = null!;
    private HttpClient agent = null!;
    private Guid userId;

    public async Task InitializeAsync()
    {
        factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Development");
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Database:SqlitePath"] = file,
                ["PublicOrigin"] = "https://localhost"
            }));
        });
        var session = await PersonalApiTokensTests.SeedSession(factory, "alice");
        browser = PersonalApiTokensTests.Browser(factory, session);
        using var created = await browser.PostAsJsonAsync("/api/personal-api-tokens", new { name = "Agent", expiresInDays = 30 });
        var secret = (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("secret").GetString()!;
        agent = factory.CreateClient();
        agent.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", secret);
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();
        userId = await db.Users.Where(x => x.DisplayName == "alice").Select(x => x.Id).SingleAsync();
        db.CurrentUser = userId;
        db.Entries.AddRange(
            new DiaryEntry { Id = Guid.NewGuid(), UserId = userId, Date = new DateOnly(2026, 1, 5), Name = "Oats", Calories = 350, Protein = 12, Carbs = 60, Fat = 6 },
            new DiaryEntry { Id = Guid.NewGuid(), UserId = userId, Date = new DateOnly(2026, 1, 5), Name = "Eggs", Calories = 150, Protein = 12, Carbs = 1, Fat = 10 });
        await db.SaveChangesAsync();
    }

    public Task DisposeAsync()
    {
        browser.Dispose();
        agent.Dispose();
        factory.Dispose();
        using var connection = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=" + file);
        Microsoft.Data.Sqlite.SqliteConnection.ClearPool(connection);
        File.Delete(file);
        return Task.CompletedTask;
    }

    private static StringContent Json(string body) => new(body, Encoding.UTF8, "application/json");

    [Fact]
    public async Task List_returns_exactly_the_allowlist_with_the_version_header()
    {
        using var response = await agent.GetAsync(Tools);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore);
        Assert.Equal("1", response.Headers.GetValues("X-Personal-Api-Tools-Version").Single());
        var body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(1, body.GetProperty("version").GetInt32());
        var names = body.GetProperty("tools").EnumerateArray().Select(t => t.GetProperty("name").GetString()!).ToList();
        Assert.Equal(PersonalApiToolGateway.Allowed.OrderBy(n => n, StringComparer.Ordinal), names);
        Assert.All(PersonalApiToolGateway.Excluded.Keys, excluded => Assert.DoesNotContain(excluded, names));
        Assert.All(body.GetProperty("tools").EnumerateArray(), tool =>
        {
            Assert.False(string.IsNullOrWhiteSpace(tool.GetProperty("description").GetString()));
            Assert.Equal("object", tool.GetProperty("parameters").GetProperty("type").GetString());
        });
    }

    [Fact]
    public async Task Run_returns_what_a_direct_tool_call_returns()
    {
        using var response = await agent.PostAsync($"{Tools}/get_daily_summary", Json("{\"date\":\"2026-01-05\"}"));
        var text = await response.Content.ReadAsStringAsync();
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("1", response.Headers.GetValues("X-Personal-Api-Tools-Version").Single());
        Assert.True(response.Headers.CacheControl?.NoStore);

        using var scope = factory.Services.CreateScope();
        scope.ServiceProvider.GetRequiredService<AppDb>().CurrentUser = userId;
        var context = new AiToolContext("kcal", "kg", DateOnly.FromDateTime(DateTime.UtcNow));
        var direct = await scope.ServiceProvider.GetRequiredService<AiToolExecutor>()
            .ExecuteAsync(new AiFunctionCall("c", "get_daily_summary", "{\"date\":\"2026-01-05\"}"), context, default);
        Assert.True(direct.Succeeded);
        Assert.True(JsonNode.DeepEquals(JsonNode.Parse(direct.Output), JsonNode.Parse(text)));
        var day = JsonNode.Parse(text)!["data"]!["days"]![0]!;
        Assert.Equal(500, day["calories"]!.GetValue<double>());
        Assert.Equal(2, day["entryCount"]!.GetValue<int>());
    }

    [Fact]
    public async Task An_empty_body_means_no_arguments()
    {
        using var response = await agent.PostAsync($"{Tools}/get_weight_trend", new ByteArrayContent([]));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True((await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("ok").GetBoolean());
    }

    [Fact]
    public async Task A_cookie_session_is_refused_on_both_routes()
    {
        using var list = await browser.GetAsync(Tools);
        using var run = await browser.PostAsync($"{Tools}/get_daily_summary", Json("{}"));
        Assert.Equal(HttpStatusCode.Forbidden, list.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, run.StatusCode);
        Assert.False(string.IsNullOrEmpty((await run.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("message").GetString()));
    }

    [Fact]
    public async Task Unknown_and_excluded_tools_are_404()
    {
        foreach (var name in new[] { "nope", "get_steps", "get_workout_summary" })
        {
            using var response = await agent.PostAsync($"{Tools}/{name}", Json("{}"));
            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
            Assert.False(string.IsNullOrEmpty((await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("message").GetString()));
        }
    }

    [Theory]
    [InlineData("{\"days\":\"many\"}")]
    [InlineData("{\"days\":999}")]
    [InlineData("{not json")]
    [InlineData("[1]")]
    public async Task Invalid_arguments_are_400(string body)
    {
        using var response = await agent.PostAsync($"{Tools}/get_daily_summary", Json(body));
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.False(string.IsNullOrEmpty((await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("message").GetString()));
    }

    [Fact]
    public async Task Oversized_arguments_are_400()
    {
        var padding = new string('x', PersonalApiToolGateway.MaxArgumentCharacters + 1);
        using var response = await agent.PostAsync($"{Tools}/search_food_database", Json($"{{\"query\":\"{padding}\"}}"));
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task A_token_cannot_reach_Ask_AI_or_any_unmarked_operation()
    {
        var requests = new (HttpMethod Method, string Path)[]
        {
            (HttpMethod.Get, "/api/ai/conversation"),
            (HttpMethod.Post, "/api/ai/chat"),
            (HttpMethod.Post, "/api/ai/chat/stream"),
            (HttpMethod.Delete, "/api/ai/conversation"),
            (HttpMethod.Post, $"/api/ai/action-batches/{Guid.NewGuid()}/resolve"),
            (HttpMethod.Post, "/api/sync"),
            (HttpMethod.Post, "/api/personal-api/daily-totals"),
            (HttpMethod.Post, Tools),
            (HttpMethod.Delete, $"{Tools}/get_daily_summary"),
            (HttpMethod.Put, $"{Tools}/get_daily_summary"),
            (HttpMethod.Head, Tools),
            (HttpMethod.Get, "/api/personal-api-tokens")
        };
        foreach (var (method, path) in requests)
        {
            using var request = new HttpRequestMessage(method, path);
            if (method != HttpMethod.Get && method != HttpMethod.Head) request.Content = Json("{}");
            using var response = await agent.SendAsync(request);
            Assert.True(response.StatusCode == HttpStatusCode.Forbidden, $"{method} {path} returned {response.StatusCode}");
        }
    }

    [Fact]
    public async Task The_spec_documents_exactly_the_token_routes_and_the_gateway()
    {
        var spec = await agent.GetFromJsonAsync<JsonElement>("/api/personal-api/openapi.json");
        var documented = spec.GetProperty("paths").EnumerateObject()
            .SelectMany(route => route.Value.EnumerateObject().Select(operation => $"{operation.Name.ToUpperInvariant()} {route.Name}"))
            .Order().ToList();
        var marked = factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>()
            .Where(PersonalApiTokenEndpoints.IsPersonalTokenRoute)
            .SelectMany(endpoint => endpoint.Metadata.GetMetadata<HttpMethodMetadata>()!.HttpMethods
                .Select(method => $"{method} {endpoint.RoutePattern.RawText!.TrimEnd('/')}"))
            .Order().ToList();
        Assert.Equal(marked, documented);
        Assert.Contains($"POST {Tools}/{{name}}", documented);
        Assert.Contains($"GET {Tools}", documented);
        // POST is admitted for the gateway run route only.
        Assert.Single(documented, entry => !entry.StartsWith("GET ", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Exposed_tool_names_and_parameter_schemas_match_the_golden_file()
    {
        var listed = await agent.GetFromJsonAsync<JsonNode>(Tools);
        // Descriptions (tool and property) are tuned for prompts, so only names and parameter shapes are contract.
        var actual = new JsonArray(listed!["tools"]!.AsArray().Select(tool =>
            (JsonNode)new JsonObject { ["name"] = tool!["name"]!.DeepClone(), ["parameters"] = WithoutDescriptions(tool["parameters"]!) }).ToArray());
        if (Environment.GetEnvironmentVariable("PERSONAL_API_UPDATE_GOLDEN") == "1")
        {
            var source = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", GoldenFile));
            await File.WriteAllTextAsync(source, actual.ToJsonString(new JsonSerializerOptions { WriteIndented = true }) + "\n");
        }
        var expected = JsonNode.Parse(await File.ReadAllTextAsync(Path.Combine(AppContext.BaseDirectory, GoldenFile)));
        Assert.True(JsonNode.DeepEquals(expected, actual),
            "A tool's name or parameter schema changed. Update tests/" + GoldenFile + " deliberately (PERSONAL_API_UPDATE_GOLDEN=1) and consider the gateway version.");
    }

    [Fact]
    public void Every_registered_tool_is_allowed_or_excluded_with_a_reason()
    {
        using var scope = factory.Services.CreateScope();
        var registered = scope.ServiceProvider.GetRequiredService<AiToolRegistry>().Tools.Select(t => t.Name).ToHashSet();
        var decided = PersonalApiToolGateway.Allowed.Concat(PersonalApiToolGateway.Excluded.Keys).ToList();
        Assert.Equal(decided.Count, decided.Distinct().Count());
        Assert.Equal(registered.Order(), decided.Order());
        Assert.All(PersonalApiToolGateway.Excluded.Values, reason => Assert.False(string.IsNullOrWhiteSpace(reason)));
    }

    private static JsonNode WithoutDescriptions(JsonNode node) => node switch
    {
        JsonObject obj => new JsonObject(obj.Where(p => p.Key != "description")
            .Select(p => KeyValuePair.Create(p.Key, p.Value is null ? null : WithoutDescriptions(p.Value)))),
        JsonArray array => new JsonArray(array.Select(item => item is null ? null : WithoutDescriptions(item)).ToArray()),
        _ => node.DeepClone()
    };
}
