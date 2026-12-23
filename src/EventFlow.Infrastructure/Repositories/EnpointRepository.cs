using EventFlow.Domain.Exceptions;
using System.Collections.Generic;
using System.Text;
using EventFlow.Application.Interfaces;
using EventFlow.Application.DTOs;
using EventFlow.Domain.Entities;
using EventFlow.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using System.Linq;
using System.Threading.Tasks;

namespace EventFlow.Infrastructure.Repositories
{
    public class EndpointRepository : IEndpointRepository
    {
        private readonly EventFlowDbContext _dbContext;

        public EndpointRepository(EventFlowDbContext dbContext)
        {
            _dbContext = dbContext;
        }
        public async Task<WebhookEndpoint> CreateEndpointAsync(WebhookEndpoint endpoint)
        {
            _dbContext.WebhookEndpoints.Add(endpoint);
            await _dbContext.SaveChangesAsync();
            return endpoint;
        }
        public async Task<WebhookEndpoint?> GetEndpointByIdAsync(Guid endpointId)
        {
            return await _dbContext.WebhookEndpoints.FindAsync(endpointId);
        }
        private IQueryable<EndpointOutput> Metadata(Guid projectId, Guid? endpointId = null)
        {
            var rows = _dbContext.WebhookEndpoints.AsNoTracking().Where(e => e.ProjectId == projectId);
            if (endpointId.HasValue) rows = rows.Where(e => e.EndpointId == endpointId);
            return rows.Select(e => new EndpointOutput(e.EndpointId, e.ProjectId, e.Url, e.Description,
                e.IsActive, e.CreatedAt, endpointId.HasValue ? e.Deliveries.Any() : null));
        }

        public Task<EndpointOutput?> DetailAsync(Guid projectId, Guid endpointId) =>
            Metadata(projectId, endpointId).SingleOrDefaultAsync();

        public async Task<IEnumerable<EndpointOutput>> GetAllEndpointsAsync(Guid projectId) =>
            await Metadata(projectId).ToListAsync();

        public Task<List<Guid>> GetActiveEndpointIdsAsync(Guid projectId, string eventType, CancellationToken ct) =>
            _dbContext.EventSubscriptions.Where(s => s.ProjectId == projectId && s.EventType == eventType &&
                s.Endpoint.ProjectId == projectId && s.Endpoint.IsActive).Select(s => s.EndpointId).ToListAsync(ct);

        public async Task<WebhookEndpoint> UpdateEndpointAsync(WebhookEndpoint endpoint)
        {
            await _dbContext.SaveChangesAsync();
            return endpoint;
        }
        public async Task DeleteEndpointAsync(Guid endpointId)
        {
            var endpoint = await _dbContext.WebhookEndpoints.FindAsync(endpointId);
            if (endpoint != null)
            {
                if (await HasDeliveryHistoryAsync(endpointId))
                    throw ConflictException.EndpointHistory();

                _dbContext.WebhookEndpoints.Remove(endpoint);
                try { await _dbContext.SaveChangesAsync(); }
                catch (DbUpdateException ex) when (DatabaseConflicts.DeliveryReference(ex))
                {
                    throw ConflictException.EndpointHistory();
                }
            }
        }
        private Task<bool> HasDeliveryHistoryAsync(Guid endpointId) =>
            _dbContext.Deliveries.AnyAsync(d => d.EndpointId == endpointId);

        private async Task SaveSubscriptionAsync()
        {
            try { await _dbContext.SaveChangesAsync(); }
            catch (DbUpdateException ex) when (DatabaseConflicts.Unique(ex,
                "IX_EventSubscriptions_EndpointId_EventType", "EventSubscriptions.EndpointId, EventSubscriptions.EventType"))
            {
                throw ConflictException.DuplicateSubscription();
            }
        }

        public async Task<EventSubscription> CreateSubscriptionAsync(EventSubscription subscription)
        {
            _dbContext.EventSubscriptions.Add(subscription);
            await SaveSubscriptionAsync();
            return subscription;
        }
        public async Task<EventSubscription?> GetSubscriptionByIdAsync(Guid subscriptionId, Guid endpointId, Guid projectId)
        {
            return await _dbContext.EventSubscriptions.SingleOrDefaultAsync(s =>
                s.EventSubscriptionId == subscriptionId && s.ProjectId == projectId &&
                s.EndpointId == endpointId && s.Endpoint.ProjectId == projectId);
        }
        public async Task<IEnumerable<EventSubscription>> GetAllSubscriptionsAsync(Guid endpointId, Guid projectId)
        {
            return await _dbContext.EventSubscriptions.AsNoTracking()
                .Where(s => s.EndpointId == endpointId && s.ProjectId == projectId && s.Endpoint.ProjectId == projectId)
                .ToListAsync();
        }
        public async Task<EventSubscription> UpdateSubscriptionAsync(EventSubscription subscription)
        {
            await SaveSubscriptionAsync();
            return subscription;
        }
        public async Task DeleteSubscriptionAsync(Guid subscriptionId)
        {
            var subscription = await _dbContext.EventSubscriptions.FindAsync(subscriptionId);
            if (subscription != null)
            {
                _dbContext.EventSubscriptions.Remove(subscription);
                await _dbContext.SaveChangesAsync();
            }
        }
    }
}


