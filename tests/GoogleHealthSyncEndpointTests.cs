using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace Nutrition.Tests;

public sealed class GoogleHealthSyncEndpointTests(GoogleHealthSyncEndpointTests.TestFactory factory) : IClassFixture<GoogleHealthSyncEndpointTests.TestFactory>
{
    private const string Token = "scheduler-token";

    [Theory]
    [InlineData(null)]
    [InlineData("wrong-token")]
    public async Task Scheduled_sync_rejects_callers_without_the_scheduler_token(string? presented)
    {
        using var response = await Post(presented);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Scheduled_sync_runs_every_outbound_queue()
    {
        using var response = await Post(Token);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement;
        foreach (var queue in new[] { "weight", "nutrition", "bodyFat" })
            Assert.Equal(0, body.GetProperty(queue).GetProperty("processed").GetInt32());
    }

    private async Task<HttpResponseMessage> Post(string? presented)
    {
        using var client = factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
        using var request = new HttpRequestMessage(HttpMethod.Post, "/internal/google-health-sync");
        if (presented is not null) request.Headers.Add("X-Cleanup-Token", presented);
        return await client.SendAsync(request);
    }

    public sealed class TestFactory : WebApplicationFactory<Program>
    {
        private readonly string dbPath = Path.Combine(Path.GetTempPath(), $"nutrition-gh-sync-{Guid.NewGuid():N}.db");

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Development");
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Database:SqlitePath"] = dbPath,
                ["PublicOrigin"] = "https://localhost",
                ["Cleanup:Token"] = Token
            }));
        }

        protected override void Dispose(bool disposing)
        {
            base.Dispose(disposing);
            if (!disposing) return;
            using var conn = new SqliteConnection($"Data Source={dbPath}");
            SqliteConnection.ClearPool(conn);
            foreach (var suffix in new[] { "", "-wal", "-shm" })
                try { if (File.Exists(dbPath + suffix)) File.Delete(dbPath + suffix); } catch { }
        }
    }
}
