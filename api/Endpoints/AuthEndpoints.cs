using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Nutrition.Api.Data;
using Nutrition.Api.Domain;
using Nutrition.Api.Services;

namespace Nutrition.Api.Endpoints;

public static class AuthEndpoints
{
    public static void MapAuth(this WebApplication app)
    {
        if (app.Environment.IsDevelopment())
        {
            app.MapPost("/api/auth/dev-reset", async (AppDb db, CancellationToken ct) =>
            {
                if (db.Database.IsSqlite())
                {
                    await db.Database.CloseConnectionAsync();
                    SqliteConnection.ClearAllPools();
                    GC.Collect();
                    GC.WaitForPendingFinalizers();
                }
                for (var attempt = 0; attempt < 5; attempt++)
                {
                    try
                    {
                        await db.Database.EnsureDeletedAsync(ct);
                        break;
                    }
                    catch (IOException) when (attempt < 4)
                    {
                        if (db.Database.IsSqlite())
                        {
                            SqliteConnection.ClearAllPools();
                            GC.Collect();
                            GC.WaitForPendingFinalizers();
                        }
                        await Task.Delay(200, ct);
                    }
                }
                await db.Database.EnsureCreatedAsync(ct);
                return Results.Ok(new { reset = true });
            });

            // Development-only bulk account seeder for isolated parallel E2E tests (never touches other users).
            app.MapPost("/api/auth/dev-seed", async (DevSeedRequest input, AppDb db, AuthService auth, CoachingService coach, HttpContext http, CancellationToken ct) =>
            {
                var name = string.IsNullOrWhiteSpace(input.Username) ? "dev-user" : input.Username.Trim();
                var user = new AppUser
                {
                    Id = Guid.NewGuid(),
                    DisplayName = name,
                    IdentitySubject = $"dev-{name}-{Guid.NewGuid():N}"
                };
                long rev = 0;
                if (input.Profile.HasValue && input.Profile.Value.ValueKind == System.Text.Json.JsonValueKind.Object)
                {
                    user.ProfileJson = input.Profile.Value.GetRawText();
                    rev = 1;
                    user.Revision = rev;
                    user.ProfileRevision = rev;
                }
                db.Users.Add(user);
                await db.SaveChangesAsync(ct);
                db.CurrentUser = user.Id;

                if (input.AcceptPlan && user.ProfileJson is not null)
                {
                    var preview = await coach.Preview(ct);
                    var plan = await coach.Accept(Guid.NewGuid(), preview.Revision, ct);
                    // A check-in needs a week after the plan, which a seeded account would otherwise never have.
                    if (input.PlanDaysAgo is > 0 and <= 60)
                        await db.Plans.Where(item => item.Id == plan.Id)
                            .ExecuteUpdateAsync(setters => setters.SetProperty(item => item.Date, plan.Date.AddDays(-input.PlanDaysAgo.Value)), ct);
                    rev = await db.Users.Where(u => u.Id == user.Id).Select(u => u.Revision).SingleAsync(ct);
                }

                if (input.Weights is { Count: > 0 } || input.Entries is { Count: > 0 })
                {
                    var tracked = await db.Users.SingleAsync(u => u.Id == user.Id, ct);
                    if (input.Weights is { Count: > 0 })
                    {
                        foreach (var w in input.Weights)
                        {
                            rev++;
                            db.Weights.Add(new Weight
                            {
                                Id = Guid.NewGuid(),
                                UserId = user.Id,
                                Date = DateOnly.Parse(w.Date),
                                Kg = w.Kg,
                                Context = w.Context,
                                Revision = rev
                            });
                        }
                        tracked.TrajectoryRevision = rev;
                    }
                    if (input.Entries is { Count: > 0 })
                    {
                        foreach (var e in input.Entries)
                        {
                            rev++;
                            db.Entries.Add(new DiaryEntry
                            {
                                Id = Guid.NewGuid(),
                                UserId = user.Id,
                                Date = DateOnly.Parse(e.Date),
                                Time = e.Time,
                                Name = e.Name,
                                Calories = e.Calories,
                                Protein = e.Protein,
                                Carbs = e.Carbs,
                                Fat = e.Fat,
                                Fiber = e.Fiber,
                                Quantity = e.Quantity ?? 1,
                                Unit = e.Unit ?? "serving",
                                Measure = e.Measure ?? "g",
                                Source = e.Source ?? "manual",
                                Revision = rev
                            });
                        }
                        tracked.DiaryRevision = rev;
                    }
                    tracked.Revision = rev;
                    await db.SaveChangesAsync(ct);
                }

                var session = await auth.CreateSession(user.Id, ct);
                http.Response.Cookies.Append(AuthService.Cookie, session, new CookieOptions { HttpOnly = true, Secure = false, SameSite = SameSiteMode.Lax, Path = "/", MaxAge = TimeSpan.FromDays(30), IsEssential = true });
                AuthService.SetAccountHint(http, user.Id, TimeSpan.FromDays(30));
                return Results.Ok(new { id = user.Id, displayName = user.DisplayName });
            });
        }

        app.MapGet("/api/auth/me", async (AppDb db, CancellationToken ct) =>
        {
            var user = await db.Users.SingleAsync(u => u.Id == db.CurrentUser, ct);
            return new { user.Id, displayName = user.DisplayName };
        });

        app.MapPost("/api/auth/logout", async (AuthService auth, HttpContext http, CancellationToken ct) =>
        {
            await auth.RevokeSession(http.Request.Cookies[AuthService.Cookie] ?? "", ct);
            http.Response.Cookies.Delete(AuthService.Cookie, new CookieOptions { Path = "/" });
            http.Response.Cookies.Delete(AuthService.AccountHintCookie, new CookieOptions { Path = "/" });
            return Results.NoContent();
        });
    }

    public sealed record DevSeedRequest(
        string? Username,
        System.Text.Json.JsonElement? Profile,
        bool AcceptPlan,
        IReadOnlyList<DevSeedWeight>? Weights,
        IReadOnlyList<DevSeedEntry>? Entries,
        int? PlanDaysAgo = null);

    public sealed record DevSeedWeight(string Date, double Kg, string? Context = null);

    public sealed record DevSeedEntry(
        string Date,
        string Name,
        double Calories,
        double? Protein = null,
        double? Carbs = null,
        double? Fat = null,
        double? Fiber = null,
        double? Quantity = null,
        string? Unit = null,
        string? Measure = null,
        string? Time = null,
        string? Source = null);
}
