# PowerShell script: Run all tests sequentially with timeout and collect results
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/test_all_timeout.ps1

param(
    [int]$TimeoutMs = 10000
)

$results = @()
$files = Get-ChildItem tests/successes/*.ja | Sort-Object Name

foreach ($f in $files) {
    Write-Host "Running: $($f.Name)" -ForegroundColor Cyan
    
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = 'node'
    $psi.Arguments = "--enable-source-maps dist/index.js `"$($f.FullName)`""
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true

    $p = [System.Diagnostics.Process]::Start($psi)
    
    if ($p.WaitForExit($TimeoutMs)) {
        $code = $p.ExitCode
        
        if ($code -eq 0) {
            Write-Host "  ✓ SUCCESS" -ForegroundColor Green
            $results += @{ File = $f.Name; Result = 'SUCCESS' }
        } else {
            Write-Host "  ✗ FAILED (exit code: $code)" -ForegroundColor Red
            
            # Show error output if available
            $err = $p.StandardError.ReadToEnd()
            $out = $p.StandardOutput.ReadToEnd()
            
            if ($err) { 
                Write-Host "    Error: $($err -replace "`n", "`n    ")" -ForegroundColor Gray
            }
            
            $results += @{ File = $f.Name; Result = 'FAILED'; Code = $code }
        }
    } else {
        try { $p.Kill() } catch {}
        Write-Host "  ⏱ TIMEOUT (>$($TimeoutMs/1000)s)" -ForegroundColor Yellow
        $results += @{ File = $f.Name; Result = 'TIMEOUT' }
    }
}

# Print summary
Write-Host "`n" + ("=" * 50) -ForegroundColor Cyan
Write-Host "=== SUMMARY ===" -ForegroundColor Cyan
Write-Host ("=" * 50) -ForegroundColor Cyan

$success = ($results | Where-Object { $_.Result -eq 'SUCCESS' }).Count
$failed = ($results | Where-Object { $_.Result -eq 'FAILED' }).Count
$timeout = ($results | Where-Object { $_.Result -eq 'TIMEOUT' }).Count
$total = $results.Count

Write-Host ""
Write-Host "Total:   $total" -ForegroundColor White
Write-Host "SUCCESS: $success" -ForegroundColor Green
Write-Host "FAILED:  $failed" -ForegroundColor Red
Write-Host "TIMEOUT: $timeout" -ForegroundColor Yellow
Write-Host ""

# List failed/timeout tests
if ($failed -gt 0 -or $timeout -gt 0) {
    Write-Host "Failed/Timeout Tests:" -ForegroundColor Yellow
    foreach ($r in $results | Where-Object { $_.Result -ne 'SUCCESS' }) {
        $status = if ($r.Result -eq 'FAILED') { "FAILED (code: $($r.Code))" } else { "TIMEOUT" }
        Write-Host "  - $($r.File): $status" -ForegroundColor Yellow
    }
    Write-Host ""
}

# Exit with non-zero if any failed or timed out
if ($failed -gt 0 -or $timeout -gt 0) { 
    exit 1 
} else { 
    exit 0 
}
