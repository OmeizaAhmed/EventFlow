using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace EventFlow.Infrastructure.Repositories;

internal static class DatabaseConflicts
{
    // SQLite (relational tests) identifies unique constraints by columns.
    public static bool Unique(DbUpdateException error, string constraint, string columns) =>
        error.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation } pg
            ? pg.ConstraintName == constraint
            : error.InnerException?.Message.Contains("UNIQUE constraint failed: " + columns, StringComparison.Ordinal) == true;

    public static bool DeliveryReference(DbUpdateException error) =>
        error.InnerException is PostgresException { SqlState: PostgresErrorCodes.ForeignKeyViolation,
            ConstraintName: "FK_Deliveries_WebhookEndpoints_EndpointId" }
        || error.InnerException?.Message.Contains("FOREIGN KEY constraint failed", StringComparison.Ordinal) == true;
}
