# Builds EndcordInstaller.exe from dist/ and runs its self-test. The exe and a zip of it go to dist\Installer, and a copy
# of the exe next to this repo. scripts/uploadRelease.mjs signs its hash
$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$cscPath = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$outExe = Join-Path $repoRoot "EndcordInstaller.exe"
# The installer copy sits next to this repo
$workDir = Split-Path -Parent $repoRoot
$desktopExe = Join-Path $workDir "EndcordInstaller.exe"
$distInstallerDir = Join-Path $repoRoot "dist\Installer"

try {
    Get-Process -Name "EndcordInstaller" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 200
} catch { }

Write-Host "[1/5] Ensuring dist payload files exist..." -ForegroundColor Cyan
$distDir = Join-Path $repoRoot "dist"
$distCompressedDir = Join-Path $repoRoot "dist_compressed"
if (!(Test-Path $distDir)) {
    New-Item -ItemType Directory -Path $distDir -Force | Out-Null
}

$payloadNames = @("patcher.js", "preload.js", "renderer.js", "renderer.css")
foreach ($pName in $payloadNames) {
    $rawFile = Join-Path $distDir $pName
    $gzFile = Join-Path $distCompressedDir ($pName + ".gz")
    if ((!(Test-Path $rawFile)) -and (Test-Path $gzFile)) {
        $inStream = [System.IO.File]::OpenRead($gzFile)
        $gzStream = New-Object System.IO.Compression.GZipStream($inStream, [System.IO.Compression.CompressionMode]::Decompress)
        $outStream = [System.IO.File]::Create($rawFile)
        $gzStream.CopyTo($outStream)
        $outStream.Close()
        $gzStream.Close()
        $inStream.Close()
        Write-Host "  -> Unpacked $pName from dist_compressed" -ForegroundColor DarkGray
    }
}

Write-Host "  -> Building the memory helper (Rust)" -ForegroundColor DarkGray
$helperName = "EndcordMemoryHelper.exe"
$helperDir = Join-Path $repoRoot "native\memory-helper"
# cargo reports progress on stderr, which Stop would treat as a failure
$ErrorActionPreference = "Continue"
& cargo build --release --locked --quiet --manifest-path (Join-Path $helperDir "Cargo.toml")
$ErrorActionPreference = "Stop"
if ($LASTEXITCODE -ne 0) { throw "The memory helper did not build. It needs Rust: https://rustup.rs" }
Copy-Item -LiteralPath (Join-Path $helperDir "target\release\$helperName") -Destination (Join-Path $distDir $helperName) -Force

# The installer refuses any payload file whose hash isn't in this list, so a file planted next to the exe can't be installed
$hashFile = Join-Path $distDir "payload.sha256"
$hashLines = foreach ($pName in $payloadNames + $helperName) {
    $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $distDir $pName)).Hash.ToLowerInvariant()
    "$hash  $pName"
}
[System.IO.File]::WriteAllLines($hashFile, [string[]]$hashLines, (New-Object System.Text.UTF8Encoding($false)))

Write-Host "[2/5] Collecting installer C# sources..." -ForegroundColor Cyan
$csFiles = @()
$csFiles += Get-ChildItem -Path (Join-Path $repoRoot "installer") -Recurse -Filter "*.cs" | Select-Object -ExpandProperty FullName

Write-Host ("  -> Found " + $csFiles.Count + " source files.") -ForegroundColor Gray

$cscArgs = @(
    "/target:winexe",
    "/optimize+",
    "/utf8output",
    "/out:$outExe",
    "/win32icon:`"$(Join-Path $repoRoot 'assets/app_icon.ico')`"",
    "/win32manifest:`"$(Join-Path $repoRoot 'installer/app.manifest')`"",
    "/resource:`"$(Join-Path $repoRoot 'dist\patcher.js')`",patcher.js",
    "/resource:`"$(Join-Path $repoRoot 'dist\preload.js')`",preload.js",
    "/resource:`"$(Join-Path $repoRoot 'dist\renderer.js')`",renderer.js",
    "/resource:`"$(Join-Path $repoRoot 'dist\renderer.css')`",renderer.css",
    "/resource:`"$(Join-Path $distDir $helperName)`",$helperName",
    "/resource:`"$hashFile`",payload.sha256",
    "/resource:`"$(Join-Path $repoRoot 'assets/app_logo.png')`",app_logo.png",
    "/r:System.dll",
    "/r:System.Core.dll",
    "/r:System.IO.Compression.dll",
    "/r:System.Drawing.dll",
    "/r:System.Windows.Forms.dll",
    "/r:System.Web.Extensions.dll",
    "/r:System.Xaml.dll",
    "/r:WPF\WindowsBase.dll",
    "/r:WPF\PresentationCore.dll",
    "/r:WPF\PresentationFramework.dll"
)
$cscArgs += $csFiles

Write-Host "[3/5] Compiling EndcordInstaller.exe..." -ForegroundColor Cyan
& $cscPath $cscArgs

if ($LASTEXITCODE -ne 0) {
    Write-Error "Compilation failed with exit code $LASTEXITCODE"
    exit $LASTEXITCODE
}
Write-Host "  -> Compiled successfully: $outExe" -ForegroundColor Green

Write-Host "[4/5] Running Automated Installer Self-Tests (--self-test)..." -ForegroundColor Cyan
$testReport = Join-Path $repoRoot "installer-selftest.log"
if (Test-Path $testReport) { Remove-Item $testReport -Force }
$env:ENDCORD_TEST_REPORT = $testReport
$proc = Start-Process -FilePath $outExe -ArgumentList "--self-test" -Wait -PassThru -NoNewWindow
if (Test-Path $testReport) {
    Get-Content $testReport | ForEach-Object { Write-Host "  $_" -ForegroundColor Gray }
}
if ($proc.ExitCode -ne 0) {
    Write-Error "Automated self-tests failed with exit code $($proc.ExitCode)"
    exit $proc.ExitCode
}
Write-Host "  -> All self-tests passed!" -ForegroundColor Green


Write-Host "[5/5] Publishing artifacts..." -ForegroundColor Cyan
if (!(Test-Path $distInstallerDir)) {
    New-Item -ItemType Directory -Path $distInstallerDir -Force | Out-Null
}
Copy-Item -Path $outExe -Destination (Join-Path $distInstallerDir "EndcordInstaller.exe") -Force
Copy-Item -Path $outExe -Destination $desktopExe -Force
# For browsers that block a downloaded .exe: the same installer in a zip
$zipPath = Join-Path $distInstallerDir "EndcordInstaller.zip"
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
Compress-Archive -Path $outExe -DestinationPath $zipPath -Force

# What people can check their download against
Write-Host ("SHA-256 of EndcordInstaller.exe: " + (Get-FileHash -Algorithm SHA256 -LiteralPath $outExe).Hash.ToLowerInvariant()) -ForegroundColor Gray
Write-Host "Build & Test complete!" -ForegroundColor Green
