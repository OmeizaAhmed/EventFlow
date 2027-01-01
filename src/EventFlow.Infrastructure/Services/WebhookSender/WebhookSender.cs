using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using System.Diagnostics;
using System.Net;
using System.Buffers;
using System.Globalization;
using System.Text;
using EventFlow.Application.Interfaces;
using EventFlow.Application.DTOs;
using EventFlow.Domain.Exceptions;
using DeliveryFailureKind = EventFlow.Domain.Enums.DeliveryFailureKind;

namespace EventFlow.Infrastructure.Services;


public sealed class WebhookSender : IWebhookSender
{
    private readonly HttpClient _http;
    private readonly IWebhookSignatureGenerator _signer;
    private readonly IWebhookDestinationPolicy _destinations;
    private readonly WebhookSenderOptions _options;
    private readonly TimeProvider _time;
    private readonly ILogger<WebhookSender> _logger;

    public WebhookSender(
        HttpClient http,
        IWebhookSignatureGenerator signer,
        IWebhookDestinationPolicy destinations,
        IOptions<WebhookSenderOptions> options,
        TimeProvider time,
        ILogger<WebhookSender> logger)
    {
        _http = http;
        _signer = signer;
        _destinations = destinations;
        _options = options.Value;
        _time = time;
        _logger = logger;
    }

    public async Task<WebhookSendResult> SendAsync(WebhookSendRequest request, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        ct.ThrowIfCancellationRequested();

        var attemptedAt = _time.GetUtcNow();
        var started = Stopwatch.GetTimestamp();
        TimeSpan Elapsed() => Stopwatch.GetElapsedTime(started);

        Uri uri;
        try
        {
            uri = _destinations.ValidateUrl(request.Url);
        }
        catch (ValidationException ex)
        {
            _logger.LogWarning("Webhook delivery {DeliveryId} rejected by the destination policy", request.DeliveryId);
            return new WebhookSendResult(WebhookSendOutcome.PermanentFailure, null, null,
                ex.Message, Elapsed(), attemptedAt, null, DeliveryFailureKind.DestinationRejected);
        }

        ArgumentNullException.ThrowIfNull(request.Payload);
        ArgumentException.ThrowIfNullOrWhiteSpace(request.Secret);
        ArgumentException.ThrowIfNullOrWhiteSpace(request.EventType);

        var timestamp = attemptedAt.ToUnixTimeSeconds();
        var timestampHeader = timestamp.ToString(CultureInfo.InvariantCulture);
        var signature = _signer.Sign(request.Secret, timestamp, request.Payload);

        using var message = new HttpRequestMessage(HttpMethod.Post, uri)
        {
            // Keep delivery on the TCP connection callback even if client defaults change.
            Version = HttpVersion.Version11,
            VersionPolicy = HttpVersionPolicy.RequestVersionExact,
            Content = new StringContent(request.Payload, Encoding.UTF8, "application/json")
        };
        message.Headers.UserAgent.ParseAdd(_options.UserAgent);
        message.Headers.Add("EventFlow-Delivery-Id", request.DeliveryId.ToString());
        message.Headers.Add("EventFlow-Event-Id", request.EventId.ToString());
        message.Headers.Add("EventFlow-Event-Type", request.EventType);
        message.Headers.Add("EventFlow-Timestamp", timestampHeader);
        message.Headers.Add("EventFlow-Signature", $"t={timestampHeader},v1={signature}");

        using var attemptTimeout = new CancellationTokenSource(_options.Timeout, _time);
        using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct, attemptTimeout.Token);

        try
        {
            using var response = await _http.SendAsync(
                message, HttpCompletionOption.ResponseHeadersRead, timeoutCts.Token);

            var body = await ReadTruncatedAsync(response.Content, timeoutCts.Token);
            var status = (int)response.StatusCode;
            var outcome = Classify(response.StatusCode);

            TimeSpan? retryAfter = null;
            var ra = response.Headers.RetryAfter;
            if (ra?.Delta is { } delta) retryAfter = delta;
            else if (ra?.Date is { } date) retryAfter = date - _time.GetUtcNow();
            if (retryAfter < TimeSpan.Zero) retryAfter = TimeSpan.Zero;

            _logger.LogInformation(
                "Webhook delivery {DeliveryId} to {Host} -> {Status} ({Outcome}) in {Ms}ms",
                request.DeliveryId, uri.Host, status, outcome, (int)Elapsed().TotalMilliseconds);

            return new WebhookSendResult(outcome, status, body,
                outcome == WebhookSendOutcome.Success ? null : $"Endpoint responded with HTTP {status}.",
                Elapsed(), attemptedAt, retryAfter);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            // Our own timeout fired, not the caller cancelling.
            _logger.LogWarning("Webhook delivery {DeliveryId} to {Host} timed out after {Timeout}",
                request.DeliveryId, uri.Host, _options.Timeout);
            return new WebhookSendResult(WebhookSendOutcome.RetryableFailure, null, null,
                $"Request timed out after {_options.Timeout.TotalSeconds:0.#}s.", Elapsed(), attemptedAt, null,
                DeliveryFailureKind.Timeout);
        }
        catch (HttpRequestException ex) when (ex.InnerException is WebhookDestinationRejectedException)
        {
            ct.ThrowIfCancellationRequested();
            _logger.LogWarning("Webhook delivery {DeliveryId} to {Host} rejected by the destination policy",
                request.DeliveryId, uri.IdnHost);
            return new WebhookSendResult(WebhookSendOutcome.PermanentFailure, null, null,
                ex.InnerException.Message, Elapsed(), attemptedAt, null, DeliveryFailureKind.DestinationRejected);
        }
        catch (HttpRequestException ex)
        {
            ct.ThrowIfCancellationRequested();
            _logger.LogWarning("Webhook delivery {DeliveryId} to {Host} failed ({RequestError})",
                request.DeliveryId, uri.IdnHost, ex.HttpRequestError);
            return new WebhookSendResult(WebhookSendOutcome.RetryableFailure, null, null,
                "Connection to the webhook endpoint failed.", Elapsed(), attemptedAt, null, DeliveryFailureKind.Connection);
        }
        catch (IOException)
        {
            ct.ThrowIfCancellationRequested();
            _logger.LogWarning("Webhook delivery {DeliveryId} to {Host} failed while reading the response",
                request.DeliveryId, uri.IdnHost);
            return new WebhookSendResult(WebhookSendOutcome.RetryableFailure, null, null,
                "Reading the webhook endpoint response failed.", Elapsed(), attemptedAt, null, DeliveryFailureKind.ResponseRead);
        }
    }

    private static WebhookSendOutcome Classify(HttpStatusCode code)
    {
        var status = (int)code;
        if (status is >= 200 and < 300) return WebhookSendOutcome.Success;
        if (status is 408 or 425 or 429 or (>= 500 and < 600)) return WebhookSendOutcome.RetryableFailure;
        return WebhookSendOutcome.PermanentFailure; // 3xx (not followed) and other 4xx
    }

    private async Task<string> ReadTruncatedAsync(HttpContent content, CancellationToken ct)
    {
        var limit = _options.MaxResponseBodyBytes;
        if (limit == 0) return string.Empty;

        await using var stream = await content.ReadAsStreamAsync(ct);
        var buffer = ArrayPool<byte>.Shared.Rent(limit);
        try
        {
            var total = 0;
            while (total < limit)
            {
                var read = await stream.ReadAsync(buffer.AsMemory(total, limit - total), ct);
                if (read == 0) break;
                total += read;
            }
            return Encoding.UTF8.GetString(buffer, 0, total);
        }
        finally
        {
            ArrayPool<byte>.Shared.Return(buffer, clearArray: true);
        }
    }
}
