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
    # Only change the clock. In particular, no code added to the current
    # renderer or the GPU cadence diagnostics is ever imported into this build.
    $reset=@'
    if(fixed){
        prepare(scene,sn);
        render_game(0.);
        finish_screen();
    }
    drain();
'@
    $parse=@'
    const wchar_t *trace=wcsstr(args,L"--frames=");
    unsigned fixed=trace?wcstoul(trace+9,NULL,10):0;
    if(trace && (!fixed || fixed>250000 || length/fixed>.1 || (profile && fixed!=PROFILE_FRAMES)))
        fatal("Invalid frame count or fixed interval");
    if(trace)log_line("Fixed trace: %u frames, %.6f seconds of game time",fixed,length);

'@
    $patched=$old.Replace('int profile,double seconds){','int profile,double seconds,unsigned fixed){')
    $patched=[regex]::Replace($patched,'    drain\(\);(?=\r?\n    if\(profile\)profile_begin\(\))',$reset)
    $patched=$patched.Replace('        act(scene,t-start,limit(t-prev,0.,.1));prev=t;','        if(fixed)act(scene,seconds*(n+1)/fixed,seconds/fixed);else act(scene,t-start,limit(t-prev,0.,.1));prev=t;')
    $patched=$patched.Replace('(profile?n<PROFILE_FRAMES:','(fixed?n<fixed:profile?n<PROFILE_FRAMES:')
    $patched=$patched.Replace('    int sn=wcsstr',$parse+'    int sn=wcsstr').Replace('benchmark(i,sn,profile,length);','benchmark(i,sn,profile,length,fixed);')
    if(!$patched.Contains('benchmark(i,sn,profile,length,fixed);')){throw 'Could not replace reference timer'}
    [IO.File]::WriteAllText($ref,$patched,[Text.UTF8Encoding]::new($false))
    Build-EmberControl 'ControlTrace'
} finally {
    Pop-Location
}
