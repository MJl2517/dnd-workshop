param([Parameter(Mandatory)][string]$OutputDirectory, [string]$Root = (Split-Path $PSScriptRoot))
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$package = Get-Content -Raw -LiteralPath "$Root/package.json" | ConvertFrom-Json
$runtime = "$Root/.runtime"
if ((Get-Content "$runtime/version" -Raw).Trim() -ne $package.devDependencies.electron) { throw 'Wrong Electron version' }
$pe = [IO.BinaryReader]::new([IO.File]::OpenRead("$runtime/electron.exe"))
try {
    $pe.BaseStream.Position = 60
    $pe.BaseStream.Position = $pe.ReadInt32() + 4
    if ($pe.ReadUInt16() -ne 0x8664) { throw 'Expected x64' }
} finally { $pe.Dispose() }
$files = git -C $Root ls-files -- src package.json
if ($LASTEXITCODE -or $package.main -notin $files) { throw 'Missing tracked app files' }
$folder = "DnD-Workshop-$($package.version)-win-x64"
$zip = Join-Path (Resolve-Path $OutputDirectory) "$folder.zip"
$archive = [IO.Compression.ZipFile]::Open($zip,'Create')
function Add-PackageFile($file,$name) {
    $item = Get-Item -LiteralPath $file
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Link: $name" }
    [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$item.FullName,"$folder/$name",'Fastest')
}
try {
    foreach ($name in $files) {
        if ($name -eq 'src/demo/campaigns.mjs') { continue }
        if ($name -notmatch '(^package\.json$|^src/.+\.(mjs|js|cjs|svg|png|html|txt|css)$|^src/features/room/qr/LICENSE$)') { throw "Review $name" }
        Add-PackageFile "$Root/$name" $name
    }
    Add-PackageFile "$PSScriptRoot/campaigns.mjs" 'src/demo/campaigns.mjs'
    foreach ($name in 'Start.cmd','START-HERE.txt') { Add-PackageFile "$PSScriptRoot/$name" $name }
    $bins = 'chrome_100_percent.pak chrome_200_percent.pak d3dcompiler_47.dll dxcompiler.dll electron_wer.dll electron.exe ffmpeg.dll icudtl.dat LICENSE LICENSES.chromium.html resources.pak snapshot_blob.bin v8_context_snapshot.bin version vk_swiftshader_icd.json vk_swiftshader.dll vulkan-1.dll resources/default_app.asar'
    foreach ($name in $bins.Split(' ')) { Add-PackageFile "$runtime/$name" ".runtime/$name" }
    foreach ($name in Get-ChildItem "$runtime/locales" -File -Filter '*.pak' -Name) { Add-PackageFile "$runtime/locales/$name" ".runtime/locales/$name" }
} finally { $archive.Dispose() }
Get-FileHash $zip
