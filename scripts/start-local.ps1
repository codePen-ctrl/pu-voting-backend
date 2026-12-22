[CmdletBinding()]
param(
  [string] $EnvFile,
  [switch] $SkipBuild
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
  if (-not $EnvFile) {
    $EnvFile = if (Test-Path -LiteralPath '.env.local') { '.env.local' } else { '.env' }
  }
  $EnvFile = (Resolve-Path -LiteralPath $EnvFile).Path
  if (-not (Test-Path -LiteralPath 'node_modules')) {
    throw 'Install project dependencies first: npm ci'
  }
  # Fail without echoing the actual environment or secret values.
  $validation = @"
const e=process.env;
for(const k of ['DB_USER','DB_PASSWORD','DB_NAME','JWT_ACCESS_SECRET','JWT_REFRESH_SECRET','ADMIN_CREATION_SECRET','RESEND_API_KEY','RESEND_FROM_EMAIL']){
  if(!e[k]||e[k].startsWith('CHANGE_ME')){console.error('Configure '+k+' in the private environment file.');process.exit(1)}
}
if(e.NODE_ENV!=='production'||!['127.0.0.1','localhost','::1'].includes(e.DB_HOST)||!['127.0.0.1','::1'].includes(e.HOST)){
  console.error('Local hosting requires NODE_ENV=production, a loopback DB_HOST and a loopback HOST.');process.exit(1)
}
"@
  node.exe "--env-file=$EnvFile" -e $validation
  if ($LASTEXITCODE -ne 0) { throw 'Invalid or incomplete local hosting environment.' }
  if (-not $SkipBuild) {
    npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw 'Backend build failed.' }
  }
  if (-not (Test-Path -LiteralPath 'dist\server.js')) { throw 'Build the backend first.' }
  node.exe "--env-file=$EnvFile" 'dist/server.js'
  if ($LASTEXITCODE -ne 0) { throw 'Backend exited with an error.' }
} finally { Pop-Location }
