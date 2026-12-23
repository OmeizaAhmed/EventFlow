using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EventFlow.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class SharedDeadLetterRead : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "DeadLetterReadAt",
                table: "Deliveries",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "DeadLetterReadBy",
                table: "Deliveries",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Deliveries_EventId_EndpointId",
                table: "Deliveries",
                columns: new[] { "EventId", "EndpointId" },
                filter: "\"Status\" = 5 AND \"DeadLetterReadAt\" IS NULL");

            migrationBuilder.AddCheckConstraint(
                name: "CK_Deliveries_DeadLetterRead",
                table: "Deliveries",
                sql: "(\"DeadLetterReadAt\" IS NULL AND \"DeadLetterReadBy\" IS NULL) OR (\"Status\" = 5 AND \"DeadLetterReadAt\" IS NOT NULL AND \"DeadLetterReadBy\" IS NOT NULL)");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Deliveries_EventId_EndpointId",
                table: "Deliveries");

            migrationBuilder.DropCheckConstraint(
                name: "CK_Deliveries_DeadLetterRead",
                table: "Deliveries");

            migrationBuilder.DropColumn(
                name: "DeadLetterReadAt",
                table: "Deliveries");

            migrationBuilder.DropColumn(
                name: "DeadLetterReadBy",
                table: "Deliveries");
        }
    }
}
