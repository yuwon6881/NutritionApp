using System.IO.Compression;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;
using Nutrition.Api.Services;
using Xunit;

namespace Nutrition.Tests;

/// <summary>
/// Exports stream to the response so they keep working as years of diary accumulate. These pin that
/// the streamed JSON is the same document the object form describes, that both formats write only
/// asynchronously to a forward-only body (as Kestrel's is), and that a failed step read is reported.
/// </summary>
public sealed class ExportStreamingTests : IAsyncLifetime
{
    private const int DiaryDays = 400;
    private const int EntriesPerDay = 6;
    private readonly string path = Path.Combine(Path.GetTempPath(), $"nutrition-export-stream-{Guid.NewGuid():N}.db");
    private AppUser user = null!;

    private AppDb Open(Guid? current = null) => new(new DbContextOptionsBuilder<AppDb>().UseSqlite($"Data Source={path}").Options) { CurrentUser = current };

    public async Task InitializeAsync()
    {
        await using (var db = Open()) { await db.Database.EnsureCreatedAsync(); }
        user = new AppUser { DisplayName = "streamer", IdentitySubject = "sub_streamer", ProfileJson = Json.Write(new Profile { Age = 34, HeightCm = 172, WeightKg = 74, Sex = "male", Activity = 1.5, Goal = "lose" }) };
        await using (var db = Open()) { db.Users.Add(user); await db.SaveChangesAsync(); }
        await using var seed = Open(user.Id);
        var start = new DateOnly(2025, 1, 1);
        for (var day = 0; day < DiaryDays; day++)
        {
            var date = start.AddDays(day);
            for (var meal = 0; meal < EntriesPerDay; meal++)
                seed.Entries.Add(new DiaryEntry { Id = Guid.NewGuid(), UserId = user.Id, Date = date, Time = $"{7 + meal * 2:00}:00", Name = $"Meal \"{meal}\" é", Quantity = 1, Unit = "serving", Calories = 300 + meal, Protein = 20, Carbs = 30, Fat = 10, Source = "manual" });
            seed.Weights.Add(new Weight { Id = Guid.NewGuid(), UserId = user.Id, Date = date, Kg = 74 - day * .01 });
        }
        seed.Foods.Add(new Food { Id = Guid.NewGuid(), UserId = user.Id, Name = "Oats", Calories = 380, Protein = 13, ServingGrams = 40, Source = "custom", PortionsJson = "[{\"label\":\"cup\",\"grams\":80}]" });
        seed.BodyRecords.Add(new BodyRecord { Id = Guid.NewGuid(), UserId = user.Id, Date = start, CreationOrder = 1, Measurements = new BodyMeasurements { WaistCm = 84 }, WeightContextJson = Json.Write(new BodyWeightContext()), PendingPhotosJson = "[]" });
        await seed.SaveChangesAsync();
    }

    public Task DisposeAsync() { Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools(); File.Delete(path); return Task.CompletedTask; }

    [Fact]
    public async Task Streamed_json_matches_the_export_document_and_writes_only_asynchronously()
    {
        await using var db = Open(user.Id);
        var service = new ExportService(db);
        var expected = JsonNode.Parse(JsonSerializer.SerializeToUtf8Bytes(await service.BuildJsonDocument(default), ExportService.ExportJsonOptions))!.AsObject();

        var body = new ForwardOnlyAsyncStream();
        await service.WriteJsonDocument(body, default);
        var actual = JsonNode.Parse(body.Written.ToArray())!.AsObject();

        // The two were built moments apart; everything else must agree, property order included.
        Assert.True(DateTime.UtcNow - actual["exportedAt"]!.GetValue<DateTime>() < TimeSpan.FromMinutes(1));
        expected.Remove("exportedAt");
        actual.Remove("exportedAt");
        Assert.Equal(expected.Select(pair => pair.Key), actual.Select(pair => pair.Key));
        Assert.True(JsonNode.DeepEquals(expected, actual));
        Assert.Equal(DiaryDays * EntriesPerDay, actual["entries"]!.AsArray().Count);
        Assert.Equal(DiaryDays, actual["weights"]!.AsArray().Count);
        var entry = actual["entries"]![0]!.AsObject();
        Assert.DoesNotContain(entry, property => property.Key is "userId" or "revision" or "deleted");
        Assert.True(body.Writes > 1, "A large export must leave in several chunks rather than one buffered body.");
    }

    [Fact]
    public async Task Csv_zip_streams_to_a_forward_only_body_with_every_row()
    {
        await using var db = Open(user.Id);
        var body = new ForwardOnlyAsyncStream();
        await new ExportService(db).WriteCsvBundle(body, default);

        using var archive = new ZipArchive(new MemoryStream(body.Written.ToArray()), ZipArchiveMode.Read);
        var entries = await Read(archive, "entries.csv");
        Assert.Equal(DiaryDays * EntriesPerDay + 1, entries.Split("\r\n", StringSplitOptions.RemoveEmptyEntries).Length);
        Assert.Contains($"entries.csv: {DiaryDays * EntriesPerDay}", await Read(archive, "README.txt"), StringComparison.Ordinal);
        Assert.Contains($"weights.csv: {DiaryDays}", await Read(archive, "README.txt"), StringComparison.Ordinal);
    }

    [Fact]
    public async Task An_unreadable_step_history_is_named_in_both_exports_instead_of_passing_as_empty()
    {
        await using (var db = Open(user.Id))
        {
            db.GoogleHealthConnections.Add(new GoogleHealthConnection { UserId = user.Id, GoogleIdHash = "hash", EncryptedGoogleId = "gid", EncryptedRefreshToken = "rt", EncryptedStepHistoryJson = "ciphertext", ConnectedAt = DateTime.UtcNow, Status = "connected", Revision = 1 });
            await db.SaveChangesAsync();
        }
        await using var read = Open(user.Id);
        var service = new ExportService(read, new FailingKms());

        var json = await service.BuildJsonDocument(default);
        Assert.Empty(json.GoogleHealthSteps);
        Assert.Contains(json.Notes, note => note.Contains("could not be read", StringComparison.Ordinal));

        var body = new ForwardOnlyAsyncStream();
        await service.WriteCsvBundle(body, default);
        using var archive = new ZipArchive(new MemoryStream(body.Written.ToArray()), ZipArchiveMode.Read);
        Assert.Contains("could not be read", await Read(archive, "README.txt"), StringComparison.Ordinal);
    }

    private static async Task<string> Read(ZipArchive archive, string name)
    {
        await using var stream = archive.GetEntry(name)!.Open();
        using var reader = new StreamReader(stream, Encoding.UTF8);
        return await reader.ReadToEndAsync();
    }

    private sealed class FailingKms : IGoogleHealthKms
    {
        public Task<string> EncryptAsync(string plaintext, CancellationToken ct) => Task.FromResult(plaintext);
        public Task<string> DecryptAsync(string ciphertext, CancellationToken ct) => throw new HttpRequestException("KMS unavailable");
    }

    /// <summary>Behaves like Kestrel's response body: no seeking, no length, and synchronous writes refused.</summary>
    private sealed class ForwardOnlyAsyncStream : Stream
    {
        public MemoryStream Written { get; } = new();
        public int Writes { get; private set; }
        public override bool CanRead => false;
        public override bool CanSeek => false;
        public override bool CanWrite => true;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override void Flush() => throw new InvalidOperationException("Synchronous flush on the response body.");
        public override Task FlushAsync(CancellationToken cancellationToken) => Task.CompletedTask;
        public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new InvalidOperationException("Synchronous write on the response body.");
        public override async ValueTask WriteAsync(ReadOnlyMemory<byte> buffer, CancellationToken cancellationToken = default)
        {
            Writes++;
            await Written.WriteAsync(buffer, cancellationToken);
        }
        public override Task WriteAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken)
            => WriteAsync(buffer.AsMemory(offset, count), cancellationToken).AsTask();
    }
}
