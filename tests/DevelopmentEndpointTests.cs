using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Nutrition.Tests;

/// <summary>
/// The browser suite's reset and seed endpoints wipe data and mint sessions without a sign-in, so they
/// must not be mapped anywhere but a development host.
/// </summary>
public sealed class DevelopmentEndpointTests
{
    [Theory]
    [InlineData("Development", 2)]
    [InlineData("Staging", 0)]
    [InlineData("Production", 0)]
    public void Reset_and_seed_endpoints_exist_only_in_development(string environment, int expected)
    {
        using var factory = new HostFactory(environment);

        var routes = factory.Services.GetRequiredService<EndpointDataSource>().Endpoints
            .OfType<RouteEndpoint>().Select(endpoint => endpoint.RoutePattern.RawText ?? "").ToList();

        Assert.Contains("/api/auth/me", routes);
        Assert.Equal(expected, routes.Count(route => route.StartsWith("/api/auth/dev-", StringComparison.Ordinal)));
    }

    private sealed class HostFactory(string environment) : WebApplicationFactory<Program>
    {
        private readonly string path = Path.Combine(Path.GetTempPath(), $"nutrition-routes-{Guid.NewGuid():N}.db");

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment(environment);
            // UseSetting, because start-up reads these before the application configuration is added.
            builder.UseSetting("PublicOrigin", "https://nutrition.test");
            builder.UseSetting("Database:SqlitePath", path);
            builder.UseSetting("Database:MigrateOnStartup", "false");
            // Never contacted: nothing here queries, and the port refuses connections at once.
            if (environment != "Development")
                builder.UseSetting("ConnectionStrings:Database", "Host=127.0.0.1;Port=1;Database=none;Username=none;Password=none;Timeout=1");
        }

        protected override void Dispose(bool disposing)
        {
            base.Dispose(disposing);
            if (!disposing) return;
            Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
            if (File.Exists(path)) File.Delete(path);
        }
    }
}
