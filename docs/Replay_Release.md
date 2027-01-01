# Bulk replay release and rollback

The checked-in settings keep all live projects off. The local rehearsal uses disposable projects, a separate PostgreSQL cluster and the EventFlow test receiver. No network traffic to a customer endpoint is needed.

## Deployment controls

The API and delivery workers read these options at startup. Apply the same settings to every participating host and restart them. An old process keeps its prior settings until it stops.

| Environment setting | Default | Effect |
| --- | --- | --- |
| `DeliveryProcessing__Enabled` | true | A host with processing disabled cannot accept new batches. This setting also controls ordinary deliveries. |
| `DeliveryProcessing__BulkReplay__Enabled` | false | Enables new confirmations only for listed projects. |
| `DeliveryProcessing__BulkReplay__ProjectIds__0` | unset | One project UUID. Use consecutive indices for more projects. An empty list enables none. There is no wildcard. |
| `DeliveryProcessing__BulkReplay__PreviewEnabled` | true | Set false to stop previews and new confirmations together. |
| `DeliveryProcessing__BulkReplay__DispatchPaused` | false | Set true to stop new replay claims, including automatic retries, and reject new batches. In-flight webhooks may still finish. |

Remove unused project entries from every configuration source. Indexed .NET configuration arrays can retain entries from lower-priority sources. Verify the effective `availability` from an authenticated incident request for both an included and an excluded project. The value describes host settings. It does not prove worker health, grant a role or replace endpoint checks.

## Rehearse before rollout

1. Supply isolated PostgreSQL admin connections through `EVENTFLOW_DASHBOARD_TEST_POSTGRES` and `EVENTFLOW_DELIVERY_TEST_POSTGRES`. Both fixtures create and remove private databases. Keep credentials out of source control and logs.
2. Run `dotnet test EventFlow.slnx` with the provider settings above and again without them for the SQLite tests. The migration rehearsal upgrades from the pre-recovery version, tests invalid chains and repeats the backfill.
3. Run the timed exercise separately on an idle test host. In PowerShell use

   ```powershell
   $env:EVENTFLOW_REPLAY_EXERCISE = '1'
   try {
       dotnet test test/EventFlow.IntegrationTests --filter "FullyQualifiedName~ReplayRelease_" --logger "console;verbosity=detailed"
   } finally {
       Remove-Item Env:EVENTFLOW_REPLAY_EXERCISE
   }
   ```

   The exercise runs the API through the ASP.NET test host and dispatches signed requests through two PostgreSQL-backed Hangfire queues to an in-process receiver. It records preview and confirmation latency, elapsed batch time, query counts and ordinary delivery latency in another project. The receiver delays successes by 20 ms, rejects three initial deliveries and rate-limits one before recovery. Acceptance pins the original selection. A later matching incident and another endpoint must receive no replay. One independent recovery leaves two eligible failures. Check that both recover while the first batch retains its three historical failures.
4. In `eventFlow.client`, run `node --test tests/*.test.mjs`, `npm.cmd run lint` and `npm.cmd run build`. Verify preview-only, enabled, paused and disabled-worker states. Check that a read-only user can inspect a batch without submission controls.

## Local results on 31 December 2026

| Check | Result |
| --- | --- |
| Backend regression with PostgreSQL fixtures enabled | 239 unit and 244 integration tests passed, including migration, repeat backfill, concurrency and Hangfire restart |
| Default SQLite regression | 239 unit and 242 integration tests passed. Two PostgreSQL-only cases skipped here and passed in the PostgreSQL run. |
| Timed PostgreSQL exercises | Both the 100 and 1,000 cases passed separately from the regression suite |
| Dashboard | 68 tests, ESLint, TypeScript and production build passed |
| Chrome against the built dashboard with isolated API responses | Verified preview-only access, disabled workers, disabled previews, dispatch hold, a pause between preview and confirmation, and read-only access |

Both exercises passed on an isolated PostgreSQL 18 cluster using the Fast preset. Times are individual local observations. The 1,000-item case ran first. Completion is measured from submitting the confirmation to observing a terminal batch, including the confirmation time.

| Selected | Preview | Confirmation | Completion | Original delivered / failed | Manual / follow-up recoveries |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 98 ms | 205 ms | 10.0 s | 97 / 3 | 1 / 2 |
| 1,000 | 7,396 ms | 6,777 ms | 102.9 s | 997 / 3 | 1 / 2 |

Each ordinary traffic sample used 20 deliveries in another project. Latency measures time from enqueue submission to arrival at the receiver. Queue depth was sampled after each enqueue.

| Replay size | Baseline p50 / p95 | During replay p50 / p95 | Peak sampled queue before / during |
| ---: | ---: | ---: | ---: |
| 100 | 346 / 478 ms | 379 / 449 ms | 1 / 1 |
| 1,000 | 1,006 / 1,309 ms | 395 / 490 ms | 5 / 1 |

The incident list and history each took three SQL reads at both sizes. Neither query path selected payloads, response bodies or signing secrets. All selected incidents recovered. The late incident stayed unresolved, the sibling endpoint was untouched and the first batch retained its historical counts. A 429 response caused one additional attempt.

These small samples include startup effects. They cannot establish a production throughput guarantee or prove that live latency improves during a replay. Before expanding, repeat with warm and cold hosts on representative staging data, investigate the 1,000-item preview and confirmation times, and compare them with gateway timeouts and delivery service objectives. No production migration, customer webhook or live project activation was part of this exercise.

## Pilot checklist

- Back up the staging target. Follow the [migration and reconciliation instructions](../src/EventFlow.Infrastructure/Persistence/Scripts/README.md). Apply both the recovery and destination approval migrations. Compare counts, investigate unresolved links and preserve the reports. Rehearse on a representative copy to measure lock duration.
- Replace every old API and worker before enabling confirmations. Check the `webhook-replays` and `webhook-deliveries` workers, recurring sweeps and endpoint limits. Confirm existing single replay and delivery traffic remain healthy.
- Start with one approved project and a controlled destination. Set its exact project ID and enable acceptance. Keep every other project excluded. Compare incident totals, preview, accepted items, receiver observations, attempts and history. Verify same-key retries, a worker restart, destination changes, role removal and rollback.
- Compare ordinary delivery latency, queue depth and oldest queued work against the environment's baseline and service objectives. Track the [EventFlow.Replay metrics](Dead_Letters_and_Bulk_Replay_Plan.md#phase-4-history-and-remediation). Hold expansion on unexplained counter differences, unexpected sends, sustained backlog or excessive ordinary delivery latency. Expand only after reconciling the pilot.

## Roll back

1. Set `BulkReplay.Enabled` and `BulkReplay.PreviewEnabled` to false on every host. Remove the project entries and restart. Reads and valid prior confirmation receipts remain available. Accepted work drains through compatible workers.
2. If dispatch is unsafe, additionally set `BulkReplay.DispatchPaused` to true on every host. Keep ordinary workers enabled. Verify no new claims after the previous processes have stopped. Account for already-issued requests before resuming.
3. Retain the schema, reservations, receipts, attempts and approval history. Leave destination changes blocked until explicitly reviewed. Once safe, remove the dispatch hold and restart the workers with acceptance still disabled. The minute sweep requeues eligible outstanding work. Reconcile all batches before any later rollout.
