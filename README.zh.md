> **⚠️ 本插件已迁移到 [`dsh-linux-desktop-use`](https://github.com/Easylife666666/dsh-linux-desktop-use)。**
>
> 新项目是统一的后续版本，支持 Wayland、X11 和 TTY 控制台，沿用 DRM 截图和 ydotool 输入。请在新项目中安装和使用；本仓库不再作为主要开发版本。

# Wayland 桌面操作

[English](README.md)

一个用于 **Wayland** 桌面自动化的 DSH 插件。它提供 `wayland_*` 工具族和
内置的 `wayland-desktop-use` 技能：

- 通过配套的
  [`drmtap-screenshot`](https://github.com/Easylife666666/drmtap-screenshot)
  命令截图
- 通过 FFmpeg 转 PNG、裁剪和合成预览十字准星
- 通过 ydotool 注入键盘和鼠标输入
- 无副作用的坐标预览工具，不移动指针、不点击
- 在用户明确同意后，切换 KDE 中 ydotoold 虚拟鼠标的指针加速档

本插件仅用于 Wayland，不会回退到 `xdotool` 或 X11 插件。

## 兼容性

同一个包计划同时支持：

- DSH `0.2.1-rc.2`
- DSH `0.3.0-rc.3`

实现只使用两个版本共有的插件 API：`ctx.tools`、`ctx.attachments`、
`ctx.computerUse` 和 `ctx.skills`。`@deepseek-ai/dsh-computer-use` 由
DSH 安装包提供，本 bundle 只插入它，不把它钉死为某个版本的插件依赖。

一个部署中同时只能启用一个 computer-use provider。因此不要同时启用
[dsh-x11-desktop-use](https://github.com/Easylife666666/dsh-x11-desktop-use)
和 `dsh-wayland-desktop-use`。在当前 DSH profile 的插件开关里启用与当前
会话对应的那一个。

## 前置条件

### 1. 先安装截图 CLI

启用本插件前，先安装配套的
[`drmtap-screenshot`](https://github.com/Easylife666666/drmtap-screenshot)
命令行工具，并确保命令在 `PATH` 中。

该项目的 README 包含以下系统配置：

- 安装 libdrmtap，以及 helper 的用户组和 capability 配置
- 构建并安装 `drmtap-screenshot`
- 安装 FFmpeg（插件用它转 PNG 和合成预览）

本插件不硬编码 `/usr/bin` 或其他安装前缀，而是从 `PATH` 查找
`drmtap-screenshot`、`ydotool` 和 `ffmpeg`。

### 2. 安装 ydotool 和它的 daemon

插件调用 `ydotool` 客户端。`ydotoold` 用户服务必须已经运行，当前用户
必须能访问 daemon socket。

在典型的 Debian/KDE 环境中：

```bash
# 以 root 执行一次：让 input 组可以使用 /dev/uinput
cat >/etc/udev/rules.d/60-uinput.rules <<'EOF'
KERNEL=="uinput", GROUP="input", MODE="0660", OPTIONS+="static_node=uinput"
EOF
udevadm control --reload-rules
udevadm trigger --action=change /sys/class/misc/uinput
udevadm settle
usermod -aG input "$USER"
```

然后**完整注销并重新登录**，让用户管理器获得新的用户组，再启动用户
服务：

```bash
systemctl --user enable --now ydotoold.service
systemctl --user is-active ydotoold.service
```

默认 socket 是 `$XDG_RUNTIME_DIR/.ydotool_socket`。如果 ydotool 是从
源码安装且没有用户级 systemd 服务，请用你惯用的用户会话管理器启动
`ydotoold`。

插件还需要截图 CLI 和 FFmpeg。CLI 自身不依赖 FFmpeg，但插件用 FFmpeg
生成 PNG 和预览。

### 3. 安装本 bundle

在 DSH Web UI 里打开 **插件**（Plugins）→ **添加插件**（Add plugin），
加入这个 bundle：

- 本地 checkout：选择这个目录；
- 已发布的仓库：使用对应的仓库包标识符。

使用当前 Wayland 会话对应的 profile。安装后，插件开关里应当启用本
provider，同时禁用 X11 桌面操作的 provider。

## 工具

| 工具 | 用途 |
| --- | --- |
| `wayland_environment` | 检查 Wayland 会话、命令、用户组、截图、daemon、屏幕尺寸和 KWin 指针加速 |
| `wayland_screenshot` | 抓取全屏或屏幕像素区域，返回 PNG 附件 |
| `wayland_preview` | 裁剪猜测坐标附近区域并画红色准星；不移动指针、不点击 |
| `wayland_move` | 移动指针到屏幕坐标 |
| `wayland_click` | 在屏幕坐标点击；按钮 1/2/3，可指定次数 |
| `wayland_drag` | 按下、分步移动、松开；失败时也会尝试松开 |
| `wayland_type` | 输入文本 |
| `wayland_key` | 发送按键或组合键，如 `ctrl+l`、`Return`、`ctrl+shift+s` |
| `wayland_scroll` | 在当前位置上下滚动 |
| `wayland_pointer_acceleration` | 仅在用户明确同意后，切换 ydotoold 虚拟鼠标的 flat/adaptive 档 |

## 指针加速与用户同意

精确的绝对定位通过相对移动实现：先把指针推到左上角，再移动目标偏移。
要让这个动作保持 1:1，KWin 中的 ydotoold 虚拟鼠标需要使用 `flat`
加速档。

`wayland_environment` 会报告当前状态：

```json
{
  "state": "adaptive",
  "device": "ydotoold virtual device",
  "canChange": true,
  "error": ""
}
```

如果状态是 `adaptive`，插件不会静默修改它。技能要求 agent 先解释这个
变化并询问用户；只有用户明确同意后，才可以调用：

```text
wayland_pointer_acceleration({ "profile": "flat" })
```

这个操作只影响 ydotool 的合成输入设备，不影响物理鼠标；KWin 会保存
该设置。如果用户拒绝，则保持原设置，并提示相对定位可能不够精确。

当前实现只通过 KDE KWin 的 D-Bus 控制加速。其他 Wayland 合成器会报告
`unsupported`；预览和输入可能仍然可用，但无法自动切换加速。

## 限制

- 当前只抓取第一个活动显示。多显示器选择和 HiDPI 缩放尚未实现。
- 环境检查返回的是所抓取显示的尺寸。技能在第一版中按单屏、1:1 处理；
  不要跨布局复用坐标。
- 绝对指针定位使用 ydotool 的“边缘重置 + 相对移动”，不使用
  `ydotool mousemove --absolute`。
- 文本输入和键盘行为依赖当前键盘布局；非 ASCII 字符不保证可用。
- 在 VMware/vmwgfx 虚拟机中，启用 3D 加速可能导致 DRM 抓取得到全黑帧。
  使用前请按 CLI 项目说明处理。

## 依赖与许可证

本插件使用 MIT 许可证。它调用单独安装的程序，不内嵌其源码：

- `drmtap-screenshot` 和 libdrmtap：MIT
- ydotool：AGPL-3.0
- FFmpeg：根据构建可能是 LGPL-2.1-or-later 或 GPL

分发二进制或组合组件前，请核对具体许可证和源码提供义务。
