using System.IO.Pipelines;
using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using EventFlow.Application.DTOs;
using EventFlow.Application.Interfaces;
using EventFlow.Infrastructure;
using EventFlow.Infrastructure.Services;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace EventFlow.Tests;

public class WebhookTransportTests
{
    internal static readonly WebhookSendRequest Request = new(
        Guid.NewGuid(), Guid.NewGuid(), "orders.created", "https://receiver.example:8443/hook?token=abc",
        """{"name":"test"}""", "signing-secret");

    [Theory]
    [InlineData("0.1.2.3")]
    [InlineData("127.0.0.2")]
    [InlineData("10.0.0.1")]
    [InlineData("172.16.0.1")]
    [InlineData("192.168.0.1")]
    [InlineData("100.100.100.200")]
    [InlineData("169.254.169.254")]
    [InlineData("168.63.129.16")]
    [InlineData("192.0.2.1")]
    [InlineData("198.18.0.1")]
    [InlineData("224.0.0.1")]
    [InlineData("255.255.255.255")]
    [InlineData("::")]
    [InlineData("::1")]
    [InlineData("fd00:ec2::254")]
    [InlineData("fe80::1")]
    [InlineData("ff02::1")]
    [InlineData("::ffff:127.0.0.1")]
    [InlineData("64:ff9b::a00:1")]
    [InlineData("2002::1")]
    [InlineData("2001:db8::1")]
    [InlineData("3fff::1")]
    [InlineData("3000::1")]
    public async Task RegisteredClient_MixedDnsAnswersRejectBeforeConnecting(string prohibited)
    {
        var hosts = new List<string>();
        var connectCalls = 0;
        var services = new ServiceCollection();
        services.AddSingleton<WebhookDnsResolver>((host, _) =>
        {
            hosts.Add(host);
            return Task.FromResult(new[] { IPAddress.Parse("8.8.8.8"), IPAddress.Parse(prohibited) });
        });
        services.AddSingleton<WebhookSocketConnector>((_, _) =>
        {
            connectCalls++;
            throw new InvalidOperationException("Must not open a connection");
        });
        services.AddEventFlowInfrastructure(new ConfigurationBuilder().Build());
        using var provider = services.BuildServiceProvider();

        var result = await provider.GetRequiredService<IWebhookSender>().SendAsync(Request);

        Assert.Equal(WebhookSendOutcome.PermanentFailure, result.Outcome);
        Assert.Null(result.StatusCode);
        Assert.Contains("prohibited destination", result.ErrorMessage);
        Assert.Equal("receiver.example", Assert.Single(hosts));
        Assert.Equal(0, connectCalls);
    }

    [Theory]
    [InlineData("https://127.1/hook")]
    [InlineData("https://127.0.0.1./hook")]
    [InlineData("https://[::ffff:127.0.0.1]/hook")]
    [InlineData("https://receiver.intranet.example./hook")]
    [InlineData("https://8.8.8.8/hook")]
    [InlineData("https://[2606:4700::1111]/hook")]
    public async Task SavedUrlPrecheck_RejectsBlockedLiteralOrSuffixBeforeDns(string url)
    {
        var options = new WebhookSenderOptions
        {
            BlockedNetworks = ["8.8.8.0/24", "2606:4700::/32"],
            BlockedHostSuffixes = ["intranet.example"]
        };
        using var handler = Handler((_, _) => throw new InvalidOperationException("Must not resolve"),
            (_, _) => throw new InvalidOperationException("Must not connect"), options);
        using var client = new HttpClient(handler);

        var result = await Sender(client, settings: options).SendAsync(Request with { Url = url });

        Assert.Equal(WebhookSendOutcome.PermanentFailure, result.Outcome);
        Assert.Contains("permitted public destination", result.ErrorMessage);
    }

    [Fact]
    public async Task ConnectionPolicy_RejectsConfiguredNetworkAfterDns()
    {
        var options = new WebhookSenderOptions { BlockedNetworks = ["8.8.8.0/24"] };
        using var handler = Handler((_, _) => Task.FromResult(new[] { IPAddress.Parse("::ffff:8.8.8.8") }),
            (_, _) => throw new InvalidOperationException("Must not connect"), options);
        using var client = new HttpClient(handler);

        var result = await Sender(client, settings: options).SendAsync(Request);

        Assert.Equal(WebhookSendOutcome.PermanentFailure, result.Outcome);
        Assert.Contains("prohibited destination", result.ErrorMessage);
    }

    [Theory]
    [InlineData("::ffff:8.8.8.8", "8.8.8.8", "200 OK", WebhookSendOutcome.Success)]
    [InlineData("2606:4700::1111", "2606:4700::1111", "307 Temporary Redirect", WebhookSendOutcome.PermanentFailure)]
    public async Task Connect_PinsValidatedAddressAndKeepsTlsHostWithoutFollowingRedirect(
        string dnsAnswer, string expectedAddress, string status, WebhookSendOutcome expected)
    {
        using var certificate = CreateCertificate("receiver.example");
        var hosts = new List<string>();
        var endpoints = new List<IPEndPoint>();
        var serverName = string.Empty;
        Task<string>? requestLine = null;
        using var handler = Handler(
            (host, _) =>
            {
                hosts.Add(host);
                return Task.FromResult(new[] { IPAddress.Parse(dnsAnswer) });
            },
            (endpoint, ct) =>
            {
                endpoints.Add(endpoint);
                var (clientStream, serverStream) = DuplexStream.CreatePair();
                requestLine = RespondAsync(serverStream, certificate, name => serverName = name, status, ct);
                return ValueTask.FromResult<Stream>(clientStream);
            });
        Assert.False(handler.UseProxy);
        var chainPolicy = Assert.IsType<X509ChainPolicy>(handler.SslOptions.CertificateChainPolicy);
        Assert.True(chainPolicy.DisableCertificateDownloads);
        Assert.Equal(X509RevocationMode.NoCheck, chainPolicy.RevocationMode);
        chainPolicy.TrustMode = X509ChainTrustMode.CustomRootTrust;
        chainPolicy.CustomTrustStore.Add(certificate);
        using var client = new HttpClient(handler);

        var result = await Sender(client).SendAsync(Request);

        Assert.NotNull(requestLine);
        Assert.Equal("POST /hook?token=abc HTTP/1.1", await requestLine);
        Assert.Equal(expected, result.Outcome);
        Assert.Equal(int.Parse(status[..3]), result.StatusCode);
        Assert.Equal("receiver.example", Assert.Single(hosts));
        Assert.Equal("receiver.example", serverName);
        Assert.Equal(new IPEndPoint(IPAddress.Parse(expectedAddress), 8443), Assert.Single(endpoints));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task DnsFailure_RemainsRetryable(bool emptyAnswer)
    {
        using var handler = Handler((_, _) => emptyAnswer ? Task.FromResult(Array.Empty<IPAddress>()) :
            Task.FromException<IPAddress[]>(new SocketException((int)SocketError.TryAgain)),
            (_, _) => throw new InvalidOperationException("Must not connect"));
        using var client = new HttpClient(handler);

        Assert.Equal(WebhookSendOutcome.RetryableFailure, (await Sender(client).SendAsync(Request)).Outcome);
    }

    [Fact]
    public async Task RegisteredClient_DoesNotLogQueryOrRawConnectionError()
    {
        const string secretQuery = "token=abc";
        using var logs = new RecordingLogger();
        var services = new ServiceCollection();
        services.AddLogging(builder => builder.AddProvider(logs));
        services.AddSingleton<WebhookDnsResolver>((_, _) => Task.FromResult(new[] { IPAddress.Parse("8.8.8.8") }));
        services.AddSingleton<WebhookSocketConnector>((_, _) => throw new IOException($"Internal error for {Request.Url}"));
        services.AddEventFlowInfrastructure(new ConfigurationBuilder().Build());
        using var provider = services.BuildServiceProvider();

        var result = await provider.GetRequiredService<IWebhookSender>().SendAsync(Request);

        Assert.Equal(WebhookSendOutcome.RetryableFailure, result.Outcome);
        Assert.DoesNotContain(secretQuery, result.ErrorMessage);
        Assert.Contains(logs.Messages, message => message.Contains("receiver.example", StringComparison.Ordinal));
        Assert.DoesNotContain(logs.Messages, message => message.Contains(secretQuery, StringComparison.Ordinal));
    }

    internal static SocketsHttpHandler Handler(WebhookDnsResolver resolve, WebhookSocketConnector connect,
        WebhookSenderOptions? settings = null) =>
        new WebhookTransport(new WebhookDestinationPolicy(Options.Create(settings ?? new())), resolve, connect)
            .CreateHandler();

    internal static WebhookSender Sender(HttpClient client, TimeProvider? time = null, WebhookSenderOptions? settings = null)
    {
        var options = Options.Create(settings ?? new());
        return new WebhookSender(client, new WebhookSignatureGenerator(), new WebhookDestinationPolicy(options),
            options, time ?? TimeProvider.System, NullLogger<WebhookSender>.Instance);
    }

    private static X509Certificate2 CreateCertificate(string host)
    {
        using var key = RSA.Create(2048);
        var request = new CertificateRequest($"CN={host}", key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        var san = new SubjectAlternativeNameBuilder();
        san.AddDnsName(host);
        request.CertificateExtensions.Add(san.Build());
        request.CertificateExtensions.Add(new X509BasicConstraintsExtension(true, false, 0, true));
        using var certificate = request.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-1), DateTimeOffset.UtcNow.AddDays(1));
        return X509CertificateLoader.LoadPkcs12(certificate.Export(X509ContentType.Pkcs12), null);
    }

    private static async Task<string> RespondAsync(Stream stream, X509Certificate2 certificate,
        Action<string> captureServerName, string status, CancellationToken ct)
    {
        await using var tls = new SslStream(stream);
        await tls.AuthenticateAsServerAsync(new SslServerAuthenticationOptions
        {
            ServerCertificateSelectionCallback = (_, name) =>
            {
                captureServerName(name ?? string.Empty);
                return certificate;
            }
        }, ct);

        using var reader = new StreamReader(tls, Encoding.ASCII, leaveOpen: true);
        var requestLine = await reader.ReadLineAsync(ct);
        var contentLength = 0;
        while (await reader.ReadLineAsync(ct) is { Length: > 0 } header)
        {
            const string prefix = "Content-Length: ";
            if (header.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                contentLength = int.Parse(header.AsSpan(prefix.Length));
        }
        if (await reader.ReadBlockAsync(new char[contentLength], ct) != contentLength)
            throw new EndOfStreamException();
        var response = $"HTTP/1.1 {status}\r\nLocation: https://elsewhere.example/hook\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        await tls.WriteAsync(Encoding.ASCII.GetBytes(response), ct);
        return requestLine!;
    }

    private sealed class DuplexStream(Stream input, Stream output) : Stream
    {
        internal static (DuplexStream, DuplexStream) CreatePair()
        {
            var requests = new Pipe();
            var responses = new Pipe();
            return (new(responses.Reader.AsStream(), requests.Writer.AsStream()),
                new(requests.Reader.AsStream(), responses.Writer.AsStream()));
        }

        public override bool CanRead => true;
        public override bool CanWrite => true;
        public override bool CanSeek => false;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Flush() => output.Flush();
        public override Task FlushAsync(CancellationToken ct) => output.FlushAsync(ct);
        public override int Read(byte[] buffer, int offset, int count) => input.Read(buffer, offset, count);
        public override void Write(byte[] buffer, int offset, int count) => output.Write(buffer, offset, count);
        public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken ct = default) =>
            input.ReadAsync(buffer, ct);
        public override ValueTask WriteAsync(ReadOnlyMemory<byte> buffer, CancellationToken ct = default) =>
            output.WriteAsync(buffer, ct);

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                input.Dispose();
                output.Dispose();
            }
            base.Dispose(disposing);
        }
    }

    private sealed class RecordingLogger : ILoggerProvider, ILogger
    {
        public List<string> Messages { get; } = [];
        public ILogger CreateLogger(string categoryName) => this;
        public bool IsEnabled(LogLevel logLevel) => true;
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception,
            Func<TState, Exception?, string> formatter) =>
            Messages.Add(formatter(state, exception) + exception);
        public void Dispose() { }
    }
}
