-- PostgreSQL. Run after the schema and writers are deployed, outside a transaction.
-- Safe to interrupt and repeat. Each commit touches at most 1,000 deliveries.
-- DeliveryStatus.DeadLetter = 5. No lock is taken on unrelated delivery attempts.
DO $backfill$
DECLARE
    cursor_id uuid;
    last_id uuid;
    updated integer;
    changed boolean;
BEGIN
    -- Only propagate from a verified original or an already resolved parent.
    -- Multiple passes handle arbitrary UUID ordering without recursing through cycles.
    LOOP
        cursor_id := NULL;
        changed := false;
        LOOP
            WITH candidates AS MATERIALIZED (
                SELECT d."DeliveryId" AS id, d."ReplayOfDeliveryId" AS parent_id,
                       d."EventId" AS event_id, d."EndpointId" AS endpoint_id
                FROM "Deliveries" d
                WHERE d."RootDeliveryId" IS NULL
                  AND (cursor_id IS NULL OR d."DeliveryId" > cursor_id)
                ORDER BY d."DeliveryId" LIMIT 1000
            ), resolved AS (
                UPDATE "Deliveries" d
                SET "RootDeliveryId" = CASE WHEN c.parent_id IS NULL THEN c.id ELSE p."RootDeliveryId" END
                FROM candidates c
                JOIN "Events" e ON e."EventId" = c.event_id
                JOIN "WebhookEndpoints" w ON w."EndpointId" = c.endpoint_id AND w."ProjectId" = e."ProjectId"
                LEFT JOIN "Deliveries" p ON p."DeliveryId" = c.parent_id
                    AND p."EventId" = c.event_id AND p."EndpointId" = c.endpoint_id
                WHERE d."DeliveryId" = c.id AND d."RootDeliveryId" IS NULL
                  AND (c.parent_id IS NULL OR p."RootDeliveryId" IS NOT NULL)
                RETURNING d."DeliveryId"
            )
            SELECT (SELECT id FROM candidates ORDER BY id DESC LIMIT 1), count(*)
            INTO last_id, updated FROM resolved;
            EXIT WHEN last_id IS NULL;
            changed := changed OR updated > 0;
            cursor_id := last_id;
            COMMIT;
        END LOOP;
        EXIT WHEN NOT changed;
    END LOOP;

    cursor_id := NULL;
    LOOP
        WITH candidates AS MATERIALIZED (
            SELECT d."DeliveryId" AS id
            FROM "Deliveries" d
            WHERE d."Status" = 5 AND d."DeadLetteredAt" IS NULL
              AND (cursor_id IS NULL OR d."DeliveryId" > cursor_id)
            ORDER BY d."DeliveryId" LIMIT 1000
        ), stamped AS (
            UPDATE "Deliveries" d
            SET "DeadLetteredAt" = a."AttemptedAt", "DeadLetterTimeEstimated" = true
            FROM candidates c
            CROSS JOIN LATERAL (
                SELECT "AttemptedAt", "Succeeded" FROM "DeliveryAttempts"
                WHERE "DeliveryId" = c.id ORDER BY "AttemptNumber" DESC LIMIT 1
            ) a
            WHERE d."DeliveryId" = c.id AND d."Status" = 5 AND d."DeadLetteredAt" IS NULL
              AND NOT a."Succeeded"
        )
        SELECT id INTO last_id FROM candidates ORDER BY id DESC LIMIT 1;
        EXIT WHEN last_id IS NULL;
        cursor_id := last_id;
        COMMIT;
    END LOOP;
END
$backfill$;

-- Quarantine by leaving RootDeliveryId null. Inspect before enabling bulk selection.
SELECT d."DeliveryId", d."ReplayOfDeliveryId",
       CASE WHEN e."ProjectId" IS DISTINCT FROM w."ProjectId" THEN 'project mismatch'
            WHEN p."DeliveryId" IS NULL THEN 'missing parent'
            WHEN p."EventId" <> d."EventId" THEN 'event mismatch'
            WHEN p."EndpointId" <> d."EndpointId" THEN 'endpoint mismatch'
            ELSE 'cycle or unresolved ancestor' END AS issue
FROM "Deliveries" d
JOIN "Events" e ON e."EventId" = d."EventId"
JOIN "WebhookEndpoints" w ON w."EndpointId" = d."EndpointId"
LEFT JOIN "Deliveries" p ON p."DeliveryId" = d."ReplayOfDeliveryId"
WHERE d."RootDeliveryId" IS NULL;

SELECT count(*) AS dead_letters, count(DISTINCT "RootDeliveryId") AS distinct_incidents,
       count(*) FILTER (WHERE "DeadLetterTimeEstimated") AS estimated,
       count(*) FILTER (WHERE "DeadLetteredAt" IS NULL) AS unknown_time,
       count(*) FILTER (WHERE "RootDeliveryId" IS NULL) AS unresolved_lineage
FROM "Deliveries" WHERE "Status" = 5;
