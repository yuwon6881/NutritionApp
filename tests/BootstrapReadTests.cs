using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;
using Nutrition.Api.Services;
using Xunit;

namespace Nutrition.Tests;

/// The app keeps its last bootstrap and the validator that came with it, and asks again with both.
public sealed class BootstrapReadTests(SharedApiFactory factory) : IClassFixture<SharedApiFactory>
{
    private async Task WithAccount(Func<HttpClient, AppDb, DateOnly, Task> test)
    {
        var (user, token) = await factory.SeedUserAndSessionAsync("bootstrap");
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDb>();
        db.CurrentUser = user.Id;
        using var client = factory.CreateBrowserClient(token);
        await Save(client, "profile", user.Id, 0, new Profile
        {
            Age = 30, HeightCm = 175, WeightKg = 80, Sex = "male", Activity = 1.4, Goal = "maintain", Maintenance = 2500, TimeZone = "UTC"
        });
        await test(client, db, DateOnly.FromDateTime(DateTime.UtcNow));
    }

    private static async Task<JsonElement> Save(HttpClient client, string kind, Guid recordId, long expectedRevision, object data, Guid? id = null)
    {
        using var response = await client.PostAsJsonAsync("/api/sync", new { id = id ?? Guid.NewGuid(), kind, recordId, expectedRevision, delete = false, data }, Json.Options);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    private static async Task<(HttpStatusCode Status, string Etag, JsonElement Body)> Bootstrap(HttpClient client, string? etag = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/bootstrap");
        if (etag != null) request.Headers.TryAddWithoutValidation("If-None-Match", etag);
        using var response = await client.SendAsync(request);
        var body = response.StatusCode == HttpStatusCode.OK ? await response.Content.ReadFromJsonAsync<JsonElement>() : default;
        return (response.StatusCode, response.Headers.ETag!.ToString(), body);
    }

    private static object Rice(DateOnly date) => new { date, name = "Rice", calories = 500, protein = 9.5, quantity = 150, unit = "g", source = "manual" };

    [Fact]
    public Task An_unchanged_account_is_answered_without_its_history() => WithAccount(async (client, _, today) =>
    {
        await Save(client, "entry", Guid.NewGuid(), 0, Rice(today));
        var first = await Bootstrap(client);
        Assert.Equal(HttpStatusCode.OK, first.Status);
        Assert.Equal(HttpStatusCode.NotModified, (await Bootstrap(client, first.Etag)).Status);
        Assert.Equal(HttpStatusCode.NotModified, (await Bootstrap(client, "W/" + first.Etag)).Status);

        await Save(client, "entry", Guid.NewGuid(), 0, Rice(today));
        var changed = await Bootstrap(client, first.Etag);
        Assert.Equal(HttpStatusCode.OK, changed.Status);
        Assert.Equal(2, changed.Body.GetProperty("entries").GetArrayLength());
    });

    [Fact]
    public Task Logging_food_today_answers_with_the_row_and_validator_of_the_next_bootstrap() => WithAccount(async (client, _, today) =>
    {
        var before = await Bootstrap(client);
        var record = Guid.NewGuid();
        var mutation = Guid.NewGuid();

        var saved = await Save(client, "entry", record, 0, Rice(today), mutation);

        var etag = saved.GetProperty("bootstrapEtag").GetString()!;
        Assert.Equal(HttpStatusCode.NotModified, (await Bootstrap(client, etag)).Status);
        var after = await Bootstrap(client);
        Assert.Equal(etag, after.Etag);
        Assert.Equal(before.Body.GetProperty("revision").GetInt64() + 1, saved.GetProperty("revision").GetInt64());
        Assert.Equal(after.Body.GetProperty("entries")[0].GetRawText(), saved.GetProperty("entries")[0].GetRawText());
        // Only today's food changed: no estimate moved, so a device that adds the row holds everything.
        foreach (var estimates in before.Body.GetProperty("energyEstimates").EnumerateArray().Zip(after.Body.GetProperty("energyEstimates").EnumerateArray()))
            foreach (var field in new[] { "date", "expenditure", "suggestedCalories", "trendWeightKg", "holdReason" })
                Assert.Equal(estimates.First.GetProperty(field).GetRawText(), estimates.Second.GetProperty(field).GetRawText());

        // A repeat is answered from its receipt and cannot vouch for what was written since.
        var repeated = await Save(client, "entry", record, 0, Rice(today), mutation);
        Assert.Equal(saved.GetProperty("revision").GetInt64(), repeated.GetProperty("revision").GetInt64());
        Assert.Equal(JsonValueKind.Null, repeated.GetProperty("bootstrapEtag").ValueKind);
    });

    [Fact]
    public Task A_card_view_choice_answers_with_the_next_validator() => WithAccount(async (client, db, _) =>
    {
        var saved = await Save(client, "settings", db.CurrentUser!.Value, 0, new { energyChartView = "balance" });
        var after = await Bootstrap(client);
        Assert.Equal(after.Etag, saved.GetProperty("bootstrapEtag").GetString());
        Assert.Equal("balance", after.Body.GetProperty("settings").GetProperty("energyChartView").GetString());
    });

    [Fact]
    public Task Weigh_ins_split_into_the_window_and_the_seed_before_it() => WithAccount(async (client, db, today) =>
    {
        var user = db.CurrentUser!.Value;
        foreach (var (offset, deleted) in new[] { (5, false), (6, true), (89, false), (90, false), (91, true), (145, false), (146, false) })
            db.Weights.Add(new Weight { Id = Guid.NewGuid(), UserId = user, Date = today.AddDays(-offset), Kg = 70 + offset * .1, Deleted = deleted, Revision = 1 });
        await db.SaveChangesAsync();

        var body = (await Bootstrap(client)).Body;

        int[] Offsets(string name) => body.GetProperty(name).EnumerateArray()
            .Select(row => today.DayNumber - DateOnly.Parse(row.GetProperty("date").GetString()!).DayNumber).ToArray();
        // A removed weigh-in inside the window is sent so the device can remove its own copy.
        Assert.Equal([89, 6, 5], Offsets("weights"));
        Assert.Equal([145, 90], Offsets("weightTrendSeed"));
    });

    [Fact]
    public void A_removed_phase_decision_does_not_complete_a_goal()
    {
        var today = new DateOnly(2026, 12, 28);
        var plans = new[] { 1L, 2L }.Select(revision => new AcceptedPlan
        {
            Date = today, ProfileRevision = revision, ResultJson = Json.Write(new CoachResult(true, false, 2000, 2500, 150, 65, 200, "steady"))
        }).ToArray();
        var history = GoalHistoryRead.Build(plans,
        [
            new() { ProfileRevision = 1, Decision = "completed", Date = today },
            new() { ProfileRevision = 1, Decision = "completed", Date = today.AddDays(-3) },
            new() { ProfileRevision = 2, Decision = "completed", Date = today, Deleted = true }
        ]);
        Assert.Equal(today.AddDays(-3), history[0].CompletedOn);
        Assert.Null(history[1].CompletedOn);
    }
}
