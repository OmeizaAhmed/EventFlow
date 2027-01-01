using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EventFlow.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class ReplayDestinationApprovals : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "ReplayDestinationApprovals",
                columns: table => new
                {
                    BatchId = table.Column<Guid>(type: "uuid", nullable: false),
                    Version = table.Column<long>(type: "bigint", nullable: false),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: false),
                    PreviousRevision = table.Column<Guid>(type: "uuid", nullable: false),
                    DestinationRevision = table.Column<Guid>(type: "uuid", nullable: false),
                    ApprovedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    Remaining = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ReplayDestinationApprovals", x => new { x.BatchId, x.Version });
                    table.CheckConstraint("CK_ReplayDestinationApprovals_Review", "\"Remaining\" > 0 AND \"PreviousRevision\" <> \"DestinationRevision\"");
                    table.ForeignKey(
                        name: "FK_ReplayDestinationApprovals_ReplayBatches_BatchId",
                        column: x => x.BatchId,
                        principalTable: "ReplayBatches",
                        principalColumn: "BatchId",
                        onDelete: ReferentialAction.Restrict);
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ReplayDestinationApprovals");
        }
    }
}
