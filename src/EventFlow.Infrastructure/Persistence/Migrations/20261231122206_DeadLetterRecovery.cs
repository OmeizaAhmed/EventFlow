using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EventFlow.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class DeadLetterRecovery : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "DestinationRevision",
                table: "WebhookEndpoints",
                type: "uuid",
                nullable: false,
                defaultValue: new Guid("00000000-0000-0000-0000-000000000000"));

            migrationBuilder.AddColumn<int>(
                name: "FailureKind",
                table: "DeliveryAttempts",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "DeadLetterTimeEstimated",
                table: "Deliveries",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<DateTime>(
                name: "DeadLetteredAt",
                table: "Deliveries",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "RootDeliveryId",
                table: "Deliveries",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddUniqueConstraint(
                name: "AK_WebhookEndpoints_ProjectId_EndpointId",
                table: "WebhookEndpoints",
                columns: new[] { "ProjectId", "EndpointId" });

            migrationBuilder.CreateTable(
                name: "ReplayBatches",
                columns: table => new
                {
                    BatchId = table.Column<Guid>(type: "uuid", nullable: false),
                    ProjectId = table.Column<Guid>(type: "uuid", nullable: false),
                    EndpointId = table.Column<Guid>(type: "uuid", nullable: false),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: false),
                    PreviewId = table.Column<Guid>(type: "uuid", nullable: false),
                    ParentBatchId = table.Column<Guid>(type: "uuid", nullable: true),
                    DestinationRevision = table.Column<Guid>(type: "uuid", nullable: false),
                    DestinationLabel = table.Column<string>(type: "character varying(255)", maxLength: 255, nullable: false),
                    Status = table.Column<int>(type: "integer", nullable: false),
                    BlockReason = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    AcceptedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    StartedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    CompletedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    Total = table.Column<int>(type: "integer", nullable: false),
                    Delivered = table.Column<int>(type: "integer", nullable: false),
                    Failed = table.Column<int>(type: "integer", nullable: false),
                    Skipped = table.Column<int>(type: "integer", nullable: false),
                    Version = table.Column<long>(type: "bigint", nullable: false),
                    Selection_AttemptsPerSecond = table.Column<int>(type: "integer", nullable: false),
                    Selection_BeforeUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    Selection_EventId = table.Column<Guid>(type: "uuid", nullable: true),
                    Selection_EventType = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    Selection_FromUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    Selection_Recovery = table.Column<int>(type: "integer", nullable: true),
                    Selection_UseCreatedTime = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ReplayBatches", x => x.BatchId);
                    table.UniqueConstraint("AK_ReplayBatches_ProjectId_EndpointId_BatchId", x => new { x.ProjectId, x.EndpointId, x.BatchId });
                    table.CheckConstraint("CK_ReplayBatches_Counts", "\"Total\" > 0 AND \"Delivered\" >= 0 AND \"Failed\" >= 0 AND \"Skipped\" >= 0 AND \"Total\" >= \"Delivered\" + \"Failed\" + \"Skipped\"");
                    table.CheckConstraint("CK_ReplayBatches_Selection", "\"Selection_FromUtc\" < \"Selection_BeforeUtc\" AND \"Selection_AttemptsPerSecond\" > 0");
                    table.ForeignKey(
                        name: "FK_ReplayBatches_ReplayBatches_ProjectId_EndpointId_ParentBatc~",
                        columns: x => new { x.ProjectId, x.EndpointId, x.ParentBatchId },
                        principalTable: "ReplayBatches",
                        principalColumns: new[] { "ProjectId", "EndpointId", "BatchId" },
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_ReplayBatches_WebhookEndpoints_ProjectId_EndpointId",
                        columns: x => new { x.ProjectId, x.EndpointId },
                        principalTable: "WebhookEndpoints",
                        principalColumns: new[] { "ProjectId", "EndpointId" },
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "ReplayDispatchStates",
                columns: table => new
                {
                    EndpointId = table.Column<Guid>(type: "uuid", nullable: false),
                    NextPermitAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ReplayDispatchStates", x => x.EndpointId);
                    table.ForeignKey(
                        name: "FK_ReplayDispatchStates_WebhookEndpoints_EndpointId",
                        column: x => x.EndpointId,
                        principalTable: "WebhookEndpoints",
                        principalColumn: "EndpointId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "ReplayBatchItems",
                columns: table => new
                {
                    BatchId = table.Column<Guid>(type: "uuid", nullable: false),
                    RootDeliveryId = table.Column<Guid>(type: "uuid", nullable: false),
                    IncidentId = table.Column<Guid>(type: "uuid", nullable: false),
                    SourceId = table.Column<Guid>(type: "uuid", nullable: false),
                    Position = table.Column<int>(type: "integer", nullable: false),
                    ReplayDeliveryId = table.Column<Guid>(type: "uuid", nullable: true),
                    Status = table.Column<int>(type: "integer", nullable: false),
                    LeaseToken = table.Column<Guid>(type: "uuid", nullable: true),
                    LeaseExpiresAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    StartedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    CompletedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    SkipReason = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ReplayBatchItems", x => new { x.BatchId, x.RootDeliveryId });
                    table.CheckConstraint("CK_ReplayBatchItems_Completion", "(\"Status\" IN (0, 1)) = (\"CompletedAt\" IS NULL)");
                    table.CheckConstraint("CK_ReplayBatchItems_Delivery", "(\"Status\" IN (0, 4)) = (\"ReplayDeliveryId\" IS NULL)");
                    table.CheckConstraint("CK_ReplayBatchItems_Lease", "(\"LeaseToken\" IS NULL) = (\"LeaseExpiresAt\" IS NULL)");
                    table.CheckConstraint("CK_ReplayBatchItems_Status", "\"Status\" BETWEEN 0 AND 4");
                    table.ForeignKey(
                        name: "FK_ReplayBatchItems_Deliveries_IncidentId",
                        column: x => x.IncidentId,
                        principalTable: "Deliveries",
                        principalColumn: "DeliveryId",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_ReplayBatchItems_Deliveries_ReplayDeliveryId",
                        column: x => x.ReplayDeliveryId,
                        principalTable: "Deliveries",
                        principalColumn: "DeliveryId",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_ReplayBatchItems_Deliveries_RootDeliveryId",
                        column: x => x.RootDeliveryId,
                        principalTable: "Deliveries",
                        principalColumn: "DeliveryId",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_ReplayBatchItems_Deliveries_SourceId",
                        column: x => x.SourceId,
                        principalTable: "Deliveries",
                        principalColumn: "DeliveryId",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_ReplayBatchItems_ReplayBatches_BatchId",
                        column: x => x.BatchId,
                        principalTable: "ReplayBatches",
                        principalColumn: "BatchId",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "ReplayConfirmationReceipts",
                columns: table => new
                {
                    ScopeHash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    RequestFingerprint = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    BatchId = table.Column<Guid>(type: "uuid", nullable: false),
                    ExpiresAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ReplayConfirmationReceipts", x => x.ScopeHash);
                    table.ForeignKey(
                        name: "FK_ReplayConfirmationReceipts_ReplayBatches_BatchId",
                        column: x => x.BatchId,
                        principalTable: "ReplayBatches",
                        principalColumn: "BatchId",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "ReplayPreviews",
                columns: table => new
                {
                    PreviewId = table.Column<Guid>(type: "uuid", nullable: false),
                    ProjectId = table.Column<Guid>(type: "uuid", nullable: false),
                    EndpointId = table.Column<Guid>(type: "uuid", nullable: false),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: false),
                    DestinationRevision = table.Column<Guid>(type: "uuid", nullable: false),
                    ParentBatchId = table.Column<Guid>(type: "uuid", nullable: true),
                    Matching = table.Column<int>(type: "integer", nullable: false),
                    Eligible = table.Column<int>(type: "integer", nullable: false),
                    AlreadyRecovered = table.Column<int>(type: "integer", nullable: false),
                    InProgress = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    ExpiresAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    ConsumedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    Selection_AttemptsPerSecond = table.Column<int>(type: "integer", nullable: false),
                    Selection_BeforeUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    Selection_EventId = table.Column<Guid>(type: "uuid", nullable: true),
                    Selection_EventType = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    Selection_FromUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    Selection_Recovery = table.Column<int>(type: "integer", nullable: true),
                    Selection_UseCreatedTime = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ReplayPreviews", x => x.PreviewId);
                    table.CheckConstraint("CK_ReplayPreviews_Counts", "\"Eligible\" >= 0 AND \"AlreadyRecovered\" >= 0 AND \"InProgress\" >= 0 AND \"Matching\" >= \"Eligible\" + \"AlreadyRecovered\" + \"InProgress\"");
                    table.CheckConstraint("CK_ReplayPreviews_Expiry", "\"ExpiresAt\" > \"CreatedAt\"");
                    table.CheckConstraint("CK_ReplayPreviews_Selection", "\"Selection_FromUtc\" < \"Selection_BeforeUtc\" AND \"Selection_AttemptsPerSecond\" > 0");
                    table.ForeignKey(
                        name: "FK_ReplayPreviews_ReplayBatches_ProjectId_EndpointId_ParentBat~",
                        columns: x => new { x.ProjectId, x.EndpointId, x.ParentBatchId },
                        principalTable: "ReplayBatches",
                        principalColumns: new[] { "ProjectId", "EndpointId", "BatchId" },
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_ReplayPreviews_WebhookEndpoints_ProjectId_EndpointId",
                        columns: x => new { x.ProjectId, x.EndpointId },
                        principalTable: "WebhookEndpoints",
                        principalColumns: new[] { "ProjectId", "EndpointId" },
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "ReplayPreviewItems",
                columns: table => new
                {
                    PreviewId = table.Column<Guid>(type: "uuid", nullable: false),
                    RootDeliveryId = table.Column<Guid>(type: "uuid", nullable: false),
                    IncidentId = table.Column<Guid>(type: "uuid", nullable: false),
                    SourceId = table.Column<Guid>(type: "uuid", nullable: false),
                    RecoveryVersion = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    Position = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ReplayPreviewItems", x => new { x.PreviewId, x.RootDeliveryId });
                    table.ForeignKey(
                        name: "FK_ReplayPreviewItems_Deliveries_IncidentId",
                        column: x => x.IncidentId,
                        principalTable: "Deliveries",
                        principalColumn: "DeliveryId",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_ReplayPreviewItems_Deliveries_RootDeliveryId",
                        column: x => x.RootDeliveryId,
                        principalTable: "Deliveries",
                        principalColumn: "DeliveryId",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_ReplayPreviewItems_Deliveries_SourceId",
                        column: x => x.SourceId,
                        principalTable: "Deliveries",
                        principalColumn: "DeliveryId",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_ReplayPreviewItems_ReplayPreviews_PreviewId",
                        column: x => x.PreviewId,
                        principalTable: "ReplayPreviews",
                        principalColumn: "PreviewId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.AddCheckConstraint(
                name: "CK_DeliveryAttempts_FailureKind",
                table: "DeliveryAttempts",
                sql: "\"FailureKind\" IS NULL OR (NOT \"Succeeded\" AND \"HttpStatusCode\" IS NULL)");

            migrationBuilder.CreateIndex(
                name: "IX_Deliveries_EndpointId_DeadLetteredAt_DeliveryId",
                table: "Deliveries",
                columns: new[] { "EndpointId", "DeadLetteredAt", "DeliveryId" },
                descending: new[] { false, true, false },
                filter: "\"Status\" = 5");

            migrationBuilder.CreateIndex(
                name: "IX_Deliveries_ReplayOfDeliveryId",
                table: "Deliveries",
                column: "ReplayOfDeliveryId",
                filter: "\"ReplayOfDeliveryId\" IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_Deliveries_RootDeliveryId",
                table: "Deliveries",
                column: "RootDeliveryId");

            migrationBuilder.AddCheckConstraint(
                name: "CK_Deliveries_DeadLetterTime",
                table: "Deliveries",
                sql: "(\"DeadLetteredAt\" IS NULL AND NOT \"DeadLetterTimeEstimated\") OR (\"DeadLetteredAt\" IS NOT NULL AND \"Status\" = 5)");

            migrationBuilder.AddCheckConstraint(
                name: "CK_Deliveries_Root",
                table: "Deliveries",
                sql: "\"RootDeliveryId\" IS NULL OR (\"ReplayOfDeliveryId\" IS NULL AND \"RootDeliveryId\" = \"DeliveryId\") OR (\"ReplayOfDeliveryId\" IS NOT NULL AND \"RootDeliveryId\" <> \"DeliveryId\")");

            migrationBuilder.CreateIndex(
                name: "IX_ReplayBatches_PreviewId",
                table: "ReplayBatches",
                column: "PreviewId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_ReplayBatches_ProjectId_EndpointId_ParentBatchId",
                table: "ReplayBatches",
                columns: new[] { "ProjectId", "EndpointId", "ParentBatchId" });

            migrationBuilder.CreateIndex(
                name: "IX_ReplayBatches_ProjectId_StartedAt_BatchId",
                table: "ReplayBatches",
                columns: new[] { "ProjectId", "StartedAt", "BatchId" },
                descending: new[] { false, true, false });

            migrationBuilder.CreateIndex(
                name: "IX_ReplayBatchItems_BatchId_Status_Position",
                table: "ReplayBatchItems",
                columns: new[] { "BatchId", "Status", "Position" });

            migrationBuilder.CreateIndex(
                name: "IX_ReplayBatchItems_IncidentId",
                table: "ReplayBatchItems",
                column: "IncidentId");

            migrationBuilder.CreateIndex(
                name: "IX_ReplayBatchItems_LeaseExpiresAt",
                table: "ReplayBatchItems",
                column: "LeaseExpiresAt",
                filter: "\"LeaseExpiresAt\" IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_ReplayBatchItems_ReplayDeliveryId",
                table: "ReplayBatchItems",
                column: "ReplayDeliveryId",
                unique: true,
                filter: "\"ReplayDeliveryId\" IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_ReplayBatchItems_RootDeliveryId",
                table: "ReplayBatchItems",
                column: "RootDeliveryId",
                unique: true,
                filter: "\"Status\" IN (0, 1)");

            migrationBuilder.CreateIndex(
                name: "IX_ReplayBatchItems_SourceId",
                table: "ReplayBatchItems",
                column: "SourceId");

            migrationBuilder.CreateIndex(
                name: "IX_ReplayConfirmationReceipts_BatchId",
                table: "ReplayConfirmationReceipts",
                column: "BatchId");

            migrationBuilder.CreateIndex(
                name: "IX_ReplayConfirmationReceipts_ExpiresAt",
                table: "ReplayConfirmationReceipts",
                column: "ExpiresAt");

            migrationBuilder.CreateIndex(
                name: "IX_ReplayPreviewItems_IncidentId",
                table: "ReplayPreviewItems",
                column: "IncidentId");

            migrationBuilder.CreateIndex(
                name: "IX_ReplayPreviewItems_PreviewId_Position",
                table: "ReplayPreviewItems",
                columns: new[] { "PreviewId", "Position" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_ReplayPreviewItems_RootDeliveryId",
                table: "ReplayPreviewItems",
                column: "RootDeliveryId");

            migrationBuilder.CreateIndex(
                name: "IX_ReplayPreviewItems_SourceId",
                table: "ReplayPreviewItems",
                column: "SourceId");

            migrationBuilder.CreateIndex(
                name: "IX_ReplayPreviews_ExpiresAt",
                table: "ReplayPreviews",
                column: "ExpiresAt");

            migrationBuilder.CreateIndex(
                name: "IX_ReplayPreviews_ProjectId_EndpointId_ParentBatchId",
                table: "ReplayPreviews",
                columns: new[] { "ProjectId", "EndpointId", "ParentBatchId" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ReplayBatchItems");

            migrationBuilder.DropTable(
                name: "ReplayConfirmationReceipts");

            migrationBuilder.DropTable(
                name: "ReplayDispatchStates");

            migrationBuilder.DropTable(
                name: "ReplayPreviewItems");

            migrationBuilder.DropTable(
                name: "ReplayPreviews");

            migrationBuilder.DropTable(
                name: "ReplayBatches");

            migrationBuilder.DropUniqueConstraint(
                name: "AK_WebhookEndpoints_ProjectId_EndpointId",
                table: "WebhookEndpoints");

            migrationBuilder.DropCheckConstraint(
                name: "CK_DeliveryAttempts_FailureKind",
                table: "DeliveryAttempts");

            migrationBuilder.DropIndex(
                name: "IX_Deliveries_EndpointId_DeadLetteredAt_DeliveryId",
                table: "Deliveries");

            migrationBuilder.DropIndex(
                name: "IX_Deliveries_ReplayOfDeliveryId",
                table: "Deliveries");

            migrationBuilder.DropIndex(
                name: "IX_Deliveries_RootDeliveryId",
                table: "Deliveries");

            migrationBuilder.DropCheckConstraint(
                name: "CK_Deliveries_DeadLetterTime",
                table: "Deliveries");

            migrationBuilder.DropCheckConstraint(
                name: "CK_Deliveries_Root",
                table: "Deliveries");

            migrationBuilder.DropColumn(
                name: "DestinationRevision",
                table: "WebhookEndpoints");

            migrationBuilder.DropColumn(
                name: "FailureKind",
                table: "DeliveryAttempts");

            migrationBuilder.DropColumn(
                name: "DeadLetterTimeEstimated",
                table: "Deliveries");

            migrationBuilder.DropColumn(
                name: "DeadLetteredAt",
                table: "Deliveries");

            migrationBuilder.DropColumn(
                name: "RootDeliveryId",
                table: "Deliveries");
        }
    }
}
