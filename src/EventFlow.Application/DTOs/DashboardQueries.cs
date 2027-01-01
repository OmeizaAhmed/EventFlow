using System.ComponentModel.DataAnnotations;
using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using EventFlow.Domain.Enums;
using EventFlow.Domain.Exceptions;

namespace EventFlow.Application.DTOs;

public abstract class PageQuery
{
    // A missing filter is optional. Explicit JSON null is not a filter value.
    [JsonNumberHandling(JsonNumberHandling.Strict)]
    [Range(1, 1000000)]
    public int Page { get; init; } = 1;
    [JsonNumberHandling(JsonNumberHandling.Strict)]
    [Range(1, 100)]
    public int PageSize { get; init; } = 25;
    public string? SortBy { get; init => field = value ?? throw new JsonException(); }
    public string? Direction { get; init => field = value ?? throw new JsonException(); }

    public bool Ascending(bool defaultAscending = false) => Direction == "asc" || Direction == null && defaultAscending;

    public void ValidatePage(string sort = "createdAt")
    {
        if (Page is < 1 or > 1000000 || PageSize is < 1 or > 100)
            throw new BadRequestException("Page or page size out of range.");
        if (SortBy != null && SortBy != sort)
            throw new BadRequestException($"Sort by {sort}.") { Field = "sortBy" };
        if (Direction is not (null or "asc" or "desc"))
            throw new BadRequestException("Direction must be asc or desc.") { Field = "direction" };
    }
}

public abstract class HistoryQuery : PageQuery
{
    public Guid? EventId { get; init; }
    [StringLength(100, MinimumLength = 1)]
    public string? EventType { get; init; }
    public string? CreatedFrom { get; init; }
    public string? CreatedBefore { get; init; }

    public (DateTime? From, DateTime? Before) Bounds()
    {
        ValidatePage();
        var from = Instant(CreatedFrom, "createdFrom");
        var before = Instant(CreatedBefore, "createdBefore");
        if (from >= before)
            throw new BadRequestException("createdBefore must be later than createdFrom.") { Field = "createdBefore" };
        return (from, before);
    }

    internal static DateTime? Instant(string? input, string field)
    {
        if (input == null) return null;
        if (!Regex.IsMatch(input, @"\A\d{4}-\d\d-\d\d[Tt]\d\d:\d\d:\d\d(?:\.\d+)?(?:[Zz]|[+-]\d\d:\d\d)\z") ||
            !DateTimeOffset.TryParse(input, CultureInfo.InvariantCulture, DateTimeStyles.None, out var instant))
            throw new BadRequestException("Use an RFC 3339 timestamp with a UTC offset.") { Field = field };
        return instant.UtcDateTime;
    }
}

public class DirectoryQuery : PageQuery
{
    [DisplayFormat(ConvertEmptyStringToNull = false)]
    public string? Q { get; init => field = value ?? throw new JsonException(); }

    public string? Search(int limit, string sort = "createdAt")
    {
        ValidatePage(sort);
        if (Q?.Length > limit || Q?.Contains('\0') == true)
            throw new BadRequestException($"Use a search of at most {limit} characters.") { Field = "q" };
        return string.IsNullOrWhiteSpace(Q) ? null : Q.Trim().ToLowerInvariant();
    }
}

public class RoleQuery : DirectoryQuery
{
    public string? Role { get; init; }

    public ProjectMembershipRole? FilterRole(bool invitations = false)
    {
        if (Role == null) return null;
        if (!Enum.TryParse<ProjectMembershipRole>(Role, out var role) || Enum.GetName(role) != Role ||
            invitations && role == ProjectMembershipRole.Owner)
            throw new BadRequestException("Invalid project role.") { Field = "role" };
        return role;
    }
}

public sealed class MembershipQuery : RoleQuery
{
    public string? Status { get; init => field = value ?? throw new JsonException(); }
    public static bool? Active(string? status) => status switch
    {
        null => null, "Active" => true, "Inactive" => false,
        _ => throw new BadRequestException("Select Active or Inactive.") { Field = "status" }
    };
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed class EndpointSearch : DirectoryQuery
{
    public string? Status { get; init => field = value ?? throw new JsonException(); }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed class KeySearch : DirectoryQuery
{
    public string? Type { get; init => field = value ?? throw new JsonException(); }
    public string? Status { get; init => field = value ?? throw new JsonException(); }

    public string? PublicSearch()
    {
        var q = Search(36);
        if (q != null && !IsPublicFragment(q))
            throw new BadRequestException("Search by public prefix or key ID only.") { Field = "q" };
        if (Type is not (null or "Live" or "Test"))
            throw new BadRequestException("Select Live or Test.") { Field = "type" };
        if (Status is not (null or "Active" or "GracePeriod" or "Revoked"))
            throw new BadRequestException("Invalid key status.") { Field = "status" };
        return q;
    }

    private static bool IsPublicFragment(string q)
    {
        // Match a contiguous part of a public prefix or canonical UUID.
        foreach (var format in new[] { "ef_live_########", "ef_test_########", "########-####-####-####-############" })
            for (int start = 0; start + q.Length <= format.Length; start++)
            {
                var i = 0;
                while (i < q.Length && (format[start+i] == '#' ? Uri.IsHexDigit(q[i]) : q[i] == format[start+i])) i++;
                if (i == q.Length) return true;
            }
        return false;
    }
}
