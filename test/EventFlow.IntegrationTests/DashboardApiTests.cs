using System.Collections.Concurrent;
using System.Data.Common;
using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using EventFlow.Application.DTOs;
using EventFlow.Application.Interfaces;
using EventFlow.Domain.Entities;
using EventFlow.Domain.Enums;
using EventFlow.Infrastructure.Identity;
using EventFlow.Infrastructure.Persistence;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;
using Xunit.Abstractions;

namespace EventFlow.IntegrationTests;

public sealed partial class DashboardApiTests(ITestOutputHelper output) : IAsyncLifetime
{
    private readonly EventFlowApiFactory root = new();
    private readonly string? admin = Environment.GetEnvironmentVariable("EVENTFLOW_DASHBOARD_TEST_POSTGRES");
    private readonly string database = "eventflow_dashboard_test_" + Guid.NewGuid().ToString("N");
    private readonly Clock clock = new();
    private readonly Commands commands = new();
    private readonly Diagnostics diagnostics = new();

    private sealed class Diagnostics : Serilog.Core.ILogEventSink
    {
        public readonly ConcurrentQueue<string> Lines = new();
        public void Emit(Serilog.Events.LogEvent e) =>
            Lines.Enqueue(e.RenderMessage() + string.Join(" ", e.Properties.Values) + e.Exception);
    }
    private WebApplicationFactory<Program> host = null!;
    private HttpClient client = null!;
    private AsyncServiceScope scope;
    private EventFlowDbContext db = null!;
    private Project project = null!;
    private ProjectMembership owner = null!;
    private string P => $"/api/projects/{project.ProjectId}";
    private string V => $"/api/v2/projects/{project.ProjectId}";

    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Now = DateTimeOffset.FromUnixTimeMilliseconds(DateTimeOffset.UtcNow.AddDays(1).ToUnixTimeMilliseconds());
        public bool UseSystem;
        public override DateTimeOffset GetUtcNow() => UseSystem ? DateTimeOffset.UtcNow : Now;
    }

    private sealed class Commands : DbCommandInterceptor
    {
        public readonly ConcurrentQueue<string> Sql = new();
        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(DbCommand command,
            CommandEventData data, InterceptionResult<DbDataReader> result, CancellationToken ct = default)
        {
            Sql.Enqueue(command.CommandText);
            return ValueTask.FromResult(result);
        }
    }

    public async Task InitializeAsync()
    {
        if (admin != null)
        {
            await using var connection = new NpgsqlConnection(admin);
            await connection.OpenAsync();
            await using var create = new NpgsqlCommand($"CREATE DATABASE \"{database}\"", connection);
            await create.ExecuteNonQueryAsync();
        }
        host = root.WithWebHostBuilder(b => b.ConfigureTestServices(services =>
        {
            services.AddSingleton<Serilog.Core.ILogEventSink>(diagnostics);
            services.AddSingleton<TimeProvider>(clock);
            ConfigureReplayTests(services);
            services.AddSingleton(new PublicationPolicy(true));
            if (admin != null)
            {
                services.RemoveAll<IDbContextOptionsConfiguration<EventFlowDbContext>>();
                services.RemoveAll<DbContextOptions<EventFlowDbContext>>();
                var cs = new NpgsqlConnectionStringBuilder(admin) { Database = database, Pooling = true };
                services.AddDbContext<EventFlowDbContext>(o => o.UseNpgsql(cs.ConnectionString));
            }
            services.AddDbContext<EventFlowDbContext>(o => o.AddInterceptors(commands));
        }));
        scope = host.Services.CreateAsyncScope();
        db = scope.ServiceProvider.GetRequiredService<EventFlowDbContext>();
        if (admin == null) await db.Database.EnsureCreatedAsync();
        else await db.Database.MigrateAsync();
        var user = User("Owner");
        (project, owner) = Project.Create("Main", user.UserId);
        db.AddRange(project, owner);
        await db.SaveChangesAsync();
        client = Client(owner.UserId);
    }

    public async Task DisposeAsync()
    {
        if (host != null)
        {
            await scope.DisposeAsync();
            await host.DisposeAsync();
        }
        await root.DisposeAsync();
        if (admin != null)
        {
            await using var connection = new NpgsqlConnection(admin);
            await connection.OpenAsync();
            using var pool = new NpgsqlConnection(new NpgsqlConnectionStringBuilder(admin) { Database = database, Pooling = true }.ConnectionString);
            NpgsqlConnection.ClearPool(pool);
            // Only the private, randomly generated database above can be removed.
            await using var drop = new NpgsqlCommand($"DROP DATABASE IF EXISTS \"{database}\"", connection);
            await drop.ExecuteNonQueryAsync();
        }
    }

    private HttpClient Client(Guid? userId = null)
    {
        var result = host.CreateClient(new() { BaseAddress = new Uri("https://localhost") });
        if (userId.HasValue)
            result.DefaultRequestHeaders.Authorization = new("Bearer",
                scope.ServiceProvider.GetRequiredService<ITokenService>().GenerateToken(new UserInfo { UserId = userId.Value }));
        return result;
    }

    private DomainUser User(string name)
    {
        var identity = new ApplicationUser { Id = Guid.NewGuid() };
        var user = DomainUser.Create($"{identity.Id}@example.test", name, "Tester", identity.Id);
        db.AddRange(identity, user);
        return user;
    }

    private static async Task<JsonElement> Json(Task<HttpResponseMessage> request, HttpStatusCode status = HttpStatusCode.OK)
    {
        using var response = await request;
        Assert.Equal(status, response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore);
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    private WebhookEndpoint Endpoint(string name = "Receiver") =>
        db.Add(project.RegisterEndpoint("https://receiver.example/in?value=private", "protected", name)).Entity;

    [Fact]
    public async Task AllDirectories_FilterBeforePaging_AndBreakDateTiesById()
    {
        var target = Endpoint();
        var other = Project.Create("Other", User("Other").UserId);
        var foreign = other.Project.RegisterEndpoint("https://other.example/", "protected", "Foreign");
        foreign.Subscribe("foreign");
        other.Project.GenerateApiKey("private", "ef_live_ffffffff", true);
        db.AddRange(other.Project, other.Membership, ProjectInvitation.Create(other.Membership,
            User("OtherInvitee").UserId, ProjectMembershipRole.Admin, clock.Now.UtcDateTime));
        var now = clock.Now.UtcDateTime;
        for (int i = 0; i < 61; i++)
        {
            if (i != 0)
            {
                var created = Project.Create($"Flow {i}", owner.UserId);
                db.AddRange(created.Project, created.Membership);
                var endpoint = Endpoint($"Hook {i}");
                var member = owner.Invite(User($"Name{i}").UserId, ProjectMembershipRole.Developer);
                if (i == 1)
                {
                    created.Project.Deactivate();
                    endpoint.Deactivate();
                    member.Deactivate(owner);
                }
                db.Add(member);
            }
            db.Add(target.Subscribe($"topic.{i}"));
            db.Add(project.GenerateApiKey("never-return-this", $"ef_{(i % 2 == 0 ? "live" : "test")}_{i:x8}", i % 2 == 0));
            db.Add(ProjectInvitation.Create(owner, User($"Guest{i}").UserId,
                i == 0 ? ProjectMembershipRole.Admin : ProjectMembershipRole.Developer, now));
        }
        foreach (var entry in db.ChangeTracker.Entries().ToArray())
            if (entry.Metadata.FindProperty("CreatedAt") != null)
                entry.Property("CreatedAt").CurrentValue = now;
        await db.SaveChangesAsync();
        var paths = new (string Path, string Id)[]
        {
            ("/api/v2/projects", "projectId"), (V + "/endpoints/search", "endpointId"),
            (V + "/apikeys/search", "apiKeyId"), (V + "/members", "projectMembershipId"),
            (V + "/invitations", "invitationId"), (V + $"/endpoints/{target.EndpointId}/subscriptions", "subscriptionId")
        };
        foreach (var (path, id) in paths)
        {
            output.WriteLine(path);
            bool post = path.EndsWith("/search");
            Task<HttpResponseMessage> Page(string query) => post
                ? client.PostAsJsonAsync(path, query.Split('&', StringSplitOptions.RemoveEmptyEntries)
                    .Select(pair => pair.Split('=')).ToDictionary(pair => pair[0], pair =>
                        int.TryParse(pair[1], out var value) ? (object)value : pair[1]))
                : client.GetAsync(path + "?" + query);
            var ids = new List<Guid>();
            JsonElement last = default;
            for (int page = 1; page <= 4; page++)
            {
                commands.Sql.Clear();
                var response = await Json(Page(page == 1 ? "" : $"page={page}"));
                Assert.Equal(61, response.GetProperty("totalCount").GetInt32());
                Assert.Equal(page, response.GetProperty("page").GetInt32());
                Assert.Equal(25, response.GetProperty("pageSize").GetInt32());
                Assert.Equal(now, response.GetProperty("asOf").GetDateTime());
                Assert.DoesNotContain("protected", response.ToString());
                Assert.DoesNotContain("never-return-this", response.ToString());
                Assert.Contains(commands.Sql, sql => sql.Contains("ORDER BY") && sql.Contains("LIMIT"));
                Assert.DoesNotContain(commands.Sql, sql => sql.Contains("HashedKey") || sql.Contains("SigningSecret"));
                var items = response.GetProperty("items");
                Assert.Equal(page switch { 1 or 2 => 25, 3 => 11, _ => 0 }, items.GetArrayLength());
                foreach (var item in items.EnumerateArray())
                {
                    ids.Add(item.GetProperty(id).GetGuid());
                    last = item.Clone();
                }
            }
            Assert.Equal(61, ids.Distinct().Count());
            Assert.Equal(ids.Order(), ids);
            var searchId = last.GetProperty(id == "projectMembershipId" ? "userId" : id).GetString()!;
            var found = await Json(Page($"q={searchId[..18].ToUpperInvariant()}&direction=desc"));
            Assert.Equal(ids.Last(), found.GetProperty("items")[0].GetProperty(id).GetGuid());
            Assert.Equal(1, found.GetProperty("totalCount").GetInt32());
            Assert.Empty((await Json(Page("q=ffffffff-ffff-ffff-ffff-ffffffffffff"))).GetProperty("items").EnumerateArray());
            foreach (var bad in new[] { "page=0", "page=1000001", "pageSize=0", "pageSize=101",
                "sortBy=name", "direction=wrong", "unknown=bad" })
                await Json(Page(bad), HttpStatusCode.BadRequest);
        }

        Assert.Equal(61, (await Json(client.GetAsync("/api/v2/projects?q=%20%20"))).GetProperty("totalCount").GetInt32());
        var projects = await Json(client.GetAsync("/api/v2/projects?role=Owner&q=%20FLOW%20&status=Inactive"));
        Assert.Equal(60, projects.GetProperty("statusCounts").GetProperty("All").GetInt32());
        Assert.Equal(1, projects.GetProperty("totalCount").GetInt32());
        var endpoints = await Json(client.PostAsJsonAsync(V + "/endpoints/search", new { q = " HOOK ", status = "Active" }));
        Assert.Equal(1, endpoints.GetProperty("statusCounts").GetProperty("Inactive").GetInt32());
        Assert.Equal(59, endpoints.GetProperty("totalCount").GetInt32());
        var keys = await Json(client.PostAsJsonAsync(V + "/apikeys/search", new { type = "Test", status = "Active", q = "EF_" }));
        Assert.Equal(31, keys.GetProperty("typeCounts").GetProperty("Live").GetInt32());
        Assert.Equal(30, keys.GetProperty("totalCount").GetInt32());
        var roster = await Json(client.GetAsync(V + "/members?q=name1%20tester&role=Developer&status=Inactive"));
        Assert.Equal(61, roster.GetProperty("rosterTotal").GetInt32());
        Assert.Equal(1, roster.GetProperty("totalCount").GetInt32());
        var invitations = await Json(client.GetAsync(V + "/invitations?role=Admin"));
        Assert.Equal(61, invitations.GetProperty("pendingTotal").GetInt32());
        Assert.Equal(1, invitations.GetProperty("totalCount").GetInt32());
        Assert.Equal(61, (await Json(client.GetAsync("/api/projects"))).GetArrayLength());
        Assert.Equal(61, (await Json(client.GetAsync(P + "/members"))).GetProperty("members").GetArrayLength());
        await Json(client.GetAsync(V + "/invitations?role=Owner"), HttpStatusCode.BadRequest);
        await Json(client.GetAsync(V + "/members?status=All"), HttpStatusCode.BadRequest);
        await Json(client.GetAsync("/api/v2/projects?role=42"), HttpStatusCode.BadRequest);
        await Json(client.PostAsJsonAsync(V + "/apikeys/search", new { type = "All" }), HttpStatusCode.BadRequest);
        await Json(client.PostAsJsonAsync(V + "/endpoints/search", new { status = "All" }), HttpStatusCode.BadRequest);
        await Json(client.PostAsJsonAsync(V + "/apikeys/search?q=bad", new { }), HttpStatusCode.BadRequest);
        await Json(client.PostAsJsonAsync(V + "/apikeys/search", new { status = (string?)null }), HttpStatusCode.BadRequest);
        await Json(client.PostAsJsonAsync(V + "/endpoints/search", new { page = "2" }), HttpStatusCode.BadRequest);
        await Json(client.PostAsync(V + "/endpoints/search", null), HttpStatusCode.BadRequest);
        const string marker = "sensitive-search-sentinel";
        await Json(client.PostAsJsonAsync(V + "/apikeys/search", new { q = "ef_live_12345678_" + marker }), HttpStatusCode.BadRequest);
        await Json(client.PostAsJsonAsync(V + "/endpoints/search", new { q = "https://example.test/?x=" + marker }));
        await Json(client.GetAsync(V + "/members?q=" + marker + "&role=invalid"), HttpStatusCode.BadRequest);
        Assert.NotEmpty(diagnostics.Lines);
        Assert.DoesNotContain(diagnostics.Lines, line => line.Contains(marker));
    }
}
