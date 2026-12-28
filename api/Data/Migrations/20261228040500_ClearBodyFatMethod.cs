using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Nutrition.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class ClearBodyFatMethod : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Deletes the retired body fat method labels and nothing else on a record. The column stays for now: this
            // runs before the new server takes over, and the one still answering reads it with every body record.
            migrationBuilder.Sql("""
                UPDATE "BodyRecords" SET "BodyFatMethod" = NULL WHERE "BodyFatMethod" IS NOT NULL;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // The deleted labels cannot be restored.
        }
    }
}
