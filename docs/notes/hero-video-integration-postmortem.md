# 首页视频动画（Humpback Dawn）融入问题沉淀

本文档记录将 `humpback-dawn`（C++/OpenGL 离线渲染）融入 Meridian 首页视频背景过程中暴露的真实缺陷、根因与最终修复方案，供后续渲染调优与视频资产接入复用。

---

## 问题与修复速查表

| # | 问题现象 | 根因定位 | 最终修复 | 涉及文件 |
|---|---|---|---|---|
| 1 | **首屏视频模糊** | 经中转压缩的 12s 视频仅 386 KB（~260 kbps），铺满 1080p 屏幕必然失真 | 本地 OpenGL 1920×1080 原生渲染，经 `ffmpeg`（`h264_qsv` 8.5 Mbps）直出 12.86 MB 标准 MP4 | `render_mp4_direct.py` |
| 2 | **落海水花偏小** | 冲击段垂直/水平初速度偏低，粒子预算仅 90 万，海面涌浪与泡沫扩散半径偏小 | 总粒子增至 135 万；提升 `spray.vert` 落海水柱初速度、喷射跨度与尺寸；同步放大 `base.glsl` 涌浪与 `sea.frag` 泡沫圈 | `render.cpp`、`spray.vert`、`base.glsl`、`sea.frag` |
| 3 | **10.5s 附近海平线出现大片灰色阴影块** | ① 扩容时误将 `mist` 水雾层扩至 5–13 万个巨型粒子，在 HDR 浮点缓冲（`RGBA16F`）中用 `GL_ONE, GL_ONE_MINUS_SRC_ALPHA` 叠加低亮度水雾，把 `5.0` 亮度的朝阳天空拉暗成平涂灰块；② 飞向镜头的粒子逼近 `w → 0` 被撑满至 176px 且 `P.z - 33` 负值截断发灰；③ 顶点着色器先写 `gl_Position` 再 `return` 无法丢弃顶点 | ① 将 `mist` 收紧至 1.5 万并在 `impact > 2.15` 截断淡出；② 用局部 `vec4 clip = proj(P)` 校验 `clip.w < 12.` 后再赋值 `gl_Position`；③ 对 `P.z` 光照项做 `clamp`，并对 `age > 2.05` 水花平滑衰减 | `spray.vert` |
| 4 | **声音播放不连贯、每隔数百毫秒卡顿** | OpenCV 仅导出无声 VP8 WebM（且码率异常飙至 75 Mbps / 107 MB），网页外挂 `<audio>` 并在 `timeupdate` 中高频强写 `audio.currentTime`，反复打断音频硬件缓冲区 | 放弃外挂 `<audio>` 与 WebM 中间件，用 `ffmpeg` 将 1080p 原始流与 48kHz 立体声混音直接封装为单一标准 **`H.264 + AAC` MP4（`+faststart`）**，网页仅控制原生 `video.muted` | `mix_audio.py`、`render_mp4_direct.py`、`AuthView.tsx` |
| 5 | **左侧朝霞发灰 & 本地预览刷新仍播旧片** | ① 全宽深蓝半透明遮罩 `.hero-scrim` 叠在暖橙朝霞上导致偏色发暗；② `file://` 协议下部分浏览器会忽略 `?v=3` 查询参数复用同名视频缓存 | ① 移除 `.hero-scrim`，仅保留标题与正文轻 `text-shadow`；② 本地 `file://` 验收改文件名破缓存，正式环境统一走 Vite `/media/humpback-dawn.mp4` | `landing.css`、`AuthView.tsx` |

---

## 后续复用检查清单

1. **视频资产封装**：一律交付单文件标准 `H.264 (yuv420p/nv12) + AAC + faststart` MP4（1080p 12s 控制在 `6–15 MB`），配套首帧 `poster.jpg`，禁止网页端分离 `<audio>` 做 `timeupdate` 硬同步。
2. **HDR 粒子着色器**：在 `RGBA16F` 缓冲中叠加半透明雾效时，严禁让低亮度大面积粒子长时间覆盖高亮天空；顶点剔除必须在赋值 `gl_Position` 之前 `return`。
3. **自动播放与无障碍**：首页背景视频默认 `muted autoPlay loop playsInline`，左下角提供显式播放/暂停与声音开关，并在 `prefers-reduced-motion: reduce` 下默认暂停于首帧。
4. **验证方法**：涉及渲染改动时，除人工肉眼回放外，应直接从最终编码产物抽帧核对关键时刻（如冲击峰值帧与消散尾帧），避免把浏览器缓存或解码器问题误判为着色器问题。
