<p align="center">
  <img src="app/assets/crest.png" width="300" alt="余烬台球 · Ember Billiards">
</p>

# EmberPool · 余烬台球

一款可以离线练习、也可以开房约朋友对战的 3D 台球游戏。支持中式八球、斯诺克和绝技八球。绝技模式下可以消耗能量打出裂阵、定星、引潮和回锋。

在大厅或对局中按 **P**，左上角显示实时帧率，再按一次关闭。F3 仍然有效。网页和 Electron 开启计数时会在当前分辨率下独立渲染，左侧 GPU FPS 表示每秒完成的游戏渲染帧数，右侧 rAF 表示浏览器每秒触发的画面刷新回调次数。关闭计数、暂停或隐藏页面时停止额外渲染。

网页版可以点设置中的曲名选歌，按住 Shift 点击「下一首」可返回上一首。

## Windows 原生版

原生版支持离线人机对局。双击 `work/bin/Ember.exe`，在主菜单按 1 进入中式八球、2 进入绝技八球、3 进入斯诺克。游戏默认使用桌面分辨率和每个方向两倍超采样。按 Esc 调整音乐、视角和全屏设置。Tab 可以隐藏或恢复球桌上的操作面板。

从源码构建需要 Windows x64、支持 Direct3D 12 的显卡与驱动、MinGW-w64 GCC 和 windres、含 x64 fxc 的 Windows SDK、Node.js 24 和 npm。在项目根目录打开 PowerShell。

```powershell
npm ci
./work/native-build.ps1 -Kernels -CheckAssets
./work/bin/Ember.exe --fps
```

生成的 exe 内嵌模型、着色器、音效和 24 首实时合成的爵士乐，运行时无需 Node.js 或网络。可以加 `--eight`、`--skill` 或 `--sn` 跳过主菜单。原生版默认锁定瞄准机位，按 L 切换跟随。

## 网页、联机与 Electron

使用 Node.js 24 和 npm。在项目根目录执行以下命令。

```sh
npm ci
npm ci --prefix online
node online/build.mjs
cd online/dist
node server.cjs
```

在浏览器中打开 [本地球房](http://127.0.0.1:8080/)。选择单人练习，或在双人模式下创建房间。用另一扇浏览器窗口访问同一地址，输入六位房间号即可在本机测试双人对战。

如果只想玩离线桌面版，在项目根目录执行 `npm ci` 和 `npm start` 即可。桌面版使用 Electron，网页版需要支持 WebGL 2 的浏览器。

## 打第一杆

单击目标球瞄准球心，按住空格蓄力，松开击球。右键拖动可环视，滚轮控制远近。详细规则见[玩法与操作](玩法与操作.md)。

| 快捷键 | 作用 |
| --- | --- |
| V / H / R | 切换俯视、贴台、恢复默认镜头 |
| L | 瞄准时锁定机位或恢复跟随 |
| B | 切换出杆镜头 |
| C / G | 补巧粉、切换单人轨迹预演 |
| 1 至 4 | 选择绝技，再按同一数字取消 |
| P / F3 | 切换左上角实时帧率 |

## 项目结构

- [app](app/) 包含游戏规则、360 Hz 物理模拟、电脑对手与桌面入口。
- [app/engine](app/engine/) 使用 WebGL 2，复用对称球桌和酒瓶网格。台球的包围矩形只用来限定着色区域，着色器逐像素计算球面位置、深度、旋转号码和反光。固定机位复用未改变的区域，4K 可按需保存局部 HDR 与深度。镜头移动时重新绘制。拉远时保持原网格和材质细节。
- [app/sessions.mjs](app/sessions.mjs) 定义 24 首曲目。浏览器使用 Web Audio，原生版使用自己的混音器。网页版另可手动选听原有录音。
- [online](online/) 提供浏览器构建、WebSocket 房间和服务端击球结算。[联机说明与音频署名](online/README.md)列出了配置和素材来源。
- [work](work/) 包含测试、贴图生成和 Blender 脚本。日常游玩与构建无需重做烘焙。
- [native](native/) 包含 Win32 游戏循环、Direct3D 12 渲染器、HLSL、C 物理模拟及汇编。Windows x64 构建在启动时选择 AVX2 或 SSE2。可用 `--sse2` 强制走兼容路径，`--paged` 强制使用分块背景缓存。缓存空间不足时自动重画。

## 验证

从根目录运行 `npm test` 验证规则、几何、视角、技能和人机对局。完成网页构建后，`node online/match-test.mjs` 会在本地跑完整双人对局，`node online/test.mjs` 使用已安装的 Chrome 检查界面和重连。

### 对比图形性能

在装有 Chrome 的机器上运行 `node work/benchmark-webgl.mjs HEAD`，将当前工作区和最近一次提交作对照。也可把 `HEAD` 换成本地已有的提交号。设置 `CHROME_PATH` 可指定 Chromium 可执行文件。

脚本在同一浏览器中核对分辨率、HDR、采样数和各向异性过滤，然后交替运行两版游戏。每轮预热后使用相同的球位与输入，回读末帧以等待 GPU 完成。默认测量 1280×720 的八球和斯诺克，每个场景比较四轮平均帧耗时的中位数。负百分比表示耗时下降。任一场景变慢时脚本返回非零退出码。原始数据保存在 `work/reports/webgl-1280x720.json`。

可用 `BENCH_RES`、`BENCH_PAIRS`（正偶数）、`BENCH_FRAMES` 调整分辨率、配对轮次和移动镜头的每轮帧数。固定机位的 `map`、`roll` 和 `still` 每轮默认至少测 60 帧，可用 `BENCH_FIXED_FRAMES` 单独指定。用 `GAME_MODES`、`GAME_ACTIONS` 选择逗号分隔的场景，例如 `eight,sn` 和 `aim,far,map,roll`。请在同一设备、相近功耗和负载条件下比较。

### 原生画质与性能

先构建当前原生版，再运行下列命令。脚本依次使用同一个日志和工作目录，每次运行一个即可。参考版由本地 Git 对象 `9e6dca0` 构建，无需下载。Control 保留原始执行流程，ControlTrace 仅加入相同的计时和固定步长回放。

```powershell
./work/reference-build.ps1 -Stock
node work/verify-native.cjs work/bin/Ember.exe work/bin/Control.exe
node work/verify-native-replay.cjs
$env:GAME_MODES='eight'
$env:GAME_ACTIONS='steady,low,map,roll,skill,aim,orbit'
$env:BENCH_RES='2560x1440'
$env:BENCH_FRAMES='1200'
$env:BENCH_SECONDS='3.8'
$env:BENCH_PAIRS='2'
node work/benchmark-native.cjs work/bin/ControlTrace.exe work/bin/Ember.exe
```

比较结果保存在 `work/reports/native-paired.json`。脚本交替运行两版，在隐藏窗口使用实际交换链和 Present(0)，计入末帧 GPU 完成时间。固定帧数时，秒数指回放中的游戏时间。输出是渲染吞吐率，显示器实际刷新次数另计。可用时同时记录每轮前后的显卡温度、频率、占用与降频标记。请把固定机位、移动镜头和不同负载分开比较。

旧版没有操作面板。测新版带界面表现时，可从项目根目录运行 `./work/bin/Ember.exe --test --hud --bench --seconds=3 --scenes=steady,roll,skill,aim,orbit`，退出后读取 `work/reports/native.log`。更多检查见[测试说明](work/verification.md)。
