namespace Nutrition.Api.Services.AI.Tools;

// Per-turn state shared by every tool call in one assistant turn.
public sealed class AiToolContext
{
    public AiToolContext(
        string energyUnit,
        string weightUnit,
        DateOnly today,
        AiTurnBudget? budget = null, string timeZone = "UTC")
    {
        TimeZone = TimeZoneInfo.TryFindSystemTimeZoneById(timeZone, out var zone) ? zone.Id : "UTC";
        EnergyUnit = energyUnit;
        WeightUnit = weightUnit;
        Today = today;
        Budget = budget ?? new AiTurnBudget();
    }

    public string TimeZone { get; }
    public string EnergyUnit { get; }
    public string WeightUnit { get; }
    public DateOnly Today { get; }
    public AiEvidenceLedger Evidence { get; } = new();
    public AiTurnBudget Budget { get; }
}

// Every record id a tool showed the model this turn. A proposed action may only target a
// record the model actually saw, so an id cannot be guessed or lifted from untrusted text.
public sealed class AiEvidenceLedger
{
    public const string Food = "food";
    public const string FoodLog = "foodLog";
    public const string FoodNames = "foodName";
    public const string Weight = "weight";
    public const string Fasting = "fasting";
    public const string Coaching = "coaching";
    public const string BodyFat = "bodyFat";
    public const string Workout = "workout";

    private readonly HashSet<(string Kind, string Id)> _records = [];

    public void Record(string kind, string? id)
    {
        if (!string.IsNullOrWhiteSpace(id)) _records.Add((kind, id));
    }

    public void RecordAll(string kind, IEnumerable<string?> ids)
    {
        foreach (var id in ids) Record(kind, id);
    }

    public void RecordFood(string id, string name)
    {
        Record(Food, id);
        Record(FoodNames, name);
        Record($"foodName:{id}", name);
    }

    public string? FoodName(string id)
    {
        var names = IdsOf($"foodName:{id}");
        return names.Count == 1 ? names[0] : null;
    }

    public bool Contains(string kind, string? id) =>
        !string.IsNullOrWhiteSpace(id) && _records.Contains((kind, id));

    public void MergeFrom(AiEvidenceLedger other) => _records.UnionWith(other._records);

    public IReadOnlyList<string> IdsOf(string kind) =>
        _records.Where(record => record.Kind == kind).Select(record => record.Id).ToList();
}

// Bounds one turn's tool work so a looping model cannot run up cost or flood its own context.
public sealed class AiTurnBudget
{
    public const int DefaultMaxToolCalls = 8;
    public const int DefaultMaxResultCharacters = 40_000;
    public const int DefaultMaxCharactersPerResult = 12_000;

    public AiTurnBudget(
        int maxToolCalls = DefaultMaxToolCalls,
        int maxResultCharacters = DefaultMaxResultCharacters,
        int maxCharactersPerResult = DefaultMaxCharactersPerResult)
    {
        RemainingToolCalls = maxToolCalls;
        RemainingResultCharacters = maxResultCharacters;
        MaxCharactersPerResult = maxCharactersPerResult;
    }

    public int RemainingToolCalls { get; private set; }
    public int RemainingResultCharacters { get; private set; }
    public int MaxCharactersPerResult { get; }

    public bool TryReserveCall()
    {
        if (RemainingToolCalls <= 0) return false;
        RemainingToolCalls--;
        return true;
    }

    public bool TryConsumeCharacters(int count)
    {
        if (count > MaxCharactersPerResult || count > RemainingResultCharacters) return false;
        RemainingResultCharacters -= count;
        return true;
    }
}
