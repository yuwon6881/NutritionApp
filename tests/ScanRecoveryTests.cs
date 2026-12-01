using System.Net;
using Microsoft.AspNetCore.Http;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Nutrition.Api.Data;
using Nutrition.Api.Endpoints;
using Nutrition.Api.Services;
using Xunit;

namespace Nutrition.Tests;

public sealed class ScanRecoveryTests
{
    [Fact]
    public async Task A_worker_completes_a_photo_in_its_own_scope_and_duplicate_delivery_reuses_the_result()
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

        Guid userId;
        await using (var client = new AppDb(options))
        {
            await client.Database.EnsureCreatedAsync();
            userId = (await TestUsers.CreateAsync(client)).Id;
            client.CurrentUser = userId;
            var job = await Service(client).Create(new ScanInput(scanId, "photo", "", Convert.ToBase64String(photo)), default);
            Assert.Equal("queued", job.Status);
        }

        await using (var worker = new AppDb(options))
        {
            var wrongAccount = await FoodScanEndpoints.RunAsync(new(Guid.NewGuid(), scanId), worker, Service(worker), default);
            Assert.Equal(204, Assert.IsAssignableFrom<IStatusCodeHttpResult>(wrongAccount).StatusCode);
            Assert.Equal(0, calls);
            for (var delivery = 0; delivery < 2; delivery++)
            {
                var response = await FoodScanEndpoints.RunAsync(new(userId, scanId), worker, Service(worker), default);
                Assert.Equal(204, Assert.IsAssignableFrom<IStatusCodeHttpResult>(response).StatusCode);
            }
        }

        await using var reopened = new AppDb(options) { CurrentUser = userId };
        var saved = await reopened.Scans.SingleAsync();
        Assert.Equal("complete", saved.Status);
        Assert.Contains("No food in this fixture.", saved.ResultJson);
        Assert.Null(saved.ObjectPath);
        Assert.Equal(1, calls);
        Assert.True(photoDeleted);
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
}
