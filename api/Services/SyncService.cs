using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;

namespace Nutrition.Api.Services;

public record Mutation(Guid Id, string Kind, Guid RecordId, long ExpectedRevision, JsonElement Data, bool Delete = false);
public record CoachingSettingsInput(int? CheckInWeekday = null, string? WeightUnit = null, string? EnergyUnit = null, string? HeightUnit = null, string? MissingDayAction = null, string? WeightGoalMetric = null, string? ProgressTab = null, string? WeightChartView = null, string? EnergyChartView = null, string? TodayNutritionView = null, string? WeightPeriod = null, string? EnergyPeriod = null, string? ActivityView = null)
{
    /// <summary>
    /// Which view of a card is open is not a coaching setting. The latest choice wins, so it needs no
    /// review and leaves the revision that guards the real settings alone.
    /// </summary>
    public bool ChangesOnlyViews =>
        CheckInWeekday is null && (WeightUnit ?? EnergyUnit ?? HeightUnit ?? MissingDayAction ?? WeightGoalMetric) is null &&
        (ProgressTab ?? WeightChartView ?? EnergyChartView ?? TodayNutritionView ?? WeightPeriod ?? EnergyPeriod ?? ActivityView) is not null;
}
public sealed partial class SyncService(AppDb db,StorageService? storage=null,ExpenditureTrajectoryService? trajectory=null,GoogleHealthWeightSyncService? weightSync=null,GoogleHealthNutritionSyncService? nutritionSync=null)
{
    public async Task<long> Apply(Mutation op, CancellationToken ct) => (await Write(op, ct)).Revision;

    /// <summary>
    /// Applies a mutation once and returns the canonical rows its device should show. A replay returns the rows saved
    /// with the first answer, without the validator: later writes may have moved the account on.
    /// </summary>
    public async Task<SyncWriteResult> Write(Mutation op, CancellationToken ct)
    {
        if(op.Kind=="weight_move")return await WriteWeightMove(op,ct);
        var uid = db.CurrentUser ?? throw new DomainException("Sign in again.", 401);
        Validation.Require(op.Id != Guid.Empty && op.RecordId != Guid.Empty, "Mutation identity is required.");
        var hash = AuthService.Hash(Json.Write(op));
        await using var gate = await MutationLock.Acquire(db, uid, ct);
        var receipt = await db.Receipts.SingleOrDefaultAsync(x => x.Id == op.Id, ct);
        if (receipt != null) { Validation.Require(receipt.Hash == hash, "Idempotency key reused for different data.", 409); return await SyncWriteResults.Replay(db, op, receipt, ct); }
        var account = await BootstrapAccount.Read(db, db.Users, ct);
        var user = account.User;
        // A dated record is read before the write replaces it: a move or a delete has to rebuild the
        // trajectory from the earliest date it touches, which the incoming payload alone cannot name.
        DateOnly? storedDate=null,mutatedDate=null;
        Weight? previousWeight=null;
        DiaryEntry? previousEntry=null;
        DayStatus? savedDay=null;
        if(op.Kind is "entry" or "weight" or "day")
        {
            if(op.Kind=="weight")
            {
                previousWeight=await db.Weights.SingleOrDefaultAsync(w=>w.Id==op.RecordId,ct);
                storedDate=previousWeight?.Date;
            }
            else if(op.Kind=="entry")
            {
                previousEntry=await db.Entries.SingleOrDefaultAsync(e=>e.Id==op.RecordId,ct);
                storedDate=previousEntry?.Date;
            }
            else
            {
                savedDay=await db.Days.SingleOrDefaultAsync(d=>d.Id==op.RecordId,ct);
                storedDate=savedDay?.Date;
            }
            if(op.Data.ValueKind==JsonValueKind.Object&&op.Data.TryGetProperty("date",out var dateValue)&&dateValue.ValueKind==JsonValueKind.String)
                mutatedDate=dateValue.Deserialize<DateOnly>();
        }
        // Tenant filters make records owned by another account equally absent.
        Validation.Require(!op.Delete || !((op.Kind == "entry" && previousEntry is null) ||
                                           (op.Kind == "weight" && previousWeight is null)),
            "This record no longer exists.", 404);
        var revision = user.Revision + 1;
        if(op.Kind=="weight"&&!op.Delete&&previousWeight==null&&op.ExpectedRevision==0&&mutatedDate!=null)
        {
            var tombstone=await db.Weights.SingleOrDefaultAsync(w=>w.Date==mutatedDate&&w.Deleted,ct);
            if(tombstone!=null){op=op with{RecordId=tombstone.Id,ExpectedRevision=tombstone.Revision};previousWeight=tombstone;}
        }
        var previousWeightForSync=previousWeight is null?null:Snapshot(previousWeight);
        var keptSavedDay = false;
        var replacedImport = false;
        DateOnly? trajectoryFrom = null;
        switch (op.Kind)
        {
            case "profile":
                Validation.Require(!op.Delete && op.ExpectedRevision == user.ProfileRevision, "Profile changed on another device. Review before retrying.", 409);
                var profile = op.Data.Deserialize<Profile>(Json.Options) ?? throw new DomainException("Profile is required.");
                if (profile.Sex == "male") profile = profile with { PregnancyOrBreastfeeding = false };
                profile = ActivityLevels.Apply(profile);
                Validation.Profile(profile); user.ProfileJson = Json.Write(profile); user.ProfileRevision = revision;
                trajectoryFrom = ProfileClock.Today(user.ProfileJson).AddDays(-(ExpenditureTrajectoryService.BackfillDays - 1));
                break;
            case "settings":
                var settings = op.Data.Deserialize<CoachingSettingsInput>(Json.Options) ?? throw new DomainException("Coaching settings are required.");
                Validation.Require(!op.Delete && (settings.ChangesOnlyViews || op.ExpectedRevision == user.CoachingSettingsRevision), "Coaching settings changed on another device. Review before retrying.", 409);
                var weekday = settings.CheckInWeekday ?? user.CheckInWeekday;
                var weightUnit = settings.WeightUnit ?? user.WeightUnit;
                var energyUnit = settings.EnergyUnit ?? user.EnergyUnit;
                var heightUnit = settings.HeightUnit ?? user.HeightUnit;
                var missingDayAction = settings.MissingDayAction ?? user.MissingDayAction;
                var weightGoalMetric = settings.WeightGoalMetric ?? user.WeightGoalMetric;
                var progressTab = settings.ProgressTab ?? user.ProgressTab;
                var weightChartView = settings.WeightChartView ?? user.WeightChartView;
                var activityView = settings.ActivityView ?? user.ActivityView;
                Validation.Require(activityView is null or "steps" or "workouts", "Choose a valid activity view.");
                var energyChartView = settings.EnergyChartView ?? user.EnergyChartView;
                var todayNutritionView = settings.TodayNutritionView ?? user.TodayNutritionView;
                var weightPeriod = settings.WeightPeriod ?? user.WeightPeriod;
                var energyPeriod = settings.EnergyPeriod ?? user.EnergyPeriod;
                CheckInWeek.ValidateWeekday(weekday);
                Validation.Units(weightUnit, energyUnit, heightUnit);
                Validation.Require(missingDayAction is "ask" or "fasting" or "not_logged", "Choose a valid unlogged day setting.");
                Validation.Require(weightGoalMetric is "scale" or "trend", "Choose a valid weight goal metric.");
                Validation.Require(progressTab is null or "weight" or "energy" or "body" or "activity", "Choose a valid progress tab.");
                Validation.Require(weightChartView is null or "both" or "scale" or "trend", "Choose a valid weight chart view.");
                Validation.Require(energyChartView is null or "intake" or "balance" or "maintenance" or "coaching", "Choose a valid energy chart view.");
                Validation.Require(todayNutritionView is null or "remaining" or "current", "Choose a valid Today nutrition view.");
                Validation.Require(weightPeriod is null or "week" or "month" or "six-months" or "year" or "all", "Choose a valid weight period.");
                Validation.Require(energyPeriod is null or "week" or "month" or "six-months" or "year" or "all", "Choose a valid energy period.");
                if(user.CheckInWeekday!=weekday){user.CadenceRevision=revision;user.CadenceChangedDate=ProfileClock.Today(user.ProfileJson);}
                user.CheckInWeekday = weekday;
                user.WeightUnit = weightUnit;
                user.EnergyUnit = energyUnit;
                user.HeightUnit = heightUnit;
                user.MissingDayAction = missingDayAction;
                if(user.WeightGoalMetric!=weightGoalMetric)
                {
                    user.WeightGoalMetricRevision=revision;
                    // Going back to the scale ends a wait for the trend, or the goal would go on following a weight Settings no longer names.
                    if(weightGoalMetric=="scale")
                        foreach(var wait in await db.PhaseDecisions.Where(d=>d.ProfileRevision==user.ProfileRevision&&d.Decision=="await-trend"&&!d.Deleted).ToListAsync(ct))
                        {
                            wait.Deleted=true;
                            wait.Revision=revision;
                        }
                }
                user.WeightGoalMetric = weightGoalMetric;
                user.ProgressTab = progressTab;
                user.WeightChartView = weightChartView;
                user.ActivityView = activityView;
                user.EnergyChartView = energyChartView;
                user.TodayNutritionView = todayNutritionView;
                user.WeightPeriod = weightPeriod;
                user.EnergyPeriod = energyPeriod;
                if(settings.ChangesOnlyViews)break;
                user.CoachingSettingsRevision = revision;
                user.CoachingSettingsChangedDate = ProfileClock.Today(user.ProfileJson);
                break;
            case "entry": await Upsert<DiaryEntry>(op, revision, e =>
                {
                    Validation.Nutrients(e); Date(e.Date,user.ProfileJson,true); Validation.Number(e.Quantity, .001, 100000, "Quantity");
                    Validation.Require(e.Time==null || System.Text.RegularExpressions.Regex.IsMatch(e.Time,@"\A(?:[01][0-9]|2[0-3]):[0-5][0-9]\z"),"Choose a valid meal time (HH:mm).");
                    Validation.Require(e.Unit is "g" or "serving", "Invalid unit.");
                    Validation.Require(Measures.IsValid(e.Measure), "Invalid measure.");
                    Validation.EntryPortion(e);
                }); break;
            case "food":
                if(!op.Delete&&storage!=null) await storage.AllowOptional(ct);
                var savedFood=await db.Foods.SingleOrDefaultAsync(f=>f.Id==op.RecordId,ct);
                if(!op.Delete&&savedFood==null) Validation.Require(await db.Foods.CountAsync(f=>!f.Deleted,ct)<1000,"The saved-food library limit is 1,000 records. Edit an existing food or log directly.",409);
                await Upsert<Food>(op, revision, f =>
                {
                    Validation.Nutrients(f); Validation.Number(f.ServingGrams, .1, 100000, "Serving weight");
                    Validation.Require(Measures.IsValid(f.Measure), "Invalid measure.");
                    Validation.Barcode(f.Barcode);
                    Validation.Require(f.IngredientsJson is { Length: <= 12000 }, "Recipe is too large.");
                    Validation.Portions(f.PortionsJson);
                    if (f.CookedYieldGrams is {} yield) Validation.Number(yield, 1, 100000, "Cooked yield");
                    using var recipe = JsonDocument.Parse(f.IngredientsJson);
                    Validation.Require(recipe.RootElement.ValueKind == JsonValueKind.Array, "Recipe ingredients must be a list.");
                }, async f =>
                {
                    if (string.IsNullOrWhiteSpace(f.Barcode)) return;
                    var duplicate = await db.Foods.AnyAsync(existing => !existing.Deleted && existing.Barcode == f.Barcode && existing.Id != op.RecordId, ct);
                    Validation.Require(!duplicate, "That barcode is already linked to another saved food.", 409);
                }); break;
            case "weight":
                replacedImport = !op.Delete && await RemoveImportedWeightOn(mutatedDate, op.RecordId, ct);
                await Upsert<Weight>(op, revision, w =>
                {
                    Date(w.Date,user.ProfileJson); w.Kg = Validation.WeighInKg(w.Kg);
                    Validation.Require(WeightContextPolicy.IsValid(w.Context), "Choose a valid weigh-in context.");
                    // Anything the user writes is theirs, including an edit of an imported weigh-in.
                    w.Source = WeightSources.Manual;
                    w.ExternalId = previousWeight?.ExternalId;
                }); break;
            case "day":
                if(await ResolveStaleDayDecision(op,savedDay,revision,ct) is {} resolved)
                {
                    keptSavedDay=resolved.Kept;
                    if(resolved.Kept)break;
                    op=op with { RecordId=resolved.Day.Id, ExpectedRevision=resolved.Day.Revision };
                    savedDay=resolved.Day;
                }
                await Upsert<DayStatus>(op,revision,d=>
                {
                    Date(d.Date,user.ProfileJson,true);
                    Validation.Require(savedDay==null || savedDay.Date==d.Date,"A day decision cannot be moved to another date.",409);
                    Validation.Require(d.Date < ProfileClock.Today(user.ProfileJson) || d.Status == "incomplete","Today is still open for logging.");
                    Validation.Require(d.Status is "complete" or "incomplete" or "fasting" or "not_logged","Unknown day status.");
                },async d=>
                {
                    if(d.Status is not ("fasting" or "not_logged"))return;
                    var hasEntries=await db.Entries.AnyAsync(e=>e.Date==d.Date&&!e.Deleted&&(d.Status=="not_logged"||e.Calories>0),ct);
                    Validation.Require(!hasEntries,d.Status=="fasting"
                        ?"A fasting day cannot contain calories."
                        :"A day with logged food cannot be marked as not logged.");
                });break;
            default: throw new DomainException("Unknown record type.");
        }

        if (op.Kind is "entry" or "weight" or "day")
            trajectoryFrom = new[] { mutatedDate, storedDate }
                .Where(date => date != null).Select(date => date!.Value)
                .DefaultIfEmpty(ProfileClock.Today(user.ProfileJson)).Min();
        // Food edits clear fasting or missing-intake decisions; elapsed dates resolve automatically.
        if (op.Kind == "entry")
        {
            var changed = db.ChangeTracker.Entries<DiaryEntry>().Single(e => e.Entity.Id == op.RecordId).Entity;
            var dates = new[] { changed.Date, db.Entry(changed).Property(x => x.Date).OriginalValue }.Distinct().ToArray();
            foreach (var date in dates)
            {
                var day = await db.Days.SingleOrDefaultAsync(d => d.Date == date, ct);
                if (day != null) { day.Status = "incomplete"; day.Revision = revision; }
            }
        }
        user.Revision = revision;
        if (op.Kind == "food") user.FoodRevision = revision;
        if (op.Kind is "entry" or "day") user.DiaryRevision = revision;
        // A weigh-in that replaced an imported one is not uploaded: Google already holds a reading for that day.
        if(op.Kind=="weight"&&weightSync!=null&&!replacedImport)
            await weightSync.QueueMutationAsync(previousWeightForSync,op,revision,ct);
        if(op.Kind=="entry"&&nutritionSync!=null)
            await nutritionSync.QueueMutationAsync(previousEntry,op,revision,ct);
        var movesTrajectory = op.Kind is "profile" or "entry" or "weight" or "day";
        var trajectoryBefore = ExpenditureTrajectoryService.SourceRevision(user);
        if (movesTrajectory) user.TrajectoryRevision = revision;
        var result = new SyncWriteResult(revision);
        if (op.Kind is "weight" or "day")
        {
            await db.SaveChangesAsync(ct);
            result = await SyncWriteResults.Capture(db, op, revision, ct);
        }
        if (movesTrajectory && trajectory != null)
        {
            var from = trajectoryFrom ?? ProfileClock.Today(user.ProfileJson);
            if (op.Kind != "entry" || !await trajectory.CarryTodayUnderLock(from, trajectoryBefore, revision, ct))
                await trajectory.RebuildFromUnderLock(from, revision, ct, op.Kind == "profile");
        }
        db.Receipts.Add(SyncWriteResults.Receipt(op, uid, hash, result));
        await db.SaveChangesAsync(ct); await gate.Commit(ct);
        if (op.Kind == "entry") result = result with { Entries = [db.Entries.Local.Single(entry => entry.Id == op.RecordId)] };
        return result with { BootstrapEtag = account.Validator };
    }

    /// <summary>
    /// One date holds one weigh-in. A device that queued a weigh-in before it saw an imported one for the
    /// same date would otherwise be rejected by that rule; the user's entry wins, so an imported row that
    /// was never edited (edits make it manual) is removed. It is server-originated, and the next bootstrap
    /// replaces every client's copy.
    /// </summary>
    private async Task<bool> RemoveImportedWeightOn(DateOnly? date,Guid recordId,CancellationToken ct)
    {
        if(date==null)return false;
        var imported=await db.Weights.SingleOrDefaultAsync(w=>w.Date==date&&w.Id!=recordId&&w.Source==WeightSources.GoogleHealth,ct);
        if(imported==null)return false;
        db.Weights.Remove(imported);
        // Flush the removal first so the unique (user, date) index never sees two rows.
        await db.SaveChangesAsync(ct);
        return true;
    }

    /// <summary>
    /// A day decision is one row per date, so a decision queued without seeing the saved one (another
    /// device decided first, or this device's cached diary was stale) is reconciled rather than rejected.
    /// A saved decision is never replaced by one made without seeing it: the saved row is re-stamped so the
    /// queuing device's refresh returns it. A removed row for the date adopts the new decision instead.
    /// Returns null when the mutation targets the current saved row and applies normally.
    /// </summary>
    private async Task<(DayStatus Day,bool Kept)?> ResolveStaleDayDecision(Mutation op,DayStatus? savedById,long revision,CancellationToken ct)
    {
        if(op.Delete)return null;
        var saved=savedById;
        if(saved==null)
        {
            if(op.Data.ValueKind!=JsonValueKind.Object||!op.Data.TryGetProperty("date",out var value)||value.ValueKind!=JsonValueKind.String
                ||!DateOnly.TryParse(value.GetString(),System.Globalization.CultureInfo.InvariantCulture,out var date))return null;
            saved=await db.Days.SingleOrDefaultAsync(d=>d.Date==date,ct);
            if(saved==null)return null;
        }
        else if(saved.Revision==op.ExpectedRevision)return null;
        if(saved.Deleted)return (saved,false);
        saved.Revision=revision;
        return (saved,true);
    }

    /// The caller has already read the record under this lock, so one that is not tracked does not exist.
    private async Task Upsert<T>(Mutation op, long revision, Action<T> validate, Func<T, Task>? validateStored = null) where T : OwnedRecord, new()
    {
        var existing = db.Set<T>().Local.FirstOrDefault(x => x.Id == op.RecordId);
        Validation.Require((existing?.Revision ?? 0) == op.ExpectedRevision, "This record changed on another device. Review the conflict.", 409);
        Validation.Require(!op.Delete || existing != null, "Record no longer exists.", 409);
        if (op.Delete)
        {
            existing!.Deleted = true; existing.Revision = revision;
            if (existing is Food deletedFood) deletedFood.DeletedAt = DateTime.UtcNow;
            if (existing is DiaryEntry deletedEntry) deletedEntry.DeletedAt = DateTime.UtcNow;
            return;
        }
        var next = op.Data.Deserialize<T>(Json.Options) ?? throw new DomainException("Record is required.");
        if(next is DiaryEntry entry&&existing is DiaryEntry savedEntry&&!op.Data.TryGetProperty("time",out _))entry.Time=savedEntry.Time;
        if(next is DiaryEntry portionEntry&&existing is DiaryEntry savedPortionEntry)
        {
            if(!op.Data.TryGetProperty("portionLabel",out _)) portionEntry.PortionLabel=savedPortionEntry.PortionLabel;
            if(!op.Data.TryGetProperty("portionGrams",out _)) portionEntry.PortionGrams=savedPortionEntry.PortionGrams;
            // A client that predates millilitres omits the measure; an edit must not turn saved millilitres into grams.
            if(!op.Data.TryGetProperty("measure",out _)) portionEntry.Measure=savedPortionEntry.Measure;
        }
        if(next is Food food&&existing is Food savedFood&&!op.Data.TryGetProperty("portionsJson",out _))
            food.PortionsJson=savedFood.PortionsJson;
        if(next is Food measuredFood&&existing is Food savedMeasuredFood&&!op.Data.TryGetProperty("measure",out _))
            measuredFood.Measure=savedMeasuredFood.Measure;
        if(next is Weight weight&&existing is Weight savedWeight&&!op.Data.TryGetProperty("context",out _))
            weight.Context=savedWeight.Context;
        if(next is Food barcodeFood&&existing is Food savedBarcodeFood&&!op.Data.TryGetProperty("barcode",out _))
            barcodeFood.Barcode=savedBarcodeFood.Barcode;
        if(next is Food normalizedBarcodeFood)
            normalizedBarcodeFood.Barcode=string.IsNullOrWhiteSpace(normalizedBarcodeFood.Barcode)?null:normalizedBarcodeFood.Barcode.Trim();
        validate(next);
        if (validateStored != null) await validateStored(next);
        next.Id = op.RecordId; next.UserId = db.CurrentUser!.Value; next.Revision = revision; next.Deleted = false;
        if (next is Food restoredFood) restoredFood.DeletedAt = null;
        if (next is DiaryEntry restoredEntry) restoredEntry.DeletedAt = null;
        if (existing == null) db.Set<T>().Add(next);
        else db.Entry(existing).CurrentValues.SetValues(next);
    }
    private static void Date(DateOnly date,string profileJson,bool tomorrow=false) => Validation.Require(date >= new DateOnly(2000,1,1) && date <= ProfileClock.Today(profileJson).AddDays(tomorrow?1:0), tomorrow?"Choose a date from 2000 through tomorrow.":"Choose a date from 2000 through today.");
}
