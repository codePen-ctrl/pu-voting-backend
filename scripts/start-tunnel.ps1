[CmdletBinding()]
param(
  [string] $CloudflaredPath = 'cloudflared.exe',
  [string] $TokenFile
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $TokenFile) {
  $TokenFile = Join-Path $root '.secrets\voting-tunnel.token'
}
$tokenPath = (Resolve-Path -LiteralPath $TokenFile).Path
$exe = (Get-Command $CloudflaredPath -ErrorAction Stop).Source
# Never put the token itself on the command line or in Git.
& $exe tunnel run --token-file $tokenPath
if ($LASTEXITCODE -ne 0) { throw 'Cloudflare Tunnel stopped with an error.' }
