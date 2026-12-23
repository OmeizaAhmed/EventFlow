using EventFlow.Domain.Exceptions;

namespace EventFlow.Presentation.Api.Controllers;

internal static class IdempotencyHeader
{
    public static string? Validate(HttpRequest request, string? key)
    {
        if (!request.Headers.TryGetValue("Idempotency-Key", out var values)) return null;
        if (values.Count != 1 || string.IsNullOrWhiteSpace(key) || key.Length > 200 || key.Any(char.IsControl))
            throw new BadRequestException("Supply one nonblank idempotency key of at most 200 characters.")
                { Field = "Idempotency-Key" };
        return key;
    }
}
