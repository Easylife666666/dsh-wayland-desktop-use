---
name: wayland-desktop-use
description: 在 Linux Wayland（主要在 KDE Plasma/KWin 上验证）用 drmtap-screenshot 截图、用 FFmpeg 做预览、用 ydotool 控制键鼠，完成任意 GUI 应用的操作。优先使用 wayland_* 工具；Wayland 下不要使用 x11_* 工具或 xdotool。
whenToUse: 需要观察或操作 Linux Wayland 图形桌面（截图、预览、点击、拖拽、输入、快捷键、滚轮）时加载。
---

# Wayland Desktop Use（插件工具）

Wayland 桌面操作闭环：**检查环境 → 截图 → 判断 → 预览确认 → 操作 → 再截图验证**。不绑定具体应用，以当前屏幕内容为准。

这个插件只面向 Wayland。它通过 `drmtap-screenshot` 抓取画面，通过 `ydotool` 注入输入。Wayland 下 `xdotool` 只能看到 XWayland，不能控制原生 Wayland 窗口；不要用 `x11_*` 工具代替。

## 第一步：检查环境

先调用 `wayland_environment`。

它检查：当前是否 Wayland、`drmtap-screenshot`、`ydotool`、`ydotoold` socket、`ffmpeg`、当前用户组、实际截图，以及 KWin 中 ydotool 虚拟鼠标的指针加速设置。

判定规则：

- `ok: false`：停止操作，把 `error` 中缺少的组件和路径原样告诉用户。不要擅自安装软件或修改系统。
- `pointerAcceleration.state` 为 `adaptive` 且 `canChange: true`：
  1. 先向用户说明：为了提高相对定位精度，需要把 `ydotoold virtual device` 的指针加速切换为 `flat` profile；这只影响合成输入设备，不影响物理鼠标，并且会被 KDE 保存。
  2. **明确征得用户同意后**，才可调用 `wayland_pointer_acceleration`，参数 `profile: "flat"`。
  3. 用户拒绝或没有明确同意时，不要调用该工具，保持原设置，并告知用户定位可能不精确。
- `pointerAcceleration.state` 为 `unsupported` 或 `unknown`：说明当前无法检测/切换该设置；可以继续截图，但输入精度可能有限，不要声称已经关闭了加速。
- `ok: true` 但加速不是 flat：截图和预览仍可使用；输入前按上面的同意流程处理。

不要为了“省事”自动切换用户设置。`wayland_pointer_acceleration` 只能在用户明确同意后调用。

## 工具

- `wayland_environment`：环境与屏幕尺寸检查。
- `wayland_screenshot`：抓取全屏或指定 `region`，返回图片和坐标映射。
- `wayland_preview`：给定猜测的屏幕坐标，返回该点周围带红色十字准星的局部图；不移动指针、不点击。
- `wayland_move`：移动指针到屏幕坐标。
- `wayland_click`：移动并点击；`button` 为 1 左 / 2 中 / 3 右（默认 1），`clicks` 默认 1。
- `wayland_drag`：从起点按下、分步移动到终点、松开；`button` 同上，`steps` 默认 10。
- `wayland_type`：输入文本；纯 ASCII 最稳，其他字符可能依赖键盘布局。
- `wayland_key`：按键或组合键，如 `ctrl+l`、`Return`、`Escape`、`Tab`、`ctrl+shift+s`、`Page_Up`。
- `wayland_scroll`：在当前位置上下滚动滚轮。
- `wayland_pointer_acceleration`：在用户明确同意后切换 KWin 中 ydotool 虚拟设备的 flat/adaptive 加速档。

## 操作循环

1. 调用 `wayland_screenshot`。目标较小时带 `region`。
2. 读出目标的屏幕像素坐标，确认当前焦点和窗口。
3. 对坐标不确定时，用 `wayland_preview` 检查红色准星是否落在目标上；不对就调整坐标再预览。
4. 用 `wayland_move`、`wayland_click`、`wayland_drag`、`wayland_type`、`wayland_key` 或 `wayland_scroll` 操作。
5. 再截图验证；不符合预期就修正，不要连续盲操作。

## 定位与拖拽建议

- 坐标使用屏幕像素。`wayland_environment` 和截图结果会给出屏幕尺寸和图像到屏幕的映射。
- `wayland_preview` 是无副作用的，不要用 `wayland_move` 去试探坐标，以免触发悬停菜单或改变焦点。
- 对小于约 100px 的目标，先截取 `region` 或用 `wayland_preview` 放大确认，再从图中读坐标。
- 拖拽时使用 `wayland_drag`，不要把多个 `wayland_click` 拼成拖拽。拖拽工具会在失败或取消时尝试释放按键；若它返回错误仍应截图检查是否残留按住状态。
- `wayland_move` 和 `wayland_click` 每次都会先做边缘重置再相对定位，不依赖当前指针位置；不要在拖拽中间调用它们。

## 限制

- 当前截图只取第一个活动显示；多显示器选择和 HiDPI 缩放尚未完整处理。不要把这个工具用于未验证的多屏/缩放坐标推断。
- 指针定位依赖相对移动。用户拒绝把 ydotool 虚拟设备切到 flat 时，坐标可能偏离目标。
- 键盘输入受键盘布局限制；优先用 `wayland_type` 输入文本，快捷键用 `wayland_key` 的常见名称。
- 如果截图全黑、缺少命令、helper 权限错误或 ydotool 无法连接，先停止并报告具体错误；不要在错误环境里反复点击。

## 安全与验证

- 截图会过期：布局或焦点变化后必须重新截图取坐标，不能沿用旧截图的坐标。
- 一次判断 → 一次操作 → 一次验证；复杂任务拆成小步。
- 不可逆或有破坏性的操作（删除、覆盖、提权、安装软件、发送消息、关闭含未保存内容的窗口）先说明并征得用户确认。
- 不假设具体应用：始终以当前截图中的界面为准。
- 不把 `x11_*` 工具或 `xdotool` 当作 Wayland 的回退方案。
