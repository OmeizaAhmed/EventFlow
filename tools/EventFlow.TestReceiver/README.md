# EventFlow Test Receiver

## Start with ngrok on Windows

Double-click [start-receiver.cmd](../../start-receiver.cmd) or run this command
from the repository root in PowerShell.

```powershell
.\start-receiver.cmd
```

You need the .NET 10 SDK and Node.js with npm. The launcher installs the ngrok
Node.js SDK under `%LOCALAPPDATA%\EventFlow\ngrok` if missing. It starts the
receiver on port 5088 or reuses a running EventFlow receiver on that port.
Only the receiver is exposed. Run EventFlow itself separately with `start.cmd`.

1. Paste your [ngrok authtoken](https://dashboard.ngrok.com/get-started/your-authtoken)
   into the masked prompt. Press Enter to use it for this session only when
   asked whether to remember it. Answer **Y** to save it encrypted for your
   Windows account in `%LOCALAPPDATA%\EventFlow\ngrok\receiver-token.dpapi`.
2. Use the HTTPS URLs printed in the window. If your domain has changed,
   update the endpoint URLs in EventFlow. Use synthetic data only.
3. Keep the window open while testing. Press **Ctrl+C** to close the tunnel
   and stop the receiver if this launcher started it. A reused receiver stays up.

An existing `NGROK_AUTHTOKEN` environment variable takes precedence over the saved
token. Run `.\start-receiver.cmd -ResetToken` to prompt again and replace the
saved token, or answer **N** during reset to remove the saved copy.

## Start locally without ngrok

Run one instance with the .NET 10 SDK from the repository root.

```powershell
dotnet run --project tools/EventFlow.TestReceiver -- --urls http://127.0.0.1:5088
```

Check `GET http://127.0.0.1:5088/health` for `{"status":"ok"}`. For EventFlow,
forward a temporary public HTTPS URL to this local port. Register that URL
with a scenario path, for example `https://your-public-host/fail/1`. EventFlow
blocks loopback and private destinations. Keep the path and headers intact.
Use synthetic data only. The receiver is unauthenticated, ignores request bodies
and does not verify signatures. Close the tunnel when finished.

## Choose a scenario

All scenarios accept POST with a non-empty GUID in `EventFlow-Delivery-Id`.
EventFlow supplies this header automatically. Missing or invalid IDs return
`400`. EventFlow schedules retries and decides when to dead-letter a delivery.

| Path | Receiver behaviour | Default EventFlow outcome |
| --- | --- | --- |
| `/success` | Always 200 | Delivered immediately |
| `/fail/1` | 503 once, then 200 | Delivered on attempt 2 |
| `/fail/2` | 503 twice, then 200 | Delivered on attempt 3 |
| `/fail/3` | 503 three times, then 200 | Delivered on attempt 4 |
| `/dead-letter` | Always 400 | DeadLetter on attempt 1 |
| `/exhaust` | Always 503 | DeadLetter on attempt 5 |
| `/timeout` | Wait 30 seconds before 200 | Sender times out after 10 seconds on each attempt |
| `/status/429` | Return the chosen status | 429 triggers retries |
| `/delay/3000` | Wait 3 seconds before 200 | Delivered with measurable latency |

`/fail/{count}` accepts any positive 32-bit integer. The default budget is five
attempts including the initial send, so a count of five or more exhausts it.
`/status/{code}` accepts 200–599. Responses include JSON except for 204, 205 and
304. `/delay/{milliseconds}` accepts 0–60000. If you customize the sender timeout,
choose a delay longer than that timeout to simulate a lost response.

## Try two requests locally

Use PowerShell 7 with the same delivery ID twice to see a 503 followed by a 200.

```powershell
$headers = @{ 'EventFlow-Delivery-Id' = [guid]::NewGuid().ToString() }
1..2 | ForEach-Object {
    Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:5088/fail/1' -Headers $headers -SkipHttpErrorCheck
}
```

The console shows the path, event type, delivery ID, attempt number and response
or pending delay. Attempts count requests received for that delivery ID across all
paths, including requests where the sender disconnects. Network failures before
arrival can make this differ from the attempt number in EventFlow.

Counters reset on restart or after two hours of inactivity. A replay gets a new
delivery ID and starts at one. The receiver tracks up to 10,000 IDs in memory
and returns 503 for new IDs at capacity until inactive entries are reclaimed.
Run a single replica to keep retries on the same counter.

See the [delivery test guide](../../DELIVERY_TEST_GUIDE.md) for an end-to-end
walkthrough, including how to replay a failed delivery successfully.

## Docker

From the repository root, build and run the container on the same local port.

```powershell
docker build -t eventflow-test-receiver tools/EventFlow.TestReceiver
docker run --rm -p 127.0.0.1:5088:8080 eventflow-test-receiver
```
