namespace EventFlow.Domain.Entities;
using EventFlow.Domain.Exceptions;
using EventFlow.Domain.ValueObject;
public class WebhookEndpoint
{
    public Guid EndpointId { get; private set; }
    public Guid ProjectId { get; private set; }
    public Project Project { get; private set; } = null!;
    public string Url { get; private set; } = string.Empty;
    public SigningSecret SigningSecret { get; private set; } = null!;
    public string Description { get; private set; } = string.Empty;
    public bool IsActive { get; private set; }
    public DateTime CreatedAt { get; private set; }

    private readonly List<EventSubscription> _subscriptions = new();
    public IReadOnlyCollection<EventSubscription> Subscriptions => _subscriptions.AsReadOnly();

    private readonly List<Delivery> _deliveries = new();
    public IReadOnlyCollection<Delivery> Deliveries => _deliveries.AsReadOnly();

    private WebhookEndpoint() { } // EF Core

    internal static WebhookEndpoint Create(Guid projectId, string url, SigningSecret signingSecret, string description)
    {
        ParseUrl(url);

        return new WebhookEndpoint
        {
            EndpointId = Guid.NewGuid(),
            ProjectId = projectId,
            Url = url,
            SigningSecret = signingSecret,
            Description = description,
            IsActive = true,
            CreatedAt = DateTime.UtcNow
        };
    }

    public static Uri ParseUrl(string url)
    {
        const string scheme = "https://";
        if (!Uri.TryCreate(url, UriKind.Absolute, out var parsed) ||
            !url.StartsWith(scheme, StringComparison.OrdinalIgnoreCase) ||
            !parsed.IsWellFormedOriginalString() ||
            parsed.HostNameType is not (UriHostNameType.Dns or UriHostNameType.IPv4 or UriHostNameType.IPv6) ||
            parsed.Port is <= 0)
        {
            throw new ValidationException("Webhook endpoint URL must be a valid absolute HTTPS URL.");
        }

        var authority = url.AsSpan(scheme.Length);
        var authorityEnd = authority.IndexOfAny('/', '?', '#');
        if (authorityEnd >= 0)
            authority = authority[..authorityEnd];
        if (authority.Contains('@'))
            throw new ValidationException("Webhook endpoint URL must not contain credentials.");
        if (authority.Contains('%'))
            throw new ValidationException("Webhook endpoint URL must not contain an escaped host or an IPv6 zone identifier.");

        return parsed;
    }

    public EventSubscription Subscribe(string eventType)
    {
        if (!IsActive)
            throw new ValidationException("Cannot subscribe an inactive endpoint");

        if (_subscriptions.Any(s => s.EventType == eventType))
            throw new ValidationException($"Endpoint is already subscribed to {eventType}");

        var subscription = new EventSubscription(EndpointId, ProjectId, eventType);
        _subscriptions.Add(subscription);
        return subscription;
    }

    public void Unsubscribe(string eventType)
    {
        var sub = _subscriptions.FirstOrDefault(s => s.EventType == eventType)
                   ?? throw new ValidationException($"Endpoint is not subscribed to {eventType}");
        _subscriptions.Remove(sub);
    }

    public void Deactivate() 
    {
        if (!IsActive)
            throw new ValidationException("Endpoint is already inactive");

        IsActive = false;
    }

    public void Activate()
    {
        if (IsActive)
            throw new ValidationException("Endpoint is already active");
        IsActive = true;
    }
    public WebhookEndpoint Update(string url, string description)
    {
        if (!string.IsNullOrWhiteSpace(url))
        {
            ParseUrl(url);
            Url = url;
        }
        if (!string.IsNullOrWhiteSpace(description))
        {
            Description = description;
        }
        return this;
    }
}
