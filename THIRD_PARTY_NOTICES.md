# 第三方声明

本独立同人网页壁纸与 Wallpaper Engine、Folia、鹰角网络及下列项目无官方关联。开源许可仅覆盖各作者有权许可的部分。

- [Folia-RhineLab](https://github.com/utrgdfg/Folia-RhineLab/tree/4b367d1437af3fb84921257a3c1971c8e76c6d6a) v0.5.17 为移植基础，代码许可 Apache-2.0。复用该版本的场景、模型、开场及查看器，改写桌面媒体接入、切歌历史、交互、帧率与项目打包。本壁纸不包含该模组的播放器接口或宣传媒体。下列上游声明沿用自该版本。
- [Rhine Lab Music](https://github.com/RelaxFish01/rhine-lab-music/tree/973e5988f505fc15a69e1609897f43d8621d7d0c) 的 scene、inspection-overlay、startup、types 和 RhineScene.vue 的接线逻辑按 Apache-2.0 复用。见 LICENSE 和 licenses/Rhine-Lab-Music-NOTICE.txt。修改了数据来源、标签、资源寻址、标志和启动文字，未引入 LX Music 播放器。
- [RhineLabUI](https://github.com/LBEILC/RhineLabUI/tree/12cc5e4013acb9408f753ff71de6b8492299b7c8) © 2026 LBEILC（含 PR #15 渲染裁剪与 AO/阴影复用优化，贡献者 PacificSauryMan）。两份原始 GLB、建模与材质、开场 25fps 轨迹、同步文档解密、视锥裁剪及模型查看器均按 MIT 复用，见 licenses/RhineLabUI-MIT.txt。查看器适配 Shadow DOM，移除手柄、壁纸、原版角色名及独立商业字形文件。
- [RhineLabFilm v1.0.0](https://github.com/LBEILC/RhineLabFilm/releases/tag/v1.0.0) © 2026 LBEILC。参考并改编作者原创程序中的相机标定、夹层与端面光照、移动槽灯、局部扩散、显影和转台运动算法。双环机芯参考并改编 turntable、acetate、leader 脚本的镜头轨迹、旋转体截面和薄带走向，以程序生成实时模型。无限环另参考场景 12 的 helical、rail、bound、dolly、serials、extraction、skylight 与 dossier，在本地分析 142 个姿态后重新拟合周期曲线，使用自行生成的几何、编号和分层透射，改写为实时 TypeScript 与 GLSL。原 MIT 版权声明及许可全文与 licenses/RhineLabUI-MIT.txt 相同，随包保留。学习工程、数据表、贴图、模型、字体、对白、工程渲染与对照原片未从该项目引入发行包，其他素材的权利范围见 [MATERIALS.md](https://github.com/LBEILC/RhineLabFilm/blob/main/MATERIALS.md)。
- [3D 专辑墙](https://github.com/3559422548-hub/album-wall-folia/tree/f160b9606b67ea7226bbe0e8261e7eeff23d8754) © 2026 Zr!no-Genzy。参考并改写入口、延迟加载、队列和清理方式，见 licenses/Album-Wall-MIT.txt。
- [Three.js](https://github.com/mrdoob/three) 0.183.2 含 addons，见 licenses/Three-MIT.txt。
- 音频频谱与媒体信息由 Wallpaper Engine 在运行时提供。项目不包含歌曲、专辑封面、商业字体、游戏宣传片或采样音频。
- **终端标志与官方视觉素材独立声明**：
  - 默认终端标志（双六边形示波器）与极简风格标志（光学双环十字）均为本项目原创几何图形。
  - 从 Folia-RhineLab v0.5.17 起，公开源码和安装包移除旧版“原作风格”标志的矢量素材。旧版曾使用由 RhineLabUI（LBEILC，12cc5e40）重建的轮廓，相关标志设计归鹰角网络等权利方所有，未纳入 Apache-2.0 授权。标准壁纸构建使用默认标志，源码包和安装 ZIP 均不含复刻轮廓。
- 明日方舟、莱茵生命、游戏视觉设计和模型中可能保留的文字标识等权利属于各自权利人。公开分发前须复核品牌和同人授权，代码许可证不授予这些权利。
