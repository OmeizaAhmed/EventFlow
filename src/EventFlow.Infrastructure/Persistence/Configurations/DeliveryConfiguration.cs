using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using EventFlow.Domain.Entities;
using EventFlow.Domain.Enums;

namespace EventFlow.Infrastructure.Persistence.Configurations;
public class DeliveryConfiguration : IEntityTypeConfiguration<Delivery>
{
    public void Configure(EntityTypeBuilder<Delivery> builder)
    {
        builder.ToTable("Deliveries", table => table.HasCheckConstraint("CK_Deliveries_DeadLetterRead",
            "(\"DeadLetterReadAt\" IS NULL AND \"DeadLetterReadBy\" IS NULL) OR " +
            $"(\"Status\" = {(int)DeliveryStatus.DeadLetter} AND \"DeadLetterReadAt\" IS NOT NULL AND \"DeadLetterReadBy\" IS NOT NULL)"));
        builder.HasKey(d => d.DeliveryId);
        builder.Property(d => d.LeaseToken).IsConcurrencyToken();
        builder.HasIndex(d => new { d.Status, d.NextRetryAt, d.CreatedAt });
        builder.HasIndex(d => new { d.Status, d.LeaseExpiresAt });
        // The filtered index cannot serve event history for the other statuses.
        builder.HasIndex(d => d.EventId);
        builder.HasIndex(d => new { d.EventId, d.EndpointId })
            .HasFilter($"\"Status\" = {(int)DeliveryStatus.DeadLetter} AND \"DeadLetterReadAt\" IS NULL");

        // Retain the narrow FK index for endpoint counts and delete checks.
        builder.HasIndex(d => d.EndpointId);
        builder.HasIndex(d => new { d.EndpointId, d.CreatedAt, d.DeliveryId }).IsDescending(false, true, false);

        builder.HasMany(d => d.Attempts)
               .WithOne(a => a.Delivery)
               .HasForeignKey(a => a.DeliveryId)
               .OnDelete(DeleteBehavior.Cascade);   // deleting a Delivery deletes its Attempts

        builder.Metadata
               .FindNavigation(nameof(Delivery.Attempts))!
               .SetPropertyAccessMode(PropertyAccessMode.Field);

        builder.Ignore(d => d.AttemptCount);        // derived, not a column

        builder.HasOne(d => d.Event)
               .WithMany(e => e.Deliveries)
               .HasForeignKey(d => d.EventId)
               .OnDelete(DeleteBehavior.Restrict);

        builder.HasOne(d => d.Endpoint)
               .WithMany(e => e.Deliveries)
               .HasForeignKey(d => d.EndpointId)
               .OnDelete(DeleteBehavior.Restrict);
    }
}
