using Microsoft.Extensions.DependencyInjection;
using EventFlow.Application.Interfaces;
using EventFlow.Application.Services;

namespace EventFlow.Application;
public static class DependencyInjection
{
    public static IServiceCollection AddApplicationServices(this IServiceCollection services)
    {
        services.AddScoped<IAuthService, AuthService>();
        services.AddScoped<IProjectService, ProjectService>();
        services.AddScoped<IEndpointService, EndpointService>();
        services.AddScoped<IEventService, EventService>();
        services.AddScoped<DashboardService>();
        services.AddScoped<DeliveryInspectionService>();
        services.AddScoped<RecoveryService>();
        return services;
    }
}
