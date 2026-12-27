param([switch]$Art,[switch]$Rebuild,[switch]$Kernels,[switch]$ShadersOnly,[switch]$FullWarnings,[switch]$CheckAssets)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
foreach ($dir in 'work/native/art','work/native/shaders','work/bin','work/reports') {
    [void][IO.Directory]::CreateDirectory((Join-Path $PWD.Path $dir))
}
function Assert-LocalBuildResult([string] $step){
    if ($LASTEXITCODE -ne 0) {throw "$step failed ($LASTEXITCODE)"}
}
if ($Kernels) {
    & gcc -O3 -std=gnu17 -Wall -Wextra -ffp-contract=off -fno-fast-math -o work/bin/kernels.exe native/verify.c native/x64.S
    Assert-LocalBuildResult 'Kernel build'
    & work/bin/kernels.exe | Tee-Object -FilePath work/reports/kernels.txt
    Assert-LocalBuildResult 'Kernel tests'
}
$controls=Get-Item -LiteralPath 'work/native/art/controls.png' -ErrorAction SilentlyContinue
$changed=Get-Item -LiteralPath 'app/index.html','work/controls.cjs' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
$allArt=$Art -or !(Test-Path -LiteralPath 'work/native/art/labels.png')
if ($allArt -or !$controls -or $controls.LastWriteTime -lt $changed.LastWriteTime) {
    $env:NATIVE_ART=if($allArt){'1'}else{'controls'}
    try {
        & npm run preview
        Assert-LocalBuildResult 'Generate local art'
        if(!(Test-Path -LiteralPath 'work/native/art/controls.png')){throw 'Missing original control icons'}
    } finally {
        Remove-Item -LiteralPath Env:/NATIVE_ART -ErrorAction SilentlyContinue
    }
}
$kits=Join-Path ${env:ProgramFiles(x86)} 'Windows Kits/10/bin'
$compiler=Get-ChildItem -Path "$kits/*/x64/fxc.exe" | Sort-Object FullName -Descending | Select-Object -First 1
if (!$compiler) {throw 'Windows SDK x64 fxc.exe missing'}
$header=Get-ChildItem native/shaders -Filter *.hlsli | Sort-Object LastWriteTime -Descending | Select-Object -First 1
$entries=@()
foreach ($src in Get-ChildItem native/shaders -Filter *.hlsl) {
    $body=Get-Content -Raw -LiteralPath $src.FullName
    foreach ($hit in [regex]::Matches($body,'\b((?:vs|ps)_\w+)\(')) {
        $name=$hit.Groups[1].Value
        $entries+=$name
        $out='work/native/shaders/'+$name+'.cso'
        $dest=Get-Item -LiteralPath $out -ErrorAction SilentlyContinue
        if ($Rebuild -or !$dest -or $dest.LastWriteTime -lt $src.LastWriteTime -or $dest.LastWriteTime -lt $header.LastWriteTime) {
            $target=$name.Substring(0,2)+'_5_0'
            & $compiler.FullName /nologo /E $name /T $target /O3 /Qstrip_debug /Qstrip_reflect /Fo $out $src.FullName | Out-Null
            Assert-LocalBuildResult $name
        }
    }
}
$entries -join "`n" | Set-Content -Encoding Ascii -LiteralPath work/native/entries.txt
if($ShadersOnly){return}
$packCheckBefore=$env:CHECK_PACK
try {
    if($CheckAssets){$env:CHECK_PACK='1'}
    & node work/forge.mjs
    Assert-LocalBuildResult 'Asset pack'
} finally {
    $env:CHECK_PACK=$packCheckBefore
}
& windres -i work/native/assets.rc -o work/native/assets.o -O coff
Assert-LocalBuildResult 'Resource compilation'
$opts=@('-Wall','-Wextra')
if (!$FullWarnings){$opts+=@('-Wno-unused-function','-Wno-unused-variable')}
& gcc -std=gnu17 -O3 -ffp-contract=off -fno-fast-math -fno-math-errno @opts -finput-charset=UTF-8 -fexec-charset=UTF-8 -Iwork/native -municode -mwindows -static -s native/win.c native/x64.S work/native/assets.o -ld3d12 -ldxgi -ldxguid -lwindowscodecs -lole32 -luuid -lgdi32 -lwinmm -o work/bin/Ember.exe
Assert-LocalBuildResult 'Win64'
if($CheckAssets){
    $check=Start-Process -FilePath (Join-Path $PWD.Path 'work/bin/Ember.exe') -ArgumentList '--test --check-assets --audio-test' -WorkingDirectory $PWD.Path -WindowStyle Hidden -Wait -PassThru
    Copy-Item -LiteralPath 'work/reports/native.log' -Destination 'work/reports/check-assets.log' -Force
    Get-Content -LiteralPath 'work/reports/check-assets.log' | Select-String 'Assets |Archive passed|Textures passed|Audio passed|ERROR'
    if($check.ExitCode){throw 'Packed resource verification failed'}
    Remove-Item -LiteralPath 'work/native/unpacked.bin'
    Remove-Item -LiteralPath 'work/native/originals.bin'
}
