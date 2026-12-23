using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EventFlow.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class DashboardQueriesAndReplayReceipts : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "ReplayReceipts",
                columns: table => new
                {
                    ScopeHash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    ExpiresAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    Summary = table.Column<string>(type: "text", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ReplayReceipts", x => x.ScopeHash);
                });

            migrationBuilder.CreateIndex(
                name: "IX_EventSubscriptions_EndpointId_CreatedAt_EventSubscriptionId",
                table: "EventSubscriptions",
                columns: new[] { "EndpointId", "CreatedAt", "EventSubscriptionId" },
                descending: new[] { false, true, false });

            migrationBuilder.CreateIndex(
                name: "IX_EventSubscriptions_ProjectId_EventType",
                table: "EventSubscriptions",
                columns: new[] { "ProjectId", "EventType" });

            migrationBuilder.CreateIndex(
                name: "IX_Events_ProjectId_CreatedAt_EventId",
                table: "Events",
                columns: new[] { "ProjectId", "CreatedAt", "EventId" },
                descending: new[] { false, true, false });

            migrationBuilder.CreateIndex(
                name: "IX_Deliveries_EndpointId_CreatedAt_DeliveryId",
                table: "Deliveries",
                columns: new[] { "EndpointId", "CreatedAt", "DeliveryId" },
                descending: new[] { false, true, false });

            migrationBuilder.CreateIndex(
                name: "IX_ReplayReceipts_ExpiresAt",
                table: "ReplayReceipts",
                column: "ExpiresAt");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ReplayReceipts");

            migrationBuilder.DropIndex(
                name: "IX_EventSubscriptions_EndpointId_CreatedAt_EventSubscriptionId",
                table: "EventSubscriptions");

            migrationBuilder.DropIndex(
                name: "IX_EventSubscriptions_ProjectId_EventType",
                table: "EventSubscriptions");

            migrationBuilder.DropIndex(
                name: "IX_Events_ProjectId_CreatedAt_EventId",
                table: "Events");

            migrationBuilder.DropIndex(
                name: "IX_Deliveries_EndpointId_CreatedAt_DeliveryId",
                table: "Deliveries");
        }
    }
}
