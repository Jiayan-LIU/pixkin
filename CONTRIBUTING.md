# 参与贡献 · Contributing

感谢你愿意帮忙！Thanks for helping out!

## 中文

### 怎么开始

1. Fork 本仓库，新建一个分支：`git checkout -b feat/my-idea`
2. 按 [README](README.md#本地运行) 跑起来：`npm install && npm run dev`
3. 改好后提交 Pull Request，简单说明改了什么、为什么改，最好附一张截图或 GIF

### 可以做什么

- **画新造型**：在 `src/sprites.js` 里每个字母就是一个像素，复制一帧改一改就行。改完运行 `npm run icon` 可以重新生成应用图标。
- **加新动作**：在 `src/pet.js` 的状态机里加一个新状态（比如坐下、挥手）。
- **修 bug / 适配平台**：macOS、Linux、多显示器、高 DPI 等。

### 约定

- 美术素材必须是**原创**或允许开源使用的授权，不要提交任何现有游戏 / 动画角色的素材。
- 提交信息尽量清楚，例如 `feat: add sitting animation`、`fix: pet falls through taskbar`。
- 提 PR 前确保 `npm run build` 能通过。
- 友善交流 🙂

## English

### Getting started

1. Fork the repo and create a branch: `git checkout -b feat/my-idea`
2. Run it as described in the [README](README.md#run-locally): `npm install && npm run dev`
3. Open a Pull Request describing what changed and why — a screenshot or GIF helps a lot

### Ideas

- **New sprites**: in `src/sprites.js` every letter is one pixel. Copy a frame and edit it. Run `npm run icon` to regenerate the app icon.
- **New behaviours**: add a state to the state machine in `src/pet.js` (sitting, waving…).
- **Bug fixes / platform support**: macOS, Linux, multiple monitors, high DPI, etc.

### Guidelines

- Art must be **original** or under a licence that allows open-source use. Please don't submit art of existing game or anime characters.
- Write clear commit messages, e.g. `feat: add sitting animation`, `fix: pet falls through taskbar`.
- Make sure `npm run build` passes before opening a PR.
- Be kind 🙂
