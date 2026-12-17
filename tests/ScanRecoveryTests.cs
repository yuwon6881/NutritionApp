using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Nutrition.Api.Data;
using Nutrition.Api.Endpoints;
using Nutrition.Api.Services;
using Xunit;

namespace Nutrition.Tests;

public sealed class ScanRecoveryTests
{
    [Theory]
    [InlineData("photo", true)]
    [InlineData("label", null)]
    [InlineData("description", true)]
    [InlineData("description", null)]
    [InlineData("photo", null, true)]
    public async Task The_submit_path_returns_opted_in_text_directly_and_preserves_background_compatibility(string mode, bool? inline, bool useFallback = false)
    {
        await using var database = new SqliteConnection("Data Source=:memory:");
        await database.OpenAsync();
        var options = new DbContextOptionsBuilder<AppDb>().UseSqlite(database).Options;
        var scanId = Guid.NewGuid();
        var photo = new byte[] { 0xff, 0xd8, 0xff, 0x00 };
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["ScanStorage:Bucket"] = "scan-test", ["OpenAi:ApiKey"] = "scan-test"
        }).Build();
        var photoDeleted = false;
        var pushes = new RecordingPushSender();
        using var storeHttp = new HttpClient(new Stub(request => request.Method switch
        {
            var method when method == HttpMethod.Post => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("{}") },
            var method when method == HttpMethod.Get && request.RequestUri!.Query == "?alt=media"
                => new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(photo) },
            var method when method == HttpMethod.Get => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("""{"generation":"1"}""") },
            _ => Deleted()
        }));
        HttpResponseMessage Deleted() { photoDeleted = true; return new HttpResponseMessage(HttpStatusCode.NoContent); }
        var calls = 0;
        using var providerHttp = new HttpClient(new Stub(_ =>
        {
            calls++;
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("""
                {"status":"completed","output":[{"content":[{"type":"output_text","text":"{\"foods\":[],\"questions\":[],\"explanation\":\"No food in this fixture.\"}"}]}]}
                """) };
        }));
        using var cache = new MemoryCache(new MemoryCacheOptions());
        ScanService Service(AppDb db)
        {
            var images = new TemporaryImageStore(storeHttp, config, _ => Task.FromResult("token"));
            return new ScanService(db, images, new NutritionAi(providerHttp, config), new StorageService(db, cache, images), NullLogger<ScanService>.Instance);
        }
        using var scopes = new ServiceCollection()
            .AddScoped(_ => new AppDb(options))
            .AddScoped(services => Service(services.GetRequiredService<AppDb>()))
            .AddScoped(services => Notifier(services.GetRequiredService<AppDb>()))
            .BuildServiceProvider();
        ScanReadyNotifier Notifier(AppDb db) => new(db, pushes, NullLogger<ScanReadyNotifier>.Instance);
        var queue = new ScanQueue { Available = !useFallback };
        var host = new RunningHost();
        var textOnly = mode == "description";
        var inlineDescription = textOnly && inline == true;

        Guid userId;
        await using (var client = new AppDb(options))
        {
            await client.Database.EnsureCreatedAsync();
            userId = (await TestUsers.CreateAsync(client)).Id;
            client.CurrentUser = userId;
            foreach (var device in new[] { "this-phone", "other-laptop" })
                client.NutritionPushSubscriptions.Add(new NutritionPushSubscription { UserId = userId, DeviceId = device, FcmToken = device + "-token", Platform = "android" });
            await client.SaveChangesAsync();
            var input = new ScanInput(scanId, mode, "One egg", textOnly ? null : Convert.ToBase64String(photo));
            var job = await FoodScanEndpoints.SubmitAsync(input, Service(client), queue, scopes.GetRequiredService<IServiceScopeFactory>(), host, inline, "this-phone");
            Assert.Equal(inlineDescription ? "complete" : "queued", job.Status);
            Assert.Equal(!inlineDescription && !useFallback, job.Background);
            Assert.Equal(inlineDescription ? 1 : 0, calls);
            Assert.Equal(inlineDescription ? 0 : 1, queue.Submissions);
        }

        if (useFallback)
        {
            var builder = WebApplication.CreateBuilder();
            builder.WebHost.UseTestServer();
            builder.Services.AddScoped(_ => new AppDb(options) { CurrentUser = userId });
            builder.Services.AddScoped(services => Service(services.GetRequiredService<AppDb>()));
            builder.Services.AddScoped(services => Notifier(services.GetRequiredService<AppDb>()));
            builder.Services.AddSingleton<IFoodScanQueue>(queue);
            await using var app = builder.Build();
            app.MapFoodScans();
            await app.StartAsync();
            using var client = app.GetTestClient();
            using var response = await client.PostAsJsonAsync($"/api/scans/{scanId}/process", new { });
            response.EnsureSuccessStatusCode();
            Assert.Equal("complete", (await response.Content.ReadFromJsonAsync<FoodScanEndpoints.ScanView>())!.Status);
            Assert.Equal("this-phone-token", Assert.Single(pushes.Sent).Token);
        }

        await using (var worker = new AppDb(options))
        {
            var wrongAccount = await FoodScanEndpoints.RunAsync(new(Guid.NewGuid(), scanId), worker, Service(worker), Notifier(worker), default);
            Assert.Equal(204, Assert.IsAssignableFrom<IStatusCodeHttpResult>(wrongAccount).StatusCode);
            Assert.Equal(inlineDescription || useFallback ? 1 : 0, calls);
            for (var delivery = 0; delivery < 2; delivery++)
            {
                var response = await FoodScanEndpoints.RunAsync(new(userId, scanId), worker, Service(worker), Notifier(worker), default);
                Assert.Equal(204, Assert.IsAssignableFrom<IStatusCodeHttpResult>(response).StatusCode);
            }
        }

        await using var reopened = new AppDb(options) { CurrentUser = userId };
        var saved = await reopened.Scans.SingleAsync();
        Assert.Equal("complete", saved.Status);
        Assert.Contains("No food in this fixture.", saved.ResultJson);
        Assert.Null(saved.ObjectPath);
        Assert.Equal(1, calls);
        Assert.Equal(!textOnly, photoDeleted);
        Assert.Equal(1, (await reopened.Usage.SingleAsync()).Requests);
        // Only the device that started the scan hears about it, once, however often the task is delivered.
        var (token, push) = Assert.Single(pushes.Sent);
        Assert.Equal("this-phone-token", token);
        Assert.Equal("/food-log", push.Route);
        Assert.Equal(NutritionPushKinds.FoodEstimate, push.Kind);
        Assert.DoesNotContain("egg", push.Title + push.Body, StringComparison.OrdinalIgnoreCase);
        Assert.Null(saved.NotifyDeviceId);
    }

    [Fact]
    public async Task Only_a_finished_scan_that_asked_for_it_is_notified_and_a_push_failure_never_escapes()
    {
        await using var database = new SqliteConnection("Data Source=:memory:");
        await database.OpenAsync();
        var options = new DbContextOptionsBuilder<AppDb>().UseSqlite(database).Options;
        await using var db = new AppDb(options);
        await db.Database.EnsureCreatedAsync();
        var userId = (await TestUsers.CreateAsync(db)).Id;
        db.CurrentUser = userId;
        db.NutritionPushSubscriptions.Add(new NutritionPushSubscription { UserId = userId, DeviceId = "phone", FcmToken = "token" });
        ScanJob Scan(string status, string? device) => new() { Id = Guid.NewGuid(), UserId = userId, RequestHash = "hash", Status = status, NotifyDeviceId = device };
        var running = Scan("processing", "phone");
        var silent = Scan("complete", null);
        var unsubscribed = Scan("complete", "gone");
        var failed = Scan("failed", "phone");
        var stale = Scan("complete", "phone");
        db.Scans.AddRange(running, silent, unsubscribed, failed, stale);
        await db.SaveChangesAsync();
        var pushes = new RecordingPushSender();
        var notifier = new ScanReadyNotifier(db, pushes, NullLogger<ScanReadyNotifier>.Instance);

        foreach (var scan in new[] { running, silent, unsubscribed }) await notifier.NotifyAsync(userId, scan.Id, default);
        Assert.Empty(pushes.Sent);

        pushes.Failure = new HttpRequestException("offline");
        await notifier.NotifyAsync(userId, failed.Id, default);
        Assert.Equal("Food estimate finished", Assert.Single(pushes.Sent).Content.Title);

        pushes.Failure = null;
        pushes.Status = NutritionPushSendStatus.InvalidOrUnregistered;
        await notifier.NotifyAsync(userId, stale.Id, default);
        Assert.Empty(await db.NutritionPushSubscriptions.AsNoTracking().ToListAsync());
    }

    private sealed class RecordingPushSender : INutritionPushSender
    {
        public List<(string Token, NutritionPushContent Content)> Sent { get; } = [];
        public Exception? Failure { get; set; }
        public NutritionPushSendStatus Status { get; set; } = NutritionPushSendStatus.Sent;

        public Task<NutritionPushSendResult> SendAsync(string token, NutritionPushContent content, CancellationToken ct)
        {
            Sent.Add((token, content));
            return Failure is null ? Task.FromResult(new NutritionPushSendResult(Status)) : Task.FromException<NutritionPushSendResult>(Failure);
        }
    }

    [Fact]
    public void OnlyTheSameFailedUploadCanRetryWithoutCreatingAnotherScan()
    {
        var requestHash="same-request";
        var interrupted=new ScanJob
        {
            RequestHash=requestHash,
            ImageBytes=128,
            ObjectPath="nutrition-scans/user/scan.jpg",
            Status="failed",
            Error="Upload interrupted. Try again."
        };
        var uploading=new ScanJob
        {
            RequestHash=requestHash,
            ImageBytes=128,
            ObjectPath="nutrition-scans/user/scan.jpg",
            Status="uploading"
        };

        Assert.True(ScanService.CanRetryExistingUpload(interrupted,requestHash,true));
        Assert.True(ScanService.CanRetryExistingUpload(uploading,requestHash,true));
        Assert.False(ScanService.CanRetryExistingUpload(interrupted,"different-request",true));
        Assert.False(ScanService.CanRetryExistingUpload(new ScanJob
        {
            RequestHash=requestHash,ImageBytes=128,ObjectPath=interrupted.ObjectPath,
            Status="failed",Error="AI processing failed."
        },requestHash,true));
        Assert.False(ScanService.CanRetryExistingUpload(new ScanJob
        {
            RequestHash=requestHash,ImageBytes=128,ObjectPath=null,
            Status="complete",Error=null
        },requestHash,true));
    }

    private sealed class Stub(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
            => Task.FromResult(respond(request));
    }

    private sealed class ScanQueue : IFoodScanQueue
    {
        public bool Available { get; init; } = true;
        public int Submissions { get; private set; }
        public Task<bool> EnsureScanAsync(Guid userId, Guid scanId, DateTimeOffset? recoveryAt, CancellationToken ct)
        {
            Submissions++;
            return Task.FromResult(Available);
        }
    }

    private sealed class RunningHost : IHostApplicationLifetime
    {
        public CancellationToken ApplicationStarted => CancellationToken.None;
        public CancellationToken ApplicationStopping => CancellationToken.None;
        public CancellationToken ApplicationStopped => CancellationToken.None;
        public void StopApplication() { }
    }
}
