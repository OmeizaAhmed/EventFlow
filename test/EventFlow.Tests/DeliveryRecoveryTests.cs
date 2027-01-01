using EventFlow.Domain.Entities;
using EventFlow.Domain.Enums;
using EventFlow.Domain.Exceptions;
using EventFlow.Domain.Recovery;

namespace EventFlow.Tests;

public class DeliveryRecoveryTests
{
    private static readonly DateTime Now = new(2026, 12, 31, 11, 0, 0, DateTimeKind.Utc);
    private readonly Guid root = Guid.NewGuid();
    private readonly Guid project = Guid.NewGuid();
    private readonly Guid endpoint = Guid.NewGuid();
    private readonly Guid eventId = Guid.NewGuid();

    private RecoveryDelivery Incident => new(root, root, null, eventId, endpoint, project, project,
        DeliveryStatus.DeadLetter, Now.AddHours(-1), Now);

    private RecoveryDelivery Replay(DeliveryStatus status, Guid? parent = null, int minutes = 1) =>
        new(Guid.NewGuid(), root, parent ?? root, eventId, endpoint, project, project, status,
            Now.AddMinutes(minutes), status == DeliveryStatus.DeadLetter ? Now.AddMinutes(minutes) : null,
            status == DeliveryStatus.Delivered ? Now.AddMinutes(minutes) : null);

    [Fact]
    public void ReplayRetainsRootAndImmediateParentWithoutCopyingDeadLetterMetadata()
    {
        var original = Delivery.Create(eventId, endpoint);
        Assert.Equal(original.DeliveryId, original.RootDeliveryId);
        original.RecordAttempt(500, "error", false);
        original.ScheduleRetry(Now);
        Assert.Throws<ValidationException>(() => original.MarkDeadLetter(DateTime.SpecifyKind(Now, DateTimeKind.Local)));
        original.MarkDeadLetter(Now);
        Assert.Throws<ValidationException>(() => original.MarkDeadLetter(Now.AddHours(1)));
        Assert.Equal(Now, original.DeadLetteredAt);
        Assert.Null(original.NextRetryAt);

        var child = original.Replay();
        child.RecordAttempt(503, "error", false);
        child.MarkDeadLetter(Now.AddMinutes(1));
        var next = child.Replay();
        Assert.Equal(child.DeliveryId, next.ReplayOfDeliveryId);
        Assert.Equal(original.DeliveryId, next.RootDeliveryId);
        Assert.Null(next.DeadLetteredAt);
        Assert.False(next.DeadLetterTimeEstimated);
        Assert.Empty(next.Attempts);
    }

    [Fact]
    public void OnlyUrlChangesRotateTheDestinationRevision_EvenWhenRestored()
    {
        var target = Project.Create("Test", Guid.NewGuid()).Project
            .RegisterEndpoint("https://example.com/a", "protected", "Initial");
        var revision = target.DestinationRevision;
        target.Update(target.Url, "New name");
        target.Deactivate();
        target.Activate();
        Assert.Equal(revision, target.DestinationRevision);
        target.Update("https://example.com/b", "New name");
        var changed = target.DestinationRevision;
        Assert.NotEqual(revision, changed);
        target.Update("https://example.com/a", "New name");
        Assert.NotEqual(changed, target.DestinationRevision);
        Assert.NotEqual(revision, target.DestinationRevision);
    }

    [Fact]
    public void FirstIncidentStaysFixedAcrossBranchesAndSuccessfulRecoveryWins()
    {
        var first = DeliveryRecovery.Evaluate([Incident])!;
        Assert.Equal(RecoveryStatus.Unresolved, first.Status);
        Assert.True(first.Eligible);
        Assert.Equal(root, first.SourceId);
        var child = Replay(DeliveryStatus.DeadLetter);
        var latest = Replay(DeliveryStatus.DeadLetter, child.DeliveryId, 2);
        var failed = DeliveryRecovery.Evaluate([latest, Incident, child])!;
        Assert.Equal(RecoveryStatus.ReplayFailed, failed.Status);
        Assert.Equal(root, failed.IncidentId);
        Assert.Equal(latest.DeliveryId, failed.SourceId);
        Assert.True(failed.Eligible);

        var recovered = DeliveryRecovery.Evaluate(
            [latest, Incident, child, Replay(DeliveryStatus.Delivered), Replay(DeliveryStatus.Queued)], true)!;
        Assert.Equal(RecoveryStatus.Recovered, recovered.Status);
        Assert.False(recovered.Eligible);
        Assert.Null(recovered.SourceId);
    }

    [Theory]
    [InlineData(DeliveryStatus.Queued)]
    [InlineData(DeliveryStatus.Processing)]
    [InlineData(DeliveryStatus.RetryScheduled)]
    public void ActiveWorkOrReservationBlocksAnotherReplay(DeliveryStatus status)
    {
        var active = DeliveryRecovery.Evaluate([Incident, Replay(status)])!;
        Assert.Equal(RecoveryStatus.Replaying, active.Status);
        Assert.False(active.Eligible);
        Assert.Equal(active, DeliveryRecovery.Evaluate([Incident], hasReservation: true));
    }

    [Fact]
    public void SuccessBeforeTheFirstDeadLetterIsNotRecovery()
    {
        var original = Incident with { Status = DeliveryStatus.Delivered, DeadLetteredAt = null, LastAttemptAt = Now };
        var previous = Replay(DeliveryStatus.Delivered);
        Assert.Null(DeliveryRecovery.Evaluate([original, previous]));
        var failed = Replay(DeliveryStatus.DeadLetter, previous.DeliveryId, 2);
        var outcome = DeliveryRecovery.Evaluate([original, previous, failed])!;
        Assert.Equal(RecoveryStatus.Unresolved, outcome.Status);
        Assert.Equal(failed.DeliveryId, outcome.IncidentId);
        Assert.Equal(failed.DeliveryId, outcome.SourceId);
    }

    [Fact]
    public void LegacyFailedReplayUsesFinalAttemptAndAmbiguousOutcomesBlockSelection()
    {
        var failed = Replay(DeliveryStatus.Failed) with { LastAttemptAt = Now.AddMinutes(2) };
        var result = DeliveryRecovery.Evaluate([Incident, failed])!;
        Assert.Equal(RecoveryStatus.ReplayFailed, result.Status);
        Assert.Equal(failed.DeliveryId, result.SourceId);
        var unknown = Replay(DeliveryStatus.Delivered) with { LastAttemptAt = null };
        Assert.Equal(RecoveryIssue.UnknownOutcome, DeliveryRecovery.Evaluate([Incident, failed, unknown])!.Issue);
    }

    [Fact]
    public void EqualTimestampsPreferTheAncestorBeforeTheReplay()
    {
        var child = Replay(DeliveryStatus.DeadLetter, minutes: 0);
        var success = Replay(DeliveryStatus.Delivered, child.DeliveryId, 0);
        var outcome = DeliveryRecovery.Evaluate([success, child, Incident])!;
        Assert.Equal(root, outcome.IncidentId);
        Assert.Equal(RecoveryStatus.Recovered, outcome.Status);
    }

    [Fact]
    public void UnverifiedHistoryCannotBeSelected()
    {
        var child = Replay(DeliveryStatus.DeadLetter);
        foreach (var broken in new[]
        {
            child with { ReplayOfDeliveryId = child.DeliveryId },
            child with { ReplayOfDeliveryId = Guid.NewGuid() },
            child with { RootDeliveryId = null },
            child with { EndpointId = Guid.NewGuid() },
            child with { EventId = Guid.NewGuid() },
            child with { EndpointProjectId = Guid.NewGuid() }
        })
        {
            var result = DeliveryRecovery.Evaluate([Incident, broken])!;
            Assert.Equal(RecoveryIssue.InvalidLineage, result.Issue);
            Assert.False(result.Eligible);
        }
        var unknown = DeliveryRecovery.Evaluate([Incident with { DeadLetteredAt = null }])!;
        Assert.Equal(RecoveryIssue.UnknownTime, unknown.Issue);
        Assert.False(unknown.Eligible);
    }
}
