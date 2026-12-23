using EventFlow.Domain.Entities;
using EventFlow.Domain.Exceptions;

namespace EventFlow.Tests;

public sealed class ProfileTests
{
    [Fact]
    public void UpdateNames_ValidatesBothBeforeChangingEither()
    {
        var user = DomainUser.Create("account@example.test", "Old", "Name", Guid.NewGuid());
        Assert.Throws<BadRequestException>(() => user.UpdateNames(null, null));
        Assert.Throws<ValidationException>(() => user.UpdateNames("New", " "));
        Assert.Throws<ValidationException>(() => user.UpdateNames(" " + new string('x', 50), null));
        Assert.Equal("Old", user.FirstName);
        user.UpdateNames("  Zoë  María ", null);
        Assert.Equal("Zoë  María", user.FirstName);
        Assert.Equal("Name", user.LastName);
    }
}
