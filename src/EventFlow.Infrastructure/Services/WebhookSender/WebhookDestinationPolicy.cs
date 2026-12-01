using System.Net;
using System.Net.Sockets;
using EventFlow.Application.Interfaces;
using EventFlow.Domain.Entities;
using EventFlow.Domain.Exceptions;
using Microsoft.Extensions.Options;

namespace EventFlow.Infrastructure.Services;

internal sealed class WebhookDestinationPolicy(IOptions<WebhookSenderOptions> options) : IWebhookDestinationPolicy
{
    private static readonly IPNetwork[] BlockedIPv4 = ParseNetworks([
        "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8",
        "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24",
        "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24",
        "203.0.113.0/24", "224.0.0.0/3",
        "168.63.129.16/32" // Azure WireServer uses a public-looking address.
    ]);

    // IANA allocations to regional Internet registries. Exclude documentation space within them.
    private static readonly IPNetwork[] PublicIPv6 = ParseNetworks([
        "2001:200::/23", "2001:400::/23", "2001:600::/23", "2001:800::/22",
        "2001:c00::/23", "2001:e00::/23", "2001:1200::/23", "2001:1400::/22",
        "2001:1800::/23", "2001:1a00::/23", "2001:1c00::/22", "2001:2000::/19",
        "2001:4000::/23", "2001:4200::/23", "2001:4400::/23", "2001:4600::/23",
        "2001:4800::/23", "2001:4a00::/23", "2001:4c00::/23", "2001:5000::/20",
        "2001:8000::/19", "2001:a000::/20", "2001:b000::/20", "2003::/18",
        "2400::/12", "2410::/12", "2600::/12", "2610::/23", "2620::/23",
        "2630::/12", "2800::/12", "2a00::/12", "2a10::/12", "2c00::/12"
    ]);
    private static readonly IPNetwork DocumentationIPv6 = IPNetwork.Parse("2001:db8::/32");

    private static readonly string[] BlockedSuffixes =
        ["localhost", "local", "internal", "home.arpa", "onion", "metadata.google", "instance-data.ec2"];
    private readonly IPNetwork[] _blockedNetworks = ParseNetworks(options.Value.BlockedNetworks);
    private readonly string[] _blockedSuffixes = [.. BlockedSuffixes, .. options.Value.BlockedHostSuffixes];

    public Uri ValidateUrl(string url)
    {
        var uri = WebhookEndpoint.ParseUrl(url);
        string host;
        try
        {
            host = uri.IdnHost;
        }
        catch (UriFormatException)
        {
            throw new ValidationException("Webhook endpoint URL contains an invalid hostname.");
        }

        if (TryParseAddress(host, out var address) ? !IsPublic(address!) : !IsAllowedHostname(host))
            throw new ValidationException("Webhook endpoint must use a permitted public destination.");

        return uri;
    }

    internal bool IsAllowedHostname(string host)
    {
        host = host.TrimEnd('.');
        return host.Contains('.') && IsDnsName(host) &&
            !_blockedSuffixes.Any(suffix => host.Equals(suffix, StringComparison.OrdinalIgnoreCase) ||
                host.EndsWith("." + suffix, StringComparison.OrdinalIgnoreCase));
    }

    internal bool IsPublic(IPAddress address)
    {
        address = Normalize(address);
        var isPublic = address.AddressFamily switch
        {
            AddressFamily.InterNetwork => !BlockedIPv4.Any(network => network.Contains(address)),
            AddressFamily.InterNetworkV6 => address.ScopeId == 0 && !DocumentationIPv6.Contains(address) &&
                PublicIPv6.Any(network => network.Contains(address)),
            _ => false
        };
        return isPublic && !_blockedNetworks.Any(network => network.Contains(address));
    }

    internal static bool TryParseAddress(string host, out IPAddress? address) =>
        IPAddress.TryParse(host.AsSpan().TrimEnd('.').Trim("[]"), out address);

    internal static IPAddress Normalize(IPAddress address) =>
        address.IsIPv4MappedToIPv6 ? address.MapToIPv4() : address;

    internal static bool IsBlockedNetworkSettingValid(string network) =>
        IPNetwork.TryParse(network, out var parsed) && !parsed.BaseAddress.IsIPv4MappedToIPv6;

    internal static bool IsDnsName(string name) =>
        name is { Length: > 0 and <= 253 } && name.Split('.').All(label =>
            label.Length is > 0 and <= 63 && char.IsAsciiLetterOrDigit(label[0]) &&
            char.IsAsciiLetterOrDigit(label[^1]) && label.All(c => char.IsAsciiLetterOrDigit(c) || c == '-'));

    private static IPNetwork[] ParseNetworks(string[] networks) =>
        Array.ConvertAll(networks, IPNetwork.Parse);
}
