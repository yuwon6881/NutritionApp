using System.Collections.Concurrent;
using System.Data.Common;
using System.Runtime.CompilerServices;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Nutrition.Api.Services;

namespace Nutrition.Api.Data;

// SQLite is for isolated local development/tests. Production serialization is database-wide.
public sealed class MutationLock : IAsyncDisposable
{
    private static readonly ConditionalWeakTable<DbConnection, SemaphoreSlim> MemoryGates = new();
    private static readonly ConcurrentDictionary<string, SemaphoreSlim> FileGates = new(StringComparer.OrdinalIgnoreCase);
    private static readonly SemaphoreSlim FallbackGate = new(1);
    private IDbContextTransaction? transaction;
    private SemaphoreSlim? localGate;

    private static SemaphoreSlim GateFor(AppDb db)
    {
        var conn = db.Database.GetDbConnection();
        var raw = conn.ConnectionString;
        if (string.IsNullOrWhiteSpace(raw)) return FallbackGate;
        var builder = new SqliteConnectionStringBuilder(raw);
        if (string.IsNullOrWhiteSpace(builder.DataSource) ||
            builder.DataSource.Equals(":memory:", StringComparison.OrdinalIgnoreCase) ||
            builder.Mode == SqliteOpenMode.Memory)
            return MemoryGates.GetValue(conn, static _ => new SemaphoreSlim(1));
        var key = Path.GetFullPath(builder.DataSource);
        return FileGates.GetOrAdd(key, static _ => new SemaphoreSlim(1));
    }

    public static async Task<MutationLock> Acquire(AppDb db, Guid? user, CancellationToken ct)
    {
        using var timing = PerformanceMetrics.Measure("mutation.lock_wait");
        var result = new MutationLock();
        var isSqlite = db.Database.IsSqlite();
        if (isSqlite)
        {
            var gate = GateFor(db);
            await gate.WaitAsync(ct);
            result.localGate = gate;
        }
        try
        {
            result.transaction = await db.Database.BeginTransactionAsync(ct);
            if (!isSqlite)
            {
                var key = user == null ? 197211L : BitConverter.ToInt64(user.Value.ToByteArray());
                await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock({key})", ct);
            }
            return result;
        }
        catch { await result.DisposeAsync(); throw; }
    }
    public async Task Commit(CancellationToken ct) => await transaction!.CommitAsync(ct);
    public async ValueTask DisposeAsync()
    {
        if (transaction != null) await transaction.DisposeAsync();
        if (localGate is { } gate) { localGate = null; gate.Release(); }
    }
}
