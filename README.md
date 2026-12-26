<p align="center">
  <img src="app/assets/crest.png" width="300" alt="余烬台球 · Ember Billiards">
</p>

# EmberPool · 余烬台球

一款可以离线练习、也可以开房约朋友对战的 3D 台球游戏。支持中式八球、斯诺克和绝技八球。绝技模式下可以消耗能量打出裂阵、定星、引潮和回锋。

## 快速开始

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
| B | 切换出杆镜头 |
| C / G | 补巧粉、切换单人轨迹预演 |
| 1 至 4 | 选择绝技，再按同一数字取消 |
| F3 | 显示帧率 |

## 项目结构

- [app](app/) 包含游戏规则、360 Hz 物理模拟、电脑对手与桌面入口。
- [app/engine](app/engine/) 使用 WebGL 2，复用对称球桌和酒瓶网格，用解析球面绘制台球和旋转的号码。固定机位会复用背景颜色与深度。
- [online](online/) 提供浏览器构建、WebSocket 房间和服务端击球结算。[联机说明与音频署名](online/README.md)列出了配置和素材来源。
- [work](work/) 包含测试、贴图生成和 Blender 脚本。日常游玩与构建无需重做烘焙。
- [native](native/) 包含 Windows Direct3D 12 渲染实验、HLSL 着色器、C 物理引擎和汇编内核。

> [!NOTE]
> 原生程序目前用于离屏测试、截图及性能测量。完整可玩版本请使用网页或 Electron 入口。

## 验证

从根目录运行 `npm test` 验证规则、几何、视角、技能和人机对局。完成网页构建后，`node online/match-test.mjs` 会在本地跑完整双人对局，`node online/test.mjs` 使用已安装的 Chrome 检查界面和重连。

原生实验需要 Windows x64、MinGW-w64 GCC、windres 和 Windows SDK 的 fxc。安装根目录依赖后在 PowerShell 中运行以下命令。

```powershell
./work/native-build.ps1 -Kernels
./work/bin/Ember.exe --test --bench --taa --seconds=5
```

结果写入 `work/reports/native.log`。去掉 `--taa` 可对照全程超采样路径。
