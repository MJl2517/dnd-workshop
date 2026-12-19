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
$compiler = Get-ChildItem "$env:LOCALAPPDATA/electron-builder/Cache/nsis-*/*/makensis.exe" | Select-Object -First 1
if (!$compiler) { throw 'NSIS compiler required' }
$folder = "DnD-Workshop-$($package.version)-win-x64"
$out = (Resolve-Path $OutputDirectory).Path
$zip = "$out/$folder-portable.zip"
$setup = "$out/$folder-setup.exe"
if ((Test-Path $zip) -or (Test-Path $setup)) { throw 'Choose a clean output directory' }
$stage = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
$dest = "$stage/$folder"
function Add-PackageFile($file,$name) {
    $item = Get-Item -LiteralPath $file
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Link: $name" }
    [void][IO.Directory]::CreateDirectory((Split-Path "$dest/$name"))
    Copy-Item -LiteralPath $item.FullName -Destination "$dest/$name"
}
foreach ($name in $files) {
    if ($name -in 'src/demo/campaigns.mjs','package.json') { continue }
    if ($name -notmatch '(^src/.+\.(mjs|js|cjs|svg|png|html|txt|css)$|^src/features/room/qr/LICENSE$)') { throw "Review $name" }
    Add-PackageFile "$Root/$name" "resources/app/$name"
}
Add-PackageFile "$PSScriptRoot/campaigns.mjs" 'resources/app/src/demo/campaigns.mjs'
Add-PackageFile "$PSScriptRoot/test-main.mjs" 'resources/app/test-main.mjs'
@{name='dnd-workshop-test';productName='DnD Workshop Test';version=$package.version;main='test-main.mjs'} |
    ConvertTo-Json | Set-Content "$dest/resources/app/package.json" -Encoding ascii
foreach ($name in 'Start.cmd','START-HERE.txt') { Add-PackageFile "$PSScriptRoot/$name" $name }
$bins = 'chrome_100_percent.pak chrome_200_percent.pak d3dcompiler_47.dll dxcompiler.dll electron_wer.dll ffmpeg.dll icudtl.dat LICENSE LICENSES.chromium.html resources.pak snapshot_blob.bin v8_context_snapshot.bin version vk_swiftshader_icd.json vk_swiftshader.dll vulkan-1.dll'
Add-PackageFile "$runtime/electron.exe" 'DnD Workshop.exe'
foreach ($name in $bins.Split(' ')) { Add-PackageFile "$runtime/$name" $name }
foreach ($name in Get-ChildItem "$runtime/locales" -File -Filter '*.pak' -Name) { Add-PackageFile "$runtime/locales/$name" "locales/$name" }
$dest = (Resolve-Path $dest).Path
$manifest = "$stage\remove.nsh"
Get-ChildItem $dest -Recurse -File | ForEach-Object { 'Delete "$INSTDIR' + $_.FullName.Substring($dest.Length) + '"' } | Set-Content $manifest -Encoding ascii
Get-ChildItem $dest -Recurse -Directory | Sort-Object FullName -Descending | ForEach-Object { 'RMDir "$INSTDIR' + $_.FullName.Substring($dest.Length) + '"' } | Add-Content $manifest -Encoding ascii
& $compiler.FullName /V2 "/DVERSION=$($package.version)" "/DOUTPUT=$setup" "/DSOURCE=$dest" "/DMANIFEST=$manifest" "$PSScriptRoot/setup.nsi"
if ($LASTEXITCODE) { throw 'NSIS failed' }
[IO.Compression.ZipFile]::CreateFromDirectory($dest,$zip,'Fastest',$true)
Get-FileHash $zip,$setup

