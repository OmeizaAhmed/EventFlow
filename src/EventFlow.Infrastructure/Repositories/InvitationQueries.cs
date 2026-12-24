using EventFlow.Domain.Entities;
using EventFlow.Infrastructure.Persistence;

namespace EventFlow.Infrastructure.Repositories;

internal static class InvitationQueries
{
    internal static IQueryable<ProjectInvitation> PendingInvitations(this EventFlowDbContext db, DateTime now) =>
        db.Set<ProjectInvitation>().Where(i => i.AcceptedAt == null && i.RevokedAt == null &&
            i.DeclinedAt == null && i.ExpiresAt > now);
}
