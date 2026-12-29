# Video lighting and color grade（布光与调色）

用途：在提示词阶段定死光线与色调，让 Muse 生视频各段（最多 6 段）光影统一、肤色正常、氛围到位，后期只微调。

## 何时用
- 写每段提示词的 setting/light 字段。
- 各段拼接后忽明忽暗、色温跳变。
- 题材需要明确氛围：清晨、夜店、雨天、产品棚拍。

## 步骤
1. 每段写清四要素：光源方向（侧光/逆光/顶光）、软硬（soft diffused / hard directional）、色温感（warm golden / cool blue）、明暗比（high-key 明亮 / low-key 暗调）。
2. 同一场景多段，布光描述逐字复用；换场景才换光，且在剧本层有理由（进屋、入夜）。
3. 人像默认：`soft window light from left, gentle fill, natural skin tones`，最抗翻车；逆光必加 `face still clearly lit` 防黑脸。
4. 产品默认：`studio softbox, clean reflections, neutral white background`；反光材质写明反射内容简单，防乱反射出假字。
5. 定全片色调锚：一句贯穿所有段，如 `teal-and-orange cinematic grade` 或 `bright airy pastel`，逐字复述防色漂。
6. 夜景写清实用光源（路灯、霓虹、台灯）位置，否则模型乱打光、噪点满屏；暗部保留细节写 `shadow detail retained`。
7. 避免混合色温乱战：一个主色温 + 一个点缀色（如冷蓝夜 + 暖黄窗光），写明主次。
8. 后期统一：拼接后整体套一层轻调色/曝光匹配再导出，不逐段大改；段间亮度差先用曝光对齐。
9. 抽帧验光：并排看各段肤色、白平衡、阴影方向，方向反了的那段重生，不要靠调色硬掰。
10. 字幕/贴纸颜色按画面明暗选，暗调片用白字描边，亮调片用深字，保证可读。

## 红线
- 不写「电影感光影」这种空词，必须落到方向/软硬/色温。
- 不在同一段里要求正午阳光+霓虹夜景等自相矛盾的光。
- 过曝脸、死黑背景不交付；宁可重生一段也不靠后期拉曲线救烂光。

## 来源与许可证
General craft, no upstream code. 原创方法改写，基于通用布光与调色工艺。

## 速查
提示词示例：`soft window light from left, warm golden tones, high-key, bright airy pastel grade, natural skin tones`。
