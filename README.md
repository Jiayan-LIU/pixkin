<p align="center">
  <img src="src-tauri/icons/128x128.png" width="128" alt="Pixkin" style="image-rendering: pixelated" />
</p>

<h1 align="center">Pixkin</h1>

<p align="center">
  一只住在你任务栏上的像素小宠物 · A pixel-art pet that lives on your taskbar
</p>

<p align="center">
  <a href="#中文">中文</a> · <a href="#english">English</a>
</p>

---

## 中文

Pixkin 是一个开源的像素风桌面宠物，用 [Tauri](https://tauri.app)（网页前端 + Rust）开发，体积小、占用低。目前优先支持 **Windows**，之后会支持 macOS / Linux。

### 它会做什么

- 🚶 在任务栏上走来走去，发呆、眨眼、睡觉
- 👀 鼠标靠近时会转头看你，停在它身上会害羞
- 🖱️ 可以用鼠标拖着走，松手会掉回地面
- 💗 点一下会开心地跳起来，双击会轮流转圈、挥手
- 🍎 右键可以喂食、摸摸头、哄它睡觉，也能打开设置或隐藏它
- 🪟 会跳到打开的窗口顶上坐着，窗口一动就掉下来
- ⌨️ 你敲键盘、点鼠标时它会跟着一下一下地拍（像 Bongo Cat），打得久了还会冒出 ♪。它只知道你按了，不会记下按的是什么，设置里可以关掉
- 💤 你离开一会儿，它也会睡着，等你回来再醒
- 💧 定时提醒你喝水、让眼睛休息一下
- 🧭 托盘图标：显示 / 隐藏、退出

### 与 analogg 联动

Pixkin 在本机 `127.0.0.1` 开了一个小接口：analogg 可以告诉宠物有几个 agent 对话在等你 / 出错 / 完成，宠物会挥手、担心或开心；analogg 也能读到宠物当前的样子和动作。两边互不依赖。协议见 [docs/analogg-bridge.md](docs/analogg-bridge.md)，调试可用 `node scripts/fake-analogg.mjs demo`。

### 下载

在 [Releases](../../releases) 页面下载 Windows 安装包（`.exe` 或 `.msi`）。
每次提交的最新构建也可以在 [Actions](../../actions) 里的 `pixkin-windows` 下载。

### 本地运行

需要先安装：

1. [Node.js](https://nodejs.org) 18 以上
2. [Rust](https://www.rust-lang.org/tools/install)
3. Windows 上还需要 *Microsoft C++ Build Tools*，详见 [Tauri 前置条件](https://tauri.app/start/prerequisites/)

然后：

```bash
git clone https://github.com/Jiayan-LIU/pixkin.git
cd pixkin
npm install
npm run dev      # 开发模式运行
npm run build    # 打包安装包，输出在 src-tauri/target/release/bundle/
```

### 项目结构

```
src/               前端：宠物的样子和行为
  sprites.js       像素图（用文字画的，改字母就能改造型）
  pet.js           状态机：待机 / 走路 / 睡觉 / 拖拽 / 掉落 / 开心
  pet-logic.js     动作优先级、提醒计时和窗口布局
src-tauri/         Rust 外壳：透明置顶窗口、托盘图标
scripts/           生成应用图标、处理宠物原画
  cutout-poses.py        给同一组动作抠图、对齐
  cutout-extra-poses.py  把新动作对齐到已有画面
```

### 参与贡献

欢迎一起来养它！看看 [CONTRIBUTING.md](CONTRIBUTING.md)。画新造型、加新动作、修 bug 都非常欢迎。

### 许可证

[MIT](LICENSE)

---

## English

Pixkin is an open-source pixel-art desktop pet built with [Tauri](https://tauri.app) (web frontend + Rust). It is tiny and light on resources. **Windows** comes first; macOS and Linux are planned.

### What it does

- 🚶 Wanders along your taskbar, idles, blinks and naps
- 👀 Turns to follow your mouse and gets shy when you hover
- 🖱️ Drag it anywhere; let go and it drops back down
- 💗 Click for a happy hop, or double-click to alternate between a spin and a wave
- 🍎 Right-click to feed it, pat its head, put it to sleep, open settings or hide it
- 🪟 Hops onto the top edge of open windows and falls off when they move
- ⌨️ Taps along as you type and click (Bongo Cat style) and sends up a ♪ on long typing runs. It only knows that a key or button was pressed, never which one, and you can turn it off in Settings
- 💤 Falls asleep while you’re away and wakes up when you return
- 💧 Reminds you to drink water and rest your eyes
- 🧭 Tray icon: show / hide, quit

### Download

Grab the Windows installer (`.exe` or `.msi`) from [Releases](../../releases).
Builds for every commit are also available as the `pixkin-windows` artifact under [Actions](../../actions).

### Run locally

Prerequisites:

1. [Node.js](https://nodejs.org) 18+
2. [Rust](https://www.rust-lang.org/tools/install)
3. On Windows, *Microsoft C++ Build Tools* — see [Tauri prerequisites](https://tauri.app/start/prerequisites/)

Then:

```bash
git clone https://github.com/Jiayan-LIU/pixkin.git
cd pixkin
npm install
npm run dev      # run in development mode
npm run build    # build installers into src-tauri/target/release/bundle/
```

### Project layout

```
src/               Frontend: how the pet looks and behaves
  sprites.js       Pixel art, drawn as text — edit the letters to redraw it
  pet.js           State machine: idle / walk / sleep / drag / fall / happy
  pet-logic.js     Action priorities, reminder timers and window layout
src-tauri/         Rust shell: transparent always-on-top window, tray icon
scripts/           App icon and artwork tools
  cutout-poses.py        Cut out and align a set of poses
  cutout-extra-poses.py  Fit new poses to the existing frame
```

### Contributing

Come help raise it! See [CONTRIBUTING.md](CONTRIBUTING.md). New sprites, new behaviours and bug fixes are all welcome.

### License

[MIT](LICENSE)
