# 租房版图 · 36 秒项目介绍视频

1920 × 1080、30 fps、总时长 **36.000 秒**。HTML / CSS / JavaScript 编写动画，由 Edge/Chromium 逐帧渲染，使用 FFmpeg 导出 H.264 + AAC 视频。

## 分镜与布局

| 时间 | 内容 | 布局 |
|---|---|---|
| 0–4.5 秒 | 项目名、完整 GitHub 地址、Star 提示 | 独立居中片头，只有项目介绍，无地图、工具栏或功能元素 |
| 4.5–13.5 秒 | 想住的位置附近有哪些房源，点击光点查看信息 | 左侧说明与房源详情，右侧地图 |
| 13.5–23 秒 | 选择西湖区与余杭区，一起看房 | 左侧选区卡，右侧真实行政轮廓；确认后切换到合区房源示意 |
| 23–32 秒 | 开启地铁图层，绘出线路与站点 | 左侧开关和图例，右侧地铁与房源同图展示 |
| 32–36 秒 | 回顾三个主要功能，显示 GitHub 与 Star 提示 | 独立片尾 |

文字区宽 480 px，地图区宽 1192 px，中间保留 72 px 空隙。地图标题、地图画布、底部提示各有独立行。详情卡与控件只出现在文字区，不覆盖地图。章节和整屏场景使用先淡出、后淡入的顺序；没有两段文案相互叠加。

本片是功能动画，街道、房源、目标位置和地铁连线均为示意，画面持续注明。合区行政轮廓来自项目已有 DataV.GeoAtlas 数据。房源与地铁数据不用于表示真实在租或运营情况。动画不读取密钥或访问地图服务。

## 配乐

原创 120 BPM 节奏音乐，短鼓点、明亮旋律和断奏和弦。所有音符都有明确的短尾音，没有持续低频铺底或嗡鸣。重新编排为 36 秒，并在片尾收束。无旁白。

## 源文件与预览

- `index.html`：独立片头、功能分栏和独立片尾。
- `styles.css`：固定安全区、文字尺寸和视觉样式。
- `animation.js`：确定性 36 秒时间轴，`window.renderAt(seconds)` 跳帧；`window.validateLayout()` 检查可见文字、卡片和地图标记。
- `map-data.js`：原项目行政轮廓。
- `soundtrack.mjs`：原创配乐生成。
- `render.mjs`：逐帧检查、关键帧截图、FFmpeg 导出。

双击 `index.html` 即可预览。底部控制条支持暂停与拖动时间。生成音轨后，点击暂停再播放可启用声音；浏览器通常阻止自动播放有声内容。

## 重新导出

需要 Node.js、Playwright、Edge/Chromium 和 FFmpeg。依赖放在 `.local`，不改变项目生产依赖。

```powershell
npm install --prefix .local/video-tools --no-package-lock playwright
node media/intro/render.mjs
```

导出器自动寻找本地 ffmpeg-static、Python imageio_ffmpeg 或 PATH 中的 FFmpeg；也可通过 `FFMPEG_PATH` 指定路径。非 Windows 环境需要安装 Playwright Chromium；自定义浏览器使用 `VIDEO_BROWSER_PATH`。

只检查并输出关键帧：`node media/intro/render.mjs --stills`。

只导出视频：`node media/intro/render.mjs --video-only`。

输出目录 `media/intro/output/`：

- `rental-map-intro-36s-v7.mp4`：成片。
- `soundtrack-v7.wav`：36 秒原创配乐。
- `render-info-v7.json`：导出参数和布局检查结果。
- `v7-frame-*.png`：关键画面。

导出前检查全部 1081 个时间采样点（包含第 36 秒终点），检查内容边界重叠和超出画幅。旧版视频保留。生成文件由 Git 忽略。
