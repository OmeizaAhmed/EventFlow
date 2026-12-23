using System;
using System.Collections.Generic;
using System.Text;

namespace EventFlow.Application.DTOs
{
    public sealed record GeneratedApiKey(
    string PlainTextKey,   // show to the user ONCE, never store
    string KeyPrefix,      // safe to store + display, e.g. "ef_live_8a2f1c3d"
    string HashedKey);

    public record ApiKeyResponse(
        Guid ApiKeyId,
        Guid ProjectId,
        string KeyPrefix,
        bool IsLive,
        DateTime CreatedAt,
        DateTime? RevokedAt,
        bool IsRevoked)
    {
        public string Status => IsRevoked ? "Revoked" : RevokedAt.HasValue ? "GracePeriod" : "Active";
    }

    public record PreviousKey(Guid ApiKeyId, DateTime RevokedAt);

    public record CreatedApiKeyResponse(
        Guid ApiKeyId,
        Guid ProjectId,
        string plainTextKey, // show to the user ONCE, never store
        string KeyPrefix,
        bool IsLive,
        DateTime CreatedAt,
        [property: System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
        PreviousKey? PreviousKey = null);
}
