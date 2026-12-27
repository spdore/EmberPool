# 本地验证

所有命令在仓库根目录运行。先按 [README](../README.md) 构建目标程序。请顺序执行，测试会复用工作目录和日志。原生检查在隐藏窗口运行，画面文件位于 `work/native`，报告位于 `work/reports`。

## 原生图像和输入

使用独立 PowerShell 会话，避免上一次测试的环境变量改变验证范围。

```powershell
./work/native-build.ps1 -Rebuild -Kernels -CheckAssets
./work/reference-build.ps1 -Stock
node work/verify-native.cjs work/bin/Ember.exe work/bin/Control.exe
$env:TEST_SSE2='1'
$env:BENCH_HUD='1'
node work/verify-native.cjs
node work/verify-native-replay.cjs
$env:TEST_STROKES='1'
$env:TEST_PAGED='1'
$env:TEST_CACHE_MIB='28'
$env:BENCH_RES='1920x1080'
node work/verify-native-replay.cjs
```

- 两个不同的程序可比较各场景的 RGB 回读。同一程序则用完整绘制、禁用缓存、完整输出作为参考。默认静帧检查还包括菜单和模拟输入。
- 连续回放逐帧计算两组 RGB 校验值。发生差异时脚本会重放并保存第一组有差异的图像。出杆回放覆盖四种机位。分块缓存在显存不足时允许回退，画面必须保持一致。
- 原生程序的 `--test --bounds-test` 检查球面、接触影和杆影覆盖范围。`--test --audio-test --complete` 离线合成整套曲目并检查峰值。二者均输出到 `work/reports/native.log`。

## 性能

[README](../README.md) 给出了帧率配对命令。首个参数是参考版，第二个是待测版。对照双方都支持界面时可以指定 `BENCH_HUD=1`。设置 `BENCH_SSE2=1` 可在两边使用兼容指令，`BENCH_PAGED=1` 仅对待测版启用分块缓存。隐藏窗口不包含前台交互、声音设备及屏幕扫描输出。

另开默认环境的 PowerShell 后分别运行下列命令。

```powershell
node work/benchmark-matches.cjs 9e6dca0
node work/benchmark-strokes.cjs
```

第一项采用相同 AI 决策比较物理计算时间及最终状态。第二项以 GPU 时间戳比较出杆瞬间恢复球下台布与重绘的成本。两者都不能直接折算为整局帧率。

## 网页

构建后运行 `node online/meter-test.mjs` 检查真实页面的帧率。设置 `METER_SIZE=2560x1440` 可指定物理像素尺寸。测试独立统计已完成的 WebGL 同步对象、绘制调用和刷新回调，核实没有空提交、队列不超过两帧，并检查暂停、恢复、尺寸变化和关闭计数器。GPU FPS 可能高于或低于刷新回调频率。测试窗口和实际游戏窗口的性能会随设备负载变化。

安装根目录和 online 的依赖后，在根目录依次运行 `npm test`、`node online/build.mjs`、`node online/transport-test.mjs`、`node online/match-test.mjs` 和 `node online/test.mjs`。最后一项需要 Chrome。构建和测试本地服务时使用回环地址。

以下几种 Electron 测试每次只设置一个环境变量，并确认对应的报告已刷新。

| 环境变量 | 预览命令 | 检查内容 |
| --- | --- | --- |
| `CLARITY_CHECK=1` | `npm run preview` | 视角、袋口和滤波 |
| `RETAIN_CHECK=1` | `npm run preview` | 连续帧与上下文恢复 |
| `PAGED_CHECK=3840x2160` | `npm run preview -- --force-device-scale-factor=1` | 分块缓存与全量重绘 |
