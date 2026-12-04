using System.Net;
using System.Net.Http.Headers;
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
using static Nutrition.Tests.PersonalApiTokensTests;

namespace Nutrition.Tests;

public sealed class PersonalApiReadsTests : IDisposable
{
    private readonly string file = Path.Combine(Path.GetTempPath(), $"personal-reads-{Guid.NewGuid():N}.db");
    private readonly WebApplicationFactory<Program> factory;
    private readonly DateOnly today = ProfileClock.Today(null);

    public PersonalApiReadsTests()
    {
        factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.UseEnvironment("Development");
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Database:SqlitePath"] = file,
                ["PublicOrigin"] = "https://localhost"
            }));
        });
    }

    [Fact]
    public async Task DailyTotals_UseDatedTargets_KeepUnknownNutrientsNull_AndExcludeOtherAccounts()
    {
        var (alice, bob) = await SeedAccounts();
        using var agent = await Agent(alice);
        var body = await agent.GetFromJsonAsync<JsonElement>($"/api/personal-api/daily-totals?from={D(-7)}&to={D(0)}");
        var days = body.GetProperty("days").EnumerateArray().ToDictionary(d => d.GetProperty("date").GetString()!);
        Assert.Equal(8, days.Count);
        Assert.Equal(D(-7), body.GetProperty("days")[0].GetProperty("date").GetString());

        var logged = days[D(-3)];
        Assert.Equal("complete", logged.GetProperty("status").GetString());
        Assert.Equal(2, logged.GetProperty("entryCount").GetInt32());
        var totals = logged.GetProperty("logged");
        Assert.Equal(900, totals.GetProperty("calories").GetDouble());
        Assert.Equal(55.5, totals.GetProperty("protein").GetDouble());
        Assert.Equal(JsonValueKind.Null, totals.GetProperty("fiber").ValueKind);
        Assert.Equal(JsonValueKind.Null, totals.GetProperty("carbs").ValueKind);
        var known = logged.GetProperty("knownLogged");
        var missing = logged.GetProperty("missingEntries");
        Assert.Equal(55.5, known.GetProperty("protein").GetDouble());
        Assert.Equal(0, missing.GetProperty("protein").GetInt32());
        Assert.Equal(0, known.GetProperty("carbs").GetDouble());
        Assert.Equal(1, missing.GetProperty("carbs").GetInt32());
        Assert.Equal(2, known.GetProperty("fiber").GetDouble());
        Assert.Equal(1, missing.GetProperty("fiber").GetInt32());
        Assert.Equal(JsonValueKind.Null, known.GetProperty("fat").ValueKind);
        Assert.Equal(2, missing.GetProperty("fat").GetInt32());
        Assert.Equal(0, days[D(-2)].GetProperty("knownLogged").GetProperty("fiber").GetDouble());
        Assert.Equal(JsonValueKind.Null, days[D(-4)].GetProperty("knownLogged").GetProperty("fiber").ValueKind);
        Assert.Equal(D(-5), logged.GetProperty("targets").GetProperty("planDate").GetString());
        Assert.Equal(2400, logged.GetProperty("targets").GetProperty("calories").GetDouble());

        Assert.Equal("fasting", days[D(-2)].GetProperty("status").GetString());
        Assert.Equal(0, days[D(-2)].GetProperty("logged").GetProperty("calories").GetDouble());
        Assert.Equal("not_logged", days[D(-1)].GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, days[D(-1)].GetProperty("logged").GetProperty("calories").ValueKind);
        Assert.Equal("incomplete", days[D(-4)].GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, days[D(-4)].GetProperty("logged").GetProperty("protein").ValueKind);
        Assert.Equal(D(-10), days[D(-7)].GetProperty("targets").GetProperty("planDate").GetString());

        using var other = await Agent(bob);
        var bobDays = await other.GetFromJsonAsync<JsonElement>($"/api/personal-api/daily-totals?from={D(-3)}&to={D(-3)}");
        var bobDay = bobDays.GetProperty("days")[0];
        Assert.Equal(5000, bobDay.GetProperty("logged").GetProperty("calories").GetDouble());
        Assert.Equal(JsonValueKind.Null, bobDay.GetProperty("targets").ValueKind);
    }

    [Fact]
    public async Task BodyFatMethod_SavesWithTheMeasurement_AndClearsWhenItIsRemoved()
    {
        var (alice, _) = await SeedAccounts();
        using var owner = Browser(factory, alice);
        using var agent = await Agent(alice);
        var path = $"/api/body-records/{Guid.NewGuid()}";
        var date = today.AddDays(-6);
        var save = new BodyMutation(Guid.NewGuid(), 0, new BodyPatch(date,
            new() { ["bodyFatPercent"] = 16.5, ["waistCm"] = 82 }, BodyFatMethod: "dexa"));
        using var saved = await owner.PostAsJsonAsync(path, save);
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        var result = (await saved.Content.ReadFromJsonAsync<JsonElement>());
        Assert.Equal("dexa", result.GetProperty("bodyFatMethod").GetString());

        var url = $"/api/personal-api/body-records?from={D(-6)}&to={D(-6)}";
        var read = await agent.GetFromJsonAsync<JsonElement>(url);
        Assert.Equal("dexa", read.GetProperty("records")[0].GetProperty("bodyFatMethod").GetString());

        var clear = new BodyMutation(Guid.NewGuid(), result.GetProperty("revision").GetInt64(),
            new BodyPatch(Measurements: new() { ["bodyFatPercent"] = null }));
        using var cleared = await owner.PostAsJsonAsync(path, clear);
        Assert.Equal(HttpStatusCode.OK, cleared.StatusCode);
        read = await agent.GetFromJsonAsync<JsonElement>(url);
        Assert.Equal(JsonValueKind.Null, read.GetProperty("records")[0].GetProperty("bodyFatMethod").ValueKind);
    }

    [Fact]
    public async Task TargetHistory_ListsEffectivePlans_WithChangeDates()
    {
        var (alice, bob) = await SeedAccounts();
        using var agent = await Agent(alice);
        var plans = (await agent.GetFromJsonAsync<JsonElement>($"/api/personal-api/target-history?from={D(-7)}&to={D(0)}"))
            .GetProperty("plans");
        Assert.Equal(2, plans.GetArrayLength());
        Assert.Equal(D(-10), plans[0].GetProperty("effectiveFrom").GetString());
        Assert.Equal(D(-6), plans[0].GetProperty("effectiveTo").GetString());
        Assert.Equal(7, plans[0].GetProperty("weekdayTargets").GetArrayLength());
        var weekdays = plans[0].GetProperty("weekdayTargets").EnumerateArray()
            .ToDictionary(d => d.GetProperty("weekday").GetString()!, d => d.GetProperty("calories").GetDouble());
        Assert.Equal(1900, weekdays["monday"]);
        Assert.Equal(2200, weekdays["sunday"]);
        // The plan replaced on its own date was never in effect.
        Assert.Equal(D(-5), plans[1].GetProperty("effectiveFrom").GetString());
        Assert.Equal(JsonValueKind.Null, plans[1].GetProperty("effectiveTo").ValueKind);
        Assert.Equal(2400, plans[1].GetProperty("calories").GetDouble());
        Assert.Equal(2, plans[1].GetProperty("revision").GetInt64());

        var earlier = (await agent.GetFromJsonAsync<JsonElement>($"/api/personal-api/target-history?from={D(-30)}&to={D(-8)}"))
            .GetProperty("plans");
        Assert.Equal(1, earlier.GetArrayLength());
        Assert.Equal(D(-6), earlier[0].GetProperty("effectiveTo").GetString());

        using var other = await Agent(bob);
        Assert.Equal(0, (await other.GetFromJsonAsync<JsonElement>($"/api/personal-api/target-history?from={D(-30)}&to={D(0)}"))
            .GetProperty("plans").GetArrayLength());
    }

    [Fact]
    public async Task BodyRecords_ReturnStoredMeasurementsOnly_ForTheTokenOwner()
    {
        var (alice, bob) = await SeedAccounts();
        using var agent = await Agent(alice);
        var records = (await agent.GetFromJsonAsync<JsonElement>($"/api/personal-api/body-records?from={D(-30)}&to={D(0)}"))
            .GetProperty("records");
        Assert.Equal(2, records.GetArrayLength());
        var first = records[0];
        Assert.Equal(D(-20), first.GetProperty("date").GetString());
        Assert.Equal(84, first.GetProperty("measurements").GetProperty("waistCm").GetDouble());
        Assert.Equal(18.5, first.GetProperty("measurements").GetProperty("bodyFatPercent").GetDouble());
        Assert.Equal(JsonValueKind.Null, first.GetProperty("measurements").GetProperty("hipsCm").ValueKind);
        Assert.Equal(80.2, first.GetProperty("weight").GetProperty("scaleKg").GetDouble());
        Assert.Equal(JsonValueKind.Null, first.GetProperty("weight").GetProperty("trendKg").ValueKind);
        Assert.Equal(JsonValueKind.Null, records[1].GetProperty("weight").GetProperty("scaleKg").ValueKind);

        using var other = await Agent(bob);
        var bobRecords = (await other.GetFromJsonAsync<JsonElement>($"/api/personal-api/body-records?from={D(-30)}&to={D(0)}"))
            .GetProperty("records");
        Assert.Equal(1, bobRecords.GetArrayLength());
        Assert.Equal(100, bobRecords[0].GetProperty("measurements").GetProperty("waistCm").GetDouble());
    }

    [Theory]
    [InlineData("daily-totals")]
    [InlineData("target-history")]
    [InlineData("body-records")]
    public async Task Reads_RejectBadRanges_AndWrites(string route)
    {
        var (alice, _) = await SeedAccounts();
        using var agent = await Agent(alice);
        var path = "/api/personal-api/" + route;
        foreach (var query in new[]
        {
            $"from={D(-1)}",
            $"from={D(0)}&to={D(-1)}",
            $"from={D(-366)}&to={D(0)}",
            $"from={D(0)}&to={D(2)}",
            "from=1999-12-31&to=2000-01-01",
            "from=not-a-date&to=2026-01-01"
        })
        {
            using var response = await agent.GetAsync(path + "?" + query);
            Assert.True(response.StatusCode == HttpStatusCode.BadRequest, query + " returned " + response.StatusCode);
        }
        Assert.Equal(HttpStatusCode.OK, (await agent.GetAsync($"{path}?from={D(-365)}&to={D(0)}")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await agent.PostAsJsonAsync($"{path}?from={D(0)}&to={D(0)}", new { })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await agent.DeleteAsync($"{path}?from={D(0)}&to={D(0)}")).StatusCode);
    }

    private string D(int offset) => today.AddDays(offset).ToString("yyyy-MM-dd");

    private async Task<(string Alice, string Bob)> SeedAccounts()
    {
        var alice = await SeedSession(factory, "alice");
        var bob = await SeedSession(factory, "bob");
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();
        var aliceId = await db.Users.Where(u => u.DisplayName == "alice").Select(u => u.Id).SingleAsync();
        var bobId = await db.Users.Where(u => u.DisplayName == "bob").Select(u => u.Id).SingleAsync();

        db.CurrentUser = aliceId;
        db.Plans.AddRange(
            Plan(aliceId, -10, 1, new CoachResult(true, false, 2000, 2500, 150, 60, 210, "old")
                { DailyCalories = [1900, 1900, 1900, 1900, 1900, 2200, 2200] }),
            Plan(aliceId, -5, 1, new CoachResult(true, false, 2100, 2500, 150, 60, 210, "replaced")),
            Plan(aliceId, -5, 2, new CoachResult(true, false, 2400, 2500, 180, 80, 240, "new")));
        db.Entries.AddRange(
            new DiaryEntry { Id = Guid.NewGuid(), UserId = aliceId, Date = today.AddDays(-3), Name = "Rice", Calories = 500, Protein = 10.25, Fiber = 2 },
            new DiaryEntry { Id = Guid.NewGuid(), UserId = aliceId, Date = today.AddDays(-3), Name = "Chicken", Calories = 400, Protein = 45.25, Carbs = 0 },
            new DiaryEntry { Id = Guid.NewGuid(), UserId = aliceId, Date = today.AddDays(-3), Name = "Gone", Calories = 999, Deleted = true });
        db.Days.AddRange(
            new DayStatus { Id = Guid.NewGuid(), UserId = aliceId, Date = today.AddDays(-2), Status = "fasting" },
            new DayStatus { Id = Guid.NewGuid(), UserId = aliceId, Date = today.AddDays(-1), Status = "not_logged" });
        db.BodyRecords.AddRange(
            Body(aliceId, -20, 1, new BodyMeasurements { WaistCm = 84, BodyFatPercent = 18.5 },
                new BodyWeightContext(ScaleKg: 80.2, ScaleDate: today.AddDays(-21), Provenance: "server")),
            Body(aliceId, -2, 2, new BodyMeasurements { NeckCm = 38 }, new BodyWeightContext()),
            Body(aliceId, -1, 3, new BodyMeasurements { WaistCm = 90 }, new BodyWeightContext(), deleted: true));
        await db.SaveChangesAsync();

        db.CurrentUser = bobId;
        db.Entries.Add(new DiaryEntry { Id = Guid.NewGuid(), UserId = bobId, Date = today.AddDays(-3), Name = "Feast", Calories = 5000 });
        db.BodyRecords.Add(Body(bobId, -3, 1, new BodyMeasurements { WaistCm = 100 }, new BodyWeightContext()));
        await db.SaveChangesAsync();
        return (alice, bob);
    }

    private AcceptedPlan Plan(Guid user, int offset, long revision, CoachResult result) => new()
    {
        Id = Guid.NewGuid(), UserId = user, Date = today.AddDays(offset), Revision = revision,
        ResultJson = Json.Write(result), ProfileJson = "{}"
    };

    private BodyRecord Body(Guid user, int offset, long order, BodyMeasurements measurements, BodyWeightContext context, bool deleted = false) => new()
    {
        Id = Guid.NewGuid(), UserId = user, Date = today.AddDays(offset), CreationOrder = order, Deleted = deleted,
        Measurements = measurements, WeightContextJson = Json.Write(context), PendingPhotosJson = "[]"
    };

    private async Task<HttpClient> Agent(string session)
    {
        using var owner = Browser(factory, session);
        using var response = await owner.PostAsJsonAsync("/api/personal-api-tokens", new { name = "Agent", expiresInDays = 30 });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var secret = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("secret").GetString()!;
        var agent = factory.CreateClient();
        agent.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", secret);
        return agent;
    }

    public void Dispose()
    {
        factory.Dispose();
        using var connection = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=" + file);
        Microsoft.Data.Sqlite.SqliteConnection.ClearPool(connection);
        File.Delete(file);
    }
}
