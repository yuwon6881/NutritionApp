using System.Diagnostics;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Nutrition.Api.Domain;

namespace Nutrition.Api.Services;
public record AiFood(string Name,double Quantity,string Unit,double Calories,double? Protein,double? Fat,double? Carbs,double? Fiber,string Notes,string? PortionLabel=null,double? PortionGrams=null);
public record AiEstimate(List<AiFood> Foods,List<string> Questions,string Explanation);
public record AiResult(AiEstimate Estimate,long InputTokens,long OutputTokens,long CachedInputTokens=0);
public sealed class NutritionAi(HttpClient http,IConfiguration config,ILogger<NutritionAi>? logger=null)
{
    public async Task<AiResult> Analyze(string mode,string description,byte[]? image,CancellationToken ct)
    {
        // Secret Manager payloads commonly include a trailing newline. The
        // shared FinancialAppApi client trims the same key before placing it in
        // an HTTP header; do the same here and accept its flat key name for
        // local/shared configuration parity.
        var key=(config["OpenAi:ApiKey"]??string.Empty).Trim();
        if(string.IsNullOrWhiteSpace(key))key=(config["OpenAiApiKey"]??string.Empty).Trim();
        Validation.Require(!string.IsNullOrWhiteSpace(key),"AI is not configured. Manual logging remains available.",503);
        Validation.Require(!key!.Any(char.IsWhiteSpace),"AI is not configured correctly. Manual logging remains available.",503);
        var model=(mode=="photo"?config["OpenAi:MealPhotoModel"]:null)?.Trim();
        if(string.IsNullOrWhiteSpace(model))model=(config["OpenAi:Model"]??string.Empty).Trim();
        if(string.IsNullOrWhiteSpace(model))model=(config["OpenAiModel"]??"gpt-5.4").Trim();
        if(string.IsNullOrWhiteSpace(model))model="gpt-5.4";
        var content=new List<object> { new { type="input_text",text=NutritionAiPrompt.RequestText(mode,description) } };
        if(image!=null) content.Add(new { type="input_image",image_url="data:image/jpeg;base64,"+Convert.ToBase64String(image),detail="high" });
        var body=new Dictionary<string,object?>
        {
            ["model"]=model,["store"]=false,["prompt_cache_key"]=NutritionAiPrompt.CacheKey,
            // Reasoning tokens count toward the output limit; leave room for them and the JSON.
            ["max_output_tokens"]=config.GetValue("OpenAi:MaxOutputTokens",16000),
            ["instructions"]=NutritionAiPrompt.Instructions(mode),
            ["input"]=new[] { new { role="user",content } },
            ["text"]=new { format=new { type="json_schema",name="nutrition_estimate",strict=true,schema=Schema } }
        };
        // Meal photos keep full image detail and use a shorter reasoning pass by default.
        // An empty override omits the parameter for models without reasoning controls.
        var effort=(mode=="photo"?config["OpenAi:MealPhotoReasoningEffort"]??"low":config["OpenAi:ReasoningEffort"]??"medium").Trim();
        if(effort.Length>0)body["reasoning"]=new { effort };
        using var request=new HttpRequestMessage(HttpMethod.Post,"https://api.openai.com/v1/responses");
        request.Headers.Authorization=new AuthenticationHeaderValue("Bearer",key);
        request.Content=new StringContent(Json.Write(body),Encoding.UTF8,"application/json");
        var started=Stopwatch.GetTimestamp();
        using var response=await http.SendAsync(request,ct);
        Validation.Require(response.IsSuccessStatusCode,"AI could not process this request. Try again later.",503);
        using var document=JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
        var root=document.RootElement;
        Validation.Require(root.TryGetProperty("status",out var status)&&status.GetString()=="completed","AI did not complete the estimate. Please retry with a clearer description.",422);
        var output=new StringBuilder();
        Validation.Require(root.TryGetProperty("output",out var outputItems)&&outputItems.ValueKind==JsonValueKind.Array,"AI did not return a food estimate.",422);
        foreach(var item in outputItems.EnumerateArray())
            if(item.TryGetProperty("content",out var parts)) foreach(var part in parts.EnumerateArray())
                if(part.TryGetProperty("type",out var type)&&type.GetString()=="output_text"&&part.TryGetProperty("text",out var text)) output.Append(text.GetString());
        Validation.Require(output.Length>0,"AI did not return a food estimate.",422);
        var estimate=NormalizePortionMetadata(Json.Read<AiEstimate>(output.ToString())); Validate(estimate);
        estimate=RoundEstimate(estimate,mode);
        var usage=root.TryGetProperty("usage",out var usageElement)&&usageElement.ValueKind==JsonValueKind.Object?usageElement:default;
        var inputTokens=usage.ValueKind==JsonValueKind.Object&&usage.TryGetProperty("input_tokens",out var input)&&input.TryGetInt64(out var inputCount)?inputCount:0;
        var outputTokens=usage.ValueKind==JsonValueKind.Object&&usage.TryGetProperty("output_tokens",out var outputCountElement)&&outputCountElement.TryGetInt64(out var outputCount)?outputCount:0;
        var cachedTokens=0L;
        if(usage.ValueKind==JsonValueKind.Object&&usage.TryGetProperty("input_tokens_details",out var details)&&details.ValueKind==JsonValueKind.Object
            &&details.TryGetProperty("cached_tokens",out var cachedElement)&&cachedElement.TryGetInt64(out var cached)) cachedTokens=cached;
        var reasoningTokens=usage.ValueKind==JsonValueKind.Object&&usage.TryGetProperty("output_tokens_details",out var outputDetails)
            &&outputDetails.ValueKind==JsonValueKind.Object&&outputDetails.TryGetProperty("reasoning_tokens",out var reasoningElement)
            &&reasoningElement.TryGetInt64(out var reasoningCount)?reasoningCount:(long?)null;
        logger?.LogInformation("Food scan model completed for {Mode} with {Model}, effort {Effort}, in {ElapsedMs:F0} ms ({InputTokens} input, {CachedTokens} cached, {OutputTokens} output, {ReasoningTokens} reasoning).",
            mode,model,effort,Stopwatch.GetElapsedTime(started).TotalMilliseconds,inputTokens,cachedTokens,outputTokens,reasoningTokens);
        return new(estimate,inputTokens,outputTokens,cachedTokens);
    }
    public static void Validate(AiEstimate estimate)
    {
        Validation.Require(estimate.Foods is {Count:<=20} && estimate.Questions is {Count:<=10} && estimate.Explanation is not null && estimate.Explanation.Length<=2000,"AI estimate exceeded its limits.",422);
        foreach(var food in estimate.Foods!)
        {
            Validation.Require(!string.IsNullOrWhiteSpace(food.Name) && food.Name.Length<=160 && food.Unit is "g" or "serving" && food.Notes is not null && food.Notes.Length<=1000,"Invalid AI food details.",422);
            Validation.Number(food.Quantity,.001,100000,"AI quantity");
            Validation.Number(food.Calories,0,20000,"AI calories");
            foreach(var n in new[] { food.Protein,food.Fat,food.Carbs,food.Fiber }) if(n is {} value) Validation.Number(value,0,3000,"AI nutrient");
            Validation.Require((food.PortionLabel is null)==(food.PortionGrams is null),"AI portion label and weight must be supplied together.",422);
            if(food.PortionLabel is not null)
            {
                Validation.Require(food.Unit=="serving"&&food.PortionLabel.Trim().Length is >0 and <=24,"Invalid AI portion details.",422);
                Validation.Number(food.PortionGrams!.Value,.1,10000,"AI portion weight");
                Validation.Number(food.Quantity*food.PortionGrams.Value,.001,100000,"AI portion total");
            }
        }
    }

    /// Provider responses occasionally omit one half of the optional portion
    /// conversion pair. Keep the useful label/weight as a note, then clear the
    /// incomplete metadata so no gram basis is invented at the diary boundary.
    public static AiEstimate NormalizePortionMetadata(AiEstimate estimate)
    {
        if(estimate.Foods is null)return estimate; // The validation boundary reports a malformed provider response.
        var foods=estimate.Foods.Select(food=>
        {
            var label=string.IsNullOrWhiteSpace(food.PortionLabel)?null:food.PortionLabel.Trim();
            if((label is null)!=(food.PortionGrams is null))
            {
                var detail=label is null
                    ? $"Provider supplied {food.PortionGrams:0.##} g without a portion label; conversion was not applied."
                    : $"Portion described as {label}, but no gram weight was supplied; conversion was not applied.";
                var note=string.IsNullOrWhiteSpace(food.Notes)?detail:$"{food.Notes.Trim()} {detail}";
                return food with {PortionLabel=null,PortionGrams=null,Notes=note[..Math.Min(1000,note.Length)]};
            }
            if(label is {Length:>24})
            {
                var notes=string.IsNullOrWhiteSpace(food.Notes)?label:$"{food.Notes.Trim()} Portion: {label}";
                return food with {PortionLabel="serving",Notes=notes[..Math.Min(1000,notes.Length)]};
            }
            return food with {PortionLabel=label};
        }).ToList();
        return estimate with {Foods=foods};
    }

    /// Trims noisy provider decimals (such as kJ-to-kcal divisions or mental scaling).
    /// Meal estimates round calories to whole kcal and macros to 1 decimal; nutrition labels
    /// keep up to 1 decimal for calories and 2 decimals for macros to preserve printed figures.
    public static AiEstimate RoundEstimate(AiEstimate estimate,string mode)
    {
        if(estimate.Foods is null)return estimate;
        var isLabel=mode=="label";
        var calorieDigits=isLabel?1:0;
        var macroDigits=isLabel?2:1;
        static double Round(double value,int digits)=>double.IsFinite(value)?Math.Round(value,digits,MidpointRounding.AwayFromZero):value;
        static double? RoundNullable(double? value,int digits)=>value is {} v?Round(v,digits):null;
        return estimate with
        {
            Foods=estimate.Foods.Select(food=>food with
            {
                Quantity=Round(food.Quantity,3),
                PortionGrams=RoundNullable(food.PortionGrams,1),
                Calories=Round(food.Calories,calorieDigits),
                Protein=RoundNullable(food.Protein,macroDigits),
                Fat=RoundNullable(food.Fat,macroDigits),
                Carbs=RoundNullable(food.Carbs,macroDigits),
                Fiber=RoundNullable(food.Fiber,macroDigits),
            }).ToList()
        };
    }

    private static readonly JsonElement Schema=JsonDocument.Parse("""
    {"type":"object","additionalProperties":false,"required":["foods","questions","explanation"],"properties":{
      "foods":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["name","quantity","unit","portionLabel","portionGrams","calories","protein","fat","carbs","fiber","notes"],"properties":{
        "name":{"type":"string"},"quantity":{"type":"number"},"unit":{"type":"string","enum":["g","serving"]},"calories":{"type":"number"},
        "portionLabel":{"type":["string","null"]},"portionGrams":{"type":["number","null"]},
        "protein":{"type":["number","null"]},"fat":{"type":["number","null"]},"carbs":{"type":["number","null"]},"fiber":{"type":["number","null"]},"notes":{"type":"string"}}}},
      "questions":{"type":"array","items":{"type":"string"}},"explanation":{"type":"string"}}}
    """).RootElement.Clone();
}
