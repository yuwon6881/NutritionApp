using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;
using Nutrition.Api.Services;
using Xunit;

namespace Nutrition.Tests;

public class DiaryEndpointsTests
{
    private sealed class TestFactory(string dbPath) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Development");
            builder.ConfigureAppConfiguration((_, config) =>
            {
                config.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["Database:SqlitePath"] = dbPath,
                    ["PublicOrigin"] = "https://localhost"
                });
            });
        }
    }

    private static async Task WithClient(Func<HttpClient, AppDb, AppUser, AppUser, Task> test)
    {
        var tempDb = Path.Combine(Path.GetTempPath(), $"nutrition-test-{Guid.NewGuid():N}.db");
        try
        {
            using var factory = new TestFactory(tempDb);
            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDb>();
            await db.Database.EnsureCreatedAsync();

            var userA = await TestUsers.CreateAsync(db, "alice");
            var userB = await TestUsers.CreateAsync(db, "bob");
            db.MaintenanceAccess = true;

            var tokenA = Guid.NewGuid().ToString("N");
            db.Sessions.Add(new Session
            {
                UserId = userA.Id,
                Hash = AuthService.Hash(tokenA),
                Expires = DateTime.UtcNow.AddDays(1)
            });
            await db.SaveChangesAsync();

            var client = factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
            client.DefaultRequestHeaders.Add("X-Nutrition-Request", "1");
            client.DefaultRequestHeaders.Add("Origin", "https://localhost");
            client.DefaultRequestHeaders.Add("Cookie", $"{AuthService.Cookie}={tokenA}");

            await test(client, db, userA, userB);
        }
        finally
        {
            try { File.Delete(tempDb); } catch { }
        }
    }

    [Fact]
    public async Task Invalid_api_inputs_have_json_errors()
    {
        await WithClient(async (client, _, _, _) =>
        {
            foreach (var path in new[] { "/api/diary?from=invalid&to=2026-12-01", "/api/progress/summary?period=invalid", "/api/progress/weigh-ins?start=2026-11-01&before=2026-12-01&limit=0" })
            {
                using var response = await client.GetAsync(path);
                Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
                Assert.False(string.IsNullOrWhiteSpace((await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("message").GetString()));
            }
            using var sync = await client.PostAsJsonAsync<object?>("/api/sync", null);
            Assert.Equal(HttpStatusCode.BadRequest, sync.StatusCode);
            Assert.False(string.IsNullOrWhiteSpace((await sync.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("message").GetString()));
        });
    }

    [Fact]
    public async Task Deleting_an_absent_or_other_accounts_record_returns_the_same_not_found()
    {
        await WithClient(async (client, db, alice, bob) =>
        {
            var entry = new DiaryEntry { Id = Guid.NewGuid(), UserId = bob.Id, Name = "Bob's record", Date = ProfileClock.Today(bob.ProfileJson), Revision = 1 };
            db.Entries.Add(entry);
            await db.SaveChangesAsync();
            foreach (var recordId in new[] { Guid.NewGuid(), entry.Id })
            {
                var mutation = new { id = Guid.NewGuid(), kind = "entry", recordId, expectedRevision = 1, delete = true, data = new { } };
                using var first = await client.PostAsJsonAsync("/api/sync", mutation);
                using var retry = await client.PostAsJsonAsync("/api/sync", mutation);
                Assert.Equal(HttpStatusCode.NotFound, first.StatusCode);
                Assert.Equal(HttpStatusCode.NotFound, retry.StatusCode);
                Assert.Equal("This record no longer exists.", (await first.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("message").GetString());
            }
            Assert.False((await db.Entries.IgnoreQueryFilters().AsNoTracking().SingleAsync(x => x.UserId == bob.Id && x.Id == entry.Id)).Deleted);
        });
    }

    [Fact]
    public async Task Manual_weigh_ins_store_kilograms_to_three_decimal_places()
    {
        await WithClient(async (client, _, alice, _) =>
        {
            var date = ProfileClock.Today(alice.ProfileJson);
            using var response = await client.PostAsJsonAsync("/api/sync", new { id = Guid.NewGuid(), kind = "weight", recordId = Guid.NewGuid(), expectedRevision = 0, data = new { date, kg = 80.123456789 } });
            response.EnsureSuccessStatusCode();
            var result = await response.Content.ReadFromJsonAsync<JsonElement>();
            Assert.Equal(80.123, result.GetProperty("weights")[0].GetProperty("kg").GetDouble());
        });
    }

    [Fact]
    public async Task Diary_date_bounds_validation()
    {
        await WithClient(async (client, db, userA, userB) =>
        {
            var today = ProfileClock.Today(userA.ProfileJson);

            // Missing parameters
            var res1 = await client.GetAsync("/api/diary");
            Assert.Equal(HttpStatusCode.BadRequest, res1.StatusCode);

            // from > to
            var res2 = await client.GetAsync($"/api/diary?from={today:yyyy-MM-dd}&to={today.AddDays(-1):yyyy-MM-dd}");
            Assert.Equal(HttpStatusCode.BadRequest, res2.StatusCode);

            // Exceeds 31 days (32 days)
            var res3 = await client.GetAsync($"/api/diary?from={today.AddDays(-31):yyyy-MM-dd}&to={today:yyyy-MM-dd}");
            Assert.Equal(HttpStatusCode.BadRequest, res3.StatusCode);
            var err3 = await res3.Content.ReadFromJsonAsync<JsonElement>();
            Assert.Contains("31 days", err3.GetProperty("message").GetString());

            // Prior to 2000-01-01
            var res4 = await client.GetAsync("/api/diary?from=1999-12-31&to=2000-01-05");
            Assert.Equal(HttpStatusCode.BadRequest, res4.StatusCode);
            // Tomorrow is readable so the day after today can be planned; two days out is not
            var tomorrowRange = await client.GetAsync($"/api/diary?from={today:yyyy-MM-dd}&to={today.AddDays(1):yyyy-MM-dd}");
            Assert.Equal(HttpStatusCode.OK, tomorrowRange.StatusCode);
            var res5 = await client.GetAsync($"/api/diary?from={today:yyyy-MM-dd}&to={today.AddDays(2):yyyy-MM-dd}");
            Assert.Equal(HttpStatusCode.BadRequest, res5.StatusCode);

            // Exactly 31 days passes
            var res6 = await client.GetAsync($"/api/diary?from={today.AddDays(-30):yyyy-MM-dd}&to={today:yyyy-MM-dd}");
            Assert.Equal(HttpStatusCode.OK, res6.StatusCode);

            // Single day passes
            var res7 = await client.GetAsync($"/api/diary?from={today:yyyy-MM-dd}&to={today:yyyy-MM-dd}");
            Assert.Equal(HttpStatusCode.OK, res7.StatusCode);
        });
    }

    [Fact]
    public async Task Diary_and_bootstrap_enforce_account_isolation()
    {
        await WithClient(async (client, db, userA, userB) =>
        {
            var today = ProfileClock.Today(userA.ProfileJson);

            // Seed entries for user A and user B
            db.Entries.AddRange(
                new DiaryEntry { Id = Guid.NewGuid(), UserId = userA.Id, Date = today, Name = "Alice Apple", Calories = 95, Time = "08:00" },
                new DiaryEntry { Id = Guid.NewGuid(), UserId = userB.Id, Date = today, Name = "Bob Banana", Calories = 105, Time = "09:00" }
            );
            db.Foods.AddRange(
                new Food { Id = Guid.NewGuid(), UserId = userA.Id, Name = "Alice Oats", Calories = 350, ServingGrams = 100, IngredientsJson = "[]", PortionsJson = "[]" },
                new Food { Id = Guid.NewGuid(), UserId = userB.Id, Name = "Bob Berries", Calories = 60, ServingGrams = 100, IngredientsJson = "[]", PortionsJson = "[]" }
            );
            db.Weights.AddRange(
                new Weight { Id = Guid.NewGuid(), UserId = userA.Id, Date = today, Kg = 80, Context = "stress" },
                new Weight { Id = Guid.NewGuid(), UserId = userB.Id, Date = today, Kg = 70, Context = "bloating" }
            );
            await db.SaveChangesAsync();

            // Client is authenticated as Alice
            var diaryRes = await client.GetAsync($"/api/diary?from={today:yyyy-MM-dd}&to={today:yyyy-MM-dd}");
            Assert.Equal(HttpStatusCode.OK, diaryRes.StatusCode);
            var diary = await diaryRes.Content.ReadFromJsonAsync<JsonElement>();
            var entries = diary.GetProperty("entries").EnumerateArray().ToList();
            Assert.Single(entries);
            Assert.Equal("Alice Apple", entries[0].GetProperty("name").GetString());

            var bootstrapRes = await client.GetAsync("/api/bootstrap");
            Assert.Equal(HttpStatusCode.OK, bootstrapRes.StatusCode);
            var bootstrap = await bootstrapRes.Content.ReadFromJsonAsync<JsonElement>();
            Assert.Equal(userA.Id.ToString(), bootstrap.GetProperty("id").GetString());
            var bEntries = bootstrap.GetProperty("entries").EnumerateArray().ToList();
            Assert.Single(bEntries);
            Assert.Equal("Alice Apple", bEntries[0].GetProperty("name").GetString());
            var bWeights = bootstrap.GetProperty("weights").EnumerateArray().ToList();
            Assert.Single(bWeights);
            Assert.Equal("stress", bWeights[0].GetProperty("context").GetString());

            var foodsRes = await client.GetAsync("/api/foods");
            Assert.Equal(HttpStatusCode.OK, foodsRes.StatusCode);
            var foodsObj = await foodsRes.Content.ReadFromJsonAsync<JsonElement>();
            var foods = foodsObj.GetProperty("foods").EnumerateArray().ToList();
            Assert.Single(foods);
            Assert.Equal("Alice Oats", foods[0].GetProperty("name").GetString());
        });
    }

    [Fact]
    public async Task Old_days_return_their_meal_detail_and_no_retention_fields()
    {
        await WithClient(async (client, db, userA, userB) =>
        {
            var today = ProfileClock.Today(userA.ProfileJson);
            var pastDate = today.AddDays(-400);

            db.Days.Add(new DayStatus { Id = Guid.NewGuid(), UserId = userA.Id, Date = pastDate, Status = "complete" });
            db.Entries.Add(new DiaryEntry { Id = Guid.NewGuid(), UserId = userA.Id, Date = pastDate, Name = "Rice", Calories = 2100 });
            await db.SaveChangesAsync();

            var res = await client.GetAsync($"/api/diary?from={pastDate.AddDays(-1):yyyy-MM-dd}&to={pastDate.AddDays(1):yyyy-MM-dd}");
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var doc = await res.Content.ReadFromJsonAsync<JsonElement>();

            var entries = doc.GetProperty("entries").EnumerateArray().ToList();
            Assert.Single(entries);
            Assert.Equal(2100, entries[0].GetProperty("calories").GetInt32());
            Assert.False(doc.TryGetProperty("detailDays", out _));
            Assert.False(doc.TryGetProperty("detailCutoff", out _));

            var days = doc.GetProperty("days").EnumerateArray().ToList();
            Assert.Single(days);
            Assert.False(days[0].TryGetProperty("archived", out _));
            Assert.Equal("complete", days[0].GetProperty("status").GetString());
        });
    }

    [Fact]
    public async Task Conditional_responses_support_304_not_modified()
    {
        await WithClient(async (client, db, userA, userB) =>
        {
            var today = ProfileClock.Today(userA.ProfileJson);

            var progress = await client.GetAsync("/api/progress/summary?period=month");
            Assert.Equal(HttpStatusCode.OK, progress.StatusCode);
            Assert.NotNull(progress.Headers.ETag);
            using var progressRequest = new HttpRequestMessage(HttpMethod.Get, "/api/progress/summary?period=recent");
            progressRequest.Headers.IfNoneMatch.Add(progress.Headers.ETag!);
            Assert.Equal(HttpStatusCode.NotModified, (await client.SendAsync(progressRequest)).StatusCode);
            userA.TrajectoryRevision++;
            await db.SaveChangesAsync();
            using var invalidatedRequest = new HttpRequestMessage(HttpMethod.Get, "/api/progress/summary?period=month");
            invalidatedRequest.Headers.IfNoneMatch.Add(progress.Headers.ETag!);
            Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(invalidatedRequest)).StatusCode);

            // 1. /api/diary
            var diaryUrl = $"/api/diary?from={today:yyyy-MM-dd}&to={today:yyyy-MM-dd}";
            var res1 = await client.GetAsync(diaryUrl);
            Assert.Equal(HttpStatusCode.OK, res1.StatusCode);
            var etag1 = res1.Headers.ETag?.ToString();
            Assert.NotNull(etag1);

            // Send If-None-Match
            var req1 = new HttpRequestMessage(HttpMethod.Get, diaryUrl);
            req1.Headers.TryAddWithoutValidation("If-None-Match", etag1);
            var res1NotMod = await client.SendAsync(req1);
            Assert.Equal(HttpStatusCode.NotModified, res1NotMod.StatusCode);

            // 2. /api/bootstrap
            var bRes1 = await client.GetAsync("/api/bootstrap");
            Assert.Equal(HttpStatusCode.OK, bRes1.StatusCode);
            var bEtag = bRes1.Headers.ETag?.ToString();
            Assert.NotNull(bEtag);

            var bReqNotMod = new HttpRequestMessage(HttpMethod.Get, "/api/bootstrap");
            bReqNotMod.Headers.TryAddWithoutValidation("If-None-Match", bEtag);
            var bResNotMod = await client.SendAsync(bReqNotMod);
            Assert.Equal(HttpStatusCode.NotModified, bResNotMod.StatusCode);

            // 3. /api/foods
            var fRes1 = await client.GetAsync("/api/foods");
            Assert.Equal(HttpStatusCode.OK, fRes1.StatusCode);
            var fEtag = fRes1.Headers.ETag?.ToString();
            Assert.NotNull(fEtag);

            var fReqNotMod = new HttpRequestMessage(HttpMethod.Get, "/api/foods");
            fReqNotMod.Headers.TryAddWithoutValidation("If-None-Match", fEtag);
            var fResNotMod = await client.SendAsync(fReqNotMod);
            Assert.Equal(HttpStatusCode.NotModified, fResNotMod.StatusCode);

            // 4. Lightweight domain revisions used by the foreground coordinator
            var revisionRes = await client.GetAsync("/api/revisions");
            Assert.Equal(HttpStatusCode.OK, revisionRes.StatusCode);
            var revisionEtag = revisionRes.Headers.ETag?.ToString();
            Assert.NotNull(revisionEtag);
            var revisions = await revisionRes.Content.ReadFromJsonAsync<JsonElement>();
            Assert.True(revisions.TryGetProperty("diary", out _));
            Assert.True(revisions.TryGetProperty("localDay", out _));

            var revisionReq = new HttpRequestMessage(HttpMethod.Get, "/api/revisions");
            revisionReq.Headers.TryAddWithoutValidation("If-None-Match", revisionEtag);
            var revisionNotMod = await client.SendAsync(revisionReq);
            Assert.Equal(HttpStatusCode.NotModified, revisionNotMod.StatusCode);
        });
    }

    [Fact]
    public async Task Compatibility_state_endpoint_remains_intact()
    {
        await WithClient(async (client, db, userA, userB) =>
        {
            var today = ProfileClock.Today(userA.ProfileJson);
            db.Entries.Add(new DiaryEntry { Id = Guid.NewGuid(), UserId = userA.Id, Date = today, Name = "Salad", Calories = 150, Time = "12:00" });
            db.Foods.Add(new Food { Id = Guid.NewGuid(), UserId = userA.Id, Name = "Lettuce", Calories = 15, ServingGrams = 100, IngredientsJson = "[]", PortionsJson = "[]" });
            await db.SaveChangesAsync();

            var res = await client.GetAsync("/api/state");
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var state = await res.Content.ReadFromJsonAsync<JsonElement>();

            Assert.Equal(userA.Id.ToString(), state.GetProperty("id").GetString());
            Assert.True(state.TryGetProperty("entries", out var entries));
            Assert.True(state.TryGetProperty("foods", out var foods));
            Assert.True(state.TryGetProperty("weights", out var weights));
            Assert.True(state.TryGetProperty("plans", out var plans));
            Assert.True(state.TryGetProperty("trainingSummaries", out var training));
            Assert.Single(entries.EnumerateArray().ToList());
            Assert.Single(foods.EnumerateArray().ToList());
        });
    }

    [Fact]
    public async Task Revisions_etag_scoped_to_current_user_workout_and_google_rows()
    {
        await WithClient(async (client, db, userA, userB) =>
        {
            var res1 = await client.GetAsync("/api/revisions");
            Assert.Equal(HttpStatusCode.OK, res1.StatusCode);
            var etag1 = res1.Headers.ETag?.ToString();
            Assert.NotNull(etag1);

            // Adding workout and google rows for userB must not change userA's ETag
            db.WorkoutSummaries.Add(new WorkoutSummaryCache
            {
                Id = Guid.NewGuid(),
                UserId = userB.Id,
                Revision = 10,
                SummaryJson = "[]"
            });
            db.GoogleHealthConnections.Add(new GoogleHealthConnection
            {
                UserId = userB.Id,
                GoogleIdHash = "userb-google",
                Revision = 20,
                Status = "connected"
            });
            await db.SaveChangesAsync();

            var res2 = await client.GetAsync("/api/revisions");
            var etag2 = res2.Headers.ETag?.ToString();
            Assert.Equal(etag1, etag2);

            // Adding a workout row for userA changes the ETag
            db.WorkoutSummaries.Add(new WorkoutSummaryCache
            {
                Id = Guid.NewGuid(),
                UserId = userA.Id,
                Revision = 1,
                SummaryJson = "[]"
            });
            await db.SaveChangesAsync();

            var res3 = await client.GetAsync("/api/revisions");
            var etag3 = res3.Headers.ETag?.ToString();
            Assert.NotEqual(etag1, etag3);

            // Adding a Google Health connection for userA changes the ETag
            db.GoogleHealthConnections.Add(new GoogleHealthConnection
            {
                UserId = userA.Id,
                GoogleIdHash = "usera-google",
                Revision = 1,
                Status = "connected"
            });
            await db.SaveChangesAsync();

            var res4 = await client.GetAsync("/api/revisions");
            var etag4 = res4.Headers.ETag?.ToString();
            Assert.NotEqual(etag3, etag4);
        });
    }
}
