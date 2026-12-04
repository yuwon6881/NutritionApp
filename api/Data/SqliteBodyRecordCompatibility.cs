using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace Nutrition.Api.Data;

internal static class SqliteBodyRecordCompatibility
{
    public static async Task EnsureBodyFatMethod(AppDb db)
    {
        // Development databases are created without EF migrations.
        Task<bool> HasColumn() => db.Database.SqlQueryRaw<string>(
            "SELECT name AS Value FROM pragma_table_info('BodyRecords') WHERE name = 'BodyFatMethod'").AnyAsync();

        if (await HasColumn()) return;
        try
        {
            await db.Database.ExecuteSqlRawAsync("ALTER TABLE BodyRecords ADD COLUMN BodyFatMethod TEXT");
        }
        catch (SqliteException error) when (error.SqliteErrorCode == 1)
        {
            // A second development process may have added the column after the probe.
            if (!await HasColumn()) throw;
        }
    }
}
