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

Vitrine 背后的洁净室 3D 构思与编排、Blender 5.x 无头建模管线、Three.js WebGPU + TSL 与物理 LookDev、程序化与混合 Web Audio 声景、0.5 秒感官门禁视觉 QA 与 60fps 虚拟摄影方法论，已沉淀为 **5 个独立的开源 Agent Skills**（位于 [skills/](skills/README.md)）：

```sh
npx skills add felixpy/vitrine
```

| 技能                                                               | 角色           | 一句话说明                                                                       |
| ------------------------------------------------------------------ | -------------- | -------------------------------------------------------------------------------- |
| [`vitrine-director`](skills/vitrine-director/SKILL.md)             | 总控与构思     | 洁净室第一性原理构思、能力边界诚实评估、开放手段选型与自适应资源预算。           |
| [`vitrine-blender`](skills/vitrine-blender/SKILL.md)               | Blender 5.x    | 无头 Python 建模、四视角 EEVEE 预检、Cycles 烘焙、Draco GLB 导出与网格体检。     |
| [`vitrine-threejs-webgpu`](skills/vitrine-threejs-webgpu/SKILL.md) | WebGPU + TSL   | TSL 节点材质、校准 AgX LookDev、光学折射水体、体积大气云层、NPR 与物理交互。     |
| [`vitrine-soundscape`](skills/vitrine-soundscape/SKILL.md)         | Web Audio      | 程序化环境音与拟音、混合外部/实时音频、卷积混响与响度母带处理。                  |
| [`vitrine-visual-qa`](skills/vitrine-visual-qa/SKILL.md)           | 视觉 QA 与录制 | 0.5 秒真实参考感官门禁、狠心减法、CDP 自动化审计、镜头光学与 60fps BT.709 母带。 |

可在 [felixpy.com/vitrine/skills](https://felixpy.com/vitrine/skills) 在线浏览，或查看 [skills/README.md](skills/README.md) 了解路由流程与内置脚本。

## 本地运行

需 Node.js 22+ 与 `pnpm`。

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
