param([string]$OutputDir = (Split-Path $PSScriptRoot -Parent), [string]$PreviousZip)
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
$download = !$PreviousZip
if ($download) { $PreviousZip = [IO.Path]::GetTempFileName() }
try {
    if ($download) {
        Invoke-WebRequest -UseBasicParsing 'https://github.com/Sagatheror/oblachko/releases/download/v2.0.2/oblachko-2.0.2.zip?download=1' -OutFile $PreviousZip
    }
    if ((Get-FileHash $PreviousZip -Algorithm SHA256).Hash -ne '9b3bb2883439c3c5b61f41c9367c7bd4d08bf598e933c2ec1129b1e238d4e0e9') { throw 'Invalid recovery archive' }
    & $csc /nologo /target:winexe /optimize+ /codepage:65001 "/out:$exe" "/resource:$zip,release.zip" "/resource:$PreviousZip,previous.zip" /r:System.Web.Extensions.dll /r:System.IO.Compression.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll "$PSScriptRoot\Updater.cs" "$PSScriptRoot\Setup.cs"
    if ($LASTEXITCODE) { throw 'Compilation failed' }
} finally {
    if ($download) { Remove-Item -LiteralPath $PreviousZip }
}
$lines = foreach ($file in @($zip,$exe)) {
    (Get-FileHash $file -Algorithm SHA256).Hash.ToLowerInvariant() + '  ' + (Split-Path $file -Leaf)
}
$lines | Set-Content -Encoding Ascii -Path (Join-Path $OutputDir 'SHA256SUMS.txt')
$lines
