using System.Net;
using System.Net.Sockets;
using System.Runtime.ExceptionServices;
using System.Security.Cryptography.X509Certificates;

namespace EventFlow.Infrastructure.Services;

internal delegate Task<IPAddress[]> WebhookDnsResolver(string host, CancellationToken cancellationToken);
internal delegate ValueTask<Stream> WebhookSocketConnector(IPEndPoint endpoint, CancellationToken cancellationToken);

internal sealed class WebhookTransport(
    WebhookDestinationPolicy policy,
    WebhookDnsResolver resolve,
    WebhookSocketConnector connect)
{
    internal SocketsHttpHandler CreateHandler() => new()
    {
        AllowAutoRedirect = false,
        UseProxy = false,
        UseCookies = false,
        PooledConnectionLifetime = TimeSpan.FromMinutes(5),
        SslOptions =
        {
            // Certificate-supplied URLs must not trigger requests outside the checked socket path.
            CertificateChainPolicy = new X509ChainPolicy
            {
                DisableCertificateDownloads = true,
                RevocationMode = X509RevocationMode.NoCheck
            }
        },
        ConnectCallback = ConnectAsync
    };

    private async ValueTask<Stream> ConnectAsync(SocketsHttpConnectionContext context, CancellationToken ct)
    {
        var host = context.DnsEndPoint.Host;
        IPAddress[] addresses;
        if (WebhookDestinationPolicy.TryParseAddress(host, out var literal))
        {
            addresses = [literal!];
        }
        else
        {
            if (!policy.IsAllowedHostname(host))
                throw new WebhookDestinationRejectedException();

            addresses = await resolve(host, ct);
        }

        var candidates = addresses.Select(WebhookDestinationPolicy.Normalize).Distinct().ToArray();
        if (candidates.Any(address => !policy.IsPublic(address)))
            throw new WebhookDestinationRejectedException();

        // Return a raw stream. SocketsHttpHandler performs TLS using the request hostname.
        SocketException? lastError = null;
        foreach (var address in candidates)
        {
            ct.ThrowIfCancellationRequested();
            try
            {
                return await connect(new IPEndPoint(address, context.DnsEndPoint.Port), ct);
            }
            catch (SocketException ex)
            {
                lastError = ex;
            }
        }

        ct.ThrowIfCancellationRequested();
        if (lastError is not null)
            ExceptionDispatchInfo.Throw(lastError);
        throw new SocketException((int)SocketError.HostNotFound);
    }

    internal static async ValueTask<Stream> OpenSocketAsync(IPEndPoint endpoint, CancellationToken ct)
    {
        var socket = new Socket(endpoint.AddressFamily, SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
        try
        {
            await socket.ConnectAsync(endpoint, ct);
            return new NetworkStream(socket, ownsSocket: true);
        }
        catch
        {
            socket.Dispose();
            throw;
        }
    }
}

internal sealed class WebhookDestinationRejectedException()
    : Exception("Webhook endpoint resolved to a prohibited destination.");
