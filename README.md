<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/skyrail-banner-dark.svg">
    <img src="docs/assets/skyrail-banner.svg" alt="Skyrail · 天轨 — Codex + your Mac" width="100%">
  </picture>
</p>

<h1 align="center">Local Codex. Live Computer Use.</h1>

<p align="center">Self-host on your Mac. Stream to a browser. Let AI act. Take over.</p>

<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>

<p align="center">
  <a href="https://github.com/eminentgu/skyrail/actions/workflows/ci.yml"><img src="https://github.com/eminentgu/skyrail/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-526c7c" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/macOS-14%2B-526c7c" alt="macOS 14 or newer for native features">
  <img src="https://img.shields.io/badge/Node.js-22.12%2B-526c7c" alt="Node.js 22.12 or newer">
</p>

<p align="center"><a href="#try-it-locally">Quick start</a> · <a href="docs/README.md">Documentation</a> · <a href="docs/GETTING-STARTED.md">Permissions & testing</a> · <a href="https://github.com/eminentgu/skyrail/issues/new/choose">Report an issue</a> · <a href="https://eminentgu.github.io/skyrail/">Documentation website</a></p>

---

**Skyrail is a self-hosted, browser-streamed Computer Use workspace powered by local Codex.** Run Codex and the control service on your own Mac, stream live app or desktop views to a desktop or phone browser, let AI operate applications, and take over yourself. Build your own **Dot / Grok bot / Hark-style experience** around the Codex runtime you already use.

> [!NOTE]
> **Early access · self-hosted · single user.**

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/skyrail-desktop-dark.png">
    <img src="docs/assets/skyrail-desktop.png" alt="Skyrail local web interface with conversation/computer navigation and a message composer" width="100%">
  </picture>
</p>

<p align="center"><sub>Actual local interface · The current product UI is in Chinese; documentation is available in English and Chinese.</sub></p>

**[Take a visual tour →](docs/VISUAL-GUIDE.md)**

## From conversation to action

<table>
  <tr>
    <td width="50%" valign="top"><strong>Local Codex Computer Use</strong><br><br>Codex drives execution; native Mac tools connect to real apps. Keep your sessions, files and working directories.</td>
    <td width="50%" valign="top"><strong>A live computer view in your browser</strong><br><br>Stream app views to a desktop or phone browser, with trackpad gestures, zoom and text input.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><strong>See the work. Step in.</strong><br><br>Watch a selected app; use macOS Screen Sharing to control the whole desktop yourself.</td>
    <td width="50%" valign="top"><strong>Files that follow the task</strong><br><br>Attach uploads or project files and download the results. Upload limit: 50 MiB per file.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><strong>Your existing Codex</strong><br><br>Use the runtime and account you already have, without a separate agent execution stack.</td>
    <td width="50%" valign="top"><strong>Connect to your own Mac</strong><br><br>A password gateway and your HTTPS tunnel keep the workspace on your machine.</td>
  </tr>
</table>

**Desktop control.** Drag the computer button anywhere on screen; click it to open or fold the computer window. The title-bar **−** button also folds it while preserving the connection. Desktop offers floating, sidebar and maximize layouts. **Controls** opens one flat panel beside the desktop viewer or below the phone viewer, with layout, sharing, quality, takeover and keyboard actions together. Controls default to hidden and never cover the remote picture. Both floating windows and the desktop sidebar have bounded, remembered sizes. Connect to view, use the title-bar **Take control** button next to minimize to operate the Mac, and press **Esc** to release. Keyboard input follows focus: click chat to type locally, or the remote picture to type on the Mac. The controlled pointer appears inside the video. Phone input supports trackpad and direct tap modes. After taking control, tap the title-bar keyboard icon to type; Tab, Return, Backspace and Esc appear below the picture. Shrinking a floating window at its minimum size folds it. Attachments and settings expand from the compact chat composer.

**Connection credentials.** Screen Sharing authentication is separate from unlocking the Mac. Optionally remember the first successful login in the host Mac’s Keychain for automatic subsequent connections. Passwords are not stored in browser storage or chat history, and can be forgotten from the computer menu. Enter lock-screen passwords yourself in the remote display.

[Optional WebRTC desktop video, system audio and TURN setup (Chinese)](docs/DESKTOP-MEDIA.md)

**Web languages and weak connections.** Use the language button in the Web header to switch between English and Chinese. The single-app stream prioritizes current frames and lowers resolution and JPEG quality as delivery slows. Full desktop offers Auto, High quality, and Connection first. Auto reduces quality and frame rate on congestion, then recovers gradually; manual modes are not overridden by heartbeats. Picture quality depends on the negotiated encoding.

**Image chat:** select a picture, paste a screenshot, or drop files into the conversation. Preview before sending and open sent images at a larger size. PNG / JPEG / WebP / GIF reach Codex as native visual input (20 MiB per image; general files remain 50 MiB). [Image help](SUPPORT.md#image-chat).

Skyrail does not include a model subscription or bundle the desktop app’s private computer-use engine.

## Try it locally

Start with the browser interface. **Accessibility, Screen Recording, Screen Sharing, and administrator access are not required to install dependencies, run tests, build the UI, or open it.** Real tasks need an authenticated Codex CLI; desktop features need additional permissions.

Requirements: Node.js 22.12+; macOS 14+ and Xcode Command Line Tools for native features. CI uses Node.js 22. The currently validated Codex CLI is `0.165.0-alpha.1.2`; other versions need compatibility checks.

```sh
git clone https://github.com/eminentgu/skyrail.git
cd skyrail
npm ci
npm run doctor
npm run dev
```

Open **[http://127.0.0.1:4317](http://127.0.0.1:4317)**. Stop the foreground server with Ctrl+C. If Codex is not on PATH, use `CODEX_BIN=/absolute/path/to/codex npm run dev`.

> [!IMPORTANT]
> Before sending your first task, open the composer settings and turn off **Allow all operations** if you want workspace-scoped execution with approvals. Full access is currently the default; it does not grant macOS permissions.

For native app control, build the helper with `npm run setup:mac`, then grant the permissions required for that feature. Enable macOS Screen Sharing separately for manual desktop control. **[Follow the setup and permission guide →](docs/GETTING-STARTED.md)**

## Enable only what you need

| Feature | Additional requirement |
| --- | --- |
| UI, JavaScript tests, frontend build | No macOS privacy permission or model login |
| Real Codex conversations | Installed, authenticated Codex CLI |
| Agent app observation/input | Native helper, Screen Recording and Accessibility |
| Manual full-desktop control | macOS Screen Sharing and your own Mac account login |
| Protected Desktop/Documents folders | Folder access when needed; Full Disk Access is not a general prerequisite |
| Phone access from another device | Password gateway plus your own HTTPS tunnel |

Missing GUI permissions do not prevent chat-only testing. They do prevent validating real screenshots, input, and handover. `npm run doctor` checks prerequisites without requesting permissions, capturing screenshots, or making model calls.

<details>
<summary><strong>How session sync and control handover work</strong></summary>


Confirmed history comes from Codex's durable session records. Skyrail stores UI state, pending sends, and recoverable hidden conversations locally. Use clients alternately: **one session cannot have two concurrent writers**. If another client holds its write lock, release it there first. Synchronizing history does not transfer another client's private tools or system permissions.

Manual full-desktop control uses macOS Screen Sharing/noVNC; agent app control uses Skyrail's own Swift adapter. Sending a task parks manual keyboard/mouse input while retaining the desktop stream. Use **Take over** to resume manual input. This coordinates Skyrail clients, not every program or physical input device on the Mac.


If a session is occupied, inspect its owning connection, review the affected connection count, and explicitly confirm ending it before reconnecting. Other tasks sharing that process also stop; history and drafts remain and are not automatically resent. For stalled files, use the bounded checks in [troubleshooting](SUPPORT.md).

</details>

## Remote access and updates

Keep the local service on loopback. Expose **gateway port 4318**, never the unauthenticated service on 4317. The gateway is single-user, not a multi-user authorization system.

**[Remote access, background service, updates, and removal →](docs/REMOTE-ACCESS.md)**

The managed service serves a fixed frontend build; development uses Vite. Build before installing or restarting the managed service. Native code is ad-hoc signed; rebuilding may invalidate macOS permission grants.

## Current boundaries

- Native functionality requires macOS; Linux CI covers JavaScript tests and frontend builds.
- No stable signing/notarization, automatic installer, or bundled HTTPS tunnel.
- Phone touch simulation does not establish real iOS/Android keyboard compatibility.
- Locking the Mac pauses app capture/input. Manual lock-screen login needs your own authentication and real-device acceptance.
- Active viewing/tasks can keep the system awake; app capture may light the physical display. Headless mode needs a separately validated display setup.
- Codex shell/MCP access is not an OS sandbox. Read [security boundaries](SECURITY.md) before enabling remote or full access.

## Frequently asked questions

### What is browser-streamed Computer Use?

The control service runs on your Mac while a browser receives live app or desktop views and provides the interaction surface. The model observes and operates apps on demand through Skyrail's native tools. Continuous viewing and model screenshots use separate paths; every video frame is not sent to the model. Manual whole-desktop takeover uses macOS Screen Sharing.

### Can I self-host a Dot, Grok bot or Hark-style experience?

Skyrail is for people who want to build a similar combination of AI conversations, a live computer view and human takeover on their own Mac, using local Codex and a browser. These names describe the experience direction, not official integrations or complete feature parity.

### Does local Codex mean an offline model?

Local refers to the Codex runtime, Mac control components and web service running on your own machine. Model requests use your Codex account and configured service; this does not mean offline local inference.

## Explore the docs

**[Open the documentation hub →](docs/README.md)**

| Get started | Go deeper |
| --- | --- |
| [Setup, permissions & staged testing](docs/GETTING-STARTED.md) | [Architecture & control ownership](docs/ARCHITECTURE.md) |
| [Remote access, updates & removal](docs/REMOTE-ACCESS.md) | [Validation records](docs/VALIDATION.md) |
| [Troubleshooting](SUPPORT.md) | [Contributing](CONTRIBUTING.md) · [Maintaining](docs/MAINTAINERS.md) |
| [Security boundaries](SECURITY.md) | [Changelog](CHANGELOG.md) · [Third-party notices](THIRD-PARTY-NOTICES.md) |

### Develop with Skyrail

```sh
npm test
npm run build
npm run setup:mac  # macOS only, after native changes
```

Model smoke scripts are opt-in, use your Codex account, and can incur usage. They do not replace real desktop testing; read the setup guide before running them.

MIT licensed. Dependencies and external services have their own terms. Chinese and English feedback is welcome; support is best effort, without a response-time commitment.

Chat recovery: submitted tasks stay on the Mac when the browser disconnects. Skyrail reconnects with backoff, checks heartbeats, and retrieves the latest transcript when connectivity returns. Returning from a suspended mobile page triggers a fresh connection. Existing messages and the current unsent draft remain visible; tasks are never automatically resent. This requires the Mac service and Codex to remain available. Recovery status appears within chat, without covering the computer viewer.

### Switch between Codex and Claude Code

Open **+ → Agent harness** to select a runtime for this chat. Claude creates a native session and resumes the same UUID on later turns. Install the Claude CLI on the host (or set `SKYRAIL_CLAUDE_BIN`) and provide `ARK_API_KEY` in the service environment. Set `SKYRAIL_ARK_MODEL` to override the default `deepseek-v4-1-flash-261017`. [Ark's Claude Code setup](https://docs.volcengine.com/docs/ark/ai-tools-claude-code?lang=en)

**Sync both histories** stages new or updated records from the linked native sessions. Repeated syncs show zero changes and retain entries awaiting delivery. Claude resumes at the saved transcript offset and Codex reads back to the cached turn when available. The next turn on either backend receives the other backend's outstanding entries, including message bodies, recorded tool activity and attachment references. The sync click makes no model request. Each backend owns its native session. Runtime tool state, private reasoning and attachment binaries are not copied. Both harnesses use the same Skyrail computer backend, application approvals and human takeover controls. In workspace mode Claude has workspace read, write and search tools and the Skyrail computer tool. In full access mode Claude can also run commands and edit files without a separate CLI prompt.
