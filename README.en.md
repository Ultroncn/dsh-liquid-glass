<div align="center">

<h1>Liquid Glass</h1>
<p><strong>Translucent surfaces and custom backgrounds for DeepSeek Harness.</strong></p>
<p><code>dsh-liquid-glass</code></p>

<p><a href="README.md">简体中文</a> · <strong>English</strong> · <a href="README.ja.md">日本語</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.ru.md">Русский</a> · <a href="README.pt-BR.md">Português (Brasil)</a></p>
<p><a href="CHANGELOG.md">Changelog</a> · <a href="LICENSE">MIT License</a></p>

<p>
  <a href="https://www.npmjs.com/package/dsh-liquid-glass"><img alt="npm version" src="https://img.shields.io/npm/v/dsh-liquid-glass?style=flat-square"></a>
  <a href="https://www.npmjs.com/package/dsh-liquid-glass"><img alt="npm total downloads" src="https://img.shields.io/npm/dt/dsh-liquid-glass?style=flat-square&amp;label=total%20downloads"></a>
  <a href="https://github.com/Ultroncn/dsh-liquid-glass/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/Ultroncn/dsh-liquid-glass/ci.yml?branch=main&amp;style=flat-square&amp;label=CI"></a>
  <a href="#compatibility-and-data"><img alt="DSH Desktop and Web" src="https://img.shields.io/badge/DSH-Desktop%20%2B%20Web-2563eb?style=flat-square"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-2ea44f?style=flat-square"></a>
  <a href="https://dsh-insights.com/p/Ultroncn/dsh-liquid-glass/"><img alt="DSH Insights" src="https://dsh-insights.com/badge/Ultroncn/dsh-liquid-glass.svg"></a>
</p>

<p><a href="https://awesome-dsh-plugin.com/p/Ultroncn/dsh-liquid-glass/">Plugin market</a> · <a href="https://www.npmjs.com/package/dsh-liquid-glass">npm</a> · <a href="https://github.com/Ultroncn/dsh-liquid-glass/releases">Releases</a> · <a href="https://github.com/Ultroncn/dsh-liquid-glass/issues">Issues</a></p>

</div>

Liquid Glass adds adjustable glass surfaces and image or video backgrounds to [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH). It is maintained by the community.

> **Version 0.7.2** preserves the native sidebar background in macOS fullscreen mode and keeps backgrounds and themes working with client isolation enabled. See the [changelog](CHANGELOG.md).

## Install and open

Search for `dsh-liquid-glass` in the DSH plugin market and check the author **Ultroncn**. In the app’s **Add plugin** field, enter `dsh-liquid-glass@0.7.2`.

On Desktop, install, update and remove the plugin in the app. Desktop and standalone Web installations use separate profiles.

For the CLI, use the profile your DSH instance runs under. The examples use `web`.

```sh
dsh plugin --profile web add dsh-liquid-glass@0.7.2 --registry=https://registry.npmjs.org/
```

Restart DSH after installing or updating. Open **Settings → General → Theme background**, just below **Appearance**, and expand the row. The switch applies the glass and background effects together and retains your preferences.

Run the same command to upgrade to 0.7.2. It pins the version and uses the official npm registry. If pnpm reports `ERR_PNPM_ADDING_TO_ROOT`, add `-w` after `add`.

## Use Liquid Glass

1. Choose **Regular**, **Clear**, or **Frost**, then fine-tune the surface transparency (3%–95%). Selecting a preset previews it. **Apply preset** saves it, **Cancel preview** restores the saved look, and **Undo preset change** restores the previous appearance during the current session.
2. Choose **Add images or video** at the end of the **Background** row to add several photos, or choose **Use a link** below the image row, paste the image URL, and press Enter or select **Add**. Links and uploads share six rotation slots. At capacity, remove one entry to add another. Background cards match the material preset cards in size. Scroll sideways to browse. If a background is already set, select the new image to switch to it. You can also replace or remove each image individually. Preview and save a single local MP4/WebM video up to 100 MiB. Video decoding depends on your browser. Videos loop muted and can be paused.
3. Open **Rotation settings** to change the order and timing. Rotation is evaluated when DSH opens. **Recent images** retains up to 12 saved images and their composition. **Adjust wallpaper composition** supports dragging, wheel zoom, and keyboard-accessible sliders, with a save or cancel step.
4. Open **Advanced settings** for separate light and dark appearances, reading protection, tint, menu frost, fit, position, brightness, and dimming. Saved videos can use a still frame. Resetting the effects preserves the background and the main switch.

Turn off **Glass surfaces** to keep the background with the host’s native surfaces. **Restore native appearance** asks for confirmation, then clears the active background and restores appearance defaults while retaining the saved rotation gallery.

**Wallpaper opacity** fades the image or video. **Menu glass blur** only affects the supported menu and material preview filters.

Reading protection is on by default. It keeps dialogs and overlays opaque and content, code, and menus at least 94% opaque while leaving the base and sidebar adjustable. It also dims bright local or same-origin media. Cross-origin images are excluded from automatic sampling. Advanced settings provides independent automatic dim and vignette controls and an [estimated content contrast readout](docs/reading-protection-contrast.md). Increased contrast temporarily selects Frost and caps transparency at 50%.

Use **Ctrl/Cmd+Shift+G** to toggle the effects, or find **Toggle Liquid Glass** in DSH’s keyboard-shortcut settings. Linux Web and conflicting defaults start without a binding.

## Screenshots

These screenshots show the 0.4.0 interface in DSH 0.2.2-rc.2 Web.

![Material and background settings in DSH Web](https://raw.githubusercontent.com/Ultroncn/dsh-liquid-glass/v0.4.0/assets/screenshots/v0.4.0/02-settings-background.jpg)

<details>
<summary>More screenshots</summary>

![Collapsed settings entry below Appearance](https://raw.githubusercontent.com/Ultroncn/dsh-liquid-glass/v0.4.0/assets/screenshots/v0.4.0/01-settings-collapsed.jpg)
![Dark appearance with a wallpaper](https://raw.githubusercontent.com/Ultroncn/dsh-liquid-glass/v0.4.0/assets/screenshots/v0.4.0/03-dark-background.jpg)
![Advanced settings with still-frame video](https://raw.githubusercontent.com/Ultroncn/dsh-liquid-glass/v0.4.0/assets/screenshots/v0.4.0/04-video-background.jpg)

</details>

## Compatibility and data

[DSH Desktop](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.1/apps/desktop/README.md) and Web share the same interface. Liquid Glass uses the host theme API for transparency and reuses the host’s buttons, switches and icons.

On macOS, entering full screen lets DSH draw its opaque sidebar. Leaving full screen restores the current theme’s transparency. The transition keeps your preferences and wallpaper in place.

**Theme background → Advanced settings → Follow the system’s Reduce Transparency setting** is on by default. When the system requests reduced transparency, the plugin temporarily hides the wallpaper and makes surfaces opaque. On Windows, uncheck this option to keep your wallpaper when system transparency effects are off. The setting applies to both light and dark themes. Increased contrast and reduced motion still apply.

The interface supports English and Simplified Chinese. **Advanced settings → Diagnostics and compatibility** shows the current client and live hook status, with a copyable JSON report. Check General settings for the installed DSH version. Earlier checks are documented in the [DSH 0.2.2-rc.2 Web validation](docs/v0.4.0-validation.md), [gallery tests](https://github.com/Ultroncn/dsh-liquid-glass/pull/30) and [host API notes](docs/v0.2.0-local-evidence.md).

Preferences and images stay in the current client’s `localStorage`. Videos and recent image history use IndexedDB. The plugin has no server component or telemetry and does not sync backgrounds between Desktop and Web.

To uninstall, run `dsh plugin --profile web remove dsh-liquid-glass` with the same profile. Remove saved backgrounds before uninstalling if you want to free the media storage. Uninstalling retains the site’s local records.

## Verify from source

```sh
npm ci
npm test
npm pack --dry-run --json
```

The smoke tests simulate DSH Desktop and Web, covering full-screen transitions, light and dark themes, accessibility preferences and plugin unload. Check native window animations and vibrancy in the macOS app. GitHub CI uses Node.js 24.
