# Dead-letter recovery rollout

Phase 1 writes recovery metadata. It does not enable bulk replay or add HTTP endpoints.

1. Check the PostgreSQL target and take a backup. Capture counts of deliveries, attempts, dead letters (status 5), unread dead letters and single replay links. Rehearse the upgrade against a staging copy first. The migration adds indexes and validates constraints on existing tables. Measure lock time and plan a maintenance window for large delivery histories.
2. Review the EF migration from `20261224091127_IncomingProjectInvitations` to `20261231122206_DeadLetterRecovery`. Apply it before starting the new API and delivery workers. Existing rows allow null roots and unknown dead-letter times. The initial URL revision on existing endpoints is the all-zero GUID, scoped to the endpoint. A URL edit rotates it.
3. Replace all old writers. Run [BackfillDeadLetterRecovery.sql](BackfillDeadLetterRecovery.sql) as a standalone PostgreSQL script with autocommit enabled. For example, from the repository root using an already configured database connection and authenticated environment, run

   ```sh
   psql -X -v ON_ERROR_STOP=1 -f src/EventFlow.Infrastructure/Persistence/Scripts/BackfillDeadLetterRecovery.sql
   ```

   Do not wrap it in a transaction or use the single-transaction switch. The script commits at most 1,000 delivery updates per transaction. Interruptions preserve committed batches. Rerun after interruption or if older writers inserted records during deployment. Each pass propagates roots only through matching event and endpoint links. Deep replay chains can require multiple passes.
4. Review both reports. The first lists unresolved delivery IDs and reasons. Inspect missing parents, mixed scopes, cycles and their descendants before enabling any bulk selection. A null root is ineligible. The second reports raw dead-letter count, distinct incidents with known roots, estimated timestamps, unknown timestamps and unresolved lineage. The estimate is the time of the highest numbered failed final attempt. Without that evidence the time remains null. Keep such cases visible for inspection.
5. Compare the following counts before and after on a quiescent fixture, or account for new production traffic. The backfill must preserve delivery IDs, immediate parents, attempt and read history. A repeat run without new writes should produce the same reports.

   ```sql
   SELECT count(*) AS deliveries,
          count("ReplayOfDeliveryId") AS replay_links,
          count(*) FILTER (WHERE "Status" = 5) AS dead_letters,
          count(*) FILTER (WHERE "Status" = 5 AND "DeadLetterReadAt" IS NULL) AS unread,
          (SELECT count(*) FROM "DeliveryAttempts") AS attempts
   FROM "Deliveries";
   ```

For an application rollback keep the additive schema and data. Rolling the migration down removes the new columns and replay tables. If old writers are used again, rerun the backfill after upgrading.

The integration test `MigrationAndRestartableBackfillPreserveHistoryAndQuarantineInvalidLinks` uses the existing `EVENTFLOW_DASHBOARD_TEST_POSTGRES` test fixture. It creates a private database, exercises downgrade and upgrade with seeded records, and runs the script twice. Use an isolated PostgreSQL test server with permission to create test databases.
