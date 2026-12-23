using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using EventFlow.Application.DTOs;

namespace EventFlow.IntegrationTests;

public sealed partial class ProjectApiTests
{
    [Fact]
    public async Task Profile_PartialAtomicEditIsVisibleInRosterAndNextLogin()
    {
        const string path = "/api/auth/me";
        using var anonymous = _factory.CreateApiClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.PatchAsJsonAsync(path, new { firstName = "X" })).StatusCode);
        var user = await RegisterAndLoginAsync();
        var client = user.Client;
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PatchAsync(path, null)).StatusCode);
        for (var i = 0; i < 2; i++)
        {
            using var edit = await client.PatchAsJsonAsync(path, new { firstName = " Zoë  María " });
            Assert.Equal(HttpStatusCode.OK, edit.StatusCode);
            Assert.True(edit.Headers.CacheControl?.NoStore);
            Assert.DoesNotContain("token", await edit.Content.ReadAsStringAsync(), StringComparison.OrdinalIgnoreCase);
            var result = await ReadAsync<AuthUserResponse>(edit);
            Assert.Equal(("Zoë  María", "User", user.UserId, user.Email), (result.FirstName, result.LastName, result.UserId, result.Email));
        }
        foreach (var body in new[] { "", "{}", "{", "null", """{"firstName":null}""", """{"lastName":3}""",
            """{"roles":[],"firstName":"wrong"}""", """{"email":"other@example.test"}""",
            """{"authId":null}""", """{"userId":"x"}""", """{"projectMemberships":[]}""", """{"extra":0}""" })
        {
            using var failure = await client.PatchAsync(path, new StringContent(body, Encoding.UTF8, "application/json"));
            Assert.Equal(HttpStatusCode.BadRequest, failure.StatusCode);
            Assert.Equal("application/problem+json", failure.Content.Headers.ContentType?.MediaType);
        }
        foreach (var lastName in new[] { " ", new string('x', 51) })
        {
            using var invalid = await client.PatchAsJsonAsync(path, new { firstName = "wrong", lastName });
            Assert.Equal(HttpStatusCode.UnprocessableEntity, invalid.StatusCode);
            var problem = await invalid.Content.ReadFromJsonAsync<JsonElement>();
            Assert.Equal("validation_failed", problem.GetProperty("code").GetString());
            Assert.True(problem.GetProperty("errors").TryGetProperty("lastName", out _));
            Assert.Equal(problem.GetProperty("detail").GetString(), problem.GetProperty("error").GetString());
            Assert.NotEmpty(problem.GetProperty("traceId").GetString()!);
        }
        var profile = await client.GetFromJsonAsync<AuthUserResponse>(path);
        Assert.Equal(("Zoë  María", "User"), (profile!.FirstName, profile.LastName));
        var project = await CreateProjectAsync(client);
        var roster = await client.GetFromJsonAsync<ProjectMembersResponse>($"/api/projects/{project.ProjectId}/members");
        Assert.Equal(profile.FirstName, Assert.Single(roster!.Members).FirstName);
        using var login = await client.PostAsJsonAsync("/api/auth/login", new LoginInput(user.Email, "IntegrationPass123!"));
        var jwt = new JwtSecurityTokenHandler().ReadJwtToken((await ReadAsync<LoginResponse>(login)).Token);
        Assert.Equal(profile.FirstName, jwt.Payload["given_name"]);
        using var max = await client.PatchAsJsonAsync(path, new { lastName = new string('x', 50) });
        Assert.Equal(50, (await ReadAsync<AuthUserResponse>(max)).LastName.Length);
    }
}
