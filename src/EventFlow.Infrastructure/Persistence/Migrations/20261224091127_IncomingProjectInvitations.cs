using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EventFlow.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class IncomingProjectInvitations : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_ProjectInvitations_InviteeUserId",
                table: "ProjectInvitations");

            migrationBuilder.AddColumn<DateTime>(
                name: "DeclinedAt",
                table: "ProjectInvitations",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_ProjectInvitations_InviteeUserId_ExpiresAt",
                table: "ProjectInvitations",
                columns: new[] { "InviteeUserId", "ExpiresAt" },
                filter: "\"AcceptedAt\" IS NULL AND \"RevokedAt\" IS NULL AND \"DeclinedAt\" IS NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_ProjectInvitations_InviteeUserId_ExpiresAt",
                table: "ProjectInvitations");

            migrationBuilder.DropColumn(
                name: "DeclinedAt",
                table: "ProjectInvitations");

            migrationBuilder.CreateIndex(
                name: "IX_ProjectInvitations_InviteeUserId",
                table: "ProjectInvitations",
                column: "InviteeUserId");
        }
    }
}
