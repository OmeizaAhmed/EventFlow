namespace EventFlow.Domain.Recovery;

public enum RecoveryStatus { Unresolved, Replaying, Recovered, ReplayFailed }

public enum ReplayBatchStatus { Queued, Running, Blocked, Completed, PartialSuccess, Failed, Skipped }

// Stored as integers. Waiting and Active hold the filtered unique root reservation.
public enum ReplayItemStatus { Waiting = 0, Active = 1, Delivered = 2, Failed = 3, Skipped = 4 }
