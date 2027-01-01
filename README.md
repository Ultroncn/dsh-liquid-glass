<div align="center">

<h1>液态玻璃</h1>
<p><strong>为 DeepSeek Harness 调整界面通透度，设置图片或视频背景。</strong></p>
<p><code>dsh-liquid-glass</code></p>

<p><strong>简体中文</strong> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.ru.md">Русский</a> · <a href="README.pt-BR.md">Português (Brasil)</a></p>
<p><a href="CHANGELOG.md">更新日志</a> · <a href="LICENSE">MIT 许可证</a></p>

<p>
  <a href="https://www.npmjs.com/package/dsh-liquid-glass"><img alt="npm 版本" src="https://img.shields.io/npm/v/dsh-liquid-glass?style=flat-square"></a>
  <a href="https://www.npmjs.com/package/dsh-liquid-glass"><img alt="npm 总下载量" src="https://img.shields.io/npm/dt/dsh-liquid-glass?style=flat-square&amp;label=total%20downloads"></a>
  <a href="https://github.com/Ultroncn/dsh-liquid-glass/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/Ultroncn/dsh-liquid-glass/ci.yml?branch=main&amp;style=flat-square&amp;label=CI"></a>
  <a href="#兼容性与数据"><img alt="DSH 桌面端和网页端" src="https://img.shields.io/badge/DSH-Desktop%20%2B%20Web-2563eb?style=flat-square"></a>
  <a href="LICENSE"><img alt="MIT 许可证" src="https://img.shields.io/badge/License-MIT-2ea44f?style=flat-square"></a>
  <a href="https://dsh-insights.com/p/Ultroncn/dsh-liquid-glass/"><img alt="DSH Insights" src="https://dsh-insights.com/badge/Ultroncn/dsh-liquid-glass.svg"></a>
</p>

<p><a href="https://awesome-dsh-plugin.com/p/Ultroncn/dsh-liquid-glass/">插件市场</a> · <a href="https://www.npmjs.com/package/dsh-liquid-glass">npm</a> · <a href="https://github.com/Ultroncn/dsh-liquid-glass/releases">版本发布</a> · <a href="https://github.com/Ultroncn/dsh-liquid-glass/issues">反馈问题</a></p>

</div>

为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）调节界面通透度，设置自己的图片或视频背景。这是一个社区维护的插件。

> **0.7.2** 修复了 macOS 全屏时侧栏底色被覆盖的问题。开启客户端隔离后，背景和主题也能正常显示。详见[更新日志](CHANGELOG.md)。

## 安装与打开

在 DSH 插件市场搜索 `dsh-liquid-glass`，核对作者 **Ultroncn** 后安装。使用应用里的「添加插件」输入框时，填写 `dsh-liquid-glass@0.7.2`。

桌面客户端请在应用内安装、更新和卸载。桌面版与独立网页版使用各自的插件配置。

也可以使用命令行。示例使用 `web`，请替换为实际运行 DSH 的 profile。

```sh
dsh plugin --profile web add dsh-liquid-glass@0.7.2 --registry=https://registry.npmjs.org/
```

安装或更新后重启 DSH。打开 **设置 → 通用**，展开「外观」下方的 **主题背景**。总开关同时控制通透效果和图片／视频背景，关闭时保留偏好。

从旧版升级到 0.7.2 时也运行上面的命令。它指定版本并使用 npm 官方源。若遇到 `ERR_PNPM_ADDING_TO_ROOT`，在 `add` 后加 `-w`。

## 使用液态玻璃

1. 选择「标准」「清透」或「磨砂」，再调节界面透明度（3%–95%）。先预览所选预设，可点「应用预设」或「取消预览」。本次会话内可点「撤销预设切换」恢复应用前的外观。
2. 在「背景」一排卡片的末尾点「添加图片或视频」批量选图，或在图片行下方点「使用链接」，粘贴图片链接后按回车或点「添加」。链接图片和上传图片共用 6 个轮换名额，满额后删除一项即可重新添加。背景卡片与上方材质预设同尺寸，可横向滚动查看。已有背景时，点击新图片才会切换，也可逐张替换或删除。上传单个不超过 100 MiB 的本地 MP4／WebM 视频时可先预览，再点「保存」。视频解码取决于浏览器，可静音循环或暂停。
3. 展开「轮换设置」可更改顺序和时机，轮换在打开 DSH 时判断。「最近使用的图片」最多保存 12 张图片及其构图。「拖动调整背景构图」支持拖动、滚轮缩放和键盘操作，可预览后保存或取消。
4. 展开「高级设置」可调整浅深色独立外观、阅读保护、色调、菜单模糊、缩放、位置、亮度和暗化。视频可切换为静止画面。「恢复效果默认值」保留背景和总开关。

可以单独关闭「玻璃效果」，保留壁纸并使用宿主原生表面。「恢复原生外观」需要确认，确认后清除当前背景、恢复外观默认值，已添加的轮换壁纸仍可使用。

「壁纸不透明度」仅控制图片或视频背景。「菜单玻璃模糊」仅作用于宿主菜单和质感预览。

阅读保护默认开启。对话框和浮层保持不透明，内容、代码与菜单至少 94% 不透明，主背景和侧栏仍可调节。它也会暗化明亮的本地或同源媒体，跨域图片不参与自动取样。高级设置提供独立的自动暗化和边缘暗角滑块，并显示[内容对比度估算](docs/reading-protection-contrast.md)。系统启用增强对比度时，会临时使用磨砂质感，透明度最高 50%。

可用 **Ctrl/Cmd+Shift+G** 切换效果，也可在 DSH「键盘快捷键」中设置「切换液态玻璃」。Linux 网页端默认不绑定，组合冲突时也不自动绑定。

## 界面预览

以下为 0.4.0 在 DSH 0.2.2-rc.2 Web 中的截图。

![DSH Web 中的质感和背景设置](https://raw.githubusercontent.com/Ultroncn/dsh-liquid-glass/v0.4.0/assets/screenshots/v0.4.0/02-settings-background.jpg)

<details>
<summary>更多截图</summary>

![外观下方的折叠入口](https://raw.githubusercontent.com/Ultroncn/dsh-liquid-glass/v0.4.0/assets/screenshots/v0.4.0/01-settings-collapsed.jpg)
![深色主题背景](https://raw.githubusercontent.com/Ultroncn/dsh-liquid-glass/v0.4.0/assets/screenshots/v0.4.0/03-dark-background.jpg)
![高级设置和视频静止画面](https://raw.githubusercontent.com/Ultroncn/dsh-liquid-glass/v0.4.0/assets/screenshots/v0.4.0/04-video-background.jpg)

</details>

## 兼容性与数据

DSH [桌面客户端](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.1/apps/desktop/README.zh.md)和网页端共用同一套界面。插件通过宿主主题接口设置通透度，沿用官方按钮、开关和图标。

在 macOS 桌面端进入全屏时，侧栏使用宿主的不透明底色。退出全屏后，侧栏恢复当前主题的通透度。切换全屏不会修改偏好或重新加载壁纸。

「主题背景 → 高级设置 → 跟随系统的“减少透明度”设置」默认开启。系统要求减少透明度时，插件会暂时隐藏壁纸并使用不透明界面。在 Windows 上，如果你关闭了系统的“透明效果”但想保留壁纸，取消勾选此项即可。浅色和深色共用此设置，增强对比度和减少动态效果仍然生效。

界面支持简体中文和英文。**高级设置 → 诊断与兼容性** 显示当前客户端和接口状态，可复制 JSON 报告。已安装的 DSH 版本可在通用设置中查看。历史验证见 [DSH 0.2.2-rc.2 网页端记录](docs/v0.4.0-validation.md)、[轮换列表测试](https://github.com/Ultroncn/dsh-liquid-glass/pull/30)和[宿主 API 记录](docs/v0.2.0-local-evidence.md)。

图片和偏好保存在当前客户端的 `localStorage` 中，视频和最近使用的图片记录存放在 IndexedDB。插件没有服务端或遥测功能，也不会在桌面端和网页端之间同步背景。

卸载可在同一个 profile 中运行 `dsh plugin --profile web remove dsh-liquid-glass`。需要释放媒体存储时，可先在设置里移除背景。卸载会保留站点本地记录。

## 从源码验证

```sh
npm ci
npm test
npm pack --dry-run --json
```

冒烟测试模拟 DSH 桌面端与网页端，覆盖全屏切换、深浅色主题、无障碍偏好和插件卸载。原生窗口动画和系统毛玻璃效果需要在 macOS 客户端中检查。GitHub CI 使用 Node.js 24。
