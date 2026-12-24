using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Nutrition.Api.Data;
using Nutrition.Api.Services;
using Xunit;

namespace Nutrition.Tests;

/// A create whose answer was lost settles by itself: the app looks for its own record in Google Health,
/// links it when it arrived, and sends it again only once it certainly did not.
public sealed class GoogleHealthLostCreateTests : IAsyncDisposable
{
    private const string GoogleIdHash = "lost-create";
    private static readonly DateOnly Day = new(2026, 9, 18);
    private static readonly string[] Kinds = ["weight", "nutrition", "body_fat"];
    private readonly Microsoft.Data.Sqlite.SqliteConnection connection = new("Data Source=:memory:");
    private readonly List<(string Method, string Url, string Body)> requests = [];
    private DbContextOptions<AppDb> options = null!;
    private Guid userId;
    private Guid recordId;
    private string stored = "[]";
    private Func<HttpRequestMessage, HttpResponseMessage?> answer = _ => null;

    public static TheoryData<string> EveryQueue => new(Kinds);

    [Theory]
    [MemberData(nameof(EveryQueue))]
    public async Task An_upload_that_arrived_is_linked_without_a_second_copy(string kind)
    {
        await Seed(kind);
        await LoseTheAnswer(kind);
        stored = $"[{Stored(kind, "arrived")}]";

        await Process(kind);

        var work = await Work(kind);
        Assert.Equal("succeeded", work.ProcessingState);
        Assert.EndsWith("/dataPoints/arrived", work.GoogleResourceName);
        Assert.Equal("", work.SubmittedCreateJson);
        Assert.Equal(1, Creates());
        var lookup = Uri.UnescapeDataString(requests.Single(request => request.Method == "GET").Url);
        Assert.Contains("dataSourceFamily=users/me/dataSourceFamilies/self-sources", lookup);
        Assert.Contains(kind switch
        {
            "nutrition" => "filter=nutrition_log.interval.civil_start_time >= \"2026-09-17\" AND nutrition_log.interval.civil_start_time < \"2026-09-20\"",
            "weight" => "filter=weight.sample_time.physical_time >= \"2026-09-17T00:00:00Z\"",
            _ => "filter=body_fat.sample_time.physical_time >= \"2026-09-17T00:00:00Z\""
        }, lookup);
    }

    [Theory]
    [MemberData(nameof(EveryQueue))]
    public async Task An_upload_that_never_arrived_is_sent_again_only_after_the_settling_time(string kind)
    {
        await Seed(kind);
        await LoseTheAnswer(kind);

        await Process(kind);
        Assert.Equal("verifying", (await Work(kind)).ProcessingState);
        Assert.Equal(1, Creates());

        await Age(kind);
        await Process(kind); // Still missing after the settling time.
        await Process(kind);

        Assert.Equal("succeeded", (await Work(kind)).ProcessingState);
        Assert.Equal(2, Creates());
    }

    [Fact]
    public async Task A_record_linked_to_another_upload_is_never_taken_for_the_lost_one()
    {
        await Seed("nutrition");
        await LoseTheAnswer("nutrition");
        // The same food logged twice at one time: Google holds the other copy only.
        stored = $"[{Stored("nutrition", "twin")}]";
        await using (var db = Db())
        {
            db.GoogleHealthNutritionSyncWork.Add(new GoogleHealthNutritionSyncWork
            {
                Id = Guid.NewGuid(), UserId = userId, EntryId = Guid.NewGuid(), ProcessingState = "succeeded", NextAttemptAt = DateTime.MaxValue,
                GoogleResourceName = "users/me/dataTypes/nutrition-log/dataPoints/twin"
            });
            await db.SaveChangesAsync();
        }

        await Process("nutrition");

        Assert.Equal("verifying", (await Work("nutrition")).ProcessingState);
    }

    [Fact]
    public async Task An_edit_made_meanwhile_is_sent_once_the_first_upload_is_linked()
    {
        await Seed("nutrition");
        await LoseTheAnswer("nutrition");
        await Edit(calories: 720);
        Assert.Equal("verifying", (await Work("nutrition")).ProcessingState);
        stored = $"[{Stored("nutrition", "arrived")}]";

        await Process("nutrition");
        await Process("nutrition");

        Assert.Contains(requests, request => request.Url.Contains(":batchDelete") && request.Body.Contains("/dataPoints/arrived"));
        Assert.Contains("\"kcal\":720", requests.Last(request => IsCreate(request)).Body);
        Assert.Equal(2, Creates());
        Assert.Equal("succeeded", (await Work("nutrition")).ProcessingState);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task An_entry_deleted_meanwhile_leaves_nothing_in_Google_Health(bool arrived)
    {
        await Seed("nutrition");
        await LoseTheAnswer("nutrition");
        await Edit(calories: 650, delete: true);
        Assert.Equal("verifying", (await Work("nutrition")).ProcessingState);
        if (arrived) stored = $"[{Stored("nutrition", "arrived")}]";
        else await Age("nutrition");

        await Process("nutrition");
        await Process("nutrition");

        Assert.Equal(1, Creates());
        Assert.Equal(arrived, requests.Any(request => request.Url.Contains(":batchDelete") && request.Body.Contains("/dataPoints/arrived")));
        Assert.Equal(arrived ? "succeeded" : "cancelled", (await Work("nutrition")).ProcessingState);
    }

    [Fact]
    public async Task An_edit_during_an_upload_of_the_same_entry_never_loses_the_new_copy()
    {
        await Seed("nutrition", resource: "users/me/dataTypes/nutrition-log/dataPoints/old");
        var edited = false;
        answer = request =>
        {
            if (request.Method != HttpMethod.Post || !request.RequestUri!.AbsolutePath.EndsWith("/dataPoints") || edited) return null;
            edited = true;
            Edit(calories: 720).GetAwaiter().GetResult();
            return Json("{\"done\":true,\"response\":{\"name\":\"users/me/dataTypes/nutrition-log/dataPoints/second\"}}");
        };

        await Process("nutrition");
        await Process("nutrition");

        Assert.Contains(requests, request => request.Url.Contains(":batchDelete") && request.Body.Contains("/dataPoints/second"));
        Assert.Equal("succeeded", (await Work("nutrition")).ProcessingState);
    }

    [Theory]
    [InlineData(HttpStatusCode.ServiceUnavailable, "verifying")]
    [InlineData(HttpStatusCode.Unauthorized, "verifying")]
    [InlineData(HttpStatusCode.Forbidden, "unknown")]
    [InlineData(HttpStatusCode.BadRequest, "unknown")]
    public async Task A_lookup_that_fails_never_resends(HttpStatusCode status, string expected)
    {
        await Seed("nutrition");
        await LoseTheAnswer("nutrition");
        await Age("nutrition");
        answer = request => request.Method == HttpMethod.Get ? new HttpResponseMessage(status) { Content = new StringContent("{}") } : null;

        await Process("nutrition");

        Assert.Equal(expected, (await Work("nutrition")).ProcessingState);
        Assert.Equal(1, Creates());
    }

    /// Rows left uncertain before sent requests were recorded. An edit may have changed them since, so any
    /// unexplained record nearby means the person still decides.
    [Theory]
    [InlineData("match", "succeeded")]
    [InlineData("other", "unknown")]
    [InlineData("none", "pending")]
    public async Task An_older_uncertain_upload_is_resolved_only_when_the_answer_is_certain(string found, string expected)
    {
        await Seed("nutrition", state: "verifying");
        stored = found switch
        {
            "match" => $"[{Stored("nutrition", "arrived")}]",
            "other" => $"[{Stored("nutrition", "arrived").Replace("Chicken Rice", "Noodles")}]",
            _ => "[]"
        };

        await Process("nutrition");

        Assert.Equal(expected, (await Work("nutrition")).ProcessingState);
        Assert.Equal(0, Creates());
    }

    private async Task LoseTheAnswer(string kind)
    {
        answer = request => request.Method == HttpMethod.Post && request.RequestUri!.Host == "health.googleapis.com"
            ? throw new HttpRequestException("connection reset after send")
            : null;
        await Process(kind);
        answer = _ => null;
        Assert.Equal("verifying", (await Work(kind)).ProcessingState);
        Assert.Equal(1, Creates());
    }

    private int Creates() => requests.Count(IsCreate);

    private static bool IsCreate((string Method, string Url, string Body) request)
        => request.Method == "POST" && request.Url.EndsWith("/dataPoints", StringComparison.Ordinal);

    private AppDb Db() => new(options) { CurrentUser = userId };

    /// Moves the lost request past the settling time.
    private async Task Age(string kind)
    {
        await using var db = Db();
        var work = await Load(db, kind);
        using var sent = JsonDocument.Parse(work.SubmittedCreateJson);
        var at = sent.RootElement.GetProperty("sentAt").GetString()!;
        work.SubmittedCreateJson = work.SubmittedCreateJson.Replace(at, DateTime.UtcNow.AddMinutes(-11).ToString("O"));
        await db.SaveChangesAsync();
    }

    private async Task Edit(double calories, bool delete = false)
    {
        await using var db = Db();
        var previous = new DiaryEntry { Id = recordId, UserId = userId, Date = Day, Time = "12:30", Name = "Chicken Rice", Calories = 650 };
        var service = new GoogleHealthNutritionSyncService(db, Google(db, new HttpClient()), new HttpClient());
        await service.QueueMutationAsync(previous, new Mutation(Guid.NewGuid(), "entry", recordId, 1,
            JsonSerializer.SerializeToElement(new { date = Day, time = "12:30", name = "Chicken Rice", calories }), delete), 2, default);
        await db.SaveChangesAsync();
    }

    private async Task Seed(string kind, string state = "pending", string resource = "")
    {
        await connection.OpenAsync();
        options = new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options;
        userId = Guid.NewGuid();
        recordId = Guid.NewGuid();
        await using var db = Db();
        await db.Database.EnsureCreatedAsync();
        db.Users.Add(new AppUser { Id = userId, DisplayName = "lost-user", IdentitySubject = "lost-subject" });
        db.GoogleHealthConnections.Add(new GoogleHealthConnection
        {
            UserId = userId, GoogleIdHash = GoogleIdHash, EncryptedRefreshToken = "refresh", Status = "connected",
            GrantedScopesJson = JsonSerializer.Serialize(new[]
            {
                GoogleHealthWeightSyncService.WeightScope, GoogleHealthNutritionSyncService.NutritionScope, GoogleHealthBodyFatSyncService.BodyFatScope
            }),
            WeightSyncEnabled = true, NutritionSyncEnabled = true, BodyFatSyncEnabled = true
        });
        var due = DateTime.UtcNow.AddMinutes(-1);
        var queued = Day.ToDateTime(new TimeOnly(5, 0), DateTimeKind.Utc);
        if (kind == "weight")
            db.GoogleHealthWeightSyncWork.Add(new()
            {
                Id = Guid.NewGuid(), UserId = userId, WeightId = recordId, DesiredRevision = 1, DesiredDate = Day, DesiredKg = 72.5, CreatedAt = queued,
                GoogleIdHash = GoogleIdHash, ConnectionGeneration = 1, ProcessingState = state, GoogleResourceName = resource, NextAttemptAt = due
            });
        else if (kind == "nutrition")
            db.GoogleHealthNutritionSyncWork.Add(new()
            {
                Id = Guid.NewGuid(), UserId = userId, EntryId = recordId, DesiredRevision = 1, DesiredDate = Day, DesiredTime = "12:30", CreatedAt = queued,
                DesiredName = "Chicken Rice", DesiredCalories = 650, GoogleIdHash = GoogleIdHash, ConnectionGeneration = 1, ProcessingState = state,
                GoogleResourceName = resource, NextAttemptAt = due
            });
        else
        {
            db.BodyRecords.Add(new BodyRecord { Id = recordId, UserId = userId, Date = Day });
            db.GoogleHealthBodyFatSyncWork.Add(new()
            {
                Id = Guid.NewGuid(), UserId = userId, BodyRecordId = recordId, DesiredRevision = 1, DesiredDate = Day, DesiredBodyFatPercent = 18.4, CreatedAt = queued,
                GoogleIdHash = GoogleIdHash, ConnectionGeneration = 1, ProcessingState = state, GoogleResourceName = resource, NextAttemptAt = due
            });
        }
        await db.SaveChangesAsync();
    }

    /// What Google returns for the seeded record; the profile has no time zone, so it was sent in UTC.
    private static string Stored(string kind, string id) => JsonSerializer.Serialize(kind switch
    {
        "weight" => (object)new { name = $"users/1/dataTypes/weight/dataPoints/{id}", weight = new { sampleTime = new { physicalTime = At("12:00") }, weightGrams = 72500 } },
        "nutrition" => new
        {
            name = $"users/1/dataTypes/nutrition-log/dataPoints/{id}",
            nutritionLog = new { interval = new { startTime = At("12:30") }, foodDisplayName = "Chicken Rice", energy = new { kcal = 650 } }
        },
        _ => new { name = $"users/1/dataTypes/body-fat/dataPoints/{id}", bodyFat = new { sampleTime = new { physicalTime = At("12:00") }, percentage = 18.4 } }
    });

    private static string At(string time)
        => GoogleHealthNutritionSyncService.EntryTimestamp(Day, time, null).UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'");

    /// Runs one pass with every waiting row made due, as a later visit would find it.
    private async Task Process(string kind)
    {
        await using var db = Db();
        var work = await Load(db, kind);
        if (work.NextAttemptAt < DateTime.UtcNow.AddDays(1)) work.NextAttemptAt = DateTime.UtcNow.AddMinutes(-1);
        await db.SaveChangesAsync();
        var http = new HttpClient(new Handler(this), disposeHandler: false);
        Task NoDelay(TimeSpan pause, CancellationToken ct) => Task.CompletedTask;
        if (kind == "weight") await new GoogleHealthWeightSyncService(db, Google(db, http), http, null, NoDelay).ProcessDueAsync(default, userId);
        else if (kind == "nutrition") await new GoogleHealthNutritionSyncService(db, Google(db, http), http, null, NoDelay).ProcessDueAsync(default, userId);
        else await new GoogleHealthBodyFatSyncService(db, Google(db, http), http, null, NoDelay).ProcessDueAsync(default, userId);
    }

    private async Task<IGoogleHealthSyncWork> Work(string kind)
    {
        await using var db = Db();
        return await Load(db, kind);
    }

    private async Task<IGoogleHealthSyncWork> Load(AppDb db, string kind) => kind switch
    {
        "weight" => await db.GoogleHealthWeightSyncWork.SingleAsync(work => work.WeightId == recordId),
        "nutrition" => await db.GoogleHealthNutritionSyncWork.SingleAsync(work => work.EntryId == recordId),
        _ => await db.GoogleHealthBodyFatSyncWork.SingleAsync(work => work.BodyRecordId == recordId)
    };

    private static GoogleHealthService Google(AppDb db, HttpClient http)
        => new(http, db, new PlainKms(), new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["GoogleHealth:ClientId"] = "client", ["GoogleHealth:ClientSecret"] = "secret"
        }).Build());

    private static HttpResponseMessage Json(string body) => new(HttpStatusCode.OK) { Content = new StringContent(body) };

    public async ValueTask DisposeAsync() => await connection.DisposeAsync();

    private sealed class Handler(GoogleHealthLostCreateTests test) : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            if (request.RequestUri!.Host == "oauth2.googleapis.com") return Json("{\"access_token\":\"token\"}");
            test.requests.Add((request.Method.Method, request.RequestUri.AbsoluteUri, request.Content is null ? "" : await request.Content.ReadAsStringAsync(ct)));
            if (test.answer(request) is { } answered) return answered;
            if (request.Method == HttpMethod.Get) return Json($"{{\"dataPoints\":{test.stored}}}");
            return request.RequestUri.AbsolutePath.EndsWith(":batchDelete")
                ? Json("{\"done\":true}")
                : Json($"{{\"done\":true,\"response\":{{\"name\":\"{request.RequestUri.AbsolutePath[4..]}/created-{test.requests.Count}\"}}}}");
        }
    }

    private sealed class PlainKms : IGoogleHealthKms
    {
        public Task<string> EncryptAsync(string plaintext, CancellationToken ct) => Task.FromResult(plaintext);
        public Task<string> DecryptAsync(string ciphertext, CancellationToken ct) => Task.FromResult(ciphertext);
    }
}
