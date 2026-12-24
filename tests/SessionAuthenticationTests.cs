using System.Diagnostics.Metrics;
using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Nutrition.Api.Data;
using Nutrition.Api.Services;
using Xunit;

namespace Nutrition.Tests;

[CollectionDefinition("Session authentication", DisableParallelization = true)]
public sealed class SessionAuthenticationCollection { }

[Collection("Session authentication")]
public sealed class SessionAuthenticationTests(SharedApiFactory factory) : IClassFixture<SharedApiFactory>
{
    [Fact]
    public async Task Cached_session_avoids_repeat_lookup_and_logout_invalidates_it()
    {
        var (_, token) = await factory.SeedUserAndSessionAsync("session-cache");

        long commands = 0;
        using var listener = new MeterListener();
        listener.InstrumentPublished = (instrument, meter) =>
        {
            if (instrument.Meter.Name == "Fitness.Nutrition.Database" && instrument.Name == "db.command.count")
                meter.EnableMeasurementEvents(instrument);
        };
        listener.SetMeasurementEventCallback<long>((_, value, _, _) => Interlocked.Add(ref commands, value));
        listener.Start();

        using var client = factory.CreateBrowserClient(token);

        var before = Interlocked.Read(ref commands);
        using (var first = await client.GetAsync("/api/auth/me")) Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        var firstCommands = Interlocked.Read(ref commands) - before;

        before = Interlocked.Read(ref commands);
        using (var cached = await client.GetAsync("/api/auth/me")) Assert.Equal(HttpStatusCode.OK, cached.StatusCode);
        var cachedCommands = Interlocked.Read(ref commands) - before;
        Assert.Equal(2, firstCommands);
        Assert.Equal(1, cachedCommands);

        var memoryCache = factory.Services.GetRequiredService<IMemoryCache>();
        before = Interlocked.Read(ref commands);
        using (var bootstrap = await client.GetAsync("/api/bootstrap")) Assert.Equal(HttpStatusCode.OK, bootstrap.StatusCode);
        var cachedBootstrapCommands = Interlocked.Read(ref commands) - before;
        memoryCache.Remove(AuthService.SessionCacheKey(AuthService.Hash(token)));
        before = Interlocked.Read(ref commands);
        using (var uncachedBootstrap = await client.GetAsync("/api/bootstrap")) Assert.Equal(HttpStatusCode.OK, uncachedBootstrap.StatusCode);
        var uncachedBootstrapCommands = Interlocked.Read(ref commands) - before;
        Assert.Equal(cachedBootstrapCommands + 1, uncachedBootstrapCommands);

        using var logout = await client.PostAsync("/api/auth/logout", null);
        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        using var rejected = await client.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.Unauthorized, rejected.StatusCode);
        Assert.Contains("Your session expired", await rejected.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Bootstrap_retains_goal_history_beyond_the_recent_plan_window()
    {
        var (user, token) = await factory.SeedUserAndSessionAsync("long-goal-history");
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var first = today.AddDays(-100);
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDb>();
            db.CurrentUser = user.Id;
            for (var week = 0; week < 14; week++)
            {
                db.Plans.Add(new AcceptedPlan
                {
                    Id = Guid.NewGuid(), UserId = user.Id, Date = first.AddDays(7 * week), Revision = week + 1,
                    ProfileRevision = week == 0 ? 1 : 2,
                    ResultJson = Json.Write(new { EffectiveGoal = week == 0 ? "lose" : "maintain", Calories = 2000 })
                });
            }
            db.Plans.Add(new AcceptedPlan
            {
                Id = Guid.NewGuid(), UserId = user.Id, Date = first.AddDays(-1), Deleted = true,
                ResultJson = Json.Write(new { EffectiveGoal = "gain", Calories = 2000 })
            });
            db.PhaseDecisions.Add(new PhaseDecision
            {
                Id = Guid.NewGuid(), UserId = user.Id, Date = first.AddDays(6), ProfileRevision = 1, Decision = "completed", Revision = 15
            });
            await db.SaveChangesAsync();
        }

        using var client = factory.CreateBrowserClient(token);
        foreach (var path in new[] { "/api/bootstrap", "/api/state" })
        {
            using var response = await client.GetAsync(path);
            response.EnsureSuccessStatusCode();
            using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            Assert.Equal(12, body.RootElement.GetProperty("plans").GetArrayLength());
            var history = body.RootElement.GetProperty("goalHistory");
            Assert.Equal(14, history.GetArrayLength());
            Assert.Equal("lose", history[0].GetProperty("goal").GetString());
            Assert.Equal(first.AddDays(6).ToString("yyyy-MM-dd"), history[0].GetProperty("completedOn").GetString());
            Assert.Equal(first.AddDays(7).ToString("yyyy-MM-dd"), history[1].GetProperty("date").GetString());
        }
    }

    [Fact]
    public async Task A_cached_session_is_rejected_when_its_expiration_time_passes()
    {
        // Boot the host before the clock starts; a cold start would otherwise use up the session's lifetime.
        using (var warm = factory.CreateBrowserClient())
        using (await warm.GetAsync("/api/auth/me")) { }

        var expires = DateTime.UtcNow.AddSeconds(3);
        var (_, token) = await factory.SeedUserAndSessionAsync("expired-session", expires);
        using var client = factory.CreateBrowserClient(token);
        using (var active = await client.GetAsync("/api/auth/me")) Assert.Equal(HttpStatusCode.OK, active.StatusCode);
        await Task.Delay(expires - DateTime.UtcNow + TimeSpan.FromMilliseconds(100));
        using var expired = await client.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.Unauthorized, expired.StatusCode);
        Assert.Contains("Your session expired", await expired.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Api_auth_errors_are_compressed_with_fastest_provider_levels()
    {
        Assert.Equal(CompressionLevel.Fastest, factory.Services.GetRequiredService<IOptions<GzipCompressionProviderOptions>>().Value.Level);
        Assert.Equal(CompressionLevel.Fastest, factory.Services.GetRequiredService<IOptions<BrotliCompressionProviderOptions>>().Value.Level);

        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.AcceptEncoding.Add(new StringWithQualityHeaderValue("gzip"));
        using var response = await client.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Contains("gzip", response.Content.Headers.ContentEncoding);
    }
}
