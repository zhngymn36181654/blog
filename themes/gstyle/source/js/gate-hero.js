(function () {
  'use strict';

  var hero = document.getElementById('gateHero');
  var canvas = document.getElementById('gateHeroCanvas');
  var tagEl = document.getElementById('gateHeroTag');
  var dockEl = document.getElementById('gateHeroDock');
  var layersStage = document.getElementById('gateHeroLayers');
  var stackEl = document.getElementById('gateHeroStack');
  var layerControls = document.getElementById('gateHeroLayerControls');
  var explodeInput = document.getElementById('gateHeroExplode');
  if (!hero) return;

  var IMG_ASPECT = 2720 / 1530;
  var reduced = window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function clamp(v, min, max) { return v < min ? min : (v > max ? max : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  var mode = 'relight';
  var relightTone = 'light';

  function syncScrolled() {
    hero.dataset.scrolled = window.scrollY > 12 ? '1' : '0';
  }
  syncScrolled();
  window.addEventListener('scroll', syncScrolled, { passive: true });

  function syncTone() {
    hero.dataset.tone = mode === 'layers' ? 'light' : relightTone;
  }

  // --- Mode B: 4-Layer RGBA Decomposition Stage ---
  var layerEls = layersStage ? Array.prototype.slice.call(layersStage.querySelectorAll('.gate-hero__layer')) : [];
  var layersLoaded = false;
  var firstLayerOpen = true;
  var tExplode = 0, cExplode = 0;
  var tOrbit = 0, cOrbit = 0;
  var layerRaf = null;
  var coverW = 1280, fitScale = 0.62;

  function measureStack() {
    if (!stackEl) return;
    var w = Math.max(1, hero.clientWidth);
    var h = Math.max(1, hero.clientHeight);
    coverW = Math.max(w, h * IMG_ASPECT);
    var fitW = Math.min(w * 0.70, Math.max(280, h - 156) * IMG_ASPECT * 0.88);
    fitScale = clamp(fitW / coverW, 0.35, 0.92);
    stackEl.style.width = Math.round(coverW) + 'px';
  }

  function renderLayers() {
    if (!stackEl || !layersStage) return;
    var t = cExplode;
    var scale = lerp(1, fitScale, t);
    var ry = (40 + cOrbit) * t;
    var ty = -10 * t;
    var gap = coverW * 0.145 * t;
    layersStage.style.setProperty('--explode', t.toFixed(4));
    layersStage.classList.toggle('is-orbitable', t > 0.05);
    stackEl.style.transform =
      'translateY(' + ty.toFixed(1) + 'px) scale(' + scale.toFixed(4) + ') rotateY(' + ry.toFixed(2) + 'deg)';
    for (var i = 0; i < layerEls.length; i++) {
      var z = (i - 1.5) * gap;
      layerEls[i].style.transform = 'translateZ(' + z.toFixed(1) + 'px)';
    }
  }

  function tickLayers() {
    if (reduced) {
      cExplode = tExplode;
      cOrbit = tOrbit;
      renderLayers();
      layerRaf = null;
      return;
    }
    cExplode += (tExplode - cExplode) * 0.14;
    cOrbit += (tOrbit - cOrbit) * 0.16;
    renderLayers();
    if (Math.abs(tExplode - cExplode) > 0.0005 || Math.abs(tOrbit - cOrbit) > 0.02) {
      layerRaf = window.requestAnimationFrame(tickLayers);
    } else {
      cExplode = tExplode;
      cOrbit = tOrbit;
      renderLayers();
      layerRaf = null;
    }
  }

  function kickLayers() {
    if (layerRaf === null) layerRaf = window.requestAnimationFrame(tickLayers);
  }

  function ensureLayersLoaded() {
    if (layersLoaded || !layersStage) return;
    layersLoaded = true;
    layersStage.querySelectorAll('img[data-src]').forEach(function (img) {
      img.src = img.dataset.src;
      img.removeAttribute('data-src');
    });
  }

  function setMode(next) {
    if (next !== 'relight' && next !== 'layers') return;
    mode = next;
    hero.dataset.mode = mode;
    if (layersStage) layersStage.setAttribute('aria-hidden', mode === 'layers' ? 'false' : 'true');
    if (layerControls) layerControls.hidden = mode !== 'layers';
    hero.querySelectorAll('[data-mode-btn]').forEach(function (btn) {
      var active = btn.dataset.modeBtn === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    if (mode === 'layers') {
      ensureLayersLoaded();
      measureStack();
      if (firstLayerOpen) {
        firstLayerOpen = false;
        tExplode = 0.78;
        if (explodeInput) explodeInput.value = '78';
      }
      kickLayers();
    }
    syncTone();
  }

  hero.querySelectorAll('[data-mode-btn]').forEach(function (btn) {
    btn.addEventListener('click', function () { setMode(btn.dataset.modeBtn); });
  });

  if (layerControls) {
    layerControls.querySelectorAll('input[data-layer-toggle]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        var idx = cb.dataset.layerToggle;
        var el = layersStage && layersStage.querySelector('.gate-hero__layer[data-layer="' + idx + '"]');
        if (el) el.classList.toggle('is-hidden', !cb.checked);
        if (idx === '0' && layersStage) layersStage.classList.toggle('is-checker', !cb.checked);
      });
    });
  }

  if (explodeInput) {
    explodeInput.addEventListener('input', function () {
      tExplode = clamp(Number(explodeInput.value) / 100, 0, 1);
      if (tExplode < 0.02) tOrbit = 0;
      kickLayers();
    });
  }

  if (layersStage) {
    var dragging = false;
    var dragStartX = 0;
    var dragStartOrbit = 0;
    layersStage.addEventListener('pointerdown', function (e) {
      if (mode !== 'layers' || cExplode <= 0.05) return;
      dragging = true;
      dragStartX = e.clientX;
      dragStartOrbit = tOrbit;
      layersStage.classList.add('is-dragging');
      if (layersStage.setPointerCapture) layersStage.setPointerCapture(e.pointerId);
    });
    layersStage.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var dx = e.clientX - dragStartX;
      tOrbit = clamp(dragStartOrbit + dx * 0.16, -82, 10);
      kickLayers();
    });
    var endDrag = function () {
      if (!dragging) return;
      dragging = false;
      layersStage.classList.remove('is-dragging');
    };
    layersStage.addEventListener('pointerup', endDrag);
    layersStage.addEventListener('pointercancel', endDrag);
    layersStage.addEventListener('dblclick', function () {
      tOrbit = 0;
      kickLayers();
    });
  }

  measureStack();
  renderLayers();

  // --- Mode A: 5-Channel WebGL Relighting ---
  if (!canvas) return;
  var gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false });
  if (!gl) {
    window.addEventListener('resize', function () {
      measureStack();
      renderLayers();
    }, { passive: true });
    return;
  }

  var LABELS = {
    1: '主牌坊 · 徽弘门',
    2: '校名题字 · 安徽建筑大学',
    3: '徽派青瓦披檐',
    4: '双弧花岗岩翼墙',
    5: '石雕校徽浮雕',
    6: '门卫室玻璃幕墙',
    7: '弧形路灯',
    8: '校园伸缩门',
    9: '门区林荫',
    10: '逸夫楼',
    12: '主教楼',
    13: '图书馆'
  };

  var VERT = [
    'attribute vec2 aPos;',
    'varying vec2 vUv;',
    'void main() {',
    '  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);',
    '  gl_Position = vec4(aPos, 0.0, 1.0);',
    '}'
  ].join('\n');

  var FRAG = [
    'precision highp float;',
    'varying vec2 vUv;',
    'uniform sampler2D uColor;',
    'uniform sampler2D uDepth;',
    'uniform sampler2D uNormal;',
    'uniform sampler2D uGloss;',
    'uniform sampler2D uSeg;',
    'uniform vec2 uRes;',
    'uniform vec2 uMouseUV;',
    'uniform float uMouseActive;',
    'uniform float uHoverId;',
    'uniform float uHoverAlpha;',
    'uniform vec3 uSunDir;',
    'uniform vec3 uSunColor;',
    'uniform vec3 uAmbientSky;',
    'uniform vec3 uAmbientGround;',
    'uniform vec3 uSkyTop;',
    'uniform vec3 uSkyHorizon;',
    'uniform float uNight;',
    'uniform float uWarmGlow;',
    '',
    'const float IMG_ASPECT = 2720.0 / 1530.0;',
    '',
    'vec2 coverScale() {',
    '  float viewAspect = uRes.x / max(uRes.y, 1.0);',
    '  return viewAspect > IMG_ASPECT',
    '    ? vec2(1.0, IMG_ASPECT / viewAspect)',
    '    : vec2(viewAspect / IMG_ASPECT, 1.0);',
    '}',
    '',
    'vec2 coverUv(vec2 uv) {',
    '  return clamp((uv - vec2(0.5, 0.54)) * coverScale() + vec2(0.5, 0.54), 0.001, 0.999);',
    '}',
    '',
    'float readId(vec2 uv) {',
    '  return floor(texture2D(uSeg, uv).r * 255.0 + 0.5);',
    '}',
    '',
    'float eqId(float id, float target) {',
    '  return 1.0 - step(0.5, abs(id - target));',
    '}',
    '',
    'float ign(vec2 p) {',
    '  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));',
    '}',
    '',
    'float castShadow(vec2 uv, float near, vec3 L, float isSky) {',
    '  if (isSky > 0.5) return 1.0;',
    '  float jitter = ign(gl_FragCoord.xy);',
    '  float maxDist = 0.092;',
    '  float dzTotal = max(0.036, L.z * 0.14);',
    '  float occ = 0.0;',
    '  for (int i = 1; i <= 20; i++) {',
    '    float t = pow((float(i) - 0.5 * jitter) / 20.0, 1.15);',
    '    vec2 suv = uv + vec2(L.x * maxDist * t / IMG_ASPECT, -L.y * maxDist * t);',
    '    if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) break;',
    '    float sd = texture2D(uDepth, suv).r;',
    '    float diff = sd - (near + dzTotal * t);',
    '    float hit = smoothstep(0.013, 0.040, diff)',
    '      * (1.0 - smoothstep(0.12, 0.21, diff))',
    '      * smoothstep(0.04, 0.10, sd);',
    '    occ = max(occ, hit * (1.0 - 0.35 * t));',
    '  }',
    '  return 1.0 - occ * (1.0 - isSky) * 0.64;',
    '}',
    '',
    'vec3 lampLight(vec2 uv, vec3 N, vec3 albedo, float near, float shininess, float specMask, vec3 specTint, vec2 lp, float hz, float rad, vec3 col, float gw) {',
    '  vec2 d = vec2((lp.x - uv.x) * IMG_ASPECT, uv.y - lp.y);',
    '  float dist2 = dot(d, d) + hz * hz;',
    '  float atten = 1.0 / (1.0 + dist2 / (rad * rad));',
    '  float falloff = smoothstep(rad * 2.7, 0.0, length(d));',
    '  vec3 L = normalize(vec3(d.x, d.y, hz));',
    '  float ndl = clamp(dot(N, L) * 0.85 + 0.15, 0.0, 1.0);',
    '  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));',
    '  float spec = pow(max(dot(N, H), 0.0001), shininess) * specMask * 0.65;',
    '  float dm = mix(1.0, exp(-abs(near - 0.34) * 4.5), gw);',
    '  return (albedo * ndl + specTint * spec) * col * atten * falloff * dm;',
    '}',
    '',
    'void main() {',
    '  vec2 uv = coverUv(vUv);',
    '  vec3 orig = texture2D(uColor, uv).rgb;',
    '  float near = texture2D(uDepth, uv).r;',
    '  float gloss = texture2D(uGloss, uv).r;',
    '  float segId = readId(uv);',
    '',
    '  float isSky = eqId(segId, 0.0);',
    '  float isCallig = eqId(segId, 2.0);',
    '  float isRoof = eqId(segId, 3.0);',
    '  float isMed = eqId(segId, 5.0);',
    '  float isGlass = eqId(segId, 6.0);',
    '  float isLamp = eqId(segId, 7.0);',
    '  float isFoliage = eqId(segId, 9.0);',
    '  float isCampus = eqId(segId, 10.0) + eqId(segId, 12.0) + eqId(segId, 13.0);',
    '',
    '  vec3 nTex = texture2D(uNormal, uv).rgb;',
    '  vec3 nRaw = vec3(2.0 * nTex.r - 1.0, 2.0 * nTex.g - 1.0, max(2.0 * nTex.b - 1.0, 0.05));',
    '  nRaw.xy *= 1.0 + 0.45 * isMed;',
    '  vec3 N = normalize(nRaw);',
    '',
    '  float luma = dot(orig, vec3(0.299, 0.587, 0.114));',
    '  vec3 baseL = normalize(vec3(-0.35, 0.65, 0.67));',
    '  float baked = 0.84 + 0.24 * clamp(dot(N, baseL), 0.0, 1.0);',
    '  vec3 albedo = orig / (0.65 + 0.35 * baked);',
    '',
    '  vec3 mouseDir = normalize(vec3((uMouseUV.x - 0.5) * 1.9, clamp((0.78 - uMouseUV.y) * 1.15, 0.14, 0.88), 0.48));',
    '  vec3 L = normalize(mix(uSunDir, mouseDir, uMouseActive * (1.0 - uNight * 0.55)));',
    '  float shadow = castShadow(uv, near, L, isSky);',
    '',
    '  float ndlRaw = dot(N, L);',
    '  float ndl = max(ndlRaw, 0.0);',
    '  float wrap = clamp((ndlRaw + 0.25) / 1.25, 0.0, 1.0);',
    '  float directDiff = (0.72 * ndl + 0.28 * wrap) * shadow;',
    '',
    '  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));',
    '  float effGloss = clamp(gloss * (1.0 - 0.85 * isFoliage) + 0.22 * isCallig + 0.10 * isRoof, 0.0, 1.0);',
    '  float g2 = effGloss * effGloss;',
    '  float shininess = mix(18.0, 220.0, g2);',
    '  float specMask = g2 * (0.16 + 1.85 * effGloss) * (1.0 + 0.85 * isCallig + 0.35 * isGlass);',
    '  vec3 specTint = mix(vec3(1.0, 0.99, 0.97), vec3(1.0, 0.82, 0.36), isCallig);',
    '  specTint = mix(specTint, vec3(0.92, 0.96, 1.0), isRoof);',
    '  vec3 sunCol = uSunColor * (1.0 + uMouseActive * (1.0 - uNight) * 0.18);',
    '  vec3 spec = pow(max(dot(N, H), 0.0001), shininess) * specMask * shadow * specTint * sunCol;',
    '',
    '  vec3 hemi = mix(uAmbientGround, uAmbientSky, clamp(N.y * 0.5 + 0.5, 0.0, 1.0));',
    '  float ao = 0.82 + 0.18 * shadow;',
    '  vec3 glassRefl = isGlass * mix(uSkyHorizon, uSkyTop, 0.45) * 0.28 * (1.0 - 0.65 * uNight);',
    '  vec3 lit = albedo * (hemi * ao + sunCol * directDiff) + spec + glassRefl;',
    '',
    '  if (uNight > 0.01) {',
    '    vec3 warm = vec3(1.0, 0.75, 0.42);',
    '    vec3 softWarm = vec3(1.0, 0.80, 0.54);',
    '    vec3 lamps = vec3(0.0);',
    '    lamps += lampLight(uv, N, albedo, near, shininess, specMask, specTint, vec2(0.45, 0.84), 0.17, 0.23, warm * 1.45, 0.88);',
    '    lamps += lampLight(uv, N, albedo, near, shininess, specMask, specTint, vec2(0.55, 0.84), 0.17, 0.23, warm * 1.45, 0.88);',
    '    lamps += lampLight(uv, N, albedo, near, shininess, specMask, specTint, vec2(0.50, 0.49), 0.19, 0.21, vec3(1.0, 0.84, 0.56) * 1.15, 0.92);',
    '    lamps += lampLight(uv, N, albedo, near, shininess, specMask, specTint, vec2(0.18, 0.78), 0.20, 0.28, softWarm * 0.95, 0.86);',
    '    lamps += lampLight(uv, N, albedo, near, shininess, specMask, specTint, vec2(0.82, 0.78), 0.20, 0.28, softWarm * 0.95, 0.86);',
    '    lamps += lampLight(uv, N, albedo, near, shininess, specMask, specTint, vec2(0.228, 0.595), 0.10, 0.13, vec3(1.0, 0.90, 0.68) * 0.85, 0.65);',
    '    lamps += lampLight(uv, N, albedo, near, shininess, specMask, specTint, vec2(0.772, 0.595), 0.10, 0.13, vec3(1.0, 0.90, 0.68) * 0.85, 0.65);',
    '    if (uMouseActive > 0.005) {',
    '      vec2 mUv = coverUv(uMouseUV);',
    '      lamps += lampLight(uv, N, albedo, near, shininess, specMask, specTint, mUv, 0.22, 0.26, vec3(1.0, 0.86, 0.64) * 1.15, 0.35) * uMouseActive * shadow;',
    '    }',
    '    lamps *= 1.0 - 0.72 * isFoliage - 0.65 * isCampus;',
    '    lit += lamps * uNight;',
    '',
    '    float paneGrad = smoothstep(0.84, 0.67, uv.y);',
    '    float paneLight = (0.55 + 0.45 * paneGrad) * (0.45 + 0.55 * smoothstep(0.10, 0.50, luma));',
    '    lit += isGlass * vec3(1.0, 0.76, 0.40) * paneLight * 0.85 * uNight;',
    '    lit += isCallig * vec3(1.0, 0.80, 0.34) * 0.38 * uNight;',
    '    float lampHead = smoothstep(0.66, 0.59, uv.y);',
    '    lit += isLamp * vec3(1.0, 0.90, 0.68) * (0.14 + 0.65 * lampHead) * uNight;',
    '    lit += isCampus * vec3(1.0, 0.78, 0.46) * smoothstep(0.26, 0.52, luma) * 0.20 * uNight;',
    '  }',
    '',
    '  if (uHoverAlpha > 0.005 && uHoverId > 0.5) {',
    '    float inH = eqId(segId, uHoverId);',
    '    if (inH > 0.5) {',
    '      vec2 px = max(1.5, uRes.x / 1000.0) * coverScale() / max(uRes, vec2(1.0));',
    '      float inside = eqId(readId(uv + vec2(px.x, 0.0)), uHoverId)',
    '        * eqId(readId(uv - vec2(px.x, 0.0)), uHoverId)',
    '        * eqId(readId(uv + vec2(0.0, px.y)), uHoverId)',
    '        * eqId(readId(uv - vec2(0.0, px.y)), uHoverId);',
    '      float edge = 1.0 - inside;',
    '      vec3 rimCol = mix(vec3(1.0, 0.97, 0.90), vec3(1.0, 0.86, 0.58), uNight);',
    '      lit = lit * (1.0 + 0.07 * uHoverAlpha) + rimCol * edge * (0.52 + 0.26 * uNight) * uHoverAlpha;',
    '    }',
    '  }',
    '',
    '  float skyGrad = pow(clamp(1.0 - uv.y / 0.78, 0.0001, 1.0), 0.72);',
    '  vec3 targetSky = mix(uSkyHorizon, uSkyTop, skyGrad);',
    '  float cloud = clamp((luma - 0.74) * 2.2, 0.0, 1.0);',
    '  vec3 cloudTint = mix(uSkyHorizon * 1.16 + 0.08, vec3(1.0, 0.97, 0.94), 1.0 - uNight * 0.75);',
    '  targetSky = mix(targetSky, cloudTint, cloud * (0.32 - uNight * 0.18));',
    '  float haloRaw = max(0.0, 1.0 - length(vec2((uv.x - (0.5 + L.x * 0.42)) * 1.1, (uv.y - (0.68 - L.y * 0.48)) * 1.8)));',
    '  float sunHalo = haloRaw * haloRaw * haloRaw;',
    '  targetSky += uSunColor * sunHalo * (uWarmGlow + uMouseActive * (1.0 - uNight) * 0.20) * 0.28;',
    '',
    '  vec3 col = mix(lit, targetSky, isSky);',
    '  if (uNight > 0.01) {',
    '    vec2 lL = vec2((uv.x - 0.228) * IMG_ASPECT, uv.y - 0.595);',
    '    vec2 lR = vec2((uv.x - 0.772) * IMG_ASPECT, uv.y - 0.595);',
    '    float bloom = exp(-dot(lL, lL) * 2600.0) + exp(-dot(lR, lR) * 2600.0);',
    '    col += vec3(1.0, 0.88, 0.64) * bloom * 0.62 * uNight;',
    '  }',
    '  col = col / (1.0 + max(col - 0.88, 0.0) * 0.45);',
    '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);',
    '}'
  ].join('\n');

  function compile(type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return null;
    return sh;
  }

  var vs = compile(gl.VERTEX_SHADER, VERT);
  var fs = compile(gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return;

  var prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
  gl.useProgram(prog);

  var buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  var posLoc = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

  var U = {};
  [
    'uColor', 'uDepth', 'uNormal', 'uGloss', 'uSeg', 'uRes',
    'uMouseUV', 'uMouseActive', 'uHoverId', 'uHoverAlpha',
    'uSunDir', 'uSunColor', 'uAmbientSky', 'uAmbientGround',
    'uSkyTop', 'uSkyHorizon', 'uNight', 'uWarmGlow'
  ].forEach(function (name) {
    U[name] = gl.getUniformLocation(prog, name);
  });

  var STOPS = [
    {
      h: 0, sunDir: [0.45, 0.68, 0.56], sunCol: [0.18, 0.24, 0.38],
      ambSky: [0.14, 0.19, 0.31], ambGnd: [0.09, 0.10, 0.15],
      skyTop: [0.03, 0.06, 0.14], skyHor: [0.10, 0.15, 0.26],
      night: 1.0, warm: 0.0
    },
    {
      h: 5.5, sunDir: [-0.78, 0.20, 0.54], sunCol: [0.82, 0.56, 0.44],
      ambSky: [0.32, 0.36, 0.54], ambGnd: [0.22, 0.20, 0.26],
      skyTop: [0.16, 0.26, 0.48], skyHor: [0.78, 0.58, 0.52],
      night: 0.42, warm: 0.75
    },
    {
      h: 7.5, sunDir: [-0.74, 0.38, 0.55], sunCol: [0.88, 0.72, 0.54],
      ambSky: [0.46, 0.54, 0.66], ambGnd: [0.38, 0.34, 0.30],
      skyTop: [0.46, 0.68, 0.90], skyHor: [0.96, 0.87, 0.74],
      night: 0.0, warm: 0.85
    },
    {
      h: 12.5, sunDir: [-0.24, 0.78, 0.58], sunCol: [0.76, 0.76, 0.74],
      ambSky: [0.50, 0.56, 0.64], ambGnd: [0.40, 0.39, 0.37],
      skyTop: [0.54, 0.73, 0.92], skyHor: [0.88, 0.91, 0.93],
      night: 0.0, warm: 0.12
    },
    {
      h: 17.75, sunDir: [0.78, 0.24, 0.48], sunCol: [1.02, 0.56, 0.32],
      ambSky: [0.38, 0.40, 0.58], ambGnd: [0.32, 0.24, 0.22],
      skyTop: [0.24, 0.40, 0.66], skyHor: [0.96, 0.60, 0.38],
      night: 0.28, warm: 1.0
    },
    {
      h: 20.0, sunDir: [0.55, 0.55, 0.60], sunCol: [0.20, 0.26, 0.40],
      ambSky: [0.16, 0.21, 0.34], ambGnd: [0.10, 0.11, 0.16],
      skyTop: [0.05, 0.09, 0.20], skyHor: [0.14, 0.20, 0.34],
      night: 0.95, warm: 0.05
    },
    {
      h: 24, sunDir: [0.45, 0.68, 0.56], sunCol: [0.18, 0.24, 0.38],
      ambSky: [0.14, 0.19, 0.31], ambGnd: [0.09, 0.10, 0.15],
      skyTop: [0.03, 0.06, 0.14], skyHor: [0.10, 0.15, 0.26],
      night: 1.0, warm: 0.0
    }
  ];

  function lerp3(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
  function norm3(v) {
    var l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  }

  function currentHour() {
    var q = new URLSearchParams(window.location.search).get('hour');
    if (q !== null && q !== '' && !isNaN(Number(q))) {
      return ((Number(q) % 24) + 24) % 24;
    }
    var now = new Date();
    return now.getHours() + now.getMinutes() / 60;
  }

  function sampleMood(h) {
    var a = STOPS[0], b = STOPS[STOPS.length - 1];
    for (var i = 0; i < STOPS.length - 1; i++) {
      if (h >= STOPS[i].h && h <= STOPS[i + 1].h) {
        a = STOPS[i];
        b = STOPS[i + 1];
        break;
      }
    }
    var span = b.h - a.h || 1;
    var t = (h - a.h) / span;
    t = t * t * (3 - 2 * t);
    return {
      sunDir: norm3(lerp3(a.sunDir, b.sunDir, t)),
      sunCol: lerp3(a.sunCol, b.sunCol, t),
      ambSky: lerp3(a.ambSky, b.ambSky, t),
      ambGnd: lerp3(a.ambGnd, b.ambGnd, t),
      skyTop: lerp3(a.skyTop, b.skyTop, t),
      skyHor: lerp3(a.skyHor, b.skyHor, t),
      night: lerp(a.night, b.night, t),
      warm: lerp(a.warm, b.warm, t)
    };
  }

  function applyTimeUniforms() {
    var mood = sampleMood(currentHour());
    var skyLuma = 0.299 * mood.skyTop[0] + 0.587 * mood.skyTop[1] + 0.114 * mood.skyTop[2];
    relightTone = skyLuma < 0.52 ? 'dark' : 'light';
    syncTone();
    gl.uniform3fv(U.uSunDir, mood.sunDir);
    gl.uniform3fv(U.uSunColor, mood.sunCol);
    gl.uniform3fv(U.uAmbientSky, mood.ambSky);
    gl.uniform3fv(U.uAmbientGround, mood.ambGnd);
    gl.uniform3fv(U.uSkyTop, mood.skyTop);
    gl.uniform3fv(U.uSkyHorizon, mood.skyHor);
    gl.uniform1f(U.uNight, mood.night);
    gl.uniform1f(U.uWarmGlow, mood.warm);
  }

  var EASE = 0.085;
  var HOVER_EASE = 0.16;
  var EPS = 0.0004;
  var tmx = 0.5, tmy = 0.35, tma = 0;
  var cmx = 0.5, cmy = 0.35, cma = 0;
  var hoverId = 0, tHoverAlpha = 0, cHoverAlpha = 0;
  var segBuf = null, segW = 680, segH = 382;
  var rafId = null;
  var ready = false;

  function pickSegId(mx, my) {
    if (!segBuf) return 0;
    var viewAspect = hero.clientWidth / Math.max(hero.clientHeight, 1);
    var sx = viewAspect > IMG_ASPECT ? 1 : viewAspect / IMG_ASPECT;
    var sy = viewAspect > IMG_ASPECT ? IMG_ASPECT / viewAspect : 1;
    var u = clamp((mx - 0.5) * sx + 0.5, 0, 0.9999);
    var v = clamp((my - 0.54) * sy + 0.54, 0, 0.9999);
    var ix = Math.floor(u * segW);
    var iy = Math.floor(v * segH);
    return segBuf[(iy * segW + ix) * 4];
  }

  function updateTag(id) {
    if (!tagEl) return;
    var label = mode === 'relight' ? LABELS[id] : '';
    if (label) {
      tagEl.textContent = label;
      tagEl.classList.add('is-visible');
    } else {
      tagEl.classList.remove('is-visible');
    }
  }

  function resize() {
    measureStack();
    renderLayers();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.max(1, Math.round(hero.clientWidth * dpr));
    var h = Math.max(1, Math.round(hero.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
    gl.uniform2f(U.uRes, w, h);
    if (ready) draw();
  }

  function draw() {
    gl.uniform2f(U.uMouseUV, cmx, cmy);
    gl.uniform1f(U.uMouseActive, cma);
    gl.uniform1f(U.uHoverId, hoverId);
    gl.uniform1f(U.uHoverAlpha, cHoverAlpha);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function tick() {
    cmx += (tmx - cmx) * EASE;
    cmy += (tmy - cmy) * EASE;
    cma += (tma - cma) * EASE;
    cHoverAlpha += (tHoverAlpha - cHoverAlpha) * HOVER_EASE;

    draw();

    if (
      Math.abs(tmx - cmx) > EPS || Math.abs(tmy - cmy) > EPS ||
      Math.abs(tma - cma) > EPS || Math.abs(tHoverAlpha - cHoverAlpha) > EPS
    ) {
      rafId = window.requestAnimationFrame(tick);
    } else {
      cmx = tmx; cmy = tmy; cma = tma; cHoverAlpha = tHoverAlpha;
      draw();
      rafId = null;
    }
  }

  function kick() {
    if (ready && rafId === null) rafId = window.requestAnimationFrame(tick);
  }

  function loadTexture(unit, uniformLoc, url, nearest) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.decoding = 'async';
      img.onload = function () {
        var filter = nearest ? gl.NEAREST : gl.LINEAR;
        var tex = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.uniform1i(uniformLoc, unit);
        resolve(img);
      };
      img.onerror = reject;
      img.src = url;
    });
  }

  if (!reduced) {
    hero.addEventListener('pointermove', function (e) {
      if (mode !== 'relight') return;
      if (dockEl && dockEl.contains(e.target)) {
        tHoverAlpha = 0;
        updateTag(0);
        kick();
        return;
      }
      var rect = hero.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      tmx = clamp((e.clientX - rect.left) / rect.width, 0, 1);
      tmy = clamp((e.clientY - rect.top) / rect.height, 0, 1);
      tma = 1;
      var id = pickSegId(tmx, tmy);
      if (LABELS[id]) {
        hoverId = id;
        tHoverAlpha = 1;
      } else {
        tHoverAlpha = 0;
      }
      updateTag(id);
      kick();
    });

    hero.addEventListener('pointerleave', function () {
      tma = 0;
      tHoverAlpha = 0;
      updateTag(0);
      kick();
    });
  }

  window.addEventListener('resize', resize, { passive: true });

  Promise.all([
    loadTexture(0, U.uColor, hero.dataset.color, false),
    loadTexture(1, U.uDepth, hero.dataset.depth, false),
    loadTexture(2, U.uNormal, hero.dataset.normal, false),
    loadTexture(3, U.uGloss, hero.dataset.gloss, false),
    loadTexture(4, U.uSeg, hero.dataset.seg, true)
  ]).then(function (imgs) {
    var segCanvas = document.createElement('canvas');
    segCanvas.width = segW;
    segCanvas.height = segH;
    var ctx = segCanvas.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(imgs[4], 0, 0, segW, segH);
      segBuf = ctx.getImageData(0, 0, segW, segH).data;
    }
    applyTimeUniforms();
    resize();
    ready = true;
    draw();
    hero.classList.add('is-webgl-ready');
    window.setInterval(function () {
      applyTimeUniforms();
      draw();
    }, 60000);
  }).catch(function () {});
})();
