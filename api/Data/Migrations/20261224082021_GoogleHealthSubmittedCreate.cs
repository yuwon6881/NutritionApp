using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Nutrition.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class GoogleHealthSubmittedCreate : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "SubmittedCreateJson",
                table: "GoogleHealthWeightSyncWork",
                type: "text",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "SubmittedCreateJson",
                table: "GoogleHealthNutritionSyncWork",
                type: "text",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "SubmittedCreateJson",
                table: "GoogleHealthBodyFatSyncWork",
                type: "text",
                nullable: false,
                defaultValue: "");

            // Uploads already waiting for the person are looked up by the app from now on.
            foreach (var table in new[] { "GoogleHealthWeightSyncWork", "GoogleHealthNutritionSyncWork", "GoogleHealthBodyFatSyncWork" })
                migrationBuilder.Sql($"""
                    UPDATE "{table}"
                    SET "ProcessingState" = 'verifying', "NextAttemptAt" = now(), "LastErrorCategory" = 'upload_checking'
                    WHERE "ProcessingState" = 'unknown';
                    """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "SubmittedCreateJson",
                table: "GoogleHealthWeightSyncWork");

            migrationBuilder.DropColumn(
                name: "SubmittedCreateJson",
                table: "GoogleHealthNutritionSyncWork");

            migrationBuilder.DropColumn(
                name: "SubmittedCreateJson",
                table: "GoogleHealthBodyFatSyncWork");
        }
    }
}
