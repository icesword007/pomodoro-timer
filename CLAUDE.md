# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

桌面番茄钟（Pomodoro Timer），基于 Electron，纯原生 JS + HTML + CSS，无前端框架，无打包工具。

## Commands

```bash
# 启动开发（直接运行 Electron）
npm start

# 打包 Windows 安装包（输出到 dist/）
npm run build
```

重新安装 Electron 时需手动指定镜像（`.npmrc` 中有注释说明）：
```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install
```

## Architecture

```
main.js          # Electron 主进程：窗口、托盘、IPC 处理、SimpleStore 存储
preload.js       # 预加载脚本：通过 contextBridge 暴露 api 给渲染进程
renderer/
  index.html     # 单页面：三个 tab（计时器 / 任务 / 统计）
  app.js         # 渲染进程全部逻辑：状态管理、计时器、任务、统计图表
  style.css      # 全部样式
```

### 关键设计点

- **IPC 通道**：`store:get/set`、`tray:update`、`notify:show`，渲染进程通过 `window.api.*` 调用，主进程用 `ipcMain.handle` 响应
- **托盘控制**：托盘菜单通过 `mainWindow.webContents.send('tray:toggle'/'tray:skip')` 向渲染进程发指令；关闭窗口只隐藏不退出，退出须点托盘菜单"退出"
- **数据存储**：`SimpleStore`（main.js 内自实现）将 JSON 写入 `app.getPath('userData')/store.json`，存 `settings`、`tasks`、`sessions`、`currentTaskId`
- **图标生成**：tray 图标在运行时通过 zlib 手动编码 PNG buffer 生成，不依赖图片文件（Windows 不支持 SVG nativeImage）
- **统计图表**：用原生 Canvas 2D API 手绘柱状图，无第三方图表库
- **音效**：Web Audio API 合成，无音频文件依赖
