param([string]$OutputDir = (Split-Path $PSScriptRoot -Parent))
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$version = (Get-Content (Join-Path $root 'extension\manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid version' }
$zip = Join-Path $OutputDir "oblachko-$version.zip"
$exe = Join-Path $OutputDir "Oblachko-Setup-$version.exe"
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
$archive = [IO.Compression.ZipFile]::Open($zip,[IO.Compression.ZipArchiveMode]::Create)
try {
    $files = @('README.md','start.html') + @(Get-ChildItem (Join-Path $root 'extension') -File | ForEach-Object { 'extension/' + $_.Name })
    foreach ($name in $files) {
        if ($name -notmatch '^(README\.md|start\.html|extension/(manifest\.json|[A-Za-z0-9_-]+\.(js|css|html|png)))$') { throw "Unexpected file: $name" }
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $root $name),$name)
    }
} finally { $archive.Dispose() }
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
& $csc /nologo /target:winexe /optimize+ /codepage:65001 "/out:$exe" "/resource:$zip,release.zip" /r:System.Web.Extensions.dll /r:System.IO.Compression.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll "$PSScriptRoot\Updater.cs" "$PSScriptRoot\Setup.cs"
if ($LASTEXITCODE) { throw 'Compilation failed' }
$lines = foreach ($file in @($zip,$exe)) {
    (Get-FileHash $file -Algorithm SHA256).Hash.ToLowerInvariant() + '  ' + (Split-Path $file -Leaf)
}
$lines | Set-Content -Encoding Ascii -Path (Join-Path $OutputDir 'SHA256SUMS.txt')
$lines
