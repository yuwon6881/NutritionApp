using System.Net;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Nutrition.Api.Data;
using Xunit;

namespace Nutrition.Tests;

public sealed class NutritionPushEndpointTests(SharedApiFactory factory) : IClassFixture<SharedApiFactory>
{
    [Fact]
    public async Task Delete_subscription_accepts_the_exact_token_and_preserves_refreshed_tokens()
    {
        var (user, session) = await factory.SeedUserAndSessionAsync("push-endpoint");
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();
        db.CurrentUser = user.Id;
        db.NutritionPushSubscriptions.Add(new NutritionPushSubscription
        {
            UserId = user.Id,
            DeviceId = "device-a",
            FcmToken = "current-token",
            CreatedAt = DateTime.UtcNow,
            UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        using var client = factory.CreateBrowserClient(session);

        using var staleRequest = new HttpRequestMessage(HttpMethod.Delete, "/api/notifications/subscriptions/device-a")
        {
            Content = JsonContent.Create(new { fcmToken = "stale-token" })
        };
        Assert.Equal(HttpStatusCode.NoContent, (await client.SendAsync(staleRequest)).StatusCode);
        db.ChangeTracker.Clear();
        Assert.Equal("current-token", await db.NutritionPushSubscriptions.Select(item => item.FcmToken).SingleAsync());

        using var currentRequest = new HttpRequestMessage(HttpMethod.Delete, "/api/notifications/subscriptions/device-a")
        {
            Content = JsonContent.Create(new { fcmToken = "current-token" })
        };
        Assert.Equal(HttpStatusCode.NoContent, (await client.SendAsync(currentRequest)).StatusCode);
        db.ChangeTracker.Clear();
        Assert.Empty(await db.NutritionPushSubscriptions.ToListAsync());
    }

    [Fact]
    public async Task Revoke_capability_removes_exact_subscription_without_session()
    {
        var (user, _) = await factory.SeedUserAndSessionAsync("push-revoke-user");
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();
        db.CurrentUser = user.Id;
        db.NutritionPushSubscriptions.Add(new NutritionPushSubscription
        {
            UserId = user.Id,
            DeviceId = "device-signed-out",
            FcmToken = "token-to-revoke",
            CreatedAt = DateTime.UtcNow,
            UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        using var client = factory.CreateBrowserClient();
        var payload = new { userId = user.Id, deviceId = "device-signed-out", fcmToken = "token-to-revoke" };
        using var response = await client.PostAsJsonAsync("/api/notifications/subscriptions/revoke", payload);
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);

        db.ChangeTracker.Clear();
        Assert.Empty(await db.NutritionPushSubscriptions.ToListAsync());
    }

    [Fact]
    public async Task Revoke_capability_is_idempotent_and_ignores_mismatches()
    {
        var (user, _) = await factory.SeedUserAndSessionAsync("push-revoke-mismatch");
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();
        db.CurrentUser = user.Id;
        db.NutritionPushSubscriptions.Add(new NutritionPushSubscription
        {
            UserId = user.Id,
            DeviceId = "device-preserved",
            FcmToken = "active-fcm-token",
            CreatedAt = DateTime.UtcNow,
            UpdatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();

        using var client = factory.CreateBrowserClient();

        using var wrongTokenResp = await client.PostAsJsonAsync("/api/notifications/subscriptions/revoke",
            new { userId = user.Id, deviceId = "device-preserved", fcmToken = "mismatched-token" });
        Assert.Equal(HttpStatusCode.NoContent, wrongTokenResp.StatusCode);

        using var wrongUserResp = await client.PostAsJsonAsync("/api/notifications/subscriptions/revoke",
            new { userId = Guid.NewGuid(), deviceId = "device-preserved", fcmToken = "active-fcm-token" });
        Assert.Equal(HttpStatusCode.NoContent, wrongUserResp.StatusCode);

        db.ChangeTracker.Clear();
        var remaining = await db.NutritionPushSubscriptions.SingleAsync();
        Assert.Equal("active-fcm-token", remaining.FcmToken);
        Assert.Equal("device-preserved", remaining.DeviceId);
    }

    [Fact]
    public async Task Revoke_capability_enforces_origin_and_nutrition_header()
    {
        using var client = factory.CreateClient(new Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
        var payload = new { userId = Guid.NewGuid(), deviceId = "device-1", fcmToken = "token-1" };

        using var noHeaders = await client.PostAsJsonAsync("/api/notifications/subscriptions/revoke", payload);
        Assert.Equal(HttpStatusCode.Forbidden, noHeaders.StatusCode);

        using var wrongOriginReq = new HttpRequestMessage(HttpMethod.Post, "/api/notifications/subscriptions/revoke")
        {
            Content = JsonContent.Create(payload)
        };
        wrongOriginReq.Headers.Add("Origin", "https://evil.com");
        wrongOriginReq.Headers.Add("X-Nutrition-Request", "1");
        using var wrongOriginResp = await client.SendAsync(wrongOriginReq);
        Assert.Equal(HttpStatusCode.Forbidden, wrongOriginResp.StatusCode);
    }
}
