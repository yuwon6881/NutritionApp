using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Nutrition.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class DropBodyFatMethod : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Emptied by the migration before this one. No running server has mapped it since that release.
            migrationBuilder.DropColumn(
                name: "BodyFatMethod",
                table: "BodyRecords");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "BodyFatMethod",
                table: "BodyRecords",
                type: "text",
                nullable: true);
        }
    }
}
