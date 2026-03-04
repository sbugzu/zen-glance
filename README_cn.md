# Zen Glance

*[Read this in English](README.md)*
**Zen Glance** 是一款强大的 Chrome/Edge 浏览器扩展，它模仿了 Zen 浏览器中优雅的 "Glance"（一瞥）功能。只需一个简单的快捷键（macOS 上为 **⌘(Cmd) + Click**，Windows 上为 **Ctrl + Click**），您就可以在不需要切换标签页的情况下，以一个漂亮的悬浮面板瞬间预览任何网页链接。

![Zen Glance 运行截图](screenshot.png)

## 功能 ✨

- **即时预览**：通过 Cmd+Click (或 Ctrl+Click) 任何链接，即可在一个悬浮的 Iframe 窗口中预览。
- **Proxy 架构防屏蔽**：通过其独特的本地 Proxy Iframe 架构和声明式网络请求 (Declarative Net Request, DNR) 修改，绕过了大多数网站的限制（如 `X-Frame-Options` 和 `Content-Security-Policy` 限制）。
- **优雅的错误降级**：智能检测预览失败的情况（例如死链、严重的网络中断或无法绕过的重定向），并优雅地降级回退到“在新标签页中打开”的错误提示界面。
- **键盘快捷键**：使用原生的 Esc 路由机制。按下 `Esc` 键发起关闭确认，再次按下 `Esc` 键立即关闭面板。在失败界面按下 `Enter` 键可快速在新标签页中打开报错链接。

## 当前技术限制 ⚠️

虽然 Zen Glance 致力于提供无缝的原生般体验，但与浏览器原生内核层相比，浏览器扩展的沙箱机制限制了某些能力：

1. **登录状态丢失（SameSite Cookie 隔离）**：
    * 由于采用了 Proxy 页面架构来绕过 SPA（单页面应用）的路由死锁，Zen Glance 创建了一个跨协议的上下文（使用 `chrome-extension://` 嵌套 `https://`）。
    * 现代浏览器在此上下文中会严格隔离第三方 Cookie 和 `SameSite` 认证 Cookie。**结果就是：即使您在浏览器的主标签页上已经登录了某个网站，当在 Glance 面板内部预览该网站时，它通常会显示为未登录状态（游客会话）。**
    * _建议：_ 此扩展目前最适合用于快速查阅文档、文章和公共代码仓库，而不是在此之上深度交互那些需要繁琐认证的私有 Web 应用。

2. **激进的 SPA 拦截与 301 重定向**：
    * 一些安全性极高的单页应用会通过猛烈改变它们的域名路径或触发沉重的内部重定向，来积极对抗被 iframe 嵌套。该扩展利用动态的 Session Rules 和严格的 8-15 秒全局看门狗 (Watchdog) 定时器来对抗这一现象，以确保您永远不会盯着一个无限加载的白屏发呆。

## 安装 / 开发 🛠️

首先，请确保您已经安装了 Node.js 和相应的包管理器 (pnpm/npm/yarn)。

### 1. 构建扩展
```bash
npm install
npm run build
```

### 2. 加载到 Chrome
1. 打开 Chrome 浏览器并导航到 `chrome://extensions/`
2. 开启右上角的 **开发者模式 (Developer mode)**。
3. 点击 **加载已解压的扩展程序 (Load unpacked)**。
4. 选择刚刚生成的 `build/chrome-mv3-prod/` 目录。

### 3. 开发模式
如果您需要经常修改代码并使用热更新：
```bash
npm run dev
```
*(此时请在浏览器中加载 `build/chrome-mv3-dev/`。)*

## 技术栈 💻
- 框架: [Plasmo](https://docs.plasmo.com/)
- 视图层: React 18，作为内容脚本 (Content Scripts) 注入
- 后台: Service Workers (`background.ts`) & Chrome `declarativeNetRequest` APIs

## 隐私
Zen Glance 不会追踪您，不会注入包含广告的内容，并且仅请求绝对最小化的权限，这些权限仅用于剥离 iframe 安全限制以及进行标签页控制。
