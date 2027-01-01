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
        var project = "/api/projects/{projectId}";
        foreach (var url in new[] { "/dead-letters", "/dead-letters/{incidentId}/deliveries" })
            Assert.Contains("userJwt", paths.GetProperty(project + url).GetProperty("get").GetProperty("security").ToString());
        var preview = paths.GetProperty(project + "/replay-batches/preview").GetProperty("post");
        Assert.Contains("userJwt", preview.GetProperty("security").ToString());
        Assert.True(preview.GetProperty("responses").TryGetProperty("429", out _));
        Assert.True(preview.GetProperty("responses").TryGetProperty("503", out _));
        var schemas = document.RootElement.GetProperty("components").GetProperty("schemas");
        foreach (var type in new[] { "RecoveryPage", "ReplayHistoryPage", "ReplayBatchDetail", "ReplayPreviewResult" })
            Assert.Equal("#/components/schemas/ReplayAvailability",
                schemas.GetProperty(type).GetProperty("properties").GetProperty("availability").GetProperty("$ref").GetString());
        var confirm = paths.GetProperty(project + "/replay-batches").GetProperty("post");
        Assert.Contains("userJwt", confirm.GetProperty("security").ToString());
        Assert.Contains(confirm.GetProperty("parameters").EnumerateArray(),
            p => p.GetProperty("name").GetString() == "Idempotency-Key" && p.GetProperty("required").GetBoolean());
        Assert.True(confirm.GetProperty("responses").GetProperty("202").GetProperty("headers").TryGetProperty("Location", out _));
        Assert.True(confirm.GetProperty("responses").TryGetProperty("503", out _));
        var route = project + "/replay-batches";
        foreach (var suffix in new[] { "", "/{batchId}", "/{batchId}/items" })
        {
            var read = paths.GetProperty(route + suffix).GetProperty("get");
            Assert.Contains("userJwt", read.GetProperty("security").ToString());
            Assert.True(read.GetProperty("responses").GetProperty("200").GetProperty("content")
                .GetProperty("application/json").TryGetProperty("example", out _));
        }
        var review = paths.GetProperty(route + "/{batchId}/confirm-destination").GetProperty("post");
        Assert.Contains("userJwt", review.GetProperty("security").ToString());
        Assert.Contains(review.GetProperty("parameters").EnumerateArray(),
            p => p.GetProperty("name").GetString() == "Idempotency-Key" && p.GetProperty("required").GetBoolean());
        Assert.True(review.GetProperty("responses").TryGetProperty("409", out _));
        Assert.True(review.GetProperty("responses").GetProperty("202").GetProperty("headers").TryGetProperty("Location", out _));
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
        Assert.True(schemas.TryGetProperty("ApiProblem", out _));
        Assert.DoesNotContain(schemas.GetProperty("Overview").GetProperty("required").EnumerateArray(),
            p => p.GetString() == "setup");
        Assert.DoesNotContain("apikey-test", json);
        Assert.DoesNotContain("hashedKey", json, StringComparison.OrdinalIgnoreCase);
        if (Environment.GetEnvironmentVariable("EVENTFLOW_EXPORT_OPENAPI") == "1")
            await File.WriteAllTextAsync(Path.Combine(docs, "EventFlow_Backend_API.openapi.json"), json);
    }
}
