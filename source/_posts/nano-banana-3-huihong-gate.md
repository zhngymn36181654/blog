---
title: 用 Nano Banana 3 重做博客首页：图像分层与五通道实时光影
date: 2026-12-09 14:00:00
categories:
- 技术笔记
tags:
- Nano Banana 3
- WebGL
- 图像分层
- 交互设计
cover: photo.webp
badge: FEATURED
---

这次把博客首页改了一版：打开网页最先看到的不再是文章卡片，而是安徽建筑大学南校区的**徽弘门**，光线会跟着本地系统时间从晨光、晴日、暮光一路过渡到夜灯，鼠标移过去还能实时旋转光源角度并识别门内外的建筑构件。

整套素材全部由 **Nano Banana 3** 生成。过程中先后试了两条路线——**图像分层（Layer Decomposition）**和**五通道几何/材质贴图（Photo + Metric Depth + Surface Normals + 2D Segmentation + Gloss）**，这篇把两种做法、踩过的坑和最终取舍完整记录下来。

---

## 一、先锁定基准图：多角度实景参考

徽弘门的造型很有辨识度：中间是白色石材徽派牌坊、顶部小青瓦披檐、金色行书校名，左右展开两道反向弯曲的深暖灰花岗岩双弧墙，墙体掏出阶梯状“负形马头墙”门洞，透过三个门洞从左到右能看到**逸夫楼、主教楼、图书馆**。

纯靠文字或卫星图生成很容易把建筑画歪（卫星图只有俯视屋顶，看不到立面和校名）。实际做法是直接上传 6 张不同角度的徽弘门实拍图（正面全景、近景牌坊、航拍），先在 Nano Banana 3 中锁定一张 16:9、2K（`2720×1530`）的写实建筑摄影图作为基准 **Photo**，后面所有分层和通道贴图都以这张原图做 1:1 像素对齐。

![徽弘门基准写实摄影图（Photo）](./nano-banana-3-huihong-gate/photo.webp)

---

## 二、Nano Banana 3 图像分层（Layer Decomposition）

Nano Banana 3 的图层拆解支持把一张成图按景深拆成多张像素对齐的独立图层，前景带完整的 RGBA 透明通道，被遮挡的背景会自动补全。我把徽弘门拆成了 4 层：

| 图层 | 内容 | 通道 | 作用 |
| :--- | :--- | :--- | :--- |
| Layer 0 | 天空与云层 | RGB | 远景底图，完整补全被校门遮住的天空 |
| Layer 1 | 门后校园（逸夫楼、主教楼、图书馆、林荫中轴） | RGBA | 透过三个镂空门洞可见的校园中景 |
| Layer 2 | 徽弘门主体（双弧花岗岩墙、牌坊、校名、路灯） | RGBA | 核心前景建筑，三个门洞与两侧窗洞完整抠空 |
| Layer 3 | 前景石材广场、斑马线与树影 | RGBA | 最近景地面层 |

下面这个小工具直接把这 4 张分层素材叠在一起。可以单独开关任意一层，也可以拖动滑块把 4 层沿 Z 轴拉开，透过棋盘格底纹能直接看到三个门洞和马头墙边缘的 Alpha 抠图精度：

<div class="nb3-widget" id="nb3LayerBox">
  <div class="nb3-stage nb3-checker">
    <div class="nb3-stack" id="nb3Stack">
      <img class="nb3-layer" data-layer="0" src="{% asset_path layer-0-sky.webp %}" alt="Layer 0 天空背景" loading="lazy">
      <img class="nb3-layer" data-layer="1" src="{% asset_path layer-1-campus.webp %}" alt="Layer 1 门后校园" loading="lazy">
      <img class="nb3-layer" data-layer="2" src="{% asset_path layer-2-gate.webp %}" alt="Layer 2 徽弘门主体" loading="lazy">
      <img class="nb3-layer" data-layer="3" src="{% asset_path layer-3-plaza.webp %}" alt="Layer 3 前景广场" loading="lazy">
    </div>
  </div>
  <div class="nb3-bar">
    <div class="nb3-checks">
      <label><input type="checkbox" data-toggle="0" checked> L0 天空</label>
      <label><input type="checkbox" data-toggle="1" checked> L1 门后校园</label>
      <label><input type="checkbox" data-toggle="2" checked> L2 徽弘门</label>
      <label><input type="checkbox" data-toggle="3" checked> L3 前景广场</label>
    </div>
    <label class="nb3-range">
      <span>展开视角</span>
      <input type="range" id="nb3Explode" min="0" max="100" value="0">
    </label>
  </div>
</div>

### 4 张独立分层原览

![Layer 0：天空与云层背景](./nano-banana-3-huihong-gate/layer-0-sky.webp)

![Layer 1：门后校园建筑与林荫中轴（RGBA 透明通道）](./nano-banana-3-huihong-gate/layer-1-campus.webp)

![Layer 2：徽弘门主体与双弧花岗岩翼墙（RGBA 透明通道）](./nano-banana-3-huihong-gate/layer-2-gate.webp)

![Layer 3：前景石材广场与斑马线（RGBA 透明通道）](./nano-banana-3-huihong-gate/layer-3-plaza.webp)

### 为什么没把“视差晃动”留在首页

把 4 层 PNG 叠起来做鼠标视差时，三个镂空门洞后面确实能做出景深错位，但有两个明显边界问题：

1. **跨层残片**：AI 拆层时，门体图层右侧伸缩门后方残留了一小段属于校园层的蓝色文化墙，两侧绿篱也在门体和前景层之间有少量重叠；视差位移一拉大，门柱脚下就容易出现打滑和重影。
2. **光影是死的**：纯图层平移只能动位置，不能随时间变光线、变阴影，也不能在晚上点亮门卫室的玻璃窗。

后来又试过用单张深度图在 WebGL 里按深度偏移像素，问题更明显——单张图没有被遮挡区域的像素，左右晃动时门柱边缘像两张同样的图错位叠在一起，显得很假。所以最终直接砍掉所有像素位移，转成纯光线角度驱动的 **Shadow + Highlight**。

---

## 三、从一张 Photo 拆出五通道贴图

既然不做相机位移，画面的立体感就完全交给光线。以基准 **Photo** 为输入，用 Nano Banana 3 逐一生成 4 张与原图 1:1 像素对齐的辅助贴图，拼出一套完整的网页端重打光（Relighting）管线。

先用下面的切换器原地切一遍 5 个通道，感受像素级的边缘对齐：

<div class="nb3-widget" id="nb3PassBox">
  <div class="nb3-stage">
    <img class="nb3-pass is-active" data-pass="photo" src="{% asset_path photo.webp %}" alt="Photo 基准原图" loading="lazy">
    <img class="nb3-pass" data-pass="depth" src="{% asset_path depth.webp %}" alt="Metric Depth 深度图" loading="lazy">
    <img class="nb3-pass" data-pass="normal" src="{% asset_path normal.webp %}" alt="Surface Normals 表面法线图" loading="lazy">
    <img class="nb3-pass" data-pass="seg" src="{% asset_path segmentation.webp %}" alt="2D Segmentation 语义分割图" loading="lazy">
    <img class="nb3-pass" data-pass="gloss" src="{% asset_path gloss.webp %}" alt="Gloss 光泽度图" loading="lazy">
  </div>
  <div class="nb3-tabs" role="tablist">
    <button type="button" class="is-active" data-target="photo">Photo</button>
    <button type="button" data-target="depth">Metric Depth</button>
    <button type="button" data-target="normal">Surface Normals</button>
    <button type="button" data-target="seg">2D Segmentation</button>
    <button type="button" data-target="gloss">Gloss</button>
  </div>
  <p class="nb3-caption" id="nb3PassCaption">Photo：2720×1530 写实建筑原图，也是 WebGL 加载前的首帧零闪烁兜底图。</p>
</div>

### 1. Metric Depth（度量深度图）

![Metric Depth：彩虹编码深度图](./nano-banana-3-huihong-gate/depth.webp)

Metric Depth 记录画面里每个像素离镜头的远近：前景广场最近，中央牌坊与正面双弧墙居中，后弧墙退后一层，门洞里的校园建筑更远，天空在无穷远。

放弃深度视差之后，深度图在首页承担的是**动态软阴影（Shadow）**。导出前先把彩虹色阶预解码成单通道灰度图（WebP 仅 55 KB），在片段着色器里沿着光线反方向做 20 步屏幕空间光线步进（Screen-Space Ray Marching），并加一层 Interleaved Gradient Noise 抖动消去条带。光线从左侧斜射时，主牌坊挑檐和马头墙阶梯会在后方弧墙上投出清晰的软影；光线移到右侧，阴影跟着反方向扫过去。

### 2. Surface Normals（表面法线图）

![Surface Normals：切线空间表面法线图](./nano-banana-3-huihong-gate/normal.webp)

Surface Normals 用 RGB 三个通道编码每个像素的表面朝向（X 左右、Y 上下、Z 朝向镜头）。可以看到：

- 地面广场和牌坊青瓦朝上，呈亮绿色（`+Y`）；
- 左右两道反向弯曲的弧墙随曲率从蓝紫渐变到青蓝/粉紫；
- 门卫室侧面玻璃窗与墙面呈垂直转折，色块边界非常锐利；
- 甚至连牌匾上“安徽建筑大学”六个字和左右两块圆形校徽石雕，都带出了微弱的浮雕法线起伏。

有了法线图，着色器就能算出真实的光照夹角 `dot(N, L)` 和半角高光 `dot(N, H)`，同时先温和剥离原图里烘焙的柔和顶光，再重新打上随时间或鼠标位置变化的太阳光。

### 3. 2D Segmentation（2D 语义分割图）

![2D Segmentation：12 类纯色语义分割图](./nano-banana-3-huihong-gate/segmentation.webp)

2D Segmentation 把画面按建筑构件涂成 12 种纯色色块：天空、主牌坊、金色校名、青瓦披檐、双弧翼墙、石雕校徽、门卫室玻璃、弧形路灯、金属伸缩门、绿植、门后校园建筑、广场路面。

JPG 压缩会在色块交界产生 1–2 像素过渡混色，上生产前我用脚本清理了边界噪点，把门后校园建筑按左右三个门洞进一步细分成**逸夫楼、主教楼、图书馆**三个独立 ID，最后压成一张只有 **14 KB** 的无损整数 ID 贴图。接入 WebGL 后直接解锁了四件事：

- **像素级天空替换**：不再依赖亮度或深度阈值猜天空，黄昏和夜晚的天空渐变边缘干净无白边；
- **夜景分部亮化**：夜晚只点亮左右门卫室玻璃的暖黄室内透光、金色校名的微弱背光、弧形路灯灯头和远景教学楼的稀疏窗光，同时屏蔽树冠上不合理的洗墙反光；
- **石雕法线增强**：只对两侧圆形校徽区域放大法线起伏，侧光下雕纹更有质感；
- **构件悬停识别**：鼠标滑过画面时，着色器按相邻像素语义 ID 差分实时描出构件轮廓微光，并在左下角显示对应建筑名称。

### 4. Gloss（光泽度图）

![Gloss：单通道黑白光泽度贴图](./nano-banana-3-huihong-gate/gloss.webp)

如果只用法线图算高光，花岗岩、树叶、金属字和玻璃会反射出一样的光斑，画面会发塑料感。Gloss 贴图用纯灰度告诉着色器“哪里光滑、哪里粗糙”：

- **高光区（亮白）**：金色“安徽建筑大学”校名、左右门卫室玻璃幕墙、金属伸缩门与路灯杆；
- **中光泽（浅灰）**：牌坊釉面青瓦、抛光深灰石材柱础与装饰横条；
- **哑光与零光泽（深灰到纯黑）**：磨面花岗岩弧墙（拼缝最暗）、粗糙石雕、沥青马路、绿植与天空。

在着色器里，`gloss` 同时控制高光锐度（`shininess` 18–220）和高光强度，并配合语义分割给校名叠加金色金属高光、给玻璃叠加天空环境反光。

---

## 四、落地到首页的体量与效果

五张贴图统一转成 WebP 后，总大小控制在 **936 KB**（不引入 Three.js 或任何外部图形库，原生 WebGL1 脚本压缩前约 20 KB）：

| 贴图 | 尺寸 | 格式与体积 | 作用 |
| :--- | :--- | :--- | :--- |
| `color.webp` | 2720×1530 | RGB WebP · 464 KB | 基准照片与首帧兜底 |
| `normal.webp` | 2720×1530 | RGB WebP · 240 KB | 表面法线（漫反射 + 高光朝向） |
| `gloss.webp` | 2720×1530 | 灰度 WebP · 157 KB | 材质光泽度（Highlight 控制） |
| `depth.webp` | 2720×1530 | 灰度 WebP · 55 KB | 屏幕空间光线步进软阴影（Shadow） |
| `seg.webp` | 2720×1530 | 无损 ID WebP · 14 KB | 语义遮罩、夜景亮窗与悬停轮廓 |

首页会根据浏览器本地系统时间在破晓、晨光、晴日、暮光、夜灯之间平滑插值，也可以直接在首页网址后拼上查询参数预览不同时段：

- 晨光：`/?hour=7.5`
- 晴日：`/?hour=12.5`
- 暮光：`/?hour=17.8`
- 夜灯：`/?hour=22`

回到最开始的体会：AI 生图从“画一张好看的静态图”走到“拆出可编程的图层、深度、法线、语义和光泽通道”，才真正开始接入前端渲染管线。4 层 PNG 负责把空间结构拆明白，五通道贴图负责把光线和材质算真实，各干各最擅长的事，比硬凑一个发假的 3D 视差干净得多。

{% raw %}
<style>
.nb3-widget {
  margin: 22px 0 28px;
  background: #fff;
  border: 1px solid #e5e5e5;
  border-radius: 12px;
  overflow: hidden;
}
.nb3-stage {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  background: radial-gradient(ellipse at 50% 48%, #f3f5f8 0%, #dde2ea 100%);
  perspective: 1400px;
}
.nb3-checker {
  background: radial-gradient(ellipse at 50% 48%, #f3f5f8 0%, #dde2ea 100%);
}
.nb3-checker.is-checker {
  background-color: #eaedf2;
  background-image:
    linear-gradient(45deg, #dce1e9 25%, transparent 25%),
    linear-gradient(-45deg, #dce1e9 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, #dce1e9 75%),
    linear-gradient(-45deg, transparent 75%, #dce1e9 75%);
  background-size: 20px 20px;
  background-position: 0 0, 0 10px, 10px -10px, -10px 0;
}
.nb3-stage.is-orbitable {
  cursor: grab;
}
.nb3-stage.is-dragging {
  cursor: grabbing;
}
.nb3-stack {
  position: relative;
  width: 100%;
  height: 100%;
  transform-style: preserve-3d;
  transition: transform 140ms ease-out;
}
.nb3-layer,
.nb3-pass {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  margin: 0 !important;
  transition: opacity 200ms ease, transform 140ms ease-out, box-shadow 140ms ease-out;
}
.nb3-layer {
  border-radius: 0;
}
.nb3-layer.is-hidden {
  opacity: 0;
  pointer-events: none;
}
.nb3-pass {
  opacity: 0;
  pointer-events: none;
}
.nb3-pass.is-active {
  opacity: 1;
}
.nb3-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-top: 1px solid #ececec;
  font-size: 13px;
  color: #424245;
}
.nb3-checks {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
}
.nb3-checks label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  user-select: none;
}
.nb3-range {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.nb3-range input {
  width: 120px;
  accent-color: #1d1d1f;
}
.nb3-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 12px 14px 8px;
  border-top: 1px solid #ececec;
}
.nb3-tabs button {
  border: 1px solid #d2d2d7;
  background: #fff;
  color: #1d1d1f;
  border-radius: 999px;
  padding: 5px 12px;
  font-size: 13px;
  cursor: pointer;
  transition: background-color 160ms ease, color 160ms ease, border-color 160ms ease;
}
.nb3-tabs button.is-active {
  background: #1d1d1f;
  border-color: #1d1d1f;
  color: #fff;
}
.nb3-caption {
  margin: 0 !important;
  padding: 0 16px 12px;
  font-size: 13px;
  color: #6e6e73;
}
</style>
<script>
(function () {
  var layerBox = document.getElementById('nb3LayerBox');
  if (layerBox) {
    var stage = layerBox.querySelector('.nb3-stage');
    var stack = document.getElementById('nb3Stack');
    var explode = document.getElementById('nb3Explode');
    var layers = layerBox.querySelectorAll('.nb3-layer');
    var orbit = 0;
    function applyLayers() {
      var t = explode ? Number(explode.value) / 100 : 0;
      var scale = 1 - t * 0.36;
      var ry = (40 + orbit) * t;
      var gap = (stage ? stage.clientWidth : 760) * 0.14 * t;
      if (stage) stage.classList.toggle('is-orbitable', t > 0.05);
      if (stack) stack.style.transform = 'scale(' + scale.toFixed(3) + ') rotateY(' + ry.toFixed(1) + 'deg)';
      layers.forEach(function (img) {
        var idx = Number(img.dataset.layer);
        var z = (idx - 1.5) * gap;
        img.style.transform = 'translateZ(' + z.toFixed(1) + 'px)';
        img.style.borderRadius = (8 * t).toFixed(1) + 'px';
        img.style.border = t > 0.02 ? '1px solid rgba(255,255,255,' + (0.85 * t).toFixed(2) + ')' : 'none';
        img.style.boxShadow = t > 0.02 ? '0 0 0 1px rgba(15,23,42,' + (0.08 * t).toFixed(2) + '), 0 ' + (14 * t).toFixed(0) + 'px ' + (34 * t).toFixed(0) + 'px rgba(15,23,42,' + (0.14 * t).toFixed(2) + ')' : 'none';
      });
    }
    layerBox.querySelectorAll('input[data-toggle]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        var img = layerBox.querySelector('.nb3-layer[data-layer="' + cb.dataset.toggle + '"]');
        if (img) img.classList.toggle('is-hidden', !cb.checked);
        if (cb.dataset.toggle === '0' && stage) stage.classList.toggle('is-checker', !cb.checked);
      });
    });
    if (explode) {
      explode.addEventListener('input', function () {
        if (Number(explode.value) < 2) orbit = 0;
        applyLayers();
      });
    }
    if (stage) {
      var dragging = false, sx = 0, so = 0;
      stage.addEventListener('pointerdown', function (e) {
        if (!explode || Number(explode.value) <= 5) return;
        dragging = true; sx = e.clientX; so = orbit;
        stage.classList.add('is-dragging');
        if (stage.setPointerCapture) stage.setPointerCapture(e.pointerId);
      });
      stage.addEventListener('pointermove', function (e) {
        if (!dragging) return;
        orbit = Math.max(-82, Math.min(10, so + (e.clientX - sx) * 0.22));
        applyLayers();
      });
      var stopDrag = function () { dragging = false; stage.classList.remove('is-dragging'); };
      stage.addEventListener('pointerup', stopDrag);
      stage.addEventListener('pointercancel', stopDrag);
      stage.addEventListener('dblclick', function () { orbit = 0; applyLayers(); });
    }
    applyLayers();
  }
  var passBox = document.getElementById('nb3PassBox');
  if (passBox) {
    var captions = {
      photo: 'Photo：2720×1530 写实建筑原图，也是 WebGL 加载前的首帧零闪烁兜底图。',
      depth: 'Metric Depth：记录前景到天空的连续深度，解码后驱动屏幕空间光线步进软阴影。',
      normal: 'Surface Normals：切线空间 RGB 法线，决定每一块石材、瓦片与浮雕的受光朝向。',
      seg: '2D Segmentation：12 类纯色语义分割，细化门后三栋楼后用于精准天空遮罩、夜景亮窗与悬停轮廓。',
      gloss: 'Gloss：单通道光泽度贴图，拉开金属校名、玻璃幕墙、青瓦与花岗岩的高光反差。'
    };
    var capEl = document.getElementById('nb3PassCaption');
    var imgs = passBox.querySelectorAll('.nb3-pass');
    var btns = passBox.querySelectorAll('.nb3-tabs button');
    btns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.dataset.target;
        btns.forEach(function (b) { b.classList.toggle('is-active', b === btn); });
        imgs.forEach(function (img) { img.classList.toggle('is-active', img.dataset.pass === key); });
        if (capEl && captions[key]) capEl.textContent = captions[key];
      });
    });
  }
})();
</script>
{% endraw %}
