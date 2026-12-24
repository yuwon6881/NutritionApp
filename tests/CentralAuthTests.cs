using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;
using Nutrition.Api.Endpoints;
using Nutrition.Api.Services;
using Xunit;

namespace Nutrition.Tests;

public sealed class CentralAuthTests(SharedApiFactory sharedFactory) : IClassFixture<SharedApiFactory>, IAsyncLifetime
{
    private readonly SqliteConnection connection = new("Data Source=:memory:");
    private AppDb db = null!;

    public async Task InitializeAsync()
    {
        await connection.OpenAsync();
        db = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
    }

    public async Task DisposeAsync()
    {
        await db.DisposeAsync();
        await connection.DisposeAsync();
    }

    [Fact]
    public async Task Central_callback_provisions_unknown_subject_and_reuses_without_duplicating()
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Auth:MaxUsers"] = "2"
        }).Build();

        var user1 = await CentralAuthEndpoints.ProvisionOrGetUser(db, config, "sub_123", "Alice", default);
        Assert.NotNull(user1);
        Assert.Equal("Alice", user1.DisplayName);
        Assert.Equal("sub_123", user1.IdentitySubject);
        Assert.Equal(1, await db.Users.CountAsync());

        var user2 = await CentralAuthEndpoints.ProvisionOrGetUser(db, config, "sub_123", "Alice In Wonderland", default);
        Assert.Equal(user1.Id, user2.Id);
        Assert.Equal("Alice In Wonderland", user2.DisplayName);
        Assert.Equal(1, await db.Users.CountAsync());
    }

    [Fact]
    public async Task ProvisionOrGetUser_truncates_display_name_over_120_characters()
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Auth:MaxUsers"] = "2"
        }).Build();

        var longName = new string('A', 150);
        var user = await CentralAuthEndpoints.ProvisionOrGetUser(db, config, "sub_trunc", longName, default);
        Assert.NotNull(user);
        Assert.Equal(120, user.DisplayName.Length);
        Assert.Equal(new string('A', 120), user.DisplayName);
    }

    [Fact]
    public async Task Provisioning_past_max_users_returns_403()
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Auth:MaxUsers"] = "2"
        }).Build();

        await CentralAuthEndpoints.ProvisionOrGetUser(db, config, "sub_1", "User 1", default);
        await CentralAuthEndpoints.ProvisionOrGetUser(db, config, "sub_2", "User 2", default);

        var ex = await Assert.ThrowsAsync<DomainException>(() =>
            CentralAuthEndpoints.ProvisionOrGetUser(db, config, "sub_3", "User 3", default));
        Assert.Equal(403, ex.Status);
        Assert.Contains("Registration is closed", ex.Message);
    }

    [Fact]
    public async Task One_account_limit_blocks_new_subjects_but_preserves_existing_sign_in()
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Auth:MaxUsers"] = "1"
        }).Build();
        var existing = await CentralAuthEndpoints.ProvisionOrGetUser(db, config, "owner", "Owner", default);
        var denied = await Assert.ThrowsAsync<DomainException>(() =>
            CentralAuthEndpoints.ProvisionOrGetUser(db, config, "another", "Another", default));
        Assert.Equal(403, denied.Status);
        Assert.Contains("Registration is closed", denied.Message);
        var returning = await CentralAuthEndpoints.ProvisionOrGetUser(db, config, "owner", "Updated owner", default);
        Assert.Equal(existing.Id, returning.Id);
        Assert.Equal("Updated owner", returning.DisplayName);
        Assert.Equal(1, await db.Users.CountAsync());
    }

    [Fact]
    public async Task Late_consent_callback_cannot_overwrite_a_completed_disconnect()
    {
        var user = new AppUser { Id = Guid.NewGuid(), DisplayName = "Alice", IdentitySubject = "sub_callback_race" };
        var oldConnectionId = Guid.NewGuid();
        db.CurrentUser = user.Id;
        db.Users.Add(user);
        db.IntegrationGrants.Add(new IntegrationGrant
        {
            Id = Guid.NewGuid(),
            UserId = user.Id,
            Peer = "workout",
            Status = "active",
            CentralConnectionId = oldConnectionId,
            CentralGeneration = 1,
            Revision = 4
        });
        await db.SaveChangesAsync();
        var flowRevision = await db.IntegrationGrants.Select(x => x.Revision).SingleAsync();

        await using (var disconnectDb = new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options)
        { CurrentUser = user.Id })
        {
            var grant = await disconnectDb.IntegrationGrants.SingleAsync(x => x.Peer == "workout");
            grant.Status = "revoked";
            grant.RevokedAt = DateTime.UtcNow;
            grant.Revision++;
            await disconnectDb.SaveChangesAsync();
        }

        db.ChangeTracker.Clear();
        var error = await Assert.ThrowsAsync<DomainException>(() => CentralAuthEndpoints.ActivateConnectionGrant(
            db, user.Id, flowRevision, Guid.NewGuid(), 2, default));

        Assert.Equal(409, error.Status);
        var saved = await db.IntegrationGrants.AsNoTracking().SingleAsync(x => x.Peer == "workout");
        Assert.Equal("revoked", saved.Status);
        Assert.Equal(oldConnectionId, saved.CentralConnectionId);
        Assert.Equal(1, saved.CentralGeneration);
    }

    [Fact]
    public void Settings_throws_503_when_client_secret_is_placeholder_outside_development()
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Identity:Authority"] = "https://fitness-account.example.invalid",
            ["Identity:ClientId"] = "nutrition-api",
            ["Identity:ClientSecret"] = "replace-in-secret-manager",
            ["Identity:RedirectUri"] = "https://nutrition-diary-app.vercel.app/api/auth/central/callback"
        }).Build();

        var env = new TestHostEnvironment("Production");
        var ex = Assert.Throws<DomainException>(() => CentralAuthEndpoints.Settings(config, env));
        Assert.Equal(503, ex.Status);
        Assert.Contains("secret is not configured", ex.Message);
    }

    [Theory]
    [InlineData("light", "light")]
    [InlineData("dark", "dark")]
    [InlineData("sepia", null)]
    public async Task Central_start_forwards_only_supported_presentation_themes(string requestedTheme, string? expectedTheme)
    {
        using var client = sharedFactory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
        var response = await client.GetAsync($"/api/auth/central/start?theme={Uri.EscapeDataString(requestedTheme)}");
        Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
        var query = Microsoft.AspNetCore.WebUtilities.QueryHelpers.ParseQuery(response.Headers.Location!.Query);
        Assert.Equal(expectedTheme, query.TryGetValue("theme", out var forwarded) ? forwarded.ToString() : null);
        Assert.Equal("S256", query["code_challenge_method"]);
    }

    [Fact]
    public async Task Legacy_password_routes_stay_removed()
    {
        using var anonymous = sharedFactory.CreateBrowserClient();
        var (_, token) = await sharedFactory.SeedUserAndSessionAsync("legacy-routes");
        using var signedIn = sharedFactory.CreateBrowserClient(token);
        foreach (var route in new[] { "/api/auth/register", "/api/auth/login" })
        {
            var body = new { username = "test", password = "password123456" };
            // Off the anonymous allowlist, so signed-out callers never reach routing.
            using var rejected = await anonymous.PostAsJsonAsync(route, body);
            Assert.True(rejected.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Unauthorized, $"{route}: {rejected.StatusCode}");
            // A valid session proves the endpoint itself is gone, not merely protected.
            using var missing = await signedIn.PostAsJsonAsync(route, body);
            Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        }
    }

    [Fact]
    public async Task Concurrent_first_sign_ins_respect_the_account_cap_and_duplicate_callbacks_share_one_user()
    {
        var path = Path.Combine(Path.GetTempPath(), $"nutrition-auth-{Guid.NewGuid():N}.db");
        var options = new DbContextOptionsBuilder<AppDb>().UseSqlite($"Data Source={path};Pooling=False").Options;
        try
        {
            await using (var setup = new AppDb(options)) await setup.Database.EnsureCreatedAsync();
            var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["Auth:MaxUsers"] = "1" }).Build();
            async Task<(Guid? Id, int? Status)> Callback(string subject)
            {
                await using var context = new AppDb(options);
                try { return ((await CentralAuthEndpoints.ProvisionOrGetUser(context, config, subject, "Name", default)).Id, null); }
                catch (DomainException ex) { return (null, ex.Status); }
            }

            var results = await Task.WhenAll(Callback("same"), Callback("same"), Callback("other"), Callback("another"));

            await using var verify = new AppDb(options);
            Assert.Equal(1, await verify.Users.IgnoreQueryFilters().CountAsync());
            var created = await verify.Users.IgnoreQueryFilters().SingleAsync();
            Assert.All(results.Where(r => r.Id is not null), r => Assert.Equal(created.Id, r.Id));
            Assert.All(results.Where(r => r.Id is null), r => Assert.Equal(403, r.Status));
        }
        finally
        {
            foreach (var file in new[] { path, path + "-wal", path + "-shm" }) if (File.Exists(file)) File.Delete(file);
        }
    }

    private sealed class TestHostEnvironment(string environmentName) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = environmentName;
        public string ApplicationName { get; set; } = "Test";
        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;
        public IFileProvider ContentRootFileProvider { get; set; } = null!;
    }
}
