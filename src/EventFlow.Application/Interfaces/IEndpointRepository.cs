using System;
using System.Collections.Generic;
using System.Text;
using EventFlow.Domain.Entities;
using EventFlow.Application.DTOs;

namespace EventFlow.Application.Interfaces
{
    public interface IEndpointRepository
    {
        Task<WebhookEndpoint> CreateEndpointAsync(WebhookEndpoint endpoint);
        Task<WebhookEndpoint?> GetEndpointByIdAsync(Guid endpointId);
        Task<List<Guid>> GetActiveEndpointIdsAsync(Guid projectId, string eventType, CancellationToken ct);
        Task<IEnumerable<EndpointOutput>> GetAllEndpointsAsync(Guid projectId);
        Task<WebhookEndpoint> UpdateEndpointAsync(WebhookEndpoint endpoint);
        Task<EndpointOutput?> DetailAsync(Guid projectId, Guid endpointId);
        Task DeleteEndpointAsync(Guid endpointId);

        // Additional methods for managing event subscriptions
        Task<EventSubscription> CreateSubscriptionAsync(EventSubscription subscription);
        Task<EventSubscription?> GetSubscriptionByIdAsync(Guid subscriptionId, Guid endpointId, Guid projectId);
        Task<IEnumerable<EventSubscription>> GetAllSubscriptionsAsync(Guid endpointId, Guid projectId);
        Task<EventSubscription> UpdateSubscriptionAsync(EventSubscription subscription);
        Task DeleteSubscriptionAsync(Guid subscriptionId);
    }
}
