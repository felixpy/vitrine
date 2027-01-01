<div align="center">

<img src="docs/badges/mark.svg" alt="Vitrine" width="52" height="52" />

# Vitrine

**实时 3D 世界，在浏览器中鲜活呈现。**

✨ [在线画廊](https://felixpy.com/vitrine) · 🪄 [开源 Skills](https://felixpy.com/vitrine/skills)

[![CI](https://github.com/felixpy/vitrine/actions/workflows/ci.yml/badge.svg?event=push)](https://github.com/felixpy/vitrine/actions/workflows/ci.yml)
[![Agent Skills](docs/badges/skills.svg)](https://felixpy.com/vitrine/skills)
[![Three.js WebGPU + TSL](docs/badges/threejs.svg)](https://threejs.org/)
[![License: MIT](docs/badges/license.svg)](LICENSE)
[![X @gofelixpy](docs/badges/x.svg)](https://x.com/gofelixpy)

🇺🇸 [English](README.md) · 🇨🇳 **简体中文**

</div>

**Vitrine** 是一座在线画廊，收录以 Three.js、WebGPU 和 TSL 创作的实时 3D 场景与动态画作。

## 精选作品

<!-- featured-works -->
<p align="center">
  <a href="https://felixpy.com/vitrine/scenes/three-tableaux?work=where-heaven-rests" title="Where Heaven Rests"><img src="docs/previews/three-tableaux/where-heaven-rests.webp" width="32%" alt="Where Heaven Rests" /></a>
  <a href="https://felixpy.com/vitrine/scenes/three-tableaux?work=a-bend-in-june" title="A Bend in June"><img src="docs/previews/three-tableaux/a-bend-in-june.webp" width="32%" alt="A Bend in June" /></a>
  <a href="https://felixpy.com/vitrine/scenes/three-lights-out" title="Lights Out"><img src="docs/previews/three-lights-out.webp" width="32%" alt="Lights Out" /></a>
  <a href="https://felixpy.com/vitrine/scenes/three-jade-capital" title="Jade Capital"><img src="docs/previews/three-jade-capital.webp" width="32%" alt="Jade Capital" /></a>
  <a href="https://felixpy.com/vitrine/scenes/three-stormglass" title="Stormglass"><img src="docs/previews/three-stormglass.webp" width="32%" alt="Stormglass" /></a>
  <a href="https://felixpy.com/vitrine/scenes/three-cirrus-flight" title="Cirrus SR22T G7 — Real-Earth Flight"><img src="docs/previews/three-cirrus-flight.webp" width="32%" alt="Cirrus SR22T G7 — Real-Earth Flight" /></a>
  <a href="https://felixpy.com/vitrine/scenes/three-leopard-battlefield" title="Leopard 2A7V — Urban Combat"><img src="docs/previews/three-leopard-battlefield.webp" width="32%" alt="Leopard 2A7V — Urban Combat" /></a>
  <a href="https://felixpy.com/vitrine/scenes/three-impossible-portals" title="Impossible Portal Station"><img src="docs/previews/three-impossible-portals.webp" width="32%" alt="Impossible Portal Station" /></a>
  <a href="https://felixpy.com/vitrine/scenes/three-snowy-river" title="Solitary Angler on Snowy River"><img src="docs/previews/three-snowy-river.webp" width="32%" alt="Solitary Angler on Snowy River" /></a>
</p>
<!-- /featured-works -->

<p align="center"><a href="https://felixpy.com/vitrine">浏览全部作品 →</a></p>

## 开源 Agent Skills

Vitrine 的 [5 个开源 Agent Skills](skills/README.md) 可以独立使用。每个技能都说明如何选择实现方式、判断效果。示例中的工具、参数和交付规格可按项目调整。

```sh
npx skills add felixpy/vitrine
```

| 技能                                                               | 角色           | 一句话说明                                              |
| ------------------------------------------------------------------ | -------------- | ------------------------------------------------------- |
| [`vitrine-director`](skills/vitrine-director/SKILL.md)             | 创作指导       | 从构思到镜头与交互设计，根据观众的实际感受调整作品。    |
| [`vitrine-blender`](skills/vitrine-blender/SKILL.md)               | Blender        | 建模与烘焙，检查导出后的比例、材质和运动表现。          |
| [`vitrine-threejs-webgpu`](skills/vitrine-threejs-webgpu/SKILL.md) | WebGPU + TSL   | 根据画面目标和 GPU 预算选择光照、材质与运动的实现方式。 |
| [`vitrine-soundscape`](skills/vitrine-soundscape/SKILL.md)         | Web Audio      | 设计随运动、空间和听者位置变化的声景，检查混音与同步。  |
| [`vitrine-visual-qa`](skills/vitrine-visual-qa/SKILL.md)           | 视觉 QA 与录制 | 对照实机画面，排查视觉问题并检查最终录制效果。          |

可在 [felixpy.com/vitrine/skills](https://felixpy.com/vitrine/skills) 在线浏览，或查看 [skills/README.md](skills/README.md) 了解各技能的适用范围和内置脚本。找模型、贴图和环境光时，可参考[免费 3D 素材收藏夹](docs/free-3d-resources.zh-CN.md)。

## 本地运行

使用 `pnpm`，并按 [`.nvmrc`](.nvmrc) 选择与 CI 一致的 Node.js 版本。

```sh
pnpm install
pnpm dev
```

在支持 WebGPU 的浏览器中打开 `http://localhost:5173/`（Chrome / Edge / Safari Technology Preview）。如果 WebGPU 不可用，部分作品会自动切换到 WebGL2。

```sh
pnpm format:check   # Oxfmt 格式校验
pnpm lint           # Oxlint 静态代码检查
pnpm typecheck      # TypeScript 类型检查
pnpm build          # 生产构建 -> dist/
```

## 参与贡献与开源协议

提交 PR 前请查阅 [docs/architecture.md](docs/architecture.md)、[CONTRIBUTING.md](CONTRIBUTING.md) 与 [AGENTS.md](AGENTS.md)，提交信息遵循 [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) 规范。

基于 [MIT License](LICENSE) 开源 © 2026 [Felix Yang](https://felixpy.com)（[GitHub](https://github.com/felixpy) · [@gofelixpy](https://x.com/gofelixpy)）。
