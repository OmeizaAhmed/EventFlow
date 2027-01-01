using EventFlow.Application.Interfaces;
using EventFlow.Application.Notifications;
using EventFlow.Domain.Interfaces;
using EventFlow.Infrastructure.Authentication;
using EventFlow.Infrastructure.Identity;
using EventFlow.Infrastructure.Persistence;
using EventFlow.Infrastructure.Repositories;
using EventFlow.Infrastructure.Services;
using Hangfire;
using Hangfire.PostgreSql;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using System.Net;
using System.Security.Claims;

namespace EventFlow.Infrastructure;
public static class DependencyInjection
{
    public static IServiceCollection AddEventFlowInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        // Register your infrastructure services here
        // DB Context
        services.AddDbContext<EventFlowDbContext>(options =>
            options.UseNpgsql(configuration.GetConnectionString("DefaultConnection")));

        // Data protection
        // environment is windows, use DPAPI to protect keys, otherwise use a different key protection mechanism
        if(OperatingSystem.IsWindows())
        {
            services.AddDataProtection()
                .SetApplicationName("EventFlow.Development")
                .ProtectKeysWithDpapi();
        }
        else
        {
            throw new NotImplementedException("Data protection is not implemented for this operating system.");
        }
        

        services.AddIdentity<ApplicationUser, IdentityRole<Guid>>(options =>
        {
            options.Password.RequireDigit = true;
            options.Password.RequireLowercase = true;
            options.Password.RequireUppercase = true;
            options.Password.RequireNonAlphanumeric = true;
            options.Password.RequiredLength = 8;

            options.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(5);
            options.Lockout.MaxFailedAccessAttempts = 5;
            options.Lockout.AllowedForNewUsers = true;
        })
            .AddEntityFrameworkStores<EventFlowDbContext>();
        // Repositories 
        services.AddScoped<IUserRepository, UserRepository>();
        services.AddScoped<IIdentityRepository, IdentityRepository>();
        services.AddScoped<ITokenService, TokenService>();
        services.AddScoped<IRefreshRepository, RefreshRepository>();
        services.AddScoped<IProjectRepository, ProjectRepository>();
        services.AddScoped<IEndpointRepository, EndpointRepository>();
        services.AddScoped<IEventRepository, EventRepository>();
        services.AddScoped<DeliveryRepository>();
        services.AddScoped<IDeliveryRepository>(provider => provider.GetRequiredService<DeliveryRepository>());
        services.AddScoped<IDashboardRepository, DashboardRepository>();
        services.AddScoped<IDeliveryInspectionRepository, DeliveryInspectionRepository>();
        services.AddScoped<RecoveryRepository>();
        services.AddScoped<IRecoveryRepository>(sp => sp.GetRequiredService<RecoveryRepository>());

        // Services
        services.AddSingleton<IApiKeyService, ApiKeyService>();
        services.AddScoped<ISigningKeyService, SigningKeyService>();
        services.TryAddSingleton<TimeProvider>(TimeProvider.System);
        services.AddSingleton<IWebhookSignatureGenerator, WebhookSignatureGenerator>();
        services.AddOptions<WebhookSenderOptions>()
            .Bind(configuration.GetSection(WebhookSenderOptions.SectionName))
            .Validate(options => options.Timeout > TimeSpan.Zero &&
                options.Timeout.TotalMilliseconds <= uint.MaxValue - 1,
                "WebhookSender:Timeout must be positive and within the supported timer range.")
            .Validate(options => options.MaxResponseBodyBytes >= 0,
                "WebhookSender:MaxResponseBodyBytes must be non-negative.")
            .Validate(options => options.BlockedNetworks.All(WebhookDestinationPolicy.IsBlockedNetworkSettingValid),
                "WebhookSender:BlockedNetworks must contain IPv4 or IPv6 CIDRs. Use IPv4 CIDRs for mapped addresses.")
            .Validate(options => options.BlockedHostSuffixes.All(WebhookDestinationPolicy.IsDnsName),
                "WebhookSender:BlockedHostSuffixes must contain ASCII DNS names without leading or trailing dots.")
            .Validate(options =>
            {
                using var request = new HttpRequestMessage();
                return !string.IsNullOrWhiteSpace(options.UserAgent) &&
                    request.Headers.UserAgent.TryParseAdd(options.UserAgent);
            }, "WebhookSender:UserAgent must be a valid, non-empty User-Agent header.")
            .ValidateOnStart();
        services.AddSingleton<WebhookDestinationPolicy>();
        services.AddSingleton<IWebhookDestinationPolicy>(provider => provider.GetRequiredService<WebhookDestinationPolicy>());
        services.TryAddSingleton<WebhookDnsResolver>((host, ct) => Dns.GetHostAddressesAsync(host, ct));
        services.TryAddSingleton<WebhookSocketConnector>(WebhookTransport.OpenSocketAsync);
        services.AddSingleton<WebhookTransport>();
        services.AddHttpClient<IWebhookSender, WebhookSender>(client =>
            client.Timeout = Timeout.InfiniteTimeSpan)
            .ConfigurePrimaryHttpMessageHandler(provider => provider.GetRequiredService<WebhookTransport>().CreateHandler())
            .RemoveAllLoggers();

        services.AddOptions<DeliveryProcessingOptions>()
            .Bind(configuration.GetSection(DeliveryProcessingOptions.SectionName))
            .Validate(options => options.BulkReplay.ProjectIds.All(id => id != Guid.Empty),
                "DeliveryProcessing:BulkReplay:ProjectIds must contain nonempty project IDs.")
            .Validate(options => options.WorkerCount is >= 1 and <= 64,
                "DeliveryProcessing:WorkerCount must be between 1 and 64.")
            .Validate(options => options.ReplayWorkerCount is >= 1 and <= 16 &&
                options.ReplayEndpointAttemptsPerSecond is >= 1 and <= 20 &&
                options.ReplayEndpointOutstanding is >= 1 and <= 1000, "Invalid replay worker limits.")
            .Validate(options => options.PollInterval > TimeSpan.Zero && options.PollInterval <= TimeSpan.FromHours(1),
                "DeliveryProcessing:PollInterval must be positive and at most one hour.")
            .Validate(options => options.LeaseDuration > TimeSpan.Zero && options.LeaseDuration <= TimeSpan.FromDays(1),
                "DeliveryProcessing:LeaseDuration must be positive and at most one day.")
            .Validate<Microsoft.Extensions.Options.IOptions<WebhookSenderOptions>>((options, sender) =>
                options.LeaseDuration > sender.Value.Timeout + TimeSpan.FromSeconds(10),
                "DeliveryProcessing:LeaseDuration must exceed WebhookSender:Timeout by more than ten seconds.")
            .Validate(options => options.MaxAttempts is >= 1 and <= 100,
                "DeliveryProcessing:MaxAttempts must be between 1 and 100.")
            .Validate(options => options.InitialRetryDelay > TimeSpan.Zero &&
                options.MaxRetryDelay >= options.InitialRetryDelay && options.MaxRetryDelay <= TimeSpan.FromDays(30),
                "DeliveryProcessing retry delays must be positive, ordered, and at most thirty days.")
            .ValidateOnStart();
        services.AddScoped<DeliveryProcessor>();
        services.AddScoped<IDeliveryProcessor>(provider => provider.GetRequiredService<DeliveryProcessor>());

        services.AddOptions<NotificationOptions>()
            .Bind(configuration.GetSection(NotificationOptions.SectionName))
            .Validate(options => !options.Enabled ||
                (options.Smtp is { } smtp &&
                 !string.IsNullOrWhiteSpace(smtp.Host) &&
                 smtp.Port is >= 1 and <= 65535 &&
                 MimeKit.MailboxAddress.TryParse(smtp.FromAddress, out _) &&
                 (string.IsNullOrWhiteSpace(smtp.Username) == string.IsNullOrWhiteSpace(smtp.Password))),
                "Enabled notifications require an SMTP host, valid port and sender address, and paired credentials when authenticating.")
            .ValidateOnStart();
        services.AddScoped<NotificationOutbox>();
        services.AddScoped<INotificationPublisher>(provider => provider.GetRequiredService<NotificationOutbox>());
        services.AddScoped<NotificationJobs>();
        services.AddSingleton<IEmailSender, SmtpEmailSender>();
        services.AddNotificationHandler<DeliveryFailedNotification, DeliveryFailureEmailHandler>();
        services.AddNotificationHandler<ProjectInvitationCreated, ProjectInvitationEmailHandler>();

        services.AddHangfire((provider, hangfire) =>
        {
            var settings = provider.GetRequiredService<IOptions<DeliveryProcessingOptions>>().Value;
            var connectionString = provider.GetRequiredService<IConfiguration>().GetConnectionString("DefaultConnection")
                ?? throw new InvalidOperationException("ConnectionStrings:DefaultConnection is required for Hangfire.");

            hangfire.SetDataCompatibilityLevel(CompatibilityLevel.Version_180)
                .UseSimpleAssemblyNameTypeSerializer()
                .UseRecommendedSerializerSettings()
                .UsePostgreSqlStorage(storage => storage.UseNpgsqlConnection(connectionString),
                    new PostgreSqlStorageOptions { QueuePollInterval = settings.PollInterval });
        });
        services.AddSingleton(provider => new DeliveryJobScheduler(
            () => provider.GetRequiredService<IOptions<DeliveryProcessingOptions>>().Value.Enabled
                ? provider.GetRequiredService<IBackgroundJobClient>()
                : null,
            provider.GetRequiredService<ILogger<DeliveryJobScheduler>>()));
        services.AddScoped<DeliveryJobs>();
        services.AddScoped<ReplayJobs>();
        services.AddScoped<ReplayCoordinator>();
        services.AddHostedService<DeliveryJobHost>();
        

        // Authentication and Authorization

        services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(JwtBearerDefaults.AuthenticationScheme, options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ValidIssuer = configuration["JwtSettings:Issuer"],
            ValidAudience = configuration["JwtSettings:Audience"],
            IssuerSigningKey = new SymmetricSecurityKey(System.Text.Encoding.UTF8.GetBytes(configuration["JwtSettings:SecretKey"] ?? throw new InvalidOperationException("JwtSettings:SecretKey is not configured"))),
            ClockSkew = TimeSpan.Zero // Optional: Set clock skew to zero to prevent token expiration issues

        };
    }).AddScheme<AuthenticationSchemeOptions, ApiKeyAuthenticationHandler>(
                ApiKeyDefaults.Scheme, _ => { });

        services.AddAuthorization(options =>
        {
            options.DefaultPolicy = new AuthorizationPolicyBuilder(
                    JwtBearerDefaults.AuthenticationScheme)
                .RequireAuthenticatedUser()
                .Build();

            options.AddPolicy("ValidUserId", policy =>
            {
                policy.Combine(options.DefaultPolicy);

                policy.RequireAssertion(context =>
                {
                    var userId = context.User
                        .FindFirst(ClaimTypes.NameIdentifier)?.Value;

                    return Guid.TryParse(userId, out _);
                });
            });

            options.AddPolicy(ApiKeyDefaults.AnyKeyPolicy, policy => policy
                .AddAuthenticationSchemes(ApiKeyDefaults.Scheme)
                .RequireAuthenticatedUser());
            // Live keys only
            options.AddPolicy(ApiKeyDefaults.LiveKeyPolicy, policy => policy
                .AddAuthenticationSchemes(ApiKeyDefaults.Scheme)
                .RequireAuthenticatedUser()
                .RequireClaim(ApiKeyDefaults.EnvironmentClaim, "live"));
        });


        return services;
    }
}
