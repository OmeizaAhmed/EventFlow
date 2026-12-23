using System.Text.Json;
using System.Text.Json.Serialization;
namespace EventFlow.Application.DTOs;
using System.ComponentModel.DataAnnotations;
public record RegisterInput(string Email, string Password, string FirstName, string LastName);

public record LoginInput(string Email, string Password);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed class EditProfile
{
    // A missing property leaves the backing field unset. Explicit null is invalid.
    public string? FirstName
    {
        get;
        init => field = field is null && value is not null ? value : throw new JsonException();
    }
    public string? LastName
    {
        get;
        init => field = field is null && value is not null ? value : throw new JsonException();
    }
}
