# Rebuild the public reference from its local Git object. Keep one stock
# executable and another with only the current benchmark clock backported.
param([switch]$Stock)
$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $project
try {
    $base='9e6dca0b40b4e5aafb43ad731fd5d5ba3e3c4952'
    $out=Join-Path $project 'work/bench/cloud-reference'
    foreach($dir in @($out,"$out/work/native/art","$out/work/native/shaders","$out/work/bin","$out/work/reports","$project/work/bin")){
        [void][IO.Directory]::CreateDirectory($dir)
        if((Get-Item -LiteralPath $dir).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Use a local build folder'}
    }
    $archive=Join-Path $out 'snapshot.tar'
    & git archive --format=tar "--output=$archive" $base -- app native work/forge.mjs work/native-build.ps1
    if($LASTEXITCODE){throw 'Missing public baseline. This benchmark requires a repository with the original commit.'}
    & tar -xf $archive -C $out
    if($LASTEXITCODE){throw 'Could not expand the reference snapshot'}
    Remove-Item -LiteralPath $archive
    foreach($name in 'artwork','numbers','scratches','labels'){
        $art="work/native/art/$name.png"
        if(!(Test-Path -LiteralPath $art)){throw 'Build the current native game first to generate identical artwork'}
        Copy-Item -LiteralPath $art -Destination "$out/$art"
    }
    function Build-EmberControl([string]$name){
        Push-Location -LiteralPath $out
        try {
            & ./work/native-build.ps1 -Rebuild
            if(!$? -or $LASTEXITCODE){throw 'Baseline compilation failed'}
            Copy-Item -LiteralPath 'work/bin/Ember.exe' -Destination "$project/work/bin/$name.exe"
        } finally {
            Pop-Location
        }
    }
    if($Stock){Build-EmberControl 'Control'}
    $ref=Join-Path $out 'native/run.h'
    $old=[IO.File]::ReadAllText($ref)
    $new=[IO.File]::ReadAllText((Join-Path $project 'native/run.h')).Replace([string][char]13,'')
    $timer=[regex]::Match($new,'(?s)static void benchmark\(.*?(?=static int listed\()').Value
    $parse=[regex]::Match($new,'(?s)    const wchar_t \*trace=wcsstr.*?(?=    int sn=wcsstr)').Value
    if(!$timer -or !$parse){throw 'The benchmark format has changed'}
    $patched=[regex]::Replace($old,'(?s)static void benchmark\(.*?(?=static int listed\()',$timer)
    $patched=$patched.Replace('    int sn=wcsstr',$parse+'    int sn=wcsstr').Replace('benchmark(i,sn,profile,length);','benchmark(i,sn,profile,length,fixed);')
    if(!$patched.Contains('benchmark(i,sn,profile,length,fixed);')){throw 'Could not replace reference timer'}
    [IO.File]::WriteAllText($ref,$patched,[Text.UTF8Encoding]::new($false))
    Build-EmberControl 'ControlTrace'
} finally {
    Pop-Location
}
