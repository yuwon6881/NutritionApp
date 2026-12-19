using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;

namespace Nutrition.Api.Services.FoodLookup;

/// <summary>Name relevance, serving and personal-frequency ordering shared by every provider.</summary>
public static class FoodRanking
{
    /// <summary>
    /// Foods this account has logged lead when their name or brand carries every word of a query:
    /// searching again for something already eaten finds it first, including for a one-word query
    /// ("gold" puts a logged "Gold Standard" ahead of "Gold"). Partial matches never gain that
    /// priority. Within the personalized and unpersonalized groups, plain-food preference, frequency,
    /// kind, name relevance, a declared gram serving and the incoming order keep their existing roles.
    /// Within each group, foods the query names come before foods that only start with the word
    /// ("rice" lists "White rice" and "Rice, brown, cooked" before "Rice cake" and "Rice flour").
    /// A logged food matching only some of the words stays in its relevance tier, so personalization
    /// cannot make a weakly related result outrank a better match.
    /// Providers also return loose matches that share no word with the query (a fuzzy search can
    /// answer "sunglo" with unrelated dishes); once any result does match, those are dropped. When none
    /// match, the provider's own fuzzy answer is all there is and the list is kept.
    /// </summary>
    public static IReadOnlyList<FoodResult> PrioritizeResults(IEnumerable<FoodResult> results,string query,IReadOnlyDictionary<string,int>? frequencies=null)
    {
        var list=results as IReadOnlyList<FoodResult>??results.ToArray();
        var needle=NormalizeSearchText(query);
        var queryTokens=SearchTokens(query);
        var ranked=list
            .Select((result,index)=>new
            {
                result,
                index,
                nameRank=SearchNameRank(result.Name,needle,queryTokens),
                isPlain=IsPlainFood(result.Name,queryTokens),
                frequency=Frequency(result,frequencies),
                hasServing=result.Portions?.Count>0,
            })
            .ToArray();
        if(ranked.Any(item=>item.nameRank<NoMatch))ranked=ranked.Where(item=>item.nameRank<NoMatch).ToArray();
        var preference=KindPreference(ranked.Select(item=>item.result).ToArray(),queryTokens);
        return ranked
            // Within each personalization tier, plain foods named by the query lead; other exact
            // and prefix matches follow. Frequency cannot promote weaker name matches.
            .OrderBy(item=>item.frequency>0&&item.nameRank<=AllTokensRank?0:1)
            .ThenBy(item=>item.isPlain&&item.nameRank<=AllTokensRank?0:item.nameRank<=1?1:item.nameRank)
            .ThenByDescending(item=>item.frequency)
            .ThenBy(item=>preference(item.result))
            .ThenBy(item=>item.nameRank)
            .ThenByDescending(item=>item.hasServing)
            .ThenBy(item=>item.index)
            .Select(item=>item.result)
            .ToArray();
    }

    private const int GenericQueryMaxTokens=3;
    private const int NoMatch=100;
    private const int AllTokensRank=3;

    /// <summary>
    /// True when the name's leading phrase (before a comma or the brand) is what the query asks
    /// for: it uses only words the person typed ("Rice, white, cooked" for "white rice"), or it
    /// ends in the typed noun ("White rice", "Banana" for "rice", "banana"). "Rice cake", "Rice
    /// flour" and "Banana smoothie" lead with the word but name another food.
    /// </summary>
    private static bool IsPlainFood(string name,IReadOnlyList<string> queryTokens)
    {
        var lead=SearchTokens(name.Split(" · ",2,StringSplitOptions.None)[0].Split(',')[0]);
        if(lead.Length==0||queryTokens.Count==0)return false;
        return lead.All(word=>queryTokens.Any(token=>TokenMatches(word,token)))
            ||TokenMatches(lead[^1],queryTokens[^1]);
    }

    /// <summary>
    /// A short query that names no brand ("banana", "white rice") wants the plain food first; a
    /// query containing a brand from the results ("dole banana") wants that product first. A word
    /// a plain food's name also uses is the food, not a brand: "rice" stays a food query although
    /// "Akita Rice" is a brand. Lists with only one kind of result keep their order.
    /// </summary>
    private static Func<FoodResult,int> KindPreference(IReadOnlyList<FoodResult> results,IReadOnlyList<string> queryTokens)
    {
        if(!results.Any(result=>result.IsGeneric)||results.All(result=>result.IsGeneric))return _=>0;
        var brandTokens=results.Where(result=>!result.IsGeneric)
            .Select(result=>result.Name.Split(" · ",2,StringSplitOptions.None))
            .Where(parts=>parts.Length==2)
            .SelectMany(parts=>SearchTokens(parts[1]))
            .ToHashSet(StringComparer.Ordinal);
        var foodTokens=results.Where(result=>result.IsGeneric).SelectMany(result=>SearchTokens(result.Name)).ToArray();
        bool NamesBrand(string token)=>brandTokens.Contains(token)&&!foodTokens.Any(word=>TokenMatches(word,token));
        if(queryTokens.Any(NamesBrand))return result=>result.IsGeneric?1:0;
        if(queryTokens.Count<=GenericQueryMaxTokens)return result=>result.IsGeneric?0:1;
        return _=>0;
    }

    /// <summary>
    /// Applies account-specific food frequency to a provider-neutral list. The provider cache stays
    /// shared and unpersonalized; only this final ordering reads the account's non-deleted diary.
    /// </summary>
    public static async Task<IReadOnlyList<FoodResult>> RankForUser(IReadOnlyList<FoodResult> results,string query,AppDb db,CancellationToken ct)
    {
        if(results.Count==0)return results;
        var usage=await UsageHistory(results,db,ct);
        return PrioritizeResults(results,query,usage.Counts)
            .Select(result=>{
                var key=UsageKey(result);
                if(usage.Counts.GetValueOrDefault(key)<=0)return result;
                var measureKey=LastPortionKey(key,result.Measure);
                usage.LastPortions.TryGetValue(measureKey,out var lastPortion);
                return result with {Logged=true,LastPortion=lastPortion};
            })
            .ToArray();
    }

    /// <summary>
    /// Diary entries record no product code, so every result is matched by its normalized source and
    /// name. A provider-wide key would give every barcoded product the same count and remove the
    /// tie-break between them.
    /// </summary>
    public static string UsageKey(FoodResult result)=>NameUsageKey(result.Source,result.Name);

    /// <summary>
    /// Lower is better: 0 exact, 1 prefix, 2 contains, 3 all tokens, 4+ partial, 100 none. Exact,
    /// prefix and contains read the product name alone; token matching also reads the brand.
    /// </summary>
    public static int SearchNameRank(string name,string query)
        =>SearchNameRank(name,NormalizeSearchText(query),SearchTokens(query));

    /// <summary>True when every query word appears in the name or its brand (rank 3 or better).</summary>
    public static bool NamesEveryWord(string name,string query)=>SearchNameRank(name,query)<=AllTokensRank;

    public static string[] SearchTokens(string value)
        =>value.Split([' ','-','_','/',',','.','(',')','[',']',':',';'],StringSplitOptions.RemoveEmptyEntries)
            .Select(NormalizeSearchText)
            .Where(token=>token.Length>0)
            .Distinct(StringComparer.Ordinal)
            .ToArray();

    /// <summary>
    /// Normalized tokens with a light plural fold, so "tomato" finds "Tomatoes" and "eggs" finds
    /// "Egg". Only a trailing s (or the oes of potatoes) is removed; "glass" and "cheese" stay whole.
    /// </summary>
    public static string[] Stems(string text)=>SearchTokens(text).Select(Stem).ToArray();

    private static string Stem(string token)
    {
        if(token.Length>4&&token.EndsWith("oes",StringComparison.Ordinal))return token[..^2];
        if(token.Length>3&&token.EndsWith('s')&&!token.EndsWith("ss",StringComparison.Ordinal))return token[..^1];
        return token;
    }

    public static string NormalizeSearchText(string value)
        =>new string(value.Where(char.IsLetterOrDigit).Select(char.ToLowerInvariant).ToArray());

    private static int SearchNameRank(string name,string needle,IReadOnlyList<string> queryTokens)
    {
        var candidateText=name.Split(" · ",2,StringSplitOptions.None)[0];
        var candidate=NormalizeSearchText(candidateText);
        if(needle.Length==0||candidate.Length==0)return 0;
        if(string.Equals(candidate,needle,StringComparison.Ordinal))return 0;
        if(candidate.StartsWith(needle,StringComparison.Ordinal))return 1;
        if(candidate.Contains(needle,StringComparison.Ordinal))return 2;
        // The brand after " · " counts here, so "sunglo" finds "Full Cream Greek Yoghurt · Sunglo"
        // behind every row whose own name matches, instead of leaving it among unrelated results.
        var candidateTokens=SearchTokens(name);
        var matched=queryTokens.Count(token=>candidateTokens.Any(candidateToken=>TokenMatches(candidateToken,token)));
        return matched==queryTokens.Count?3:matched>0?4+(queryTokens.Count-matched):NoMatch;
    }

    /// <summary>
    /// Plural forms match ("eggs" finds "Egg"), and a query word of three or more letters matches
    /// the start of a word, because search runs while the last word is still being typed.
    /// </summary>
    private static bool TokenMatches(string candidate,string query)
        =>string.Equals(candidate,query,StringComparison.Ordinal)
            ||string.Equals(Stem(candidate),Stem(query),StringComparison.Ordinal)
            ||query.Length>=3&&candidate.StartsWith(query,StringComparison.Ordinal);

    private static int Frequency(FoodResult result,IReadOnlyDictionary<string,int>? frequencies)
        =>frequencies is not null&&frequencies.TryGetValue(UsageKey(result),out var count)?count:0;

    private static string NameUsageKey(string source,string name)
        =>"name:"+source+"\u001f"+NormalizeSearchText(name);

    private static string LastPortionKey(string usageKey,string measure)=>usageKey+"\u001e"+measure;

    private sealed record UsageSummary(IReadOnlyDictionary<string,int> Counts,IReadOnlyDictionary<string,FoodLastPortion> LastPortions);

    private static async Task<UsageSummary> UsageHistory(IReadOnlyList<FoodResult> results,AppDb db,CancellationToken ct)
    {
        var sources=results.Select(result=>result.Source).Distinct(StringComparer.Ordinal).ToArray();
        if(sources.Length==0)return new UsageSummary(new Dictionary<string,int>(StringComparer.Ordinal),new Dictionary<string,FoodLastPortion>(StringComparer.Ordinal));

        // Group in SQL first, then normalize the relatively small set of distinct
        // names. This avoids materializing every historical diary row for ranking.
        var distinctNames=await db.Entries.AsNoTracking()
            .Where(entry=>!entry.Deleted&&sources.Contains(entry.Source))
            .GroupBy(entry=>new {entry.Source,entry.Name})
            .Select(group=>new {group.Key.Source,group.Key.Name,Count=group.Count()})
            .ToListAsync(ct);
        var nameCounts=new Dictionary<string,int>(StringComparer.Ordinal);
        foreach(var entry in distinctNames)
        {
            var key=NameUsageKey(entry.Source,entry.Name);
            nameCounts[key]=nameCounts.GetValueOrDefault(key)+entry.Count;
        }
        var resultCounts=new Dictionary<string,int>(StringComparer.Ordinal);
        var loggedKeys=new HashSet<string>(StringComparer.Ordinal);
        foreach(var result in results)
        {
            var key=UsageKey(result);
            var count=nameCounts.GetValueOrDefault(key);
            resultCounts[key]=count;
            if(count>0)loggedKeys.Add(key);
        }
        var lastPortions=new Dictionary<string,FoodLastPortion>(StringComparer.Ordinal);
        if(loggedKeys.Count==0)return new UsageSummary(resultCounts,lastPortions);

        var matchedEntries=distinctNames.Where(entry=>loggedKeys.Contains(NameUsageKey(entry.Source,entry.Name))).ToArray();
        var matchedSources=matchedEntries.Select(entry=>entry.Source).Distinct(StringComparer.Ordinal).ToArray();
        var matchedNames=matchedEntries.Select(entry=>entry.Name).Distinct(StringComparer.Ordinal).ToArray();
        // Narrow to each logged food's newest measurable date first so multi-year logs stay bounded.
        var latestDates=await db.Entries.AsNoTracking()
            .Where(entry=>!entry.Deleted&&matchedSources.Contains(entry.Source)&&matchedNames.Contains(entry.Name)
                &&entry.Quantity>0&&(entry.Unit=="g"||(entry.Unit=="serving"&&entry.PortionGrams!=null&&entry.PortionGrams>0)))
            .GroupBy(entry=>new {entry.Source,entry.Name,entry.Measure})
            .Select(group=>new {group.Key.Source,group.Key.Name,group.Key.Measure,MaxDate=group.Max(entry=>entry.Date)})
            .ToListAsync(ct);
        if(latestDates.Count==0)return new UsageSummary(resultCounts,lastPortions);

        var targetDates=latestDates.Select(item=>(item.Source,item.Name,item.Measure,item.MaxDate)).ToHashSet();
        var dates=latestDates.Select(item=>item.MaxDate).Distinct().ToArray();
        var candidates=await db.Entries.AsNoTracking()
            .Where(entry=>!entry.Deleted&&matchedSources.Contains(entry.Source)&&matchedNames.Contains(entry.Name)&&dates.Contains(entry.Date)
                &&entry.Quantity>0&&(entry.Unit=="g"||(entry.Unit=="serving"&&entry.PortionGrams!=null&&entry.PortionGrams>0)))
            .Select(entry=>new {entry.Source,entry.Name,entry.Measure,entry.Date,entry.Time,entry.Revision,entry.Quantity,entry.Unit,entry.PortionLabel,entry.PortionGrams})
            .ToListAsync(ct);
        foreach(var group in candidates
            .Where(entry=>targetDates.Contains((entry.Source,entry.Name,entry.Measure,entry.Date)))
            .GroupBy(entry=>LastPortionKey(NameUsageKey(entry.Source,entry.Name),entry.Measure)))
        {
            var latest=group
                .OrderByDescending(entry=>entry.Date)
                .ThenByDescending(entry=>entry.Time??string.Empty,StringComparer.Ordinal)
                .ThenByDescending(entry=>entry.Revision)
                .First();
            lastPortions[group.Key]=new FoodLastPortion(latest.Quantity,latest.Unit,latest.PortionLabel,latest.PortionGrams,latest.Measure);
        }
        return new UsageSummary(resultCounts,lastPortions);
    }
}
