# Vitrine 的免费 3D 素材收藏夹

做写实室内场景时，可以先选定镜头里最靠近观众的材质，再找窗外的光，最后补道具。选地板时，可以比较[浅色木板](https://ambientcg.com/view?id=WoodFloor062)、[木地板](https://www.cgbookcase.com/textures/wooden-floor-01)和[深色拼花地板](https://www.cgbookcase.com/textures/dark-wooden-parquet-flooring-01)，观察斜光下的反射、接缝宽度和纹理重复。

[Poly Haven](https://polyhaven.com/) 提供模型、材质和 HDRI。选好素材后，可参考 [Blender 技能里的材质与环境光指南](../skills/vitrine-blender/references/scanned-materials-and-hdris.md)，核对纹理的实际尺寸、法线方向、光照和分发许可。

## 三个可以直接看的模型库

- [纽约大都会艺术博物馆 3D 馆藏](https://www.metmuseum.org/art/collection/search?showOnly=has3d) 可以从[黄铜镶银水壶](https://www.metmuseum.org/art/collection/search/450513)、[陶碗](https://www.metmuseum.org/art/collection/search/451802)和[鎏金银碗](https://www.metmuseum.org/art/collection/search/243823)开始。适合找近景器物的轮廓、磨损和纹样。[馆方说明](https://www.metmuseum.org/press-releases/3-d-models-announcement-2026)提到大部分模型可按 CC0 免费下载，使用前看单件标记。
- [Khronos glTF 模型库](https://github.com/KhronosGroup/glTF-Sample-Assets)适合在 Three.js 里试材质。[金属水瓶](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/WaterBottle)是 CC0，带 GLB 下载。[琥珀中的蚊子](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/MosquitoInAmber)展示透射、折射率和体积吸收，采用 CC BY 4.0，使用时需按许可署名。
- [Sketchfab 家具与家居](https://sketchfab.com/categories/furniture-home)可以从可下载模型里挑道具。注意分别看模型和贴图的授权。例如[这件实尺寸床头柜](https://sketchfab.com/3d-models/modern-nightstand-65bf302726be4dbdb31fc9394cd83746)使用 CC0 贴图，模型本身采用 CC BY，仍需署名。

## 适合随公开项目分发的素材

| 来源                                                                 | 我会用来做什么                         | 许可和选材要点                                                                                                           |
| -------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| [ambientCG](https://ambientcg.com/)                                  | 木材、混凝土、石材、HDRI 环境光、模型  | [CC0](https://docs.ambientcg.com/license/)。[Wood Floor 062](https://ambientcg.com/view?id=WoodFloor062) 可下载 1K 到 8K |
| [CGBookcase](https://www.cgbookcase.com/)                            | 摄影级表面，尤其是木纹和室内铺装       | [Wood 10](https://www.cgbookcase.com/textures/wood-10) 标注 CC0，提供按通道打包的贴图                                    |
| [TextureCan](https://www.texturecan.com/)                            | 补齐特定物件需要的 PBR 材质            | [条款](https://www.texturecan.com/terms/)明确允许贴图随项目和模型分发。留意画面中的商标和第三方图案                      |
| [The Base Mesh](https://www.thebasemesh.com/)                        | 需要调整形状、比例和材质的道具白模     | CC0。近景要自己做好倒角和表面细节                                                                                        |
| [Smithsonian 3D](https://3d.si.edu/collections/openaccesshighlights) | 文物、雕塑、科学标本的实物数字化模型   | 选择单件标记 CC0 的模型。[开放馆藏说明](https://www.si.edu/openaccess/faq)                                               |
| [Quaternius](https://quaternius.com/packs/ultimatenature.html)       | 批量摆放低多边形树木、石块等风格化布景 | 链接中的自然套装有 150 个 CC0 模型。另有[含 glTF 的风格化套装](https://quaternius.com/packs/ultimatestylizednature.html) |
| [Kenney](https://kenney.nl/assets)                                   | 游戏场景和快速原型                     | [站方说明](https://kenney.nl/support)中明确资产页的游戏资源采用 CC0                                                      |

## 做视频时值得补充的资源

| 来源                                                                              | 适合的用途                      | 需要留意的边界                                                                                                  |
| --------------------------------------------------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| [HDRI Hub 免费区](https://www.hdri-hub.com/shop/free-samples/free-hdri-downloads) | 建筑外景、夜街、港口和户外光照  | 最高 8K，允许商业项目使用，禁止转售或再分发文件。可先在 Blender 里渲染好光照                                    |
| [ShareTextures](https://www.sharetextures.com/about)                              | 室内材质、模型和贴片            | [自定义条款](https://www.sharetextures.com/p/license)允许商业创作，限制原始素材再分发、自动下载和盗链           |
| [Blendkit（原 BlenderKit）](https://www.blendkit.com/)                            | 在 Blender 中选家具、装饰和材质 | 有付费和免费素材。[许可页](https://www.blendkit.com/docs/licenses/)区分 CC0 和 Royalty Free，公开仓库优先挑 CC0 |

## 找素材与交付

[3Dassets.one](https://3dassets.one/) 能按来源、类型和许可筛选。下载前回到原站查看单件许可。需要署名时把作者、素材链接、许可和改动记录一起留存。

**做视频**可以将原始高分辨率素材留在本地，在 Blender 中渲染后只交付画面。**做公开的 Three.js 场景**时，先检查浏览器最终能下载哪些文件。允许商用的条款不一定包含重新分发 GLB、HDR 或原贴图的权利。
