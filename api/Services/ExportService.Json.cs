using System.Text.Json;
using System.Text.Json.Serialization.Metadata;
using Microsoft.EntityFrameworkCore;

namespace Nutrition.Api.Services;

public sealed partial class ExportService
{
    internal static readonly JsonSerializerOptions ExportJsonOptions = new(Json.Options)
    {
        TypeInfoResolver = new DefaultJsonTypeInfoResolver
        {
            Modifiers = { type =>
            {
                if (type.Kind != JsonTypeInfoKind.Object) return;
                for (var index = type.Properties.Count - 1; index >= 0; index--)
                    if (type.Properties[index].Name is "userId" or "revision" or "deleted")
                        type.Properties.RemoveAt(index);
            } }
        }
    };

    private const int CsvBufferChars = 16 * 1024;

    /// <summary>
    /// Streams the document <see cref="BuildJsonDocument"/> describes, property for property, reading
    /// each table one row at a time. A decade of diary entries then costs one row of memory rather than
    /// the whole file, and the response leaves as chunks instead of one buffered body.
    /// </summary>
    public async Task WriteJsonDocument(Stream output, CancellationToken ct)
    {
        var header = await ReadHeader(ct);
        await using var body = new AsyncDrainStream(output);
        await using var writer = new Utf8JsonWriter(body);
        writer.WriteStartObject();
        writer.WriteNumber(Name(nameof(NutritionExport.SchemaVersion)), JsonSchemaVersion);
        WriteValue(writer, nameof(NutritionExport.ExportedAt), DateTime.UtcNow);
        WriteValue(writer, nameof(NutritionExport.Profile), header.Profile);
        WriteValue(writer, nameof(NutritionExport.Settings), header.Settings);
        WriteValue(writer, nameof(NutritionExport.Notes), header.Notes);
        await WriteRows(writer, body, nameof(NutritionExport.Entries), EntryRows, ct);
        await WriteRows(writer, body, nameof(NutritionExport.Foods), FoodRows, ct);
        await WriteRows(writer, body, nameof(NutritionExport.Weights), WeightRows, ct);
        await WriteRows(writer, body, nameof(NutritionExport.Days), DayRows, ct);
        await WriteRows(writer, body, nameof(NutritionExport.Plans), PlanRows, ct);
        await WriteRows(writer, body, nameof(NutritionExport.CheckIns), CheckInRows, ct);
        await WriteRows(writer, body, nameof(NutritionExport.PhaseDecisions), PhaseDecisionRows, ct);
        await WriteRows(writer, body, nameof(NutritionExport.ExpenditureEstimates), EstimateRows, ct);
        await WriteRows(writer, body, nameof(NutritionExport.PhysiquePhotos), PhotoRows, ct);
        // Body records join their photos in memory; both stay small next to the diary.
        WriteValue(writer, nameof(NutritionExport.BodyRecords), await BuildBodyRecords(ct));
        WriteValue(writer, nameof(NutritionExport.GoogleHealthSteps), header.Steps);
        writer.WriteEndObject();
        await writer.FlushAsync(ct);
        await body.FlushAsync(ct);
    }

    private static string Name(string property) => Json.Options.PropertyNamingPolicy?.ConvertName(property) ?? property;

    private static void WriteValue<T>(Utf8JsonWriter writer, string property, T value)
    {
        writer.WritePropertyName(Name(property));
        JsonSerializer.Serialize(writer, value, ExportJsonOptions);
    }

    private static async Task WriteRows<T>(Utf8JsonWriter writer, AsyncDrainStream body, string property, IQueryable<T> rows, CancellationToken ct)
    {
        writer.WriteStartArray(Name(property));
        await foreach (var row in rows.AsAsyncEnumerable().WithCancellation(ct))
        {
            // Serialize hands each row to the drain buffer; the buffer reaches the response asynchronously.
            JsonSerializer.Serialize(writer, row, ExportJsonOptions);
            await body.DrainIfFullAsync(ct);
        }
        writer.WriteEndArray();
    }
}
