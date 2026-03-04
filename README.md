# Zen Glance

*[Read this in Chinese/中文版](README_cn.md)*
**Zen Glance** is a powerful Chrome/Edge extension that mimics the elegant "Glance" feature from the Zen Browser. With a simple keyboard shortcut (**⌘(Cmd) + Click** on macOS or **Ctrl + Click** on Windows), you can instantly preview any webpage link in a beautiful, floating overlay panel without switching tabs.

![Zen Glance Screenshot](screenshot.png)

## Features ✨

- **Instant Previews**: Cmd+Click (or Ctrl+Click) any link to preview it in a floating Iframe window.
- **Proxy Architecture Anti-Blocking**: Bypasses most website restrictions (like `X-Frame-Options` and `Content-Security-Policy` limits) via its unique local Proxy Iframe architecture and Declarative Net Request (DNR) modification.
- **Graceful Error Handling**: Intelligently detects situations where previews fail (e.g., dead links, severe network interrupts, or un-bypassable redirects) and gracefully falls back to an "Open in New Tab" interface.
- **Keyboard Shortcuts**: Uses native escape routing. Press `Esc` to initiate a close prompt, and `Esc` again to close the panel instantly. Press `Enter` on a failed link to rapidly open it in a new tab.

## Current Technical Limitations ⚠️

While Zen Glance attempts to provide a seamless native-like experience, browser extension sandboxing limits some capabilities compared to a native browser layer:

1. **Loss of Login State (SameSite Cookie Isolation)**: 
    * Due to the implementation of the Proxy page architecture designed to bypass SPA (Single Page Application) routing deadlocks, Zen Glance creates a cross-scheme context (`chrome-extension://` holding `https://`).
    * Modern browsers strictly isolate third-party and `SameSite` authenticated cookies in this context. **As a result, sites previewed inside the Glance panel will often appear logged out (as guest sessions) even if you are logged into them on the main browser tab.**
    * _Tip:_ This extension is currently best suited for reading documentation, articles, and public repositories rather than deeply interacting with authenticated private web apps.

2. **Aggressive SPA Blocks & 301 Redirects**:
    * Some highly secure Single Page Applications actively combat being framed by aggressively altering their domain paths or bouncing around heavy internal redirects. The extension counteracts this using dynamic Session Rules and a strict 8-15 second Watchdog timer to ensure you are never left staring at an infinite load.

## Installation / Development 🛠️

First, ensure you have Node.js and a package manager (pnpm/npm/yarn) installed.

### 1. Build the Extension
```bash
npm install
npm run build
```

### 2. Load into Chrome
1. Open Chrome and navigate to `chrome://extensions/`
2. Enable **Developer mode** (toggle in the top right corner).
3. Click **Load unpacked**.
4. Select the `build/chrome-mv3-prod/` directory that was generated.

### 3. Development Mode
To actively modify the source code and use hot-reloading:
```bash
npm run dev
```
*(Load `build/chrome-mv3-dev/` into your browser instead.)*

## Tech Stack 💻
- Framework: [Plasmo](https://docs.plasmo.com/)
- View: React 18, injected as Content Scripts
- Background: Service Workers (`background.ts`) & Chrome `declarativeNetRequest` APIs

## Privacy
Zen Glance does not track you, does not inject ads, and requires permissions strictly limited to the absolute minimum needed to provide iframe security stripping and tab control.
