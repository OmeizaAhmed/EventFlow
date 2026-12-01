namespace EventFlow.Application.Interfaces;

public interface IWebhookDestinationPolicy
{
    Uri ValidateUrl(string url);
}
