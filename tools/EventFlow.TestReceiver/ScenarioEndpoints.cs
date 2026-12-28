namespace EventFlow.TestReceiver;

internal sealed class ScenarioEndpoints(AttemptTracker tracker, ILogger<ScenarioEndpoints> logger)
{
    public void MapScenarios(WebApplication app)
    {
        app.MapPost("/success", (HttpRequest request) => Respond(request, "success", 200));
        app.MapPost("/dead-letter", (HttpRequest request) => Respond(request, "dead-letter", 400));
        app.MapPost("/exhaust", (HttpRequest request) => Respond(request, "exhaust", 503));
        app.MapPost("/timeout", (HttpRequest request) => Respond(request, "timeout", 200, delayMs: 30_000));

        app.MapPost("/fail/{count:int}", (HttpRequest request, int count) =>
            count > 0
                ? Respond(request, "fail", 503, failuresBeforeSuccess: count)
                : Invalid("Use a positive failure count."));
        app.MapPost("/status/{code:int}", (HttpRequest request, int code) =>
            code is >= 200 and <= 599
                ? Respond(request, "status", code)
                : Invalid("Use an HTTP status from 200 to 599."));
        app.MapPost("/delay/{milliseconds:int}", (HttpRequest request, int milliseconds) =>
            milliseconds is >= 0 and <= 60_000
                ? Respond(request, "delay", 200, delayMs: milliseconds)
                : Invalid("Use a delay from 0 to 60000 milliseconds."));
    }

    private static Task<IResult> Invalid(string message) =>
        Task.FromResult(Results.BadRequest(new { message }));

    private async Task<IResult> Respond(HttpRequest request, string scenario, int statusCode,
        int? failuresBeforeSuccess = null, int delayMs = 0)
    {
        var headers = request.Headers;
        if (!Guid.TryParse(headers["EventFlow-Delivery-Id"], out var id) || id == Guid.Empty)
            return Results.BadRequest(new { message = "Supply a valid EventFlow-Delivery-Id GUID." });

        if (tracker.Next(id) is not int attempt)
            return Results.Json(new { message = "Receiver tracking capacity reached." }, statusCode: 503);

        if (failuresBeforeSuccess is int failures && attempt > failures)
            statusCode = 200;

        var eventType = headers["EventFlow-Event-Type"].ToString();
        if (eventType.Length is 0 or > 100 || eventType.Any(char.IsControl))
            eventType = "-";

        if (delayMs > 0)
        {
            logger.LogInformation("POST {Path} {EventType} {DeliveryId} #{Attempt} waiting {Delay}ms",
                request.Path, eventType, id, attempt, delayMs);
            await Task.Delay(delayMs, request.HttpContext.RequestAborted);
        }

        var message = scenario switch
        {
            "dead-letter" => "Simulated permanent failure.",
            "exhaust" => "Simulated persistent failure.",
            "fail" when statusCode == 503 => "Simulated temporary failure.",
            "status" => "Simulated HTTP response.",
            _ => "Delivery accepted."
        };
        logger.LogInformation("POST {Path} {EventType} {DeliveryId} #{Attempt} {Status} {Message}",
            request.Path, eventType, id, attempt, statusCode, message);

        // These statuses cannot carry a response body.
        if (statusCode is 204 or 205 or 304)
            return Results.StatusCode(statusCode);

        return Results.Json(new { scenario, attempt, failuresBeforeSuccess, statusCode, message },
            statusCode: statusCode);
    }
}
