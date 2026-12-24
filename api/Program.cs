using System.Diagnostics;
using System.Diagnostics.Metrics;
using System.Globalization;
using System.IO.Compression;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.DataProtection.KeyManagement;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;
using Nutrition.Api.Endpoints;
using Nutrition.Api.Services;
using Nutrition.Api.Services.AI;
using Nutrition.Api.Services.AI.Agent;
using Nutrition.Api.Services.AI.Tools;
using Nutrition.Api.Services.FoodLookup;

var builder=WebApplication.CreateBuilder(args);
builder.Services.Configure<Microsoft.AspNetCore.Routing.RouteHandlerOptions>(options=>options.ThrowOnBadRequest=true);
if(int.TryParse(Environment.GetEnvironmentVariable("PORT"),out var cloudRunPort))builder.WebHost.UseUrls($"http://0.0.0.0:{cloudRunPort}");
builder.Configuration.AddJsonFile("appsettings.Local.json",optional:true,reloadOnChange:false);
if(!builder.Environment.IsDevelopment()&&(!Uri.TryCreate(builder.Configuration["PublicOrigin"],UriKind.Absolute,out var publicOrigin)||publicOrigin.Scheme!="https"))
    throw new InvalidOperationException("PublicOrigin must be the exact public HTTPS origin in production.");
builder.WebHost.ConfigureKestrel(o=>o.Limits.MaxRequestBodySize=PhotoService.MaxRequestBodyBytes);
builder.Services.Configure<ForwardedHeadersOptions>(o=>
{
    o.ForwardedHeaders=ForwardedHeaders.XForwardedProto|ForwardedHeaders.XForwardedFor;
    foreach(var entry in builder.Configuration.GetSection("Proxy:KnownAddresses").GetChildren())
        if(System.Net.IPAddress.TryParse(entry.Value,out var address))o.KnownProxies.Add(address);
});
builder.Services.AddResponseCompression(o=>
{
    o.EnableForHttps=true;
    o.MimeTypes=["application/json","text/plain","text/css","application/javascript"];
});
builder.Services.Configure<BrotliCompressionProviderOptions>(o=>o.Level=CompressionLevel.Fastest);
builder.Services.Configure<GzipCompressionProviderOptions>(o=>o.Level=CompressionLevel.Fastest);
builder.Services.AddSingleton<DatabaseMetricsInterceptor>();
builder.Services.AddSingleton<DatabaseConnectionMetricsInterceptor>();
builder.Services.AddTransient<ExternalCallMetricsHandler>();
builder.Services.AddDbContext<AppDb>((services,o)=>
{
    o.AddInterceptors(services.GetRequiredService<DatabaseMetricsInterceptor>());
    o.AddInterceptors(services.GetRequiredService<DatabaseConnectionMetricsInterceptor>());
    var connection=builder.Configuration.GetConnectionString("Database");
    if(!string.IsNullOrWhiteSpace(connection)) o.UseNpgsql(ConnectionSettings.Normalize(connection));
    else if(builder.Environment.IsDevelopment()) o.UseSqlite("Data Source="+(builder.Configuration["Database:SqlitePath"]??"nutrition.db"));
    else throw new InvalidOperationException("ConnectionStrings:Database must be configured in production.");
});
builder.Services.AddDataProtection().SetApplicationName("NutritionApp");
if(builder.Configuration.GetConnectionString("Database") is { Length: > 0 } keyDatabase)
{
    var keyStore = new PostgresDataProtectionKeys(ConnectionSettings.Normalize(keyDatabase));
    builder.Services.Configure<KeyManagementOptions>(options => options.XmlRepository = keyStore);
}
builder.Services.AddScoped<AuthService>();builder.Services.AddScoped<ExpenditureTrajectoryService>();builder.Services.AddScoped<SyncService>();builder.Services.AddScoped<CoachingService>();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<DatabaseWarmup>();
builder.Services.AddSingleton<IInternalTokenVerifier,GoogleInternalTokenVerifier>();
builder.Services.AddSingleton<InternalCallGate>();
builder.Services.AddScoped<NutritionNotificationService>();
builder.Services.AddHttpClient<INutritionPushSender, NutritionFcmPushSender>(client => client.Timeout = TimeSpan.FromSeconds(10));
builder.Services.AddHttpClient<CloudTasksNutritionWakeQueue>(client => client.Timeout = TimeSpan.FromSeconds(10));
builder.Services.AddScoped<INutritionWakeQueue>(sp => sp.GetRequiredService<CloudTasksNutritionWakeQueue>());
builder.Services.AddScoped<IFoodScanQueue>(sp => sp.GetRequiredService<CloudTasksNutritionWakeQueue>());
builder.Services.AddScoped<ScanService>();builder.Services.AddScoped<ScanReadyNotifier>();builder.Services.AddScoped<StorageService>();
builder.Services.AddScoped<ExportService>();
builder.Services.AddScoped<PhotoService>();builder.Services.AddScoped<ProgressSummaryService>();
builder.Services.AddScoped<BootstrapReadService>();
builder.Services.AddScoped<BodyRecordService>();builder.Services.AddScoped<BodyFatEstimateService>();
builder.Services.AddSingleton<SharedAccessTokenService>();builder.Services.AddScoped<OpenIddictAccessTokenService>();builder.Services.AddScoped<ISharedAccessTokenValidator>(sp=>sp.GetRequiredService<OpenIddictAccessTokenService>());builder.Services.AddScoped<IntegrationTokenService>();builder.Services.AddScoped<TrainingContextService>();
builder.Services.AddSingleton<IAccountDeletionNoticeValidator>(sp=>sp.GetRequiredService<SharedAccessTokenService>());builder.Services.AddScoped<AccountErasureService>();
builder.Services.AddScoped<WorkoutSummaryService>();
builder.Services.AddOpenIddict().AddValidation(options =>
{
    options.SetIssuer(new Uri(builder.Configuration["Identity:Issuer"] ?? "http://fitness-account"));
    options.AddAudiences(
        builder.Configuration["Identity:NutritionAudience"] ?? "nutrition-api",
        builder.Configuration["Identity:WorkoutAudience"] ?? "workout-api");
    options.UseSystemNetHttp();
});
builder.Services.AddHttpClient<GcsPhotoStore>(c=>c.Timeout=TimeSpan.FromSeconds(45)).AddHttpMessageHandler<ExternalCallMetricsHandler>();
builder.Services.AddMemoryCache(o=>o.SizeLimit=256);
var skippedFoodProviders=builder.Services.AddFoodProviders(builder.Configuration,builder.Environment.IsDevelopment());
builder.Services.AddHttpClient<TemporaryImageStore>(c=>c.Timeout=TimeSpan.FromSeconds(30)).AddHttpMessageHandler<ExternalCallMetricsHandler>();
builder.Services.AddHttpClient<NutritionAi>(c=>c.Timeout=TimeSpan.FromSeconds(90)).AddHttpMessageHandler<ExternalCallMetricsHandler>();
builder.Services.AddHttpClient<BodyCompositionAi>(c=>c.Timeout=TimeSpan.FromSeconds(90)).AddHttpMessageHandler<ExternalCallMetricsHandler>();
builder.Services.AddHttpClient<IGoogleHealthKms, GoogleCloudKmsService>(c=>c.Timeout=TimeSpan.FromSeconds(30)).AddHttpMessageHandler<ExternalCallMetricsHandler>();
builder.Services.AddHttpClient<GoogleHealthService>(c=>c.Timeout=TimeSpan.FromSeconds(30)).AddHttpMessageHandler<ExternalCallMetricsHandler>();
builder.Services.AddHttpClient<GoogleHealthWeightSyncService>(c=>c.Timeout=TimeSpan.FromSeconds(20)).AddHttpMessageHandler<ExternalCallMetricsHandler>();
builder.Services.AddHttpClient<GoogleHealthNutritionSyncService>(c=>c.Timeout=TimeSpan.FromSeconds(20)).AddHttpMessageHandler<ExternalCallMetricsHandler>();
builder.Services.AddHttpClient<GoogleHealthBodyFatSyncService>(c=>c.Timeout=TimeSpan.FromSeconds(20)).AddHttpMessageHandler<ExternalCallMetricsHandler>();
builder.Services.AddHttpClient<GoogleHealthWeightImportService>(c=>c.Timeout=TimeSpan.FromSeconds(20)).AddHttpMessageHandler<ExternalCallMetricsHandler>();
builder.Services.AddHttpClient("workout", c=>c.Timeout=TimeSpan.FromSeconds(10)).AddHttpMessageHandler<ExternalCallMetricsHandler>();
builder.Services.AddHttpClient("fitness-account", c=>c.Timeout=TimeSpan.FromSeconds(10)).AddHttpMessageHandler<ExternalCallMetricsHandler>();
builder.Services.AddHttpClient<AiChatClient>(c=>c.Timeout=TimeSpan.FromSeconds(45)).AddHttpMessageHandler<ExternalCallMetricsHandler>();
builder.Services.AddScoped<NutritionDailySummaryService>();
builder.Services.AddScoped<NutritionPeerSummaryService>();
builder.Services.AddScoped<IAiTool, GetDailySummaryTool>();
builder.Services.AddScoped<IAiTool, GetFoodLogTool>();
builder.Services.AddScoped<IAiTool, GetWeightTrendTool>();
builder.Services.AddScoped<IAiTool, GetExpenditureTrendTool>();
builder.Services.AddScoped<IAiTool, GetCoachingRecommendationTool>();
builder.Services.AddScoped<IAiTool, GetCoachingHistoryTool>();
builder.Services.AddScoped<IAiTool, GetBodyFatHistoryTool>();
builder.Services.AddScoped<IAiTool, SearchFoodDatabaseTool>();
builder.Services.AddScoped<IAiTool, GetWorkoutSummaryTool>();
builder.Services.AddScoped<IAiTool, GetStepsTool>();
builder.Services.AddScoped<AiToolRegistry>();
builder.Services.AddScoped<AiToolExecutor>();
builder.Services.AddScoped<PersonalApiToolGateway>();
builder.Services.AddScoped<AiBaselineSnapshotBuilder>();
builder.Services.AddScoped<AiAgentEngine>();
builder.Services.AddScoped<AiChatUsageMeter>();
builder.Services.AddScoped<AiAgentServices>();
builder.Services.AddScoped<AiConversationMemoryService>();
builder.Services.AddScoped<AiAssistantService>();
Func<int> foodLookupLimit = () => builder.Configuration.GetValue("RateLimits:FoodLookup:PermitLimit", builder.Environment.IsDevelopment() ? 1200 : 60);
Func<int> coachingLimit = () => builder.Configuration.GetValue("RateLimits:Coaching:PermitLimit", builder.Environment.IsDevelopment() ? 600 : 30);
Func<int> progressLimit = () => builder.Configuration.GetValue("RateLimits:Progress:PermitLimit", builder.Environment.IsDevelopment() ? 600 : 30);
Func<int> scansLimit = () => builder.Configuration.GetValue("RateLimits:Scans:PermitLimit", builder.Environment.IsDevelopment() ? 200 : 10);
Func<int> deviceRevocationLimit = () => builder.Configuration.GetValue("RateLimits:DeviceRevocation:PermitLimit", builder.Environment.IsDevelopment() ? 600 : 30);

static string AccountOrIpKey(HttpContext http)
{
    var userId = http.RequestServices.GetRequiredService<AppDb>().CurrentUser;
    if (userId is not null)
    {
        return $"account:{userId.Value:N}";
    }
    return http.Connection.RemoteIpAddress?.ToString() ?? "unauthenticated";
}

builder.Services.AddRateLimiter(o=>
{
    o.RejectionStatusCode=429;
    o.OnRejected = async (context, ct) =>
    {
        context.HttpContext.Response.StatusCode = StatusCodes.Status429TooManyRequests;
        if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
        {
            context.HttpContext.Response.Headers.RetryAfter = ((int)Math.Max(1, Math.Ceiling(retryAfter.TotalSeconds))).ToString(CultureInfo.InvariantCulture);
        }
        else
        {
            context.HttpContext.Response.Headers.RetryAfter = "60";
        }
        await context.HttpContext.Response.WriteAsJsonAsync(new
        {
            message = "Too many requests. Please wait a moment before trying again."
        }, cancellationToken: ct);
    };
    o.AddPolicy("export",http=>RateLimitPartition.GetFixedWindowLimiter(
        AccountOrIpKey(http),
        _=>new FixedWindowRateLimiterOptions { PermitLimit=5,Window=TimeSpan.FromMinutes(5),QueueLimit=0 }));
    o.AddPolicy("food-lookup",http=>RateLimitPartition.GetFixedWindowLimiter(
        AccountOrIpKey(http),
        _=>new FixedWindowRateLimiterOptions { PermitLimit=foodLookupLimit(),Window=TimeSpan.FromMinutes(1),QueueLimit=0 }));
    o.AddPolicy("coaching",http=>RateLimitPartition.GetFixedWindowLimiter(
        AccountOrIpKey(http),
        _=>new FixedWindowRateLimiterOptions { PermitLimit=coachingLimit(),Window=TimeSpan.FromMinutes(1),QueueLimit=0 }));
    o.AddPolicy("progress",http=>RateLimitPartition.GetFixedWindowLimiter(
        AccountOrIpKey(http),
        _=>new FixedWindowRateLimiterOptions { PermitLimit=progressLimit(),Window=TimeSpan.FromMinutes(1),QueueLimit=0 }));
    o.AddPolicy("scans",http=>RateLimitPartition.GetFixedWindowLimiter(
        AccountOrIpKey(http),
        _=>new FixedWindowRateLimiterOptions { PermitLimit=scansLimit(),Window=TimeSpan.FromMinutes(1),QueueLimit=0 }));
    o.AddPolicy("device-revocation",http=>RateLimitPartition.GetFixedWindowLimiter(
        http.Connection.RemoteIpAddress?.ToString() ?? "unauthenticated",
        _=>new FixedWindowRateLimiterOptions { PermitLimit=deviceRevocationLimit(),Window=TimeSpan.FromMinutes(1),QueueLimit=0 }));
    o.AddPolicy("peer-integration",http=>RateLimitPartition.GetFixedWindowLimiter(
        AccountOrIpKey(http),
        _=>new FixedWindowRateLimiterOptions { PermitLimit=progressLimit(),Window=TimeSpan.FromMinutes(1),QueueLimit=0 }));
    o.AddPolicy("ai-chat",http=>RateLimitPartition.GetFixedWindowLimiter(
        AccountOrIpKey(http),
        _=>new FixedWindowRateLimiterOptions { PermitLimit=20,Window=TimeSpan.FromMinutes(1),QueueLimit=0 }));
});
builder.Services.AddSingleton<PersonalApiAccessLimits>();
var app=builder.Build();
foreach(var skipped in skippedFoodProviders)app.Logger.LogInformation("Food provider skipped: {Reason}",skipped);
var requestMeter=new Meter("Fitness.Nutrition.Api","1.0");
var requestCount=requestMeter.CreateCounter<long>("http.server.request.count");
var requestDuration=requestMeter.CreateHistogram<double>("http.server.request.duration", "ms");
var responseBytes=requestMeter.CreateHistogram<long>("http.server.response.bytes", "bytes");
app.UseForwardedHeaders();
app.UseResponseCompression();
app.Use(async(http,next)=>
{
    var started=Stopwatch.GetTimestamp();
    try { await next(); }
    finally
    {
        var route=http.GetEndpoint()?.DisplayName ?? "unmatched";
        requestCount.Add(1, new KeyValuePair<string,object?>("route",route), new KeyValuePair<string,object?>("method",http.Request.Method), new KeyValuePair<string,object?>("status",http.Response.StatusCode));
        requestDuration.Record(Stopwatch.GetElapsedTime(started).TotalMilliseconds, new KeyValuePair<string,object?>("route",route), new KeyValuePair<string,object?>("method",http.Request.Method));
        if(http.Response.ContentLength is { } length) responseBytes.Record(length, new KeyValuePair<string,object?>("route",route));
    }
});
app.Use(async(http,next)=>
{
    http.Response.Headers.XContentTypeOptions="nosniff";
    if(!app.Environment.IsDevelopment()) http.Response.Headers.StrictTransportSecurity="max-age=31536000";
    http.Response.Headers["Referrer-Policy"]="same-origin";
    http.Response.Headers.ContentSecurityPolicy="default-src 'self'; img-src 'self' blob: data:; style-src 'self'; script-src 'self'; connect-src 'self' https://firebaseinstallations.googleapis.com https://fcmregistrations.googleapis.com; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
    var path=http.Request.Path.Value?.TrimEnd('/').ToLowerInvariant();
    if(http.Request.Path.StartsWithSegments("/api")) http.Response.Headers.CacheControl="no-store";
    try
    {
        // The account-deletion receiver is server-to-server and authenticated by its signed notice.
        if((HttpMethods.IsPost(http.Request.Method)||HttpMethods.IsDelete(http.Request.Method))&&!http.Request.Path.StartsWithSegments("/internal")&&path!=AccountDeletionEndpoints.Path
            &&!(http.Request.Path.StartsWithSegments("/api") && PersonalApiTokenEndpoints.HasPersonalBearer(http.Request)))
        {
            var origin=http.Request.Headers.Origin.ToString();
            var allowed=builder.Configuration["PublicOrigin"]??$"{http.Request.Scheme}://{http.Request.Host}";
            Validation.Require(origin==allowed&&http.Request.Headers["X-Nutrition-Request"]=="1","Request origin is not allowed.",403);
        }
        if(http.Request.Path.StartsWithSegments("/internal"))
        {
            var gate=http.RequestServices.GetRequiredService<InternalCallGate>();
            Validation.Require(await gate.Allow(http.Request,http.RequestAborted),"Scheduler authentication required.",401);
        }
        else if (HttpMethods.IsGet(http.Request.Method) && path == "/api/personal-api/openapi.json")
        {
            await next();
            return;
        }
        else if (http.Request.Path.StartsWithSegments("/api") && PersonalApiTokenEndpoints.HasPersonalBearer(http.Request))
            await PersonalApiTokenEndpoints.AuthenticatePersonalToken(http, http.RequestServices.GetRequiredService<AppDb>());
        else if(http.Request.Path.StartsWithSegments("/api") && !http.Request.Path.StartsWithSegments("/api/integrations/v1") && path is not ("/api/auth/dev-reset" or "/api/auth/dev-seed" or "/api/auth/central/start" or "/api/auth/central/callback" or "/api/integrations/google-health/callback" or "/api/notifications/subscriptions/revoke" or AccountDeletionEndpoints.Path))
        {
            var db=http.RequestServices.GetRequiredService<AppDb>();
            var token=http.Request.Cookies[AuthService.Cookie];
            Validation.Require(!string.IsNullOrEmpty(token),"Sign in to sync your diary.",401);
            var hash=AuthService.Hash(token!);
            var cache=http.RequestServices.GetRequiredService<IMemoryCache>();
            var cacheKey=AuthService.SessionCacheKey(hash);
            var now=DateTime.UtcNow;
            if(!cache.TryGetValue<(Guid UserId,DateTime Expires)>(cacheKey,out var session)||session.Expires<=now)
            {
                var stored=await db.Sessions.AsNoTracking().SingleOrDefaultAsync(s=>s.Hash==hash&&s.Expires>now,http.RequestAborted);
                Validation.Require(stored!=null,"Your session expired. Local work is retained; sign in again.",401);
                var remaining=stored!.Expires-DateTime.UtcNow;
                Validation.Require(remaining>TimeSpan.Zero,"Your session expired. Local work is retained; sign in again.",401);
                session=(stored.UserId,stored.Expires);
                var ttl=remaining<TimeSpan.FromSeconds(45)?remaining:TimeSpan.FromSeconds(45);
                cache.Set(cacheKey,session,new MemoryCacheEntryOptions { Size=1,AbsoluteExpirationRelativeToNow=ttl });
            }
            Validation.Require(session.Expires>DateTime.UtcNow,"Your session expired. Local work is retained; sign in again.",401);
            if(http.Request.Headers.TryGetValue("X-Nutrition-Account",out var expectedAccount))
                Validation.Require(Guid.TryParse(expectedAccount,out var expectedUser)&&expectedUser==session.UserId,
                    "The signed-in account changed. Sign in again before syncing local work.",401);
            db.CurrentUser=session.UserId;
            if(path=="/api/auth/me"&&http.Request.Cookies[AuthService.AccountHintCookie]!=session.UserId.ToString("D"))
                AuthService.SetAccountHint(http,session.UserId,session.Expires-DateTime.UtcNow);
        }
        await next();
    }
    catch(BadHttpRequestException ex) when(!http.Response.HasStarted&&http.Request.Path.StartsWithSegments("/api"))
    {
        http.Response.StatusCode=ex.StatusCode;
        await http.Response.WriteAsJsonAsync(new { message="Check the request parameters and body and try again." });
    }
    catch(DomainException ex)
    {
        http.Response.StatusCode=ex.Status;
        if(ex.RetryAfter is { } retryAfter)http.Response.Headers.RetryAfter=((int)Math.Max(1,Math.Ceiling(retryAfter.TotalSeconds))).ToString(CultureInfo.InvariantCulture);
        await http.Response.WriteAsJsonAsync(new { message=ex.Message });
    }
    catch(DbUpdateException ex) when(DatabaseWriteErrors.IsConflict(ex)) { http.Response.StatusCode=409;await http.Response.WriteAsJsonAsync(new { message="This record conflicts with saved data. Refresh and review before retrying." }); }
    catch(DbUpdateException) { http.Response.StatusCode=503;http.Response.Headers.RetryAfter="5";await http.Response.WriteAsJsonAsync(new { message="Saving is temporarily unavailable. Your local work is retained." }); }
    catch(System.Text.Json.JsonException) { http.Response.StatusCode=400;await http.Response.WriteAsJsonAsync(new { message="Invalid data format." }); }
});
app.UseRateLimiter();
app.UseDefaultFiles();app.UseStaticFiles(new StaticFileOptions { OnPrepareResponse=c=> {
    if(c.File.Name=="sw.js"||c.File.Name=="index.html") c.Context.Response.Headers.CacheControl="no-cache";
    else if(c.Context.Request.Path.StartsWithSegments("/assets")) c.Context.Response.Headers.CacheControl="public,max-age=31536000,immutable";
} });
app.MapGet(PersonalApiSpecification.Path, PersonalApiSpecification.Get);
app.MapPersonalApiTokens();app.MapPersonalApiReads();app.MapPersonalApiTools();
app.MapAuth();app.MapCentralAuth();app.MapRecords();app.MapAi();app.MapAiChat();app.MapPhotos();app.MapBodyRecords();app.MapGoogleHealth();app.MapIntegrations();app.MapNutritionNotifications();app.MapAccountDeletion();
// `?db=1` is the page's early warm-up call; the plain probe stays database-free.
app.MapGet("/health",async(HttpContext http,DatabaseWarmup warmup)=>
{
    if(http.Request.Query["db"]!="1")return Results.Json(new { status="ok" });
    var ready=await warmup.EnsureAwakeAsync(http.RequestServices.GetRequiredService<AppDb>(),http.RequestAborted);
    return Results.Json(new { status="ok",database=ready?"ready":"unavailable" });
});
app.MapFallback(async http=>
{
    if(http.Request.Path.StartsWithSegments("/api")||Path.HasExtension(http.Request.Path)) { http.Response.StatusCode=404;return; }
    var file=Path.Combine(app.Environment.WebRootPath??"wwwroot","index.html");
    if(!File.Exists(file)) { http.Response.StatusCode=404;return; }
    http.Response.ContentType="text/html";http.Response.Headers.CacheControl="no-cache";await http.Response.SendFileAsync(file);
});
await using(var scope=app.Services.CreateAsyncScope())
{
    var db=scope.ServiceProvider.GetRequiredService<AppDb>();
    if(db.Database.IsSqlite()&&app.Environment.IsDevelopment())
    {
        await db.Database.EnsureCreatedAsync();
        await SqliteBodyRecordCompatibility.EnsureBodyFatMethod(db);
    }
    else if(builder.Configuration.GetValue("Database:MigrateOnStartup",true)||args.Contains("--migrate-only"))
    {
        var rawConn=builder.Configuration.GetConnectionString("Database");
        if(!string.IsNullOrWhiteSpace(rawConn))
        {
            var directConn=ConnectionSettings.Direct(rawConn);
            await using var migrateDb=new AppDb(new DbContextOptionsBuilder<AppDb>().UseNpgsql(directConn).Options);
            await migrateDb.Database.MigrateAsync();
        }
        else
        {
            await db.Database.MigrateAsync();
        }
    }
}
if(args.Contains("--migrate-only")) return;
app.Run();
public partial class Program;
