using EventFlow.Domain.Entities;
using EventFlow.Domain.Recovery;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace EventFlow.Infrastructure.Persistence.Configurations;

internal sealed class ReplayConfiguration :
    IEntityTypeConfiguration<ReplayPreview>, IEntityTypeConfiguration<ReplayPreviewItem>,
    IEntityTypeConfiguration<ReplayBatch>, IEntityTypeConfiguration<ReplayBatchItem>,
    IEntityTypeConfiguration<ReplayConfirmationReceipt>, IEntityTypeConfiguration<ReplayDispatchState>,
    IEntityTypeConfiguration<ReplayDestinationApproval>
{
    private const string ValidSelection =
        "\"Selection_FromUtc\" < \"Selection_BeforeUtc\" AND \"Selection_AttemptsPerSecond\" > 0";

    public void Configure(EntityTypeBuilder<ReplayPreview> b)
    {
        b.ToTable("ReplayPreviews", t =>
        {
            t.HasCheckConstraint("CK_ReplayPreviews_Selection", ValidSelection);
            t.HasCheckConstraint("CK_ReplayPreviews_Expiry", "\"ExpiresAt\" > \"CreatedAt\"");
            t.HasCheckConstraint("CK_ReplayPreviews_Counts",
                "\"Eligible\" >= 0 AND \"AlreadyRecovered\" >= 0 AND \"InProgress\" >= 0 AND " +
                "\"Matching\" >= \"Eligible\" + \"AlreadyRecovered\" + \"InProgress\"");
        });
        b.HasKey(p => p.PreviewId);
        b.ComplexProperty(p => p.Selection).Property(s => s.EventType).HasMaxLength(100);
        b.Property(p => p.ConsumedAt).IsConcurrencyToken();
        b.HasIndex(p => p.ExpiresAt);
        b.HasOne<WebhookEndpoint>().WithMany()
            .HasForeignKey(p => new { p.ProjectId, p.EndpointId })
            .HasPrincipalKey(e => new { e.ProjectId, e.EndpointId }).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<ReplayBatch>().WithMany()
            .HasForeignKey(p => new { p.ProjectId, p.EndpointId, p.ParentBatchId })
            .HasPrincipalKey(b => new { b.ProjectId, b.EndpointId, b.BatchId }).OnDelete(DeleteBehavior.Restrict);
    }

    public void Configure(EntityTypeBuilder<ReplayPreviewItem> b)
    {
        b.ToTable("ReplayPreviewItems");
        b.HasKey(i => new { i.PreviewId, i.RootDeliveryId });
        b.HasIndex(i => new { i.PreviewId, i.Position }).IsUnique();
        b.Property(i => i.RecoveryVersion).HasMaxLength(64);
        b.HasOne<ReplayPreview>().WithMany().HasForeignKey(i => i.PreviewId).OnDelete(DeleteBehavior.Cascade);
        b.HasOne<Delivery>().WithMany().HasForeignKey(i => i.RootDeliveryId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Delivery>().WithMany().HasForeignKey(i => i.IncidentId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Delivery>().WithMany().HasForeignKey(i => i.SourceId).OnDelete(DeleteBehavior.Restrict);
    }

    public void Configure(EntityTypeBuilder<ReplayBatch> b)
    {
        b.ToTable("ReplayBatches", t =>
        {
            t.HasCheckConstraint("CK_ReplayBatches_Selection", ValidSelection);
            t.HasCheckConstraint("CK_ReplayBatches_Counts",
                "\"Total\" > 0 AND \"Delivered\" >= 0 AND \"Failed\" >= 0 AND \"Skipped\" >= 0 AND " +
                "\"Total\" >= \"Delivered\" + \"Failed\" + \"Skipped\"");
        });
        b.HasKey(x => x.BatchId);
        // Keep the ID after preview expiry so a preview can only ever produce one batch.
        b.HasIndex(x => x.PreviewId).IsUnique();
        b.HasIndex(x => new { x.ProjectId, x.StartedAt, x.BatchId }).IsDescending(false, true, false);
        b.Property(x => x.Version).IsConcurrencyToken();
        b.Property(x => x.DestinationLabel).HasMaxLength(255);
        b.Property(x => x.BlockReason).HasMaxLength(100);
        b.ComplexProperty(x => x.Selection).Property(s => s.EventType).HasMaxLength(100);
        b.HasOne<WebhookEndpoint>().WithMany()
            .HasForeignKey(x => new { x.ProjectId, x.EndpointId })
            .HasPrincipalKey(e => new { e.ProjectId, e.EndpointId }).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<ReplayBatch>().WithMany()
            .HasForeignKey(x => new { x.ProjectId, x.EndpointId, x.ParentBatchId })
            .HasPrincipalKey(x => new { x.ProjectId, x.EndpointId, x.BatchId }).OnDelete(DeleteBehavior.Restrict);
    }

    public void Configure(EntityTypeBuilder<ReplayBatchItem> b)
    {
        var reserved = $"\"Status\" IN ({(int)ReplayItemStatus.Waiting}, {(int)ReplayItemStatus.Active})";
        b.ToTable("ReplayBatchItems", t =>
        {
            t.HasCheckConstraint("CK_ReplayBatchItems_Lease",
                "(\"LeaseToken\" IS NULL) = (\"LeaseExpiresAt\" IS NULL)");
            t.HasCheckConstraint("CK_ReplayBatchItems_Completion",
                $"({reserved}) = (\"CompletedAt\" IS NULL)");
            t.HasCheckConstraint("CK_ReplayBatchItems_Status",
                $"\"Status\" BETWEEN {(int)ReplayItemStatus.Waiting} AND {(int)ReplayItemStatus.Skipped}");
            t.HasCheckConstraint("CK_ReplayBatchItems_Delivery",
                $"(\"Status\" IN ({(int)ReplayItemStatus.Waiting}, {(int)ReplayItemStatus.Skipped})) = " +
                "(\"ReplayDeliveryId\" IS NULL)");
        });
        b.HasKey(i => new { i.BatchId, i.RootDeliveryId });
        b.HasIndex(i => i.RootDeliveryId).IsUnique().HasFilter(reserved);
        b.HasIndex(i => i.ReplayDeliveryId).IsUnique().HasFilter("\"ReplayDeliveryId\" IS NOT NULL");
        b.HasIndex(i => new { i.BatchId, i.Status, i.Position });
        b.HasIndex(i => i.LeaseExpiresAt).HasFilter("\"LeaseExpiresAt\" IS NOT NULL");
        b.Property(i => i.LeaseToken).IsConcurrencyToken();
        b.Property(i => i.SkipReason).HasMaxLength(100);
        b.HasOne<ReplayBatch>().WithMany().HasForeignKey(i => i.BatchId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Delivery>().WithMany().HasForeignKey(i => i.RootDeliveryId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Delivery>().WithMany().HasForeignKey(i => i.IncidentId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Delivery>().WithMany().HasForeignKey(i => i.SourceId).OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Delivery>().WithMany().HasForeignKey(i => i.ReplayDeliveryId).OnDelete(DeleteBehavior.Restrict);
    }

    public void Configure(EntityTypeBuilder<ReplayConfirmationReceipt> b)
    {
        b.ToTable("ReplayConfirmationReceipts");
        b.HasKey(r => r.ScopeHash);
        b.Property(r => r.ScopeHash).HasMaxLength(64);
        b.Property(r => r.RequestFingerprint).HasMaxLength(64);
        b.HasIndex(r => r.ExpiresAt);
        b.HasOne<ReplayBatch>().WithMany().HasForeignKey(r => r.BatchId).OnDelete(DeleteBehavior.Restrict);
    }

    public void Configure(EntityTypeBuilder<ReplayDispatchState> b)
    {
        b.ToTable("ReplayDispatchStates");
        b.HasKey(s => s.EndpointId);
        b.Property(s => s.NextPermitAt).IsConcurrencyToken();
        b.HasOne<WebhookEndpoint>().WithMany().HasForeignKey(s => s.EndpointId).OnDelete(DeleteBehavior.Cascade);
    }

    public void Configure(EntityTypeBuilder<ReplayDestinationApproval> b)
    {
        b.ToTable("ReplayDestinationApprovals", t => t.HasCheckConstraint("CK_ReplayDestinationApprovals_Review",
            "\"Remaining\" > 0 AND \"PreviousRevision\" <> \"DestinationRevision\""));
        b.HasKey(a => new { a.BatchId, a.Version });
        b.HasOne<ReplayBatch>().WithMany().HasForeignKey(a => a.BatchId).OnDelete(DeleteBehavior.Restrict);
    }
}
