using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace EventFlow.IntegrationTests;

public sealed class OpenApiContractTests
{
    [Fact]
    public async Task GeneratedDocument_CoversDashboardProposalAndSeparatesLiveKeyAuthentication()
    {
        await using var root = new EventFlowApiFactory();
        await using var app = root.WithWebHostBuilder(builder => builder.UseEnvironment("Development"));
        using var client = app.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });
        var json = await client.GetStringAsync("/openapi/v1.json");
        using var document = JsonDocument.Parse(json);
        var paths = document.RootElement.GetProperty("paths");
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory != null && !File.Exists(Path.Combine(directory.FullName, "EventFlow.slnx")))
            directory = directory.Parent;
        var docs = Path.Combine(directory!.FullName, "docs");
        using var proposal = JsonDocument.Parse(await File.ReadAllBytesAsync(Path.Combine(docs, "EventFlow_Backend_Changes.openapi.json")));
        foreach (var path in proposal.RootElement.GetProperty("paths").EnumerateObject())
        foreach (var method in path.Value.EnumerateObject())
        {
            var actual = paths.GetProperty("/api" + path.Name).GetProperty(method.Name);
            Assert.True(actual.GetProperty("security")[0].TryGetProperty("userJwt", out _));
            foreach (var response in method.Value.GetProperty("responses").EnumerateObject())
                Assert.True(actual.GetProperty("responses").TryGetProperty(response.Name, out _), path.Name + " " + response.Name);
            if (method.Value.TryGetProperty("parameters", out var parameters))
                foreach (var field in parameters.EnumerateArray())
                {
                    var parameter = field.TryGetProperty("$ref", out var reference)
                        ? reference.GetString()!.Split('/').Last() : field.GetProperty("name").GetString();
                    Assert.Contains(actual.GetProperty("parameters").EnumerateArray(),
                        p => p.GetProperty("name").GetString() == parameter);
                }
        }
        var publish = paths.GetProperty("/api/projects/{projectId}/events").GetProperty("post");
        Assert.DoesNotContain("userJwt", publish.GetProperty("security").ToString());
        Assert.Contains("liveKey", publish.GetProperty("security").ToString());
        Assert.True(publish.GetProperty("responses").TryGetProperty("202", out _));
        var schemas = document.RootElement.GetProperty("components").GetProperty("schemas");
        Assert.True(schemas.TryGetProperty("ApiProblem", out _));
        Assert.DoesNotContain(schemas.GetProperty("Overview").GetProperty("required").EnumerateArray(),
            p => p.GetString() == "setup");
        Assert.DoesNotContain("apikey-test", json);
        Assert.DoesNotContain("hashedKey", json, StringComparison.OrdinalIgnoreCase);
        if (Environment.GetEnvironmentVariable("EVENTFLOW_EXPORT_OPENAPI") == "1")
            await File.WriteAllTextAsync(Path.Combine(docs, "EventFlow_Backend_API.openapi.json"), json);
    }
}
