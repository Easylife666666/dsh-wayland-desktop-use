> **⚠️ This plugin has been superseded by [`dsh-linux-desktop-use`](https://github.com/Easylife666666/dsh-linux-desktop-use).**
>
> The new plugin is the unified successor and supports Wayland, X11, and TTY consoles with the same DRM capture and ydotool input. Please use the new project for new installations; this repository is no longer the primary development target.

# Wayland Desktop Use

[中文](README.zh.md)

A DSH plugin for **Wayland** desktop automation. It provides a `wayland_*` tool
family and a bundled `wayland-desktop-use` skill:

- screenshots through the companion
  [`drmtap-screenshot`](https://github.com/Easylife666666/drmtap-screenshot)
  command
- PNG conversion, crops, and preview crosshairs through FFmpeg
- keyboard and mouse input through ydotool
- a read-only wayland preview tool that never moves the pointer or clicks
- explicit, consent-based switching of KDE's pointer acceleration profile for
  the ydotoold virtual mouse

The plugin is Wayland-only. It does not fall back to `xdotool` or the X11
plugin.

## Compatibility

The same package is intended to load on both:

- DSH `0.2.1-rc.2`
- DSH `0.3.0-rc.3`

It uses only the common plugin APIs (`ctx.tools`, `ctx.attachments`,
`ctx.computerUse`, and `ctx.skills`). `@deepseek-ai/dsh-computer-use` is
provided by the DSH installation and is mounted by this bundle without a
pinned plugin dependency.

Only one computer-use provider can be enabled in a deployment at a time.
Therefore, do not enable
[dsh-x11-desktop-use](https://github.com/Easylife666666/dsh-x11-desktop-use) and
`dsh-wayland-desktop-use` together. Use the plugin switch in the DSH profile
to enable the provider matching the current session.

## Prerequisites

### 1. Install the screenshot CLI first

Install the companion
[`drmtap-screenshot`](https://github.com/Easylife666666/drmtap-screenshot) CLI
before enabling this plugin, and make sure the command is on `PATH`.

That project's README contains the system setup for:

- libdrmtap, including its helper and helper group/capability setup
- building and installing `drmtap-screenshot`
- FFmpeg, which is used for PNG conversion and preview composition

The plugin intentionally does not hardcode `/usr/bin` or any other install
prefix. It finds `drmtap-screenshot`, `ydotool`, and `ffmpeg` through `PATH`.

### 2. Install ydotool and its daemon

The plugin calls the `ydotool` client. The `ydotoold` user service must already
be running and the current user must be allowed to access the daemon socket.

On a typical Debian/KDE setup:

```bash
# once, as root: let the input group use /dev/uinput
cat >/etc/udev/rules.d/60-uinput.rules <<'EOF'
KERNEL=="uinput", GROUP="input", MODE="0660", OPTIONS+="static_node=uinput"
EOF
udevadm control --reload-rules
udevadm trigger --action=change /sys/class/misc/uinput
udevadm settle
usermod -aG input "$USER"
```

Then **log out and log back in** so the user manager gets the new group, and
start the user service:

```bash
systemctl --user enable --now ydotoold.service
systemctl --user is-active ydotoold.service
```

The socket default is `$XDG_RUNTIME_DIR/.ydotool_socket`. If ydotool was
installed from source without the user unit, start `ydotoold` through your
normal user-session supervisor instead.

The CLI and ffmpeg are also required by this plugin. The CLI itself does not
need FFmpeg, but the plugin uses FFmpeg for PNG output and previews.

### 3. Install this bundle

Open **Plugins** > **Add plugin** in the DSH Web UI and add this bundle:

- for a local checkout, select this directory;
- for a published copy, use the repository's package specifier.

Use the profile for the Wayland session. After installation, its plugin switch
must have this provider enabled and the X11 desktop-use provider disabled.

## Tools

| Tool | Purpose |
| --- | --- |
| `wayland_environment` | Check the Wayland session, commands, groups, capture, daemon, screen size, and KWin pointer acceleration |
| `wayland_screenshot` | Capture the screen or a screen-pixel region and return a PNG attachment |
| `wayland_preview` | Crop around a guessed point and draw a red crosshair; no pointer movement or click |
| `wayland_move` | Move the pointer to a screen coordinate |
| `wayland_click` | Click at a screen coordinate; button 1/2/3, optional repeat count |
| `wayland_drag` | Press, move in steps, and release; guarantee a release attempt on failure |
| `wayland_type` | Type text |
| `wayland_key` | Send a key or combination such as `ctrl+l`, `Return`, or `ctrl+shift+s` |
| `wayland_scroll` | Scroll up or down at the current pointer |
| `wayland_pointer_acceleration` | Switch the ydotoold virtual mouse between flat and adaptive profiles, only after explicit user consent |

## Pointer acceleration and consent

Accurate absolute positioning is implemented with relative movement:
first clamp to the top-left edge, then move by the target offset. For that to
be 1:1, the ydotoold virtual mouse needs the `flat` acceleration profile in
KWin.

`wayland_environment` reports the current state:

```json
{
  "state": "adaptive",
  "device": "ydotoold virtual device",
  "canChange": true,
  "error": ""
}
```

If the state is `adaptive`, the plugin does **not** silently change it. The
skill instructs the agent to explain the change and ask the user first. Only
after the user explicitly agrees may the agent call:

```text
wayland_pointer_acceleration({ "profile": "flat" })
```

This changes only the synthetic ydotool input device, not physical mice. KWin
persists the setting. If the user declines, the setting is left unchanged and
the agent should warn that relative positioning may be less precise.

The current implementation controls acceleration only through KDE KWin's D-Bus
interface. Other Wayland compositors will report `unsupported`; preview and
input may still work, but no automatic acceleration change is available there.

## Limits

- Only the first active display is captured. Multi-monitor selection and
  HiDPI/scale conversion are not implemented in this version.
- `wayland_environment` reports the captured display size. The skill assumes a
  single screen at 1:1 scale; do not reuse coordinates across layouts.
- Absolute pointer positioning uses ydotool's relative movement after an edge
  reset. `ydotool mousemove --absolute` is not used.
- Text input and keyboard behavior depend on the active keyboard layout.
  Non-ASCII text is not guaranteed.
- On a VMware/vmwgfx guest, an enabled 3D acceleration path can make DRM
  capture return a black frame. Configure libdrmtap/VMware as described by the
  CLI project before using this plugin.

## Dependencies and licenses

This plugin is MIT-licensed. It invokes separately installed programs and does
not bundle their source code:

- `drmtap-screenshot` and libdrmtap: MIT
- ydotool: AGPL-3.0
- FFmpeg: LGPL-2.1-or-later or GPL depending on the build

Check the exact licenses and source-availability obligations before
redistributing binaries or combining components.
