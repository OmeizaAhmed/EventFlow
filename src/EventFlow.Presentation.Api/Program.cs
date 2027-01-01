using EventFlow.Infrastructure;
using EventFlow.Application;
using EventFlow.Domain.Exceptions;
using Scalar.AspNetCore;
using EventFlow.Presentation.Api.Middlewares;
using Serilog;
using EventFlow.Application.Interfaces;
using EventFlow.Presentation.Api.Services;
using System.Threading.RateLimiting;

using var startupLogger = new LoggerConfiguration()
    .WriteTo.Console()
    .CreateLogger();

try
{
    startupLogger.Information("Starting up");
    var builder = WebApplication.CreateBuilder(args);

    builder.Services.AddSerilog((services, configuration) => configuration
        .ReadFrom.Configuration(builder.Configuration)
        .ReadFrom.Services(services), preserveStaticLogger: true);

    builder.Services.AddOpenApi(EventFlow.Presentation.Api.ApiDocumentation.Configure);
    builder.Services.AddControllers().ConfigureApiBehaviorOptions(options =>
        options.InvalidModelStateResponseFactory = ApiProblem.InvalidModel);
    builder.Services.AddCors(options =>
    {
        var origins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
        options.AddDefaultPolicy(policy => policy
            .WithOrigins(origins)
            .WithMethods("GET", "POST", "PUT", "PATCH", "DELETE")
            .WithHeaders("Authorization", "Content-Type", "X-API-Key", "Idempotency-Key")
            .AllowCredentials());
    });
    builder.Services.AddEventFlowInfrastructure(builder.Configuration);
    builder.Services.AddApplicationServices();
    builder.Services.AddSingleton(new EventFlow.Application.DTOs.PublicationPolicy(
        builder.Configuration.GetValue<bool>("Ingestion:RejectInactiveProjects")));
    builder.Services.AddHttpContextAccessor();
    builder.Services.AddScoped<ICurrentUser, CurrentUser>();
    builder.Services.AddRateLimiter(options =>
    {
        void LimitRequests(string policy) => options.AddPolicy(policy, context =>
        {
            var actor = context.RequestServices.GetRequiredService<ICurrentUser>().UserId;
            Guid.TryParse(context.Request.RouteValues["projectId"]?.ToString(), out var project);
            return RateLimitPartition.GetFixedWindowLimiter((policy, actor, project), _ => new FixedWindowRateLimiterOptions
            {
                Window = TimeSpan.FromMinutes(1), PermitLimit = 30
            });
        });
        LimitRequests("replay-preview");
        LimitRequests("replay-confirm");
        options.OnRejected = (rejection, _) => throw new AppException(
            "Too many replay requests. Try again in a minute.", System.Net.HttpStatusCode.TooManyRequests)
            { Code = rejection.HttpContext.Request.Path.Value!.EndsWith("/preview", StringComparison.OrdinalIgnoreCase)
                ? "preview_rate_limited" : "confirmation_rate_limited" };
    });
    var app = builder.Build();
    app.UseSerilogRequestLogging(options =>
    {
        options.MessageTemplate = "HTTP {RequestMethod} {RequestPath} responded {StatusCode} in {Elapsed:0.0000} ms";
        options.GetLevel = (context, _, _) => context.Response.StatusCode >= 500
            ? Serilog.Events.LogEventLevel.Error
            : context.Response.StatusCode >= 400
                ? Serilog.Events.LogEventLevel.Warning
                : Serilog.Events.LogEventLevel.Information;
        options.EnrichDiagnosticContext = (diagnosticContext, context) =>
            diagnosticContext.Set("TraceId", context.TraceIdentifier);
    });
    app.UseMiddleware<GlobalErrorHandler>();
    app.UseHttpsRedirection();
    app.UseRouting();
    app.UseCors();
    app.UseAuthentication();
    app.UseAuthorization();
    app.UseRateLimiter();

    // Configure the HTTP request pipeline.
    if (app.Environment.IsDevelopment())
    {
        app.MapOpenApi();
        app.MapScalarApiReference();
    }

    app.MapControllers();
    app.MapGet("/", () => "I am Root");


    app.Run();

}
// EF Core design-time tools intentionally abort after building the host.
catch (Exception ex) when (ex is not HostAbortedException)
{
    startupLogger.Fatal(ex, "Application start-up failed");
    throw;
}
finally
{
    startupLogger.Information("Shut down complete");
}

// Expose the entry point to the integration test host.
public partial class Program { }


