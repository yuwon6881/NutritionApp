using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Nutrition.Api.Data;
using Nutrition.Api.Services;
using Nutrition.Api.Services.FoodLookup;
using Xunit;

namespace Nutrition.Tests;

public sealed class FoodSearchPersonalizationTests
{
    [Fact]
    public void A_logged_food_naming_every_word_of_a_multi_word_query_leads_a_better_name_match()
    {
        var exact=new FoodResult("White rice",100,null,null,null,null,"test");
        var logged=new FoodResult("Rice cake, white",100,null,null,null,null,"test");
        var ranked=FoodRanking.PrioritizeResults(
            [exact,logged],
            "white rice",
            new Dictionary<string,int>(StringComparer.Ordinal)
            {
                [FoodRanking.UsageKey(logged)]=1,
            });

        Assert.Equal([logged.Name,exact.Name],ranked.Select(result=>result.Name));
    }

    [Fact]
    public void A_logged_food_matching_only_some_query_words_keeps_its_relevance_tier()
    {
        var exact=new FoodResult("Banana bread",100,null,null,null,null,"test");
        var partial=new FoodResult("Banana smoothie",100,null,null,null,null,"test");
        var ranked=FoodRanking.PrioritizeResults(
            [partial,exact],
            "banana bread",
            new Dictionary<string,int>(StringComparer.Ordinal)
            {
                [FoodRanking.UsageKey(partial)]=20,
            });

        Assert.Equal([exact.Name,partial.Name],ranked.Select(result=>result.Name));
    }

    [Fact]
    public void With_one_word_logged_foods_lead_unlogged_foods()
    {
        var unlogged=new FoodResult("Banana, raw",100,null,null,null,null,"test");
        var loggedPlain=new FoodResult("Banana",100,null,null,null,null,"test");
        var loggedOther=new FoodResult("Banana smoothie",100,null,null,null,null,"test");
        var ranked=FoodRanking.PrioritizeResults(
            [unlogged,loggedOther,loggedPlain],
            "banana",
            new Dictionary<string,int>(StringComparer.Ordinal)
            {
                [FoodRanking.UsageKey(loggedOther)]=30,
                [FoodRanking.UsageKey(loggedPlain)]=2,
            });

        Assert.Equal([loggedPlain.Name,loggedOther.Name,unlogged.Name],ranked.Select(result=>result.Name));
    }

    [Fact]
    public void A_logged_multi_word_food_leads_an_exact_match_for_a_one_word_query()
    {
        var exact=new FoodResult("Gold",100,null,null,null,null,"test");
        var logged=new FoodResult("Gold Standard",100,null,null,null,null,"test");
        var ranked=FoodRanking.PrioritizeResults(
            [exact,logged],
            "gold",
            new Dictionary<string,int>(StringComparer.Ordinal)
            {
                [FoodRanking.UsageKey(logged)]=1,
            });

        Assert.Equal([logged.Name,exact.Name],ranked.Select(result=>result.Name));
    }

    [Fact]
    public void With_one_word_a_logged_product_of_that_brand_leads()
    {
        var unlogged=new FoodResult("Lipton sparkling",0,null,null,null,null,"test");
        var logged=new FoodResult("Lemon Tea · Lipton",115,null,null,null,null,"test");
        var ranked=FoodRanking.PrioritizeResults(
            [unlogged,logged],
            "lipton",
            new Dictionary<string,int>(StringComparer.Ordinal) {[FoodRanking.UsageKey(logged)]=1});

        Assert.Equal([logged.Name,unlogged.Name],ranked.Select(result=>result.Name));
    }

    [Fact]
    public void A_logged_match_of_every_query_word_leads_a_more_exact_unlogged_match()
    {
        var exact=new FoodResult("Banana",100,null,null,null,null,"test");
        var frequentWeak=new FoodResult("Banana smoothie",100,null,null,null,null,"test");
        var ranked=FoodRanking.PrioritizeResults(
            [exact,frequentWeak],
            "banana",
            new Dictionary<string,int>(StringComparer.Ordinal)
            {
                [FoodRanking.UsageKey(frequentWeak)]=20,
            });

        Assert.Equal([frequentWeak.Name,exact.Name],ranked.Select(result=>result.Name));
    }

    [Fact]
    public async Task Ranking_moves_a_frequently_logged_third_row_ahead_and_is_account_scoped()
    {
        await using var connection=new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db=new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var alice=new AppUser {DisplayName="alice",IdentitySubject="sub_alice"};
        var bob=new AppUser {DisplayName="bob",IdentitySubject="sub_bob"};
        db.Users.AddRange(alice,bob);
        db.MaintenanceAccess=true;
        var entries=Enumerable.Range(0,3).Select(_=>new DiaryEntry {Id=Guid.NewGuid(),UserId=alice.Id,Name="Banana · Gamma",Source="Open Food Facts / ODbL",Calories=91})
            .Concat(Enumerable.Range(0,2).Select(_=>new DiaryEntry {Id=Guid.NewGuid(),UserId=bob.Id,Name="Banana · Alpha",Source="Open Food Facts / ODbL",Calories=89}))
            .Append(new DiaryEntry {Id=Guid.NewGuid(),UserId=alice.Id,Name="Banana · Beta",Source="Open Food Facts / ODbL",Calories=90,Deleted=true})
            .ToArray();
        db.Entries.AddRange(entries);
        await db.SaveChangesAsync();
        db.MaintenanceAccess=false;

        IReadOnlyList<FoodResult> results=[
            new("Banana · Alpha",89,null,null,null,null,"Open Food Facts / ODbL"),
            new("Banana · Beta",90,null,null,null,null,"Open Food Facts / ODbL"),
            new("Banana · Gamma",91,null,null,null,null,"Open Food Facts / ODbL")
        ];

        db.CurrentUser=alice.Id;
        var aliceResults=await FoodRanking.RankForUser(results,"banana",db,default);
        db.CurrentUser=bob.Id;
        var bobResults=await FoodRanking.RankForUser(results,"banana",db,default);

        Assert.Equal("Banana · Gamma",aliceResults[0].Name);
        Assert.Equal("Banana · Alpha",bobResults[0].Name);
    }

    [Fact]
    public async Task Barcoded_results_rank_by_their_own_frequency_not_their_providers()
    {
        await using var connection=new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db=new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var user=await TestUsers.CreateAsync(db,"coded-frequency");
        db.CurrentUser=user.Id;
        db.Entries.AddRange(Enumerable.Range(0,3).Select(_=>new DiaryEntry {Id=Guid.NewGuid(),UserId=user.Id,Name="Banana · Gamma",Source="Open Food Facts / ODbL",Calories=91}));
        await db.SaveChangesAsync();

        IReadOnlyList<FoodResult> results=[
            new("Banana · Alpha",89,null,null,null,null,"Open Food Facts / ODbL",Code:"111"),
            new("Banana · Beta",90,null,null,null,null,"Open Food Facts / ODbL",Code:"222"),
            new("Banana · Gamma",91,null,null,null,null,"Open Food Facts / ODbL",Code:"333")
        ];

        var ranked=await FoodRanking.RankForUser(results,"banana",db,default);

        Assert.Equal("Banana · Gamma",ranked[0].Name);
        Assert.True(ranked[0].Logged);
        Assert.All(ranked.Skip(1),result=>Assert.False(result.Logged));
    }

    [Fact]
    public void Foods_the_query_names_precede_products_that_only_start_with_the_word()
    {
        FoodResult Food(string name,bool generic=true)=>new(name,130,null,null,null,null,"test",IsGeneric:generic);
        var cake=Food("Rice cake");
        var crackers=Food("Rice crackers");
        var flour=Food("Rice flour, white, unenriched");
        var brown=Food("Rice, brown, cooked");
        var logged=Food("White Rice",generic:false);
        var plain=Food("Rice");

        var ranked=FoodRanking.PrioritizeResults(
            [cake,crackers,flour,brown,logged,plain],
            "rice",
            new Dictionary<string,int>(StringComparer.Ordinal){[FoodRanking.UsageKey(logged)]=3});

        // Exact match first within the foods named "rice"; the logged food leads the rest of them.
        Assert.Equal(["White Rice","Rice","Rice, brown, cooked"],ranked.Take(3).Select(result=>result.Name));
        Assert.Equal(["Rice cake","Rice crackers","Rice flour, white, unenriched"],ranked.Skip(3).Select(result=>result.Name));
    }

    [Fact]
    public void A_logged_food_leads_the_foods_a_multi_word_query_names()
    {
        var generic=new FoodResult("Rice, white, long-grain, cooked",130,null,null,null,null,"test",IsGeneric:true);
        var logged=new FoodResult("White Rice",130,null,null,null,null,"test");
        var derived=new FoodResult("White rice flour",360,null,null,null,null,"test");

        var ranked=FoodRanking.PrioritizeResults(
            [derived,generic,logged],
            "white rice",
            new Dictionary<string,int>(StringComparer.Ordinal){[FoodRanking.UsageKey(logged)]=2});

        Assert.Equal(["White Rice","Rice, white, long-grain, cooked","White rice flour"],ranked.Select(result=>result.Name));
    }

    [Fact]
    public async Task RankForUser_returns_latest_measurable_portion_matching_measure_and_skips_weightless_entries()
    {
        await using var connection=new Microsoft.Data.Sqlite.SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db=new AppDb(new DbContextOptionsBuilder<AppDb>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var alice=await TestUsers.CreateAsync(db,"portion-alice");
        var bob=await TestUsers.CreateAsync(db,"portion-bob");
        db.MaintenanceAccess=true;
        db.Entries.AddRange(
            new DiaryEntry {Id=Guid.NewGuid(),UserId=alice.Id,Name="Fresh Milk",Source="Open Food Facts / ODbL",Measure="ml",Calories=120,Quantity=200,Unit="g",Date=new DateOnly(2026,12,10),Time="08:00",Revision=1},
            new DiaryEntry {Id=Guid.NewGuid(),UserId=alice.Id,Name="Fresh Milk",Source="Open Food Facts / ODbL",Measure="ml",Calories=150,Quantity=250,Unit="g",Date=new DateOnly(2026,12,15),Time="09:00",Revision=2},
            new DiaryEntry {Id=Guid.NewGuid(),UserId=alice.Id,Name="Fresh Milk",Source="Open Food Facts / ODbL",Measure="ml",Calories=180,Quantity=1,Unit="serving",PortionLabel="glass",PortionGrams=null,Date=new DateOnly(2026,12,18),Time="10:00",Revision=3},
            new DiaryEntry {Id=Guid.NewGuid(),UserId=alice.Id,Name="Fresh Milk",Source="Open Food Facts / ODbL",Measure="g",Calories=180,Quantity=300,Unit="g",Date=new DateOnly(2026,12,19),Time="08:00",Revision=4},
            new DiaryEntry {Id=Guid.NewGuid(),UserId=alice.Id,Name="Greek Yogurt",Source="Open Food Facts / ODbL",Measure="g",Calories=180,Quantity=1.5,Unit="serving",PortionLabel="cup",PortionGrams=120,Date=new DateOnly(2026,12,16),Time="07:30",Revision=1},
            new DiaryEntry {Id=Guid.NewGuid(),UserId=alice.Id,Name="Greek Yogurt",Source="Open Food Facts / ODbL",Measure="g",Calories=200,Quantity=2,Unit="serving",PortionLabel="cup",PortionGrams=120,Date=new DateOnly(2026,12,16),Time="14:00",Revision=2},
            new DiaryEntry {Id=Guid.NewGuid(),UserId=bob.Id,Name="Fresh Milk",Source="Open Food Facts / ODbL",Measure="ml",Calories=300,Quantity=500,Unit="g",Date=new DateOnly(2026,12,19),Time="12:00",Revision=1});
        await db.SaveChangesAsync();
        db.MaintenanceAccess=false;

        IReadOnlyList<FoodResult> results=[
            new("Fresh Milk",60,3.4,2.8,5,null,"Open Food Facts / ODbL",Measure:"ml"),
            new("Greek Yogurt",100,10,4,6,null,"Open Food Facts / ODbL",Measure:"g"),
            new("Oat Milk",50,1,2,7,null,"Open Food Facts / ODbL",Measure:"ml")
        ];

        db.CurrentUser=alice.Id;
        var milkRanked=await FoodRanking.RankForUser(results,"milk",db,default);
        var yogurtRanked=await FoodRanking.RankForUser(results,"yogurt",db,default);

        var milk=Assert.Single(milkRanked,r=>r.Name=="Fresh Milk");
        Assert.True(milk.Logged);
        Assert.Equal(new FoodLastPortion(250,"g",null,null,"ml"),milk.LastPortion);
        var yogurt=Assert.Single(yogurtRanked,r=>r.Name=="Greek Yogurt");
        Assert.Equal(new FoodLastPortion(2,"serving","cup",120,"g"),yogurt.LastPortion);
        var oatMilk=Assert.Single(milkRanked,r=>r.Name=="Oat Milk");
        Assert.False(oatMilk.Logged);
        Assert.Null(oatMilk.LastPortion);
    }
}
