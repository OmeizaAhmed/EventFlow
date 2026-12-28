# Testing webhook delivery in EventFlow

Run the automated suite for a quick check, or follow the manual walkthrough to
watch the API send real requests through a public HTTPS test receiver.

## Run the automated tests

From the EventFlow repository root, run this command with the .NET 10 SDK.

```powershell
dotnet test EventFlow.slnx -m:1 --filter "FullyQualifiedName~TestReceiver|FullyQualifiedName~WebhookSenderTests|FullyQualifiedName~WebhookTransportTests|FullyQualifiedName~DeliveryProcessorTests|FullyQualifiedName~DeliveryProcessingTests|FullyQualifiedName~ProjectApiTests.Deliveries_"
```

The suite runs the test receiver in memory and covers signed sends, retries, dead-lettering, lease recovery,
delivery inspection, and replay. The integration tests use SQLite by default.
To run the delivery processing tests against PostgreSQL, set
`EVENTFLOW_DELIVERY_TEST_POSTGRES` to a connection string for a PostgreSQL
test account that can create and drop temporary databases, then rerun the command.

## Start EventFlow and the receiver

### Terminal 1 — EventFlow API

Use a local PostgreSQL development database and make sure the API has
`ConnectionStrings:DefaultConnection` and `JwtSettings` configured. If you need
to configure them for this run, set the following variables in this terminal.
Replace the connection string with your development database connection string.

```powershell
$env:ConnectionStrings__DefaultConnection = 'Host=localhost;Database=eventflow_dev;Username=postgres;Password=YOUR_LOCAL_PASSWORD'
$env:JwtSettings__Issuer = 'EventFlow.Local'
$env:JwtSettings__Audience = 'EventFlow.Local'
$env:JwtSettings__SecretKey = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
```

From the repository root, trust the local HTTPS certificate, apply the migrations,
and start the API with the HTTPS launch profile. The migration command requires
`dotnet ef`.

```powershell
dotnet dev-certs https --trust
dotnet ef database update --project src/EventFlow.Infrastructure --startup-project src/EventFlow.Presentation.Api
$env:DeliveryProcessing__Enabled = 'true'
dotnet run --project src/EventFlow.Presentation.Api --launch-profile https
```

Leave the API running at `https://localhost:7056`.

### Terminal 2 — Test receiver

On Windows, double-click [start-receiver.cmd](start-receiver.cmd) or run
`.\start-receiver.cmd` from the repository root. Follow the
[ngrok sign-in instructions](tools/EventFlow.TestReceiver/README.md#start-with-ngrok-on-windows).
Keep the window open during retries. For the next step, copy the printed HTTPS
base URL without a scenario path or `/health`.

If you already have a different tunnel, run just the receiver.

```powershell
dotnet run --project tools/EventFlow.TestReceiver -- --urls http://127.0.0.1:5088
```

Forward a temporary public HTTPS URL you control to `http://127.0.0.1:5088`.
Expose only the receiver. EventFlow requires a trusted certificate and a public
destination. The forwarding service must pass the path and EventFlow headers
through unchanged. Check that `GET /health` returns `{"status":"ok"}` through
the public URL. Use synthetic payloads and close the tunnel after testing.

## Create a test project and subscribe four scenarios

Use a third PowerShell terminal. The new project owner can manage endpoints
and replay deliveries. Keep credentials in this session only.

```powershell
$api = 'https://localhost:7056/api'
$receiverBaseUrl = Read-Host 'Public HTTPS forwarding URL for the test receiver'
$email = 'delivery-' + [guid]::NewGuid().ToString('N') + '@example.com'
$password = 'Local-test-9!' + [guid]::NewGuid().ToString('N')

function Invoke-JsonPost($uri, $body, $headers = @{}) {
    Invoke-RestMethod -Method Post -Uri $uri -Headers $headers `
        -ContentType 'application/json' -Body ($body | ConvertTo-Json -Depth 10)
}

Invoke-JsonPost "$api/auth/register" @{
    email = $email
    password = $password
    firstName = 'Delivery'
    lastName = 'Tester'
}
$login = Invoke-JsonPost "$api/auth/login" @{ email = $email; password = $password }
$userHeaders = @{ Authorization = "Bearer $($login.token)" }
$project = Invoke-JsonPost "$api/projects" @{ name = 'Delivery test' } $userHeaders
$projectUrl = "$api/projects/$($project.projectId)"
$apiKey = Invoke-JsonPost "$projectUrl/apikeys" @{ isLive = $true } $userHeaders
$receiverBaseUrl = $receiverBaseUrl.TrimEnd('/')
$endpoints = @{}
foreach ($path in 'success', 'fail/1', 'dead-letter', 'exhaust') {
    $endpoint = Invoke-JsonPost "$projectUrl/endpoints" @{
        url = "$receiverBaseUrl/$path"
        description = "Receiver $path"
    } $userHeaders
    $endpoints[$path] = $endpoint.endpointId
    $null = Invoke-JsonPost "$projectUrl/endpoints/$($endpoint.endpointId)/subscriptions" @{
        eventType = 'order.created'
    } $userHeaders
}
```

Publish with the project's live API key. Inspect and replay with the user JWT.
The publish response is a `202 Accepted` receipt with the event ID and delivery
count. Use the event ID to isolate this run from earlier deliveries.

```powershell
function Publish-TestEvent($orderId) {
    Invoke-JsonPost "$projectUrl/events" @{
        eventType = 'order.created'
        payload = @{ orderId = $orderId }
    } @{
        'X-API-Key' = $apiKey.plainTextKey
        'Idempotency-Key' = [guid]::NewGuid().ToString()
    }
}

function Show-Attempts($deliveryId) {
    $page = Invoke-RestMethod "$projectUrl/deliveries/$deliveryId/attempts" -Headers $userHeaders
    $page.items | Sort-Object attemptNumber | Format-Table attemptNumber, httpStatusCode, succeeded, durationMilliseconds
}
```

## Verify success, retries and dead letters

Publish once. Run the remaining lines again to refresh progress without
publishing another event.

```powershell
$receipt = Publish-TestEvent 'order-001'
$receipt | Select-Object eventId, deliveryCount
```

```powershell
$page = Invoke-RestMethod "$projectUrl/deliveries?eventId=$($receipt.eventId)" -Headers $userHeaders
$page.items | Format-Table endpointId, deliveryId, status, attemptCount, nextRetryAt
foreach ($path in $endpoints.Keys) {
    $delivery = $page.items | Where-Object { $_.endpointId -eq $endpoints[$path] -and !$_.replayOfDeliveryId }
    if ($delivery) {
        Write-Output "$path  $($delivery.deliveryId)"
        Show-Attempts $delivery.deliveryId
    }
}
```

Expect four original deliveries. The first retry is due in roughly 15–30 seconds.
Allow up to nine minutes for all retries with default settings and a healthy worker.

| Path | Expected HTTP attempts | Final status |
| --- | --- | --- |
| `/success` | 200 | Delivered |
| `/fail/1` | 503, 200 | Delivered |
| `/dead-letter` | 400 | DeadLetter |
| `/exhaust` | 503 five times | DeadLetter |

## Replay a permanent failure

After the `/dead-letter` delivery reaches `DeadLetter`, change that endpoint's
URL to a successful scenario before replaying it. This changes the destination
for future events too. Using `/status/200` keeps it distinct from `/success`.

```powershell
$endpointId = $endpoints['dead-letter']
$dead = $page.items | Where-Object { $_.endpointId -eq $endpointId -and !$_.replayOfDeliveryId }
if ($dead.status -ne 'DeadLetter') { throw 'Refresh progress and wait for DeadLetter first.' }
$body = @{ url = "$receiverBaseUrl/status/200"; description = 'Recovered receiver' } | ConvertTo-Json
$null = Invoke-RestMethod -Method Put -Uri "$projectUrl/endpoints/$endpointId" -Headers $userHeaders -ContentType 'application/json' -Body $body
$replay = Invoke-RestMethod -Method Post -Uri "$projectUrl/deliveries/$($dead.deliveryId)/replay" -Headers $userHeaders
```

After the worker processes the replay, inspect both deliveries.

```powershell
$original = Invoke-RestMethod "$projectUrl/deliveries/$($dead.deliveryId)" -Headers $userHeaders
$replayed = Invoke-RestMethod "$projectUrl/deliveries/$($replay.deliveryId)" -Headers $userHeaders
$original.delivery, $replayed.delivery | Format-Table deliveryId, eventId, status, replayOfDeliveryId, attemptCount
Show-Attempts $replay.deliveryId
```

The original stays `DeadLetter`. The replay should be `Delivered` after one HTTP
200, with the same event ID, a new delivery ID and a link to the original.

## Troubleshoot a missing delivery

| What you see | What to check |
| --- | --- |
| Publish returns `401` or `403` | Check that the API key is live and belongs to the project in the URL. |
| Publish succeeds and the list stays empty | Check that the endpoint is active, the `order.created` subscription exists, and you are filtering by the correct endpoint. |
| The delivery stays `Queued` | Check that the API started the Hangfire server and both the project and endpoint are active. |
| Attempts show a network or TLS error | Check that the public forwarding endpoint can reach the local receiver and the API process trusts the public endpoint certificate. |
