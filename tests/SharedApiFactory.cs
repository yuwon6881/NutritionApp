using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Nutrition.Api.Data;
using Nutrition.Api.Services;

namespace Nutrition.Tests;

/// <summary>
/// Shared ASP.NET Core test host for endpoint tests using <c>IClassFixture&lt;SharedApiFactory&gt;</c>.
/// Each test creates its own isolated <see cref="AppUser"/> and session cookie so tests share one host
/// boot and SQLite schema without leaking state across accounts.
/// </summary>
public sealed class SharedApiFactory : WebApplicationFactory<Program>
{
    public const string Origin = "https://localhost";
    private readonly string dbPath = Path.Combine(Path.GetTempPath(), $"nutrition-shared-api-{Guid.NewGuid():N}.db");

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Database:SqlitePath"] = dbPath,
            ["PublicOrigin"] = Origin,
            ["Auth:MaxUsers"] = "1000",
            ["Identity:Authority"] = "https://fitness-account.example.invalid",
            ["Identity:ClientId"] = "nutrition-api",
            ["Identity:ClientSecret"] = "test-secret",
            ["Identity:RedirectUri"] = $"{Origin}/api/auth/central/callback",
            ["RateLimits:FoodLookup:PermitLimit"] = "10000",
            ["RateLimits:Coaching:PermitLimit"] = "10000",
            ["RateLimits:Progress:PermitLimit"] = "10000",
            ["RateLimits:Scans:PermitLimit"] = "10000",
            ["RateLimits:DeviceRevocation:PermitLimit"] = "10000"
        }));
    }

    public async Task<(AppUser User, string SessionToken)> SeedUserAndSessionAsync(string namePrefix, DateTime? expiresUtc = null)
    {
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();
        var unique = $"{namePrefix}-{Guid.NewGuid():N}";
        var user = await TestUsers.CreateAsync(db, unique);
        var token = Guid.NewGuid().ToString("N");
        db.Sessions.Add(new Session
        {
            UserId = user.Id,
            Hash = AuthService.Hash(token),
            Expires = expiresUtc ?? DateTime.UtcNow.AddDays(1)
        });
        await db.SaveChangesAsync();
        return (user, token);
    }

    public HttpClient CreateBrowserClient(string? sessionToken = null, bool allowAutoRedirect = false)
    {
        var client = CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = allowAutoRedirect });
        client.DefaultRequestHeaders.Add("X-Nutrition-Request", "1");
        client.DefaultRequestHeaders.Add("Origin", Origin);
        if (!string.IsNullOrEmpty(sessionToken))
            client.DefaultRequestHeaders.Add("Cookie", $"{AuthService.Cookie}={sessionToken}");
        return client;
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (!disposing) return;
        using var conn = new SqliteConnection($"Data Source={dbPath}");
        SqliteConnection.ClearPool(conn);
        foreach (var suffix in new[] { "", "-wal", "-shm" })
        {
            try { if (File.Exists(dbPath + suffix)) File.Delete(dbPath + suffix); } catch { }
        }
    }
}
