using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace EventFlow.Infrastructure.Persistence.Configurations;

// Only the original queued summary is retained. The live delivery will change as workers run.
internal sealed class ReplayReceipt
{
    public required string ScopeHash { get; init; }
    public required DateTime ExpiresAt { get; init; }
    public required string Summary { get; init; }
}

internal sealed class ReplayReceiptConfiguration : IEntityTypeConfiguration<ReplayReceipt>
{
    public void Configure(EntityTypeBuilder<ReplayReceipt> builder)
    {
        builder.ToTable("ReplayReceipts");
        builder.HasKey(x => x.ScopeHash);
        builder.Property(x => x.ScopeHash).HasMaxLength(64);
        builder.HasIndex(x => x.ExpiresAt);
    }
}
