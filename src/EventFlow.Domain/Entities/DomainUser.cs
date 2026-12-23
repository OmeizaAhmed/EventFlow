namespace EventFlow.Domain.Entities;
using EventFlow.Domain.Exceptions;
using EventFlow.Domain.ValueObject;

public class DomainUser
{
    public Guid UserId { get; private set; }
    public string Email { get; private set; } = string.Empty;
    public string FirstName { get; private set; } = string.Empty;
    public string LastName { get; private set; } = string.Empty;
    
    public Guid AuthId { get; private set; }
    public DateTime CreatedAt { get; private set; }
    private readonly List<ProjectMembership> _projectMemberships = new();
    public IReadOnlyCollection<ProjectMembership> ProjectMemberships =>
        _projectMemberships.AsReadOnly();

    private readonly List<ProjectMembership> _invitedMemberships = new();
    public IReadOnlyCollection<ProjectMembership> InvitedMemberships => _invitedMemberships.AsReadOnly();

    private readonly List<ProjectMembership> _lastModifiedMemberships = new();
    public IReadOnlyCollection<ProjectMembership> LastModifiedMemberships => _lastModifiedMemberships.AsReadOnly();

    private readonly List<RefreshToken> _refreshTokens = new();
    public IReadOnlyCollection<RefreshToken> RefreshTokens => _refreshTokens.AsReadOnly();

    private DomainUser() { } // EF Core

    public void UpdateNames(string? firstName, string? lastName)
    {
        if (firstName is null && lastName is null)
            throw new BadRequestException("Supply a first name or last name.");
        if (firstName != null) ValidateName(firstName, "firstName");
        if (lastName != null) ValidateName(lastName, "lastName");
        FirstName = firstName?.Trim() ?? FirstName;
        LastName = lastName?.Trim() ?? LastName;
    }

    public static void ValidateName(string name, string field)
    {
        if (string.IsNullOrWhiteSpace(name) || name.Length > 50 || name.Contains('\0'))
            throw new ValidationException("Enter a nonblank name of at most 50 characters.") { Field = field };
    }

    public static DomainUser Create(string email, string firstName, string lastName, Guid authId)
    {
        if (string.IsNullOrWhiteSpace(email) || !email.Contains('@'))
            throw new ValidationException("A valid email is required");
        if (authId == Guid.Empty)
            throw new ValidationException("A valid AuthId is required");
        if (string.IsNullOrWhiteSpace(firstName))
            throw new ValidationException("A valid first name is required");
        if (string.IsNullOrWhiteSpace(lastName))
            throw new ValidationException("A valid last name is required");

        return new DomainUser
        {
            UserId = Guid.NewGuid(),
            Email = email,
            AuthId = authId,
            FirstName = firstName,
            LastName = lastName,
            CreatedAt = DateTime.UtcNow
        };
    }
}
