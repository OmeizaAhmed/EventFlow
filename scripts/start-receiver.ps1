param([switch]$ResetToken)

$ErrorActionPreference = 'Stop'
$project = Join-Path $PSScriptRoot '..\tools\EventFlow.TestReceiver'
$sdk = Join-Path $env:LOCALAPPDATA 'EventFlow\ngrok'
$tokenFile = Join-Path $sdk 'receiver-token.dpapi'
$address = 'http://127.0.0.1:5088'
$started = $null
$token = $null
$originalToken = $env:NGROK_AUTHTOKEN

function Test-ReceiverHealth {
    try {
        $response = Invoke-RestMethod -Uri "$address/health" -TimeoutSec 2 -MaximumRedirection 0
        return $response.status -eq 'ok'
    } catch {
        return $false
    }
}

function Get-ReceiverProcessId {
    $listener = Get-NetTCPConnection -State Listen -LocalPort 5088 -ErrorAction SilentlyContinue |
        Where-Object { $_.LocalAddress -in '0.0.0.0', '127.0.0.1', '::' } | Select-Object -First 1
    if (!$listener) { return }

    # A generic /health response alone is insufficient to expose an existing service.
    $owner = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)"
    if ($owner.CommandLine -notmatch '(?:^|[\\/"\s])EventFlow\.TestReceiver\.(dll|exe)(?:["\s]|$)' -or
        !(Test-ReceiverHealth)) {
        throw 'Port 5088 is busy. Could not verify the EventFlow test receiver. No tunnel opened.'
    }
    return $listener.OwningProcess
}

function Read-TunnelToken {
    if (!$ResetToken -and $originalToken) {
        return ConvertTo-SecureString $originalToken -AsPlainText -Force
    }
    if (!$ResetToken -and (Test-Path -LiteralPath $tokenFile)) {
        try {
            return ConvertTo-SecureString (Get-Content -LiteralPath $tokenFile -Raw).Trim()
        } catch {
            Write-Host 'The saved token could not be unlocked. Enter a fresh token.'
        }
    }

    Write-Host 'Copy your token from https://dashboard.ngrok.com/get-started/your-authtoken'
    $secret = Read-Host 'Paste just the ngrok authtoken' -AsSecureString
    if (!$secret.Length) { throw 'An ngrok authtoken is required.' }
    $remember = Read-Host 'Remember this token encrypted for your Windows account? [y/N]'
    if ($remember -in 'y', 'yes') {
        # Windows PowerShell uses current-user DPAPI when no encryption key is supplied.
        ConvertFrom-SecureString $secret | Set-Content -LiteralPath $tokenFile -Encoding Ascii
    } elseif ($ResetToken -and (Test-Path -LiteralPath $tokenFile)) {
        Remove-Item -LiteralPath $tokenFile
    }
    return $secret
}

try {
    # Only the tunnel process needs the token. Keep it out of npm and dotnet.
    Remove-Item Env:NGROK_AUTHTOKEN -ErrorAction SilentlyContinue
    if (!(Get-Command node.exe -ErrorAction SilentlyContinue)) { throw 'Install Node.js 22 or later first.' }
    $existing = Get-ReceiverProcessId
    if (!$existing) {
        Write-Host 'Building the EventFlow test receiver...'
        & dotnet.exe build $project --nologo -o "$project\obj\launcher"
        if ($LASTEXITCODE) { throw 'Receiver build failed. Check the .NET 10 SDK.' }
    }

    if (!(Test-Path -LiteralPath "$sdk\node_modules\@ngrok\ngrok\package.json")) {
        Write-Host 'Installing the ngrok SDK in your local EventFlow folder...'
        $null = New-Item -ItemType Directory -Path $sdk -Force
        & npm.cmd install --prefix $sdk --ignore-scripts --no-save --no-package-lock --no-fund --no-audit '@ngrok/ngrok@1.8.1'
        if ($LASTEXITCODE) { throw 'Could not install the ngrok SDK. Check npm and your connection.' }
    }

    $token = Read-TunnelToken
    if ($existing) {
        Write-Host "Reusing receiver PID $existing. It will stay running when the tunnel stops."
    } else {
        $started = Start-Process -FilePath dotnet.exe -WorkingDirectory $project -NoNewWindow -PassThru -ArgumentList @(
            'obj\launcher\EventFlow.TestReceiver.dll', '--urls', $address
        )
        $deadline = (Get-Date).AddSeconds(30)
        while (!(Test-ReceiverHealth)) {
            if ($started.HasExited -or (Get-Date) -ge $deadline) { throw 'Receiver failed to start on port 5088.' }
            Start-Sleep -Milliseconds 300
        }
    }

    $receiverId = if ($started) { $started.Id } else { $existing }
    if ((Get-ReceiverProcessId) -ne $receiverId) { throw 'The receiver changed during startup. Try again.' }
    Write-Host "Receiver ready at $address"
    $env:NGROK_AUTHTOKEN = [Net.NetworkCredential]::new('', $token).Password
    & node.exe "$PSScriptRoot\receiver-tunnel.mjs" $receiverId
    if ($LASTEXITCODE) { throw 'Tunnel stopped. For a new token, run .\start-receiver.cmd -ResetToken' }
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
} finally {
    $env:NGROK_AUTHTOKEN = $originalToken
    if ($token) { $token.Dispose() }
    if ($started -and !$started.HasExited) { $started.Kill() }
}
