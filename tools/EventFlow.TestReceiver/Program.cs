namespace EventFlow.TestReceiver;

public sealed class ReceiverProgram
{
    public static void Main(string[] args)
    {
        var builder = WebApplication.CreateBuilder(args);
        builder.Logging.ClearProviders();
        builder.Logging.AddSimpleConsole(options =>
        {
            options.SingleLine = true;
            options.TimestampFormat = "HH:mm:ss ";
        });
        // Avoid framework request logs containing arbitrary URLs or query strings.
        builder.Logging.AddFilter("Microsoft.AspNetCore", LogLevel.Warning);
        builder.Services.AddSingleton(TimeProvider.System);
        builder.Services.AddSingleton<AttemptTracker>();
        builder.Services.AddSingleton<ScenarioEndpoints>();

        var app = builder.Build();
        app.MapGet("/health", () => Results.Ok(new { status = "ok" }));
        app.Services.GetRequiredService<ScenarioEndpoints>().MapScenarios(app);
        app.Run();
    }
}
