using System.IO.Compression;
using System.Text;
using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;

namespace Nutrition.Api.Services;

public sealed record ExportSettings(
    int CheckInWeekday,
    long Revision,
    DateOnly? ChangedDate,
    string WeightUnit,
    string EnergyUnit,
    string HeightUnit,
    string MissingDayAction = "ask",
    string WeightGoalMetric = "scale");

public sealed record ExportPhoto(
    Guid Id,
    Guid SetId,
    DateOnly Date,
    string Angle,
    int Bytes,
    string Status,
    DateTime Created,
    string DownloadPath);

public sealed record NutritionExport(
    int SchemaVersion,
    DateTime ExportedAt,
    Profile? Profile,
    ExportSettings Settings,
    IReadOnlyList<string> Notes,
    IReadOnlyList<DiaryEntry> Entries,
    IReadOnlyList<Food> Foods,
    IReadOnlyList<Weight> Weights,
    IReadOnlyList<DayStatus> Days,
    IReadOnlyList<AcceptedPlan> Plans,
    IReadOnlyList<CheckInDecision> CheckIns,
    IReadOnlyList<PhaseDecision> PhaseDecisions,
    IReadOnlyList<DailyExpenditureEstimate> ExpenditureEstimates,
    IReadOnlyList<ExportPhoto> PhysiquePhotos,
    IReadOnlyList<BodyRecordView> BodyRecords,
    IReadOnlyList<ExportStepDay> GoogleHealthSteps);

public sealed record ExportStepDay(DateOnly Date, int? StepCount);

public sealed partial class ExportService(AppDb db, IGoogleHealthKms? kms = null)
{
    private const int JsonSchemaVersion = 5;
    private const string PhotoNote = "Physique photo binaries are excluded; download_path is an authenticated metadata route.";
    private const string StepsUnreadableNote = "Google Health step history could not be read for this export; google_health_steps is empty. Try the export again later.";

    /// <summary>
    /// The whole export as one object. The endpoint streams the same document with
    /// <see cref="WriteJsonDocument"/>; this form stays for callers that need the values.
    /// </summary>
    public async Task<NutritionExport> BuildJsonDocument(CancellationToken ct)
    {
        var header = await ReadHeader(ct);
        return new NutritionExport(
            SchemaVersion: JsonSchemaVersion,
            ExportedAt: DateTime.UtcNow,
            Profile: header.Profile,
            Settings: header.Settings,
            Notes: header.Notes,
            Entries: await EntryRows.ToListAsync(ct),
            Foods: await FoodRows.ToListAsync(ct),
            Weights: await WeightRows.ToListAsync(ct),
            Days: await DayRows.ToListAsync(ct),
            Plans: await PlanRows.ToListAsync(ct),
            CheckIns: await CheckInRows.ToListAsync(ct),
            PhaseDecisions: await PhaseDecisionRows.ToListAsync(ct),
            ExpenditureEstimates: await EstimateRows.ToListAsync(ct),
            PhysiquePhotos: await PhotoRows.ToListAsync(ct),
            BodyRecords: await BuildBodyRecords(ct),
            GoogleHealthSteps: header.Steps);
    }

    // One definition of each table's rows and order, shared by the JSON and CSV exports.
    private IQueryable<DiaryEntry> EntryRows => db.Entries.AsNoTracking().Where(item => !item.Deleted).OrderBy(item => item.Date).ThenBy(item => item.Time).ThenBy(item => item.Id);
    private IQueryable<Food> FoodRows => db.Foods.AsNoTracking().Where(item => !item.Deleted).OrderBy(item => item.Name).ThenBy(item => item.Id);
    private IQueryable<Weight> WeightRows => db.Weights.AsNoTracking().Where(item => !item.Deleted).OrderBy(item => item.Date).ThenBy(item => item.Id);
    private IQueryable<DayStatus> DayRows => db.Days.AsNoTracking().Where(item => !item.Deleted).OrderBy(item => item.Date).ThenBy(item => item.Id);
    private IQueryable<AcceptedPlan> PlanRows => db.Plans.AsNoTracking().Where(item => !item.Deleted).OrderBy(item => item.Date).ThenBy(item => item.Revision).ThenBy(item => item.Id);
    private IQueryable<CheckInDecision> CheckInRows => db.CheckIns.AsNoTracking().Where(item => !item.Deleted).OrderBy(item => item.WeekStart).ThenBy(item => item.Date).ThenBy(item => item.Revision).ThenBy(item => item.Id);
    private IQueryable<PhaseDecision> PhaseDecisionRows => db.PhaseDecisions.AsNoTracking().Where(item => !item.Deleted).OrderBy(item => item.Date).ThenBy(item => item.ProfileRevision).ThenBy(item => item.Id);
    private IQueryable<DailyExpenditureEstimate> EstimateRows => db.ExpenditureEstimates.AsNoTracking().OrderBy(item => item.Date).ThenBy(item => item.SourceRevision);
    private IQueryable<ExportPhoto> PhotoRows => db.Photos.AsNoTracking().Where(item => !item.Deleted && item.Status == "complete")
        .OrderBy(item => item.Date).ThenBy(item => item.SetId).ThenBy(item => item.Angle).ThenBy(item => item.Id)
        .Select(item => new ExportPhoto(item.Id, item.SetId, item.Date, item.Angle, item.Bytes, item.Status, item.Created, $"/api/photos/{item.Id}/content"));

    private sealed record ExportHeader(Profile? Profile, ExportSettings Settings, IReadOnlyList<string> Notes, IReadOnlyList<ExportStepDay> Steps);

    /// <summary>The small leading fields. Steps are read first so a failed read is named in the notes.</summary>
    private async Task<ExportHeader> ReadHeader(CancellationToken ct)
    {
        var user = await db.Users.AsNoTracking().SingleAsync(item => item.Id == db.CurrentUser, ct);
        var profile = user.ProfileJson.Length == 0 ? null : Json.Read<Profile>(user.ProfileJson);
        var settings = new ExportSettings(user.CheckInWeekday, user.CoachingSettingsRevision, user.CoachingSettingsChangedDate, user.WeightUnit, user.EnergyUnit, user.HeightUnit, user.MissingDayAction ?? "ask", user.WeightGoalMetric ?? "scale");
        var steps = await ReadGoogleHealthSteps(ct);
        IReadOnlyList<string> notes = steps.Unreadable ? [PhotoNote, StepsUnreadableNote] : [PhotoNote];
        return new ExportHeader(profile, settings, notes, steps.Days);
    }

    /// <summary>
    /// Writes the CSV ZIP straight to <paramref name="output"/>, which may be a forward-only response
    /// body: every write is asynchronous and rows stream from the database one at a time, so memory
    /// stays flat however many years of diary the account holds.
    /// </summary>
    public async Task WriteCsvBundle(Stream output, CancellationToken ct)
    {
        var user = await db.Users.AsNoTracking().SingleAsync(item => item.Id == db.CurrentUser, ct);
        var steps = await ReadGoogleHealthSteps(ct);

        // Entry headers and data descriptors are written synchronously; the drain buffer absorbs them.
        await using var body = new AsyncDrainStream(output);
        await using (var archive = await ZipArchive.CreateAsync(body, ZipArchiveMode.Create, leaveOpen: true, entryNameEncoding: null, ct))
            await WriteCsvEntries(archive, user, steps, ct);
        await body.FlushAsync(ct);
    }

    private async Task WriteCsvEntries(ZipArchive archive, AppUser user, StepHistory steps, CancellationToken ct)
    {
        var counts = new Dictionary<string, int>(StringComparer.Ordinal);
        counts["profile.csv"] = await WriteProfile(archive, user, ct);
        counts["entries.csv"] = await WriteEntries(archive, ct);
        counts["days.csv"] = await WriteDays(archive, ct);
        counts["weights.csv"] = await WriteWeights(archive, ct);
        counts["foods.csv"] = await WriteFoods(archive, ct);
        counts["plans.csv"] = await WritePlans(archive, ct);
        counts["check-ins.csv"] = await WriteCheckIns(archive, ct);
        counts["phase-decisions.csv"] = await WritePhaseDecisions(archive, ct);
        counts["expenditure-estimates.csv"] = await WriteExpenditureEstimates(archive, ct);
        counts["physique-photos.csv"] = await WritePhotos(archive, ct);
        counts["body-records.csv"] = await WriteBodyRecords(archive, ct);
        counts["google-health-steps.csv"] = await WriteGoogleHealthSteps(archive, steps.Days, ct);
        await WriteReadme(archive, counts, steps.Unreadable, ct);
    }

    private static async Task<int> WriteProfile(ZipArchive archive, AppUser user, CancellationToken ct)
        => await WriteCsv(archive, "profile.csv", async writer =>
        {
            await writer.WriteAsync(Csv.Line(Csv.Field("key"), Csv.Field("value")));
            var rows = new (string Key, string? Value)[] {
                ("id", user.Id.ToString("D")),
                ("display_name", user.DisplayName),
                ("username", user.DisplayName),
                ("revision", user.Revision.ToString(CultureInfo.InvariantCulture)),
                ("profile_revision", user.ProfileRevision.ToString(CultureInfo.InvariantCulture)),
                ("coaching_settings_revision", user.CoachingSettingsRevision.ToString(CultureInfo.InvariantCulture)),
                ("trajectory_revision", user.TrajectoryRevision.ToString(CultureInfo.InvariantCulture)),
                ("check_in_weekday", user.CheckInWeekday.ToString(CultureInfo.InvariantCulture)),
                ("coaching_settings_changed_date", user.CoachingSettingsChangedDate?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)),
                ("weight_unit", user.WeightUnit),
                ("energy_unit", user.EnergyUnit),
                ("height_unit", user.HeightUnit),
                ("missing_day_action", user.MissingDayAction ?? "ask"),
                ("profile_json", user.ProfileJson.Length == 0 ? null : user.ProfileJson)
            };
            foreach (var row in rows) await writer.WriteAsync(Csv.Line(Csv.Field(row.Key), Csv.Field(row.Value)));
            return rows.Length;
        }, ct);

    private async Task<int> WriteEntries(ZipArchive archive, CancellationToken ct)
        => await WriteCsv(archive, "entries.csv", async writer =>
        {
            await writer.WriteAsync(Csv.Line("id", "date", "time", "name", "quantity", "unit", "portion_label", "portion_grams", "measure", "calories", "protein_g", "fat_g", "carbs_g", "fiber_g", "source", "revision"));
            var count = 0;
            await foreach (var item in EntryRows.AsAsyncEnumerable().WithCancellation(ct))
            {
                await writer.WriteAsync(Csv.Line(Csv.Field(item.Id), Csv.Field(item.Date), Csv.Field(item.Time), Csv.Field(item.Name), Csv.Field(item.Quantity), Csv.Field(item.Unit), Csv.Field(item.PortionLabel), Csv.Field(item.PortionGrams), Csv.Field(item.Measure), Csv.Field(item.Calories), Csv.Field(item.Protein), Csv.Field(item.Fat), Csv.Field(item.Carbs), Csv.Field(item.Fiber), Csv.Field(item.Source), Csv.Field(item.Revision)));
                count++;
            }
            return count;
        }, ct);

    private async Task<int> WriteDays(ZipArchive archive, CancellationToken ct)
        => await WriteCsv(archive, "days.csv", async writer =>
        {
            await writer.WriteAsync(Csv.Line("id", "date", "status", "revision"));
            var count = 0;
            await foreach (var item in DayRows.AsAsyncEnumerable().WithCancellation(ct))
            {
                await writer.WriteAsync(Csv.Line(Csv.Field(item.Id), Csv.Field(item.Date), Csv.Field(item.Status), Csv.Field(item.Revision)));
                count++;
            }
            return count;
        }, ct);

    private async Task<int> WriteWeights(ZipArchive archive, CancellationToken ct)
        => await WriteCsv(archive, "weights.csv", async writer =>
        {
            await writer.WriteAsync(Csv.Line("id", "date", "kg", "revision", "context", "source"));
            var count = 0;
            await foreach (var item in WeightRows.AsAsyncEnumerable().WithCancellation(ct))
            {
                await writer.WriteAsync(Csv.Line(Csv.Field(item.Id), Csv.Field(item.Date), Csv.Field(item.Kg), Csv.Field(item.Revision), Csv.Field(item.Context), Csv.Field(item.Source)));
                count++;
            }
            return count;
        }, ct);

    private async Task<int> WriteFoods(ZipArchive archive, CancellationToken ct)
        => await WriteCsv(archive, "foods.csv", async writer =>
        {
            await writer.WriteAsync(Csv.Line("id", "name", "calories", "protein_g", "fat_g", "carbs_g", "fiber_g", "serving_grams", "measure", "portions_json", "ingredients_json", "cooked_yield_grams", "favourite", "barcode", "source", "revision"));
            var count = 0;
            await foreach (var item in FoodRows.AsAsyncEnumerable().WithCancellation(ct))
            {
                await writer.WriteAsync(Csv.Line(Csv.Field(item.Id), Csv.Field(item.Name), Csv.Field(item.Calories), Csv.Field(item.Protein), Csv.Field(item.Fat), Csv.Field(item.Carbs), Csv.Field(item.Fiber), Csv.Field(item.ServingGrams), Csv.Field(item.Measure), Csv.Field(item.PortionsJson), Csv.Field(item.IngredientsJson), Csv.Field(item.CookedYieldGrams), Csv.Field(item.Favourite), Csv.Field(item.Barcode), Csv.Field(item.Source), Csv.Field(item.Revision)));
                count++;
            }
            return count;
        }, ct);

    private async Task<int> WritePlans(ZipArchive archive, CancellationToken ct)
        => await WriteCsv(archive, "plans.csv", async writer =>
        {
            await writer.WriteAsync(Csv.Line("id", "date", "input_revision", "profile_revision", "coaching_settings_revision", "check_in_weekday", "eligible", "adaptive", "calories", "expenditure", "protein_g", "fat_g", "carbs_g", "explanation", "version", "weekly_calories", "daily_calories", "goal_rate_percent", "effective_goal", "result_json"));
            var count = 0;
            await foreach (var item in PlanRows.AsAsyncEnumerable().WithCancellation(ct))
            {
                var result = Json.Read<CoachResult>(item.ResultJson);
                await writer.WriteAsync(Csv.Line(Csv.Field(item.Id), Csv.Field(item.Date), Csv.Field(item.InputRevision), Csv.Field(item.ProfileRevision), Csv.Field(item.CoachingSettingsRevision), Csv.Field(item.CheckInWeekday), Csv.Field(result.Eligible), Csv.Field(result.Adaptive), Csv.Field(result.Calories), Csv.Field(result.Expenditure), Csv.Field(result.Protein), Csv.Field(result.Fat), Csv.Field(result.Carbs), Csv.Field(result.Explanation), Csv.Field(result.Version), Csv.Field(result.WeeklyCalories), Csv.Field(result.DailyCalories is null ? null : Json.Write(result.DailyCalories)), Csv.Field(result.GoalRatePercent), Csv.Field(result.EffectiveGoal), Csv.Field(item.ResultJson)));
                count++;
            }
            return count;
        }, ct);

    private async Task<int> WriteCheckIns(ZipArchive archive, CancellationToken ct)
        => await WriteCsv(archive, "check-ins.csv", async writer =>
        {
            await writer.WriteAsync(Csv.Line("id", "week_start", "check_in_weekday", "date", "decision", "input_revision", "result_json", "revision"));
            var count = 0;
            await foreach (var item in CheckInRows.AsAsyncEnumerable().WithCancellation(ct))
            {
                await writer.WriteAsync(Csv.Line(Csv.Field(item.Id), Csv.Field(item.WeekStart), Csv.Field(item.CheckInWeekday), Csv.Field(item.Date), Csv.Field(item.Decision), Csv.Field(item.InputRevision), Csv.Field(item.ResultJson), Csv.Field(item.Revision)));
                count++;
            }
            return count;
        }, ct);

    private async Task<int> WritePhaseDecisions(ZipArchive archive, CancellationToken ct)
        => await WriteCsv(archive, "phase-decisions.csv", async writer =>
        {
            await writer.WriteAsync(Csv.Line("id", "date", "profile_revision", "reached_by", "decision", "revision"));
            var count = 0;
            await foreach (var item in PhaseDecisionRows.AsAsyncEnumerable().WithCancellation(ct))
            {
                await writer.WriteAsync(Csv.Line(Csv.Field(item.Id), Csv.Field(item.Date), Csv.Field(item.ProfileRevision), Csv.Field(item.ReachedBy), Csv.Field(item.Decision), Csv.Field(item.Revision)));
                count++;
            }
            return count;
        }, ct);

    private async Task<int> WriteExpenditureEstimates(ZipArchive archive, CancellationToken ct)
        => await WriteCsv(archive, "expenditure-estimates.csv", async writer =>
        {
            await writer.WriteAsync(Csv.Line("date", "expenditure", "suggested_calories", "confidence", "hold_reason", "source_revision", "algorithm_version", "observed", "gain", "trend_weight_kg", "effective_goal", "goal_rate_percent"));
            var count = 0;
            await foreach (var item in EstimateRows.AsAsyncEnumerable().WithCancellation(ct))
            {
                await writer.WriteAsync(Csv.Line(Csv.Field(item.Date), Csv.Field(item.Expenditure), Csv.Field(item.SuggestedCalories), Csv.Field(item.Confidence), Csv.Field(item.HoldReason), Csv.Field(item.SourceRevision), Csv.Field(item.AlgorithmVersion), Csv.Field(item.Observed), Csv.Field(item.Gain), Csv.Field(item.TrendWeightKg), Csv.Field(item.EffectiveGoal), Csv.Field(item.GoalRatePercent)));
                count++;
            }
            return count;
        }, ct);

    private async Task<int> WritePhotos(ZipArchive archive, CancellationToken ct)
        => await WriteCsv(archive, "physique-photos.csv", async writer =>
        {
            await writer.WriteAsync(Csv.Line("id", "set_id", "date", "angle", "bytes", "status", "created_at", "download_path"));
            var count = 0;
            await foreach (var item in db.Photos.AsNoTracking().Where(photo => !photo.Deleted && photo.Status == "complete").OrderBy(photo => photo.Date).ThenBy(photo => photo.SetId).ThenBy(photo => photo.Angle).ThenBy(photo => photo.Id).AsAsyncEnumerable().WithCancellation(ct))
            {
                await writer.WriteAsync(Csv.Line(Csv.Field(item.Id), Csv.Field(item.SetId), Csv.Field(item.Date), Csv.Field(item.Angle), Csv.Field(item.Bytes), Csv.Field(item.Status), Csv.Field(item.Created), Csv.Field($"/api/photos/{item.Id}/content")));
                count++;
            }
            return count;
        }, ct);

    private static async Task WriteReadme(ZipArchive archive, IReadOnlyDictionary<string, int> counts, bool stepsUnreadable, CancellationToken ct)
    {
        var entry = archive.CreateEntry("README.txt", CompressionLevel.Fastest);
        await using var stream = await entry.OpenAsync(ct);
        await using var writer = new StreamWriter(stream, new UTF8Encoding(false), CsvBufferChars, leaveOpen: false);
        await writer.WriteAsync("NutritionApp CSV export\r\n");
        await writer.WriteAsync("csvSchemaVersion=7\r\n\r\n");
        await writer.WriteAsync("Files use RFC 4180 commas and CRLF line endings. CSV files are UTF-8 with a BOM for spreadsheet compatibility.\r\n");
        await writer.WriteAsync("Null values are empty cells. Text beginning with =, +, -, @, tab, or carriage return is prefixed with an apostrophe.\r\n");
        await writer.WriteAsync("Dates use yyyy-MM-dd; timestamps use yyyy-MM-ddTHH:mm:ssZ; numeric values are invariant round-trip values.\r\n");
        await writer.WriteAsync("weights.csv is always kilograms, regardless of the account display preference.\r\n");
        await writer.WriteAsync("The optional context column records the user's explanation for an unusual weigh-in; temporary contexts are excluded from calorie-estimation trends.\r\n");
        await writer.WriteAsync("The weights.csv source column is manual for weigh-ins entered or edited in NutritionApp and google_health for unedited weigh-ins imported from Google Health.\r\n");
        await writer.WriteAsync("body-records.csv uses canonical centimetres and kilograms. Body fat uses percent; blank measurements and snapshots are unknown. Photo set_id is the Body record id; photo_ids includes pending relationships. Frozen weight source dates, capture time, provenance and calculation version are exported unchanged.\r\n");
        await writer.WriteAsync("Physique photo binaries are excluded. physique-photos.csv includes metadata and authenticated download paths.\r\n");
        await writer.WriteAsync("google-health-steps.csv includes rolling daily step counts imported from Google Health without authentication tokens, ciphertext, or provider identifiers.\r\n\r\n");
        if (stepsUnreadable) await writer.WriteAsync(StepsUnreadableNote.Replace("google_health_steps", "google-health-steps.csv", StringComparison.Ordinal) + "\r\n\r\n");
        await writer.WriteAsync("Data rows per file:\r\n");
        foreach (var pair in counts) await writer.WriteAsync($"{pair.Key}: {pair.Value}\r\n");
        await writer.FlushAsync(ct);
    }

    private static async Task<int> WriteCsv(ZipArchive archive, string name, Func<StreamWriter, Task<int>> write, CancellationToken ct)
    {
        var entry = archive.CreateEntry(name, CompressionLevel.Fastest);
        await using var stream = await entry.OpenAsync(ct);
        await using var writer = new StreamWriter(stream, new UTF8Encoding(encoderShouldEmitUTF8Identifier: true), CsvBufferChars, leaveOpen: false);
        ct.ThrowIfCancellationRequested();
        var count = await write(writer);
        await writer.FlushAsync(ct);
        return count;
    }

    private sealed record StepHistory(IReadOnlyList<ExportStepDay> Days, bool Unreadable);

    /// <summary>
    /// Step history is decrypted through KMS. A failed read must not fail the whole export, but it is
    /// reported in the export's notes rather than passed off as an account with no steps.
    /// </summary>
    private async Task<StepHistory> ReadGoogleHealthSteps(CancellationToken ct)
    {
        if (kms == null) return new([], false);
        var conn = await db.GoogleHealthConnections.AsNoTracking().SingleOrDefaultAsync(c => c.UserId == db.CurrentUser, ct);
        if (conn == null || string.IsNullOrEmpty(conn.EncryptedStepHistoryJson) || conn.EncryptedStepHistoryJson == "[]")
            return new([], false);

        try
        {
            var json = await kms.DecryptAsync(conn.EncryptedStepHistoryJson, ct);
            if (string.IsNullOrEmpty(json) || json == "[]") return new([], false);
            var days = System.Text.Json.JsonSerializer.Deserialize<List<GoogleHealthDay>>(json);
            if (days == null) return new([], false);
            return new(days.OrderBy(d => d.Date).Select(d => new ExportStepDay(d.Date, d.Count)).ToList(), false);
        }
        catch (Exception) when (!ct.IsCancellationRequested)
        {
            return new([], true);
        }
    }

    private static async Task<int> WriteGoogleHealthSteps(ZipArchive archive, IReadOnlyList<ExportStepDay> steps, CancellationToken ct)
        => await WriteCsv(archive, "google-health-steps.csv", async writer =>
        {
            await writer.WriteAsync(Csv.Line("date", "step_count"));
            foreach (var item in steps)
            {
                await writer.WriteAsync(Csv.Line(Csv.Field(item.Date), Csv.Field(item.StepCount)));
            }
            return steps.Count;
        }, ct);

    private async Task<IReadOnlyList<BodyRecordView>> BuildBodyRecords(CancellationToken ct)
    {
        var records=await db.BodyRecords.AsNoTracking().Where(b=>!b.Deleted).OrderBy(b=>b.Date).ThenBy(b=>b.CreationOrder).ToListAsync(ct);
        var photos=await db.Photos.AsNoTracking().Where(p=>!p.Deleted).ToListAsync(ct);
        var bySet=photos.ToLookup(p=>p.SetId);
        return records.Select(b=>BodyRecordService.View(b,bySet[b.Id])).ToList();
    }

    private async Task<int> WriteBodyRecords(ZipArchive archive,CancellationToken ct)
        =>await WriteCsv(archive,"body-records.csv",async writer=>
        {
            var fields=BodyRecordService.MeasurementFields.ToArray();
            var names=fields.Select(field=>System.Text.RegularExpressions.Regex.Replace(field.Key,"[A-Z]",match=>"_"+match.Value.ToLowerInvariant()));
            await writer.WriteAsync(Csv.Line(new[]{"id","date","creation_order","revision","created_at","updated_at"}.Concat(names)
                .Concat(new[]{"body_fat_method","scale_kg","scale_source_date","trend_kg","trend_source_date","snapshot_captured_at","calculation_version","provenance","photo_ids"}).ToArray()));
            var records=await BuildBodyRecords(ct);
            foreach(var body in records)
            {
                var snapshot=body.WeightContext;
                await writer.WriteAsync(Csv.Line(new[]{Csv.Field(body.Id),Csv.Field(body.Date),Csv.Field(body.CreationOrder),Csv.Field(body.Revision),Csv.Field(body.Created),Csv.Field(body.Updated)}
                    .Concat(fields.Select(field=>Csv.Field((double?)field.Value.GetValue(body.Measurements))))
                    .Concat(new[]{Csv.Field(body.BodyFatMethod),Csv.Field(snapshot.ScaleKg),Csv.Field(snapshot.ScaleDate),Csv.Field(snapshot.TrendKg),Csv.Field(snapshot.TrendDate),Csv.Field(snapshot.CapturedAt),Csv.Field(snapshot.CalculationVersion),Csv.Field(snapshot.Provenance),Csv.Field(string.Join(";",body.Photos.Select(p=>p.Id)))}).ToArray()));
            }
            return records.Count;
        },ct);
}
