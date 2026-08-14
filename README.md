# Mini SSH

> 一个极简、优雅的 Windows SSH 客户端，采用莫兰迪色系（Morandi）设计语言。

Mini SSH 基于 Electron + xterm.js + ssh2 构建，提供流畅的终端体验和克制的视觉设计。支持域名/IP 连接、密码与密钥认证、多会话管理、独立弹出窗口。

## ✨ 功能特性

- **DNS 域名解析** — 自动判断输入是 IP 还是域名，通过系统 `getaddrinfo` 解析（支持 IPv4 / IPv6）
- **双认证方式** — 密码认证 + SSH 私钥认证（支持密钥文件浏览、私钥文本、passphrase）
- **多会话管理** — 侧边栏会话列表，一键连接/断开/编辑/删除
- **会话持久化** — 会话配置自动保存，重启不丢失
- **独立弹出窗口** — 终端可弹出为独立小窗，任意拖动缩放，主窗口最小化互不影响
- **右键菜单** — 终端内复制 / 粘贴 / 全选 / 清屏
- **莫兰迪配色** — oklch 感知均匀色板，暖象牙白 + 灰蓝绿强调，极简无卡片设计

## 🛠 技术栈

| 技术 | 用途 |
|------|------|
| [Electron](https://www.electronjs.org/) | 桌面应用框架 |
| [xterm.js](https://xtermjs.org/) | 终端模拟器 |
| [ssh2](https://github.com/mscdex/ssh2) | SSH 协议实现 |
| [electron-builder](https://www.electron.build/) | Windows 安装包打包 |

## 📦 快速开始

### 环境要求

- Node.js ≥ 20
- Windows 10/11

### 安装依赖

```bash
npm install
```

### 开发运行

```bash
npm start
# 或
npm run dev
```

## 🚀 打包安装程序

```bash
# 生成 NSIS 安装程序（可自定义安装目录）
npm run build

# 生成免安装单文件版
npm run build:portable
```

打包产物输出到 `dist/` 目录：

- `Mini SSH Setup x.x.x.exe` — NSIS 安装程序
- `Mini SSH x.x.x.exe` — 便携版

### 修改版本号

编辑 `package.json` 中的 `version` 字段，重新打包即可。例如 `2.0.0` → `2.0.1`。

## 📖 使用说明

1. 点击侧边栏「新建」创建会话
2. 输入会话名称、主机地址（IP 或域名，如 `github.com`）、端口（默认 22）、用户名（可选）、密码（可选）
3. 选择认证方式：密码 或 私钥
4. 点击「连接」建立 SSH 会话
5. 右键会话可：编辑 / 独立窗口 / 删除

### 快捷键与交互

| 操作 | 说明 |
|------|------|
| 终端右键 | 复制 / 粘贴 / 全选 / 清屏 |
| 会话右键 | 连接 / 断开 / 编辑 / 独立窗口 / 删除 |
| `Ctrl+N` | 新建会话 |

## 🗂 项目结构

```
morandi-ssh/
├── main.js              # Electron 主进程：SSH 管理 + IPC + DNS 解析 + 窗口控制
├── preload.js           # contextBridge 安全桥接（window.mini API）
├── renderer/
│   ├── index.html       # 主窗口界面
│   ├── style.css        # 莫兰迪配色设计系统
│   ├── app.js           # 主窗口逻辑（会话管理、终端、右键菜单）
│   ├── popup.html       # 独立窗口界面
│   └── popup.js         # 独立窗口逻辑
├── package.json         # 项目配置与打包脚本
└── server.js            # （遗留）浏览器模式开发服务器
```

## 🔒 数据存储

会话配置存储在系统用户数据目录（`app.getPath('userData')`），即：

```
%APPDATA%\Mini SSH\sessions.json
```

> ⚠️ 会话文件包含明文密码，请勿将其提交到版本库或公开分享。

## 📄 License

[MIT](./LICENSE)
