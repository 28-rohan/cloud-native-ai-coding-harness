param([ValidateSet('0.35','0')][string]$Delay='0.35')
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
$oldPassword = $env:BENCH_DB_PASSWORD
$env:BENCH_DB_PASSWORD = [guid]::NewGuid().ToString('N')
$previous = $env:BENCH_DELAY
$env:BENCH_DELAY = $Delay
function Invoke-BenchCompose {
    docker compose -f local.yaml @args
    if ($LASTEXITCODE) { throw "Benchmark command failed: $args" }
}
try {
    $name = 'local-100-' + $Delay
    Invoke-BenchCompose up -d --wait --wait-timeout 60
    Invoke-BenchCompose cp run.py api:/tmp/run.py
    Invoke-BenchCompose cp sample.py worker:/tmp/sample.py
    Invoke-BenchCompose exec -d worker python /tmp/sample.py
    Invoke-BenchCompose exec -T api python /tmp/run.py --mode replay --count 100 --output /tmp/results.json
    Invoke-BenchCompose exec -T worker touch /tmp/stop-sampling
    Invoke-BenchCompose cp api:/tmp/results.json "$name.json"
    Invoke-BenchCompose cp worker:/tmp/processes.json "$name-processes.json"
} finally {
    docker compose -f local.yaml down
    $env:BENCH_DELAY = $previous
    $env:BENCH_DB_PASSWORD = $oldPassword
    Pop-Location
}
