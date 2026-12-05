using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Nutrition.Api.Data;
using Nutrition.Api.Services;
using Nutrition.Api.Services.AI.Tools;
using Xunit;

namespace Nutrition.Tests;

/// The executor reports a typed failure, so the gateway never guesses a status from message text.
public sealed class PersonalApiToolGatewayFailureTests
{
    private static async Task<(Microsoft.Data.Sqlite.SqliteConnection Connection, PersonalApiToolGateway Gateway)> Build(params IAiTool[] tools)
    {
        var connection = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        var db = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        db.CurrentUser = (await TestUsers.CreateAsync(db, "alice")).Id;
        var registry = new AiToolRegistry(tools);
        return (connection, new PersonalApiToolGateway(registry, new AiToolExecutor(registry, NullLogger<AiToolExecutor>.Instance), db));
    }

    [Fact]
    public async Task A_result_over_the_budget_is_422_and_a_result_under_it_is_served_whole()
    {
        var (connection, gateway) = await Build(new FakeTool("get_food_log", _ => new string('x', PersonalApiToolGateway.MaxResultCharacters)),
            new FakeTool("get_daily_summary", _ => new string('y', 50_000)));
        await using var _ = connection;

        var tooLarge = await gateway.Run("get_food_log", "{}", default);
        var large = await gateway.Run("get_daily_summary", "{}", default);

        Assert.Equal(422, tooLarge.Status);
        Assert.Contains("message", tooLarge.Json);
        Assert.Equal(200, large.Status);
        Assert.Equal(50_000, JsonNode.Parse(large.Json)!["data"]!.GetValue<string>().Length);
    }

    [Fact]
    public async Task A_tool_that_throws_is_500_without_leaking_the_exception()
    {
        var (connection, gateway) = await Build(new FakeTool("get_daily_summary", _ => throw new InvalidOperationException("secret detail")));
        await using var _ = connection;

        var result = await gateway.Run("get_daily_summary", "{}", default);

        Assert.Equal(500, result.Status);
        Assert.DoesNotContain("secret detail", result.Json);
    }

    [Fact]
    public async Task A_tool_argument_error_is_400_and_a_registered_but_unlisted_tool_is_404()
    {
        var (connection, gateway) = await Build(
            new FakeTool("get_daily_summary", _ => throw new AiToolArgumentException("days must be between 1 and 30.")),
            new FakeTool("get_steps", _ => "never"));
        await using var _ = connection;

        var invalid = await gateway.Run("get_daily_summary", "{}", default);
        var excluded = await gateway.Run("get_steps", "{}", default);

        Assert.Equal(400, invalid.Status);
        Assert.Equal("days must be between 1 and 30.", JsonDocument.Parse(invalid.Json).RootElement.GetProperty("message").GetString());
        Assert.Equal(404, excluded.Status);
    }

    private sealed class FakeTool(string name, Func<AiToolArgs, object> produce) : IAiTool
    {
        public string Name => name;
        public string Description => "Test";
        public JsonObject ParametersSchema => new() { ["type"] = "object" };
        public string ProgressLabel(AiToolArgs args) => "Checking";
        public Task<AiToolResult> ExecuteAsync(AiToolArgs args, AiToolContext context, CancellationToken ct) =>
            Task.FromResult(AiToolResult.Of(produce(args)));
    }
}
