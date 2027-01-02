// Plain-text examples. Keep whitespace and escapes intact when displaying and copying them.
export const curlExample = {
  setup: 'Run this command in a shell with cURL installed.',
  code: String.raw`curl -X POST \
  "$BASE_URL/api/projects/$PROJECT_ID/events" \
  -H "Authorization: Bearer $EVENTFLOW_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: order-123-created" \
  --data '{
    "eventType": "order.created",
    "payload": { "orderId": "123" }
  }'`,
}

export const serverExamples = {
  'Node.js': {
    publish: {
      setup: 'Save as publish.mjs and run node publish.mjs with Node.js 22 or newer.',
      code: String.raw`const { BASE_URL, PROJECT_ID, EVENTFLOW_KEY } = process.env;
if (!BASE_URL || !PROJECT_ID || !EVENTFLOW_KEY) {
  throw new Error('Set BASE_URL, PROJECT_ID, and EVENTFLOW_KEY');
}

const url = new URL(
  '/api/projects/' + encodeURIComponent(PROJECT_ID) + '/events',
  BASE_URL
);

const response = await fetch(url, {
  method: 'POST',
  redirect: 'error',
  headers: {
    Authorization: 'Bearer ' + EVENTFLOW_KEY,
    'Content-Type': 'application/json',
    'Idempotency-Key': 'order-123-created'
  },
  body: JSON.stringify({
    eventType: 'order.created',
    payload: { orderId: '123' }
  })
});

if (response.status !== 202) {
  throw new Error('Publish failed: HTTP ' + response.status);
}
console.log('Event queued');`,
    },
    receive: {
      setup: 'Save as receive.mjs and run node receive.mjs. Use Node.js 22 or newer.',
      code: String.raw`import { createServer } from 'node:http';
import { createHmac, timingSafeEqual } from 'node:crypto';

const secret = process.env.EVENTFLOW_SIGNING_SECRET;
if (!secret) throw new Error('Set EVENTFLOW_SIGNING_SECRET');

createServer(async (req, res) => {
  if (req.method !== 'POST' || req.url !== '/webhooks/eventflow') {
    return res.writeHead(404).end();
  }

  const header = req.headers['eventflow-signature'];
  const match = /^t=(\d+),v1=([a-f0-9]{64})$/i.exec(header ?? '');
  if (!match) return res.writeHead(401).end();

  const [, timestamp, signature] = match;
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(timestamp)) > 300) {
    return res.writeHead(401).end();
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 1_048_576) {
      req.resume();
      return res.writeHead(413).end();
    }
    chunks.push(chunk);
  }
  const rawBody = Buffer.concat(chunks);
  const expected = createHmac('sha256', secret)
    .update(timestamp + '.')
    .update(rawBody)
    .digest();

  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) {
    return res.writeHead(401).end();
  }

  try {
    JSON.parse(rawBody.toString('utf8'));
    console.log('Received a verified webhook');
    return res.writeHead(204).end();
  } catch {
    return res.writeHead(400).end();
  }
}).listen(3000, '127.0.0.1');`,
    },
  },
  'C#': {
    publish: {
      setup: 'With the .NET 10 SDK, run dotnet new console in its own directory, replace Program.cs, then run dotnet run.',
      code: String.raw`using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;

static string Required(string name) =>
    Environment.GetEnvironmentVariable(name) is { Length: > 0 } value
        ? value
        : throw new InvalidOperationException($"Set {name}");

var projectId = Uri.EscapeDataString(Required("PROJECT_ID"));
var url = new Uri(new Uri(Required("BASE_URL")), $"/api/projects/{projectId}/events");

using var client = new HttpClient();
using var request = new HttpRequestMessage(HttpMethod.Post, url);
request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", Required("EVENTFLOW_KEY"));
request.Headers.Add("Idempotency-Key", "order-123-created");
request.Content = JsonContent.Create(new
{
    eventType = "order.created",
    payload = new { orderId = "123" }
});

using var response = await client.SendAsync(request);
if (response.StatusCode != HttpStatusCode.Accepted)
    throw new InvalidOperationException($"Publish failed: HTTP {(int)response.StatusCode}");

Console.WriteLine("Event queued");`,
    },
    receive: {
      setup: 'With the .NET 10 SDK, run dotnet new web, replace Program.cs, then run dotnet run.',
      code: String.raw`using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

var secret = Environment.GetEnvironmentVariable("EVENTFLOW_SIGNING_SECRET")
    ?? throw new InvalidOperationException("Set EVENTFLOW_SIGNING_SECRET");

ArgumentException.ThrowIfNullOrEmpty(secret);

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.ConfigureKestrel(options =>
    options.Limits.MaxRequestBodySize = 1_048_576);
var app = builder.Build();

app.MapPost("/webhooks/eventflow", async (HttpRequest request) =>
{
    var header = request.Headers["EventFlow-Signature"].ToString();
    var match = Regex.Match(header, @"\At=(\d+),v1=([a-fA-F0-9]{64})\z");
    var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
    if (!match.Success ||
        !long.TryParse(match.Groups[1].Value, NumberStyles.None,
            CultureInfo.InvariantCulture, out var timestamp) ||
        timestamp < now - 300 || timestamp > now + 300)
    {
        return Results.Unauthorized();
    }

    using var body = new MemoryStream();
    await request.Body.CopyToAsync(body, request.HttpContext.RequestAborted);
    var rawBody = body.ToArray();

    using var hash = IncrementalHash.CreateHMAC(
        HashAlgorithmName.SHA256, Encoding.UTF8.GetBytes(secret));
    hash.AppendData(Encoding.UTF8.GetBytes(match.Groups[1].Value + "."));
    hash.AppendData(rawBody);
    var signature = Convert.FromHexString(match.Groups[2].Value);
    if (!CryptographicOperations.FixedTimeEquals(hash.GetHashAndReset(), signature))
        return Results.Unauthorized();

    try
    {
        using var json = JsonDocument.Parse(rawBody);
        Console.WriteLine("Received a verified webhook");
        return Results.NoContent();
    }
    catch (JsonException)
    {
        return Results.BadRequest();
    }
});

app.Run("http://127.0.0.1:3000");`,
    },
  },
  'Python': {
    publish: {
      setup: 'Save as publish.py and run python publish.py. This example uses only the Python standard library.',
      code: String.raw`import json
import os
from urllib.parse import quote
from urllib.request import Request, urlopen

base_url = os.environ["BASE_URL"].rstrip("/")
project_id = quote(os.environ["PROJECT_ID"], safe="")
api_key = os.environ["EVENTFLOW_KEY"]
payload = json.dumps({
    "eventType": "order.created",
    "payload": {"orderId": "123"}
}).encode("utf-8")

request = Request(
    f"{base_url}/api/projects/{project_id}/events",
    data=payload,
    headers={
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "Idempotency-Key": "order-123-created"
    },
    method="POST"
)

with urlopen(request, timeout=10) as response:
    if response.status != 202:
        raise RuntimeError(f"Publish failed: HTTP {response.status}")
    print("Event queued")`,
    },
    receive: {
      setup: 'Save as receive.py and run python receive.py. The receiver listens on port 3000.',
      code: String.raw`import hashlib
import hmac
import json
import os
import re
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SECRET = os.environ["EVENTFLOW_SIGNING_SECRET"].encode("utf-8")
if not SECRET:
    raise ValueError("Set EVENTFLOW_SIGNING_SECRET")
MAX_BODY = 1_048_576
SIGNATURE = re.compile(r"t=([0-9]{1,19}),v1=([a-fA-F0-9]{64})")


class Receiver(BaseHTTPRequestHandler):
    def finish_response(self, status):
        self.send_response(status)
        self.end_headers()

    def do_POST(self):
        if self.path != "/webhooks/eventflow":
            return self.finish_response(404)

        match = SIGNATURE.fullmatch(self.headers.get("EventFlow-Signature", ""))
        if not match:
            return self.finish_response(401)
        timestamp, supplied = match.groups()
        if abs(int(time.time()) - int(timestamp)) > 300:
            return self.finish_response(401)

        try:
            size = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return self.finish_response(400)
        if size < 0:
            return self.finish_response(400)
        if size > MAX_BODY:
            return self.finish_response(413)

        raw_body = self.rfile.read(size)
        signed = timestamp.encode("ascii") + b"." + raw_body
        expected = hmac.new(SECRET, signed, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, supplied.lower()):
            return self.finish_response(401)

        try:
            json.loads(raw_body)
        except ValueError:
            return self.finish_response(400)
        print("Received a verified webhook")
        self.finish_response(204)


with ThreadingHTTPServer(("127.0.0.1", 3000), Receiver) as server:
    server.serve_forever()`,
    },
  },
  'Java': {
    publish: {
      setup: 'Use JDK 17 or newer. Save as Publish.java and run java Publish.java.',
      code: String.raw`import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Objects;

class Publish {
    public static void main(String[] args) throws Exception {
        var projectId = URLEncoder.encode(required("PROJECT_ID"), StandardCharsets.UTF_8);
        var url = URI.create(required("BASE_URL").replaceAll("/+$", "") +
            "/api/projects/" + projectId + "/events");

        var request = HttpRequest.newBuilder(url)
            .timeout(Duration.ofSeconds(10))
            .header("Authorization", "Bearer " + required("EVENTFLOW_KEY"))
            .header("Content-Type", "application/json")
            .header("Idempotency-Key", "order-123-created")
            .POST(HttpRequest.BodyPublishers.ofString("""
                {"eventType":"order.created","payload":{"orderId":"123"}}
                """))
            .build();

        var response = HttpClient.newHttpClient()
            .send(request, HttpResponse.BodyHandlers.discarding());
        if (response.statusCode() != 202) {
            throw new IllegalStateException("Publish failed: HTTP " + response.statusCode());
        }
        System.out.println("Event queued");
    }

    private static String required(String name) {
        return Objects.requireNonNull(System.getenv(name), "Set " + name);
    }
}`,
    },
    receive: {
      setup: 'Use JDK 17 or newer. Save as Receive.java and run java --add-modules jdk.httpserver Receive.java.',
      code: String.raw`import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Objects;
import java.util.regex.Pattern;

class Receive {
    private static final int MAX_BODY = 1_048_576;
    private static final Pattern SIGNATURE =
        Pattern.compile("t=([0-9]{1,19}),v1=([a-fA-F0-9]{64})");

    public static void main(String[] args) throws IOException {
        String secret = Objects.requireNonNull(
            System.getenv("EVENTFLOW_SIGNING_SECRET"),
            "Set EVENTFLOW_SIGNING_SECRET");
        if (secret.isEmpty()) throw new IllegalArgumentException("Set EVENTFLOW_SIGNING_SECRET");
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 3000), 0);
        server.createContext("/webhooks/eventflow", exchange -> {
            try {
                exchange.sendResponseHeaders(receive(exchange, secret), -1);
            } catch (GeneralSecurityException e) {
                exchange.sendResponseHeaders(500, -1);
            } finally {
                exchange.close();
            }
        });
        server.start();
    }

    private static int receive(HttpExchange exchange, String secret)
        throws IOException, GeneralSecurityException {
        if (!exchange.getRequestMethod().equals("POST") ||
            !exchange.getRequestURI().getPath().equals("/webhooks/eventflow")) return 404;

        String header = exchange.getRequestHeaders().getFirst("EventFlow-Signature");
        var match = SIGNATURE.matcher(header == null ? "" : header);
        if (!match.matches()) return 401;
        long timestamp;
        try {
            timestamp = Long.parseLong(match.group(1));
        } catch (NumberFormatException e) {
            return 401;
        }
        long now = Instant.now().getEpochSecond();
        if (timestamp < now - 300 || timestamp > now + 300) return 401;

        byte[] body = exchange.getRequestBody().readNBytes(MAX_BODY + 1);
        if (body.length > MAX_BODY) return 413;
        var mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        mac.update((match.group(1) + ".").getBytes(StandardCharsets.US_ASCII));
        byte[] supplied = HexFormat.of().parseHex(match.group(2));
        if (!MessageDigest.isEqual(mac.doFinal(body), supplied)) return 401;

        // Hand the verified raw body to your application here.
        System.out.println("Received a verified webhook");
        return 204;
    }
}`,
    },
  },
  'PHP': {
    publish: {
      setup: 'Use PHP 8 or newer with the cURL extension enabled. Save as publish.php and run php publish.php.',
      code: String.raw`<?php
declare(strict_types=1);

function required(string $name): string
{
    $value = getenv($name);
    if ($value === false || $value === '') {
        throw new RuntimeException("Set $name");
    }
    return $value;
}

$baseUrl = rtrim(required('BASE_URL'), '/');
$projectId = rawurlencode(required('PROJECT_ID'));
$apiKey = required('EVENTFLOW_KEY');
$payload = json_encode([
    'eventType' => 'order.created',
    'payload' => ['orderId' => '123'],
], JSON_THROW_ON_ERROR);

$curl = curl_init("$baseUrl/api/projects/$projectId/events");
curl_setopt_array($curl, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => $payload,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 10,
    CURLOPT_HTTPHEADER => [
        "Authorization: Bearer $apiKey",
        'Content-Type: application/json',
        'Idempotency-Key: order-123-created',
    ],
]);

if (curl_exec($curl) === false) {
    throw new RuntimeException(curl_error($curl));
}
$status = curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
if ($status !== 202) {
    throw new RuntimeException("Publish failed: HTTP $status");
}
echo "Event queued\n";`,
    },
    receive: {
      setup: 'Use PHP 8 or newer. Save as receive.php and run php -S 127.0.0.1:3000 receive.php for local testing.',
      code: String.raw`<?php
declare(strict_types=1);

if ($_SERVER['REQUEST_METHOD'] !== 'POST' ||
    parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) !== '/webhooks/eventflow') {
    http_response_code(404);
    return;
}

$secret = getenv('EVENTFLOW_SIGNING_SECRET');
if ($secret === false || $secret === '') {
    http_response_code(500);
    return;
}

$header = $_SERVER['HTTP_EVENTFLOW_SIGNATURE'] ?? '';
if (!preg_match('/\At=([0-9]{1,19}),v1=([a-fA-F0-9]{64})\z/', $header, $match)) {
    http_response_code(401);
    return;
}
$timestamp = (int) $match[1];
if (abs(time() - $timestamp) > 300) {
    http_response_code(401);
    return;
}

$body = file_get_contents('php://input', false, null, 0, 1_048_577);
if ($body === false) {
    http_response_code(400);
    return;
}
if (strlen($body) > 1_048_576) {
    http_response_code(413);
    return;
}

$expected = hash_hmac('sha256', $match[1] . '.' . $body, $secret);
if (!hash_equals($expected, strtolower($match[2]))) {
    http_response_code(401);
    return;
}

try {
    json_decode($body, true, 512, JSON_THROW_ON_ERROR);
} catch (JsonException $error) {
    http_response_code(400);
    return;
}

error_log('Received a verified webhook');
http_response_code(204);`,
    },
  },
}
