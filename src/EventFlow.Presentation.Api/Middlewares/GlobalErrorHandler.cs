using EventFlow.Domain.Exceptions;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.WebUtilities;
using System.Text.Json;

namespace EventFlow.Presentation.Api.Middlewares;

public sealed record ApiProblem(int Status, string Code, string Detail, string TraceId,
    Dictionary<string, string[]>? Errors = null)
{
    public string Type => "about:blank";
    public string Title => ReasonPhrases.GetReasonPhrase(Status);
    public string Error => Detail;

    public static IActionResult InvalidModel(ActionContext context)
    {
        // Never echo binding values, unrecognized JSON properties or parser exceptions.
        var fields = context.ModelState.Where(pair => pair.Value?.Errors.Count > 0)
            .Select(pair => pair.Key.StartsWith('$') || pair.Key.Length == 0
                ? "body" : JsonNamingPolicy.CamelCase.ConvertName(pair.Key))
            .Distinct().ToDictionary(key => key, _ => new[] { "Supply a valid value." });
        return new BadRequestObjectResult(new ApiProblem(400, "invalid_request",
            "Check the request fields.", context.HttpContext.TraceIdentifier, fields))
            { ContentTypes = { "application/problem+json" } };
    }
}

public sealed class GlobalErrorHandler(RequestDelegate next, ILogger<GlobalErrorHandler> logger)
{
    public async Task InvokeAsync(HttpContext context)
    {
        context.Response.Headers.CacheControl = "no-store";
        try
        {
            await next(context);
        }
        catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested)
        {
            if (!context.Response.HasStarted) context.Response.StatusCode = 499;
        }
        catch (Exception ex) when (!context.Response.HasStarted)
        {
            var known = ex as AppException;
            int status = (int?)known?.StatusCode ?? 500;
            var code = known?.Code ?? status switch
            {
                400 => "invalid_request",
                401 => "unauthorized",
                403 => "forbidden",
                404 => "not_found",
                409 => "conflict",
                422 => "validation_failed",
                _ => "internal_error"
            };
            var detail = known?.Message ?? "Internal Server Error";
            Dictionary<string, string[]>? errors = known?.Field is { } field
                ? new() { [field] = [detail] } : null;
            logger.Log(status >= 500 ? LogLevel.Error : LogLevel.Warning,
                "Request failed with {StatusCode} ({ExceptionType}) trace {TraceId}",
                status, ex.GetType().Name, context.TraceIdentifier);
            context.Response.StatusCode = status;
            await context.Response.WriteAsJsonAsync(new ApiProblem(status, code, detail, context.TraceIdentifier, errors),
                options: null, contentType: "application/problem+json", cancellationToken: context.RequestAborted);
        }
    }
}
