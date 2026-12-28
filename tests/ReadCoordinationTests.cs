using Nutrition.Api.Data;
using Nutrition.Api.Services;
using Xunit;

namespace Nutrition.Tests;

public sealed class ReadCoordinationTests
{
    [Fact]
    public void Validators_include_account_date_and_domain_revisions()
    {
        var user = new AppUser {Id=Guid.NewGuid(),Revision=1};
        var day = new DateOnly(2026,9,28);
        var tag = ReadValidators.Bootstrap(user,day,false,false);
        Assert.Equal(tag,ReadValidators.Bootstrap(user,day,false,false));
        Assert.NotEqual(tag,ReadValidators.Bootstrap(user,day.AddDays(1),false,false));
        Assert.NotEqual(tag,ReadValidators.Bootstrap(user,day,true,false));
        Assert.NotEqual(ReadValidators.Bootstrap(user,day,true,false),ReadValidators.Bootstrap(user,day,true,true));
        Assert.NotEqual(tag,ReadValidators.Bootstrap(new AppUser {Id=user.Id,Revision=1,DisplayName="Renamed"},day,false,false));
        user.FoodRevision++;
        Assert.NotEqual(tag,ReadValidators.Bootstrap(user,day,false,false));
        var progress = ReadValidators.Progress(user,"month",day);
        Assert.StartsWith("\"progress:v3:",progress);
        Assert.NotEqual(progress,ReadValidators.Progress(user,"year",day));
        Assert.NotEqual(progress,ReadValidators.Progress(user,"month",day.AddDays(1)));
        user.Id = Guid.NewGuid();
        Assert.NotEqual(progress,ReadValidators.Progress(user,"month",day));
    }

    [Fact]
    public void A_validator_weakened_by_a_compressing_proxy_still_matches()
    {
        var tag = ReadValidators.Bootstrap(new AppUser {Id=Guid.NewGuid()},new DateOnly(2026,9,28),false,false);
        var http = new Microsoft.AspNetCore.Http.DefaultHttpContext();
        Assert.False(ReadValidators.Matches(http.Request,tag));
        foreach(var sent in new[] {tag,"W/"+tag,"\"other\", W/"+tag})
        {
            http.Request.Headers.IfNoneMatch = sent;
            Assert.True(ReadValidators.Matches(http.Request,tag));
        }
        http.Request.Headers.IfNoneMatch = "\"other\"";
        Assert.False(ReadValidators.Matches(http.Request,tag));
    }

    [Fact]
    public async Task Shared_read_waiters_cancel_without_poisoning_the_next_request()
    {
        var key = Guid.NewGuid().ToString();
        using var owner = await ReadGate.Enter(key,default);
        using var canceled = new CancellationTokenSource();
        var waiting = ReadGate.Enter(key,canceled.Token);
        Assert.False(waiting.IsCompleted);
        canceled.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(()=>waiting);
        using var other = await ReadGate.Enter(key+":other-account",default);
        var next = ReadGate.Enter(key,default);
        Assert.False(next.IsCompleted);
        owner.Dispose();
        using var acquired = await next.WaitAsync(TimeSpan.FromSeconds(2));
        acquired.Dispose();
        using var retry = await ReadGate.Enter(key,default);
    }
}
