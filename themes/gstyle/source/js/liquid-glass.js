// Core optical equations (Snell squircle bezel, dual-greyscale dispersion, directional & along specular rims) adapted from Glisse (MIT, Kelvin Zhang).
(function (root) {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var CONTAINER_ID = 'lg-svg-container';
  var RIM_WIDTH = 1.3;
  var EDGE_WIDTH = 0.5;
  var GLOW = 0.34;
  var GLOW_FALL = 2.1;
  var GLOW_REACH = 7;
  var TILE_PAST = 3;
  var TILE_BETWEEN = 2;
  var MAX_FILTER_AREA = 160000;
  var STILL_MS = 110;
  var MAX_CACHE = 48;

  var CHANNELS = [
    '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.3333 0',
    '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 0.3333 0',
    '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 0.3333 0'
  ];

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  var BEZEL = (function () {
    var samples = new Float32Array(256);
    var peak = 0;
    for (var i = 0; i < samples.length; i++) {
      var t = Math.max(0.004, i / (samples.length - 1));
      var surface = Math.pow(1 - Math.pow(1 - t, 4), 0.25);
      var incident = Math.atan(Math.pow(1 - t, 3) / Math.pow(surface, 3));
      var refracted = Math.asin(Math.sin(incident) / 1.5);
      samples[i] = Math.tan(incident - refracted) * (0.6 + surface);
      if (samples[i] > peak) peak = samples[i];
    }
    for (var j = 0; j < samples.length; j++) samples[j] /= peak;
    return samples;
  })();

  function bezel(t) {
    var at = clamp(t, 0, 1) * (BEZEL.length - 1);
    var lo = Math.floor(at);
    var hi = lo + 1 < BEZEL.length ? lo + 1 : BEZEL.length - 1;
    return BEZEL[lo] + (BEZEL[hi] - BEZEL[lo]) * (at - lo);
  }

  function edgeOf(x, y, halfW, halfH, r, out) {
    var qx = Math.abs(x) - halfW + r;
    var qy = Math.abs(y) - halfH + r;
    if (qx > 0 && qy > 0 && r > 0) {
      var len = Math.hypot(qx, qy);
      out.distance = len - r;
      out.x = qx / len;
      out.y = qy / len;
    } else if (qx > qy) {
      out.distance = qx - r;
      out.x = 1;
      out.y = 0;
    } else {
      out.distance = qy - r;
      out.x = 0;
      out.y = 1;
    }
  }

  function depthOf(w, h) {
    return Math.min(0.32 * Math.min(w, h), 38);
  }

  function rimMap(shape, shine, density, edge) {
    var w = shape.width;
    var h = shape.height;
    var cols = Math.max(1, Math.round(w * density));
    var rows = Math.max(1, Math.round(h * density));
    var data = new Uint8ClampedArray(cols * rows * 4);
    var halfW = w / 2;
    var halfH = h / 2;
    var corner = clamp(shape.radius, 0, Math.min(halfW, halfH));
    var half = 0.5 / density;
    var band = 2 * RIM_WIDTH + 2 / density;
    var at = { distance: 0, x: 0, y: 0 };

    for (var row = 0; row < rows; row++) {
      var y = ((row + 0.5) / rows) * h - halfH;
      var down = halfH - Math.abs(y);
      var inner = down > band ? halfW - Math.max(band, down < corner ? corner : 0) : 0;
      var skipFrom = inner > 0 ? Math.ceil(((halfW - inner) / w) * cols) : cols;
      var skipTo = cols - skipFrom;

      for (var col = 0; col < cols; col++) {
        if (col === skipFrom && skipTo > skipFrom) col = skipTo;
        var x = ((col + 0.5) / cols) * w - halfW;
        edgeOf(x, y, halfW, halfH, corner, at);
        var depth = -at.distance;
        if (depth < -half || depth > 2 * RIM_WIDTH) continue;

        var nx = (x < 0 ? -1 : 1) * at.x;
        var ny = (y < 0 ? -1 : 1) * at.y;
        var facing = Math.abs(nx + ny);
        var along = Math.max(0, depth) / (RIM_WIDTH * Math.sqrt(Math.max(1, facing)));
        var cover = clamp((depth + half) * density, 0, 1);
        var lined = clamp((Math.min(EDGE_WIDTH, depth + half) - Math.max(0, depth - half)) * density, 0, 1);
        var light = along < 1 ? shine * Math.pow(Math.min(1, facing), 1.5) * (1 - Math.pow(along, 1.5)) * cover : 0;
        var line = edge[3] * lined * (1 - light);
        var alpha = light + line;
        if (alpha <= 0) continue;

        var idx = (row * cols + col) * 4;
        data[idx] = Math.round((255 * light + edge[0] * line) / alpha);
        data[idx + 1] = Math.round((255 * light + edge[1] * line) / alpha);
        data[idx + 2] = Math.round((255 * light + edge[2] * line) / alpha);
        data[idx + 3] = Math.round(255 * alpha);
      }
    }
    return { columns: cols, rows: rows, data: data };
  }

  function alongRimMap(shape, shine, density) {
    var w = shape.width;
    var h = shape.height;
    var cols = Math.max(1, Math.round(w * density));
    var rows = Math.max(1, Math.round(h * density));
    var data = new Uint8ClampedArray(cols * rows * 4);
    var halfW = w / 2;
    var halfH = h / 2;
    var corner = clamp(shape.radius, 0, Math.min(halfW, halfH));
    var half = 0.5 / density;
    var band = GLOW_REACH + 2 / density;
    var at = { distance: 0, x: 0, y: 0 };

    for (var row = 0; row < rows; row++) {
      var y = ((row + 0.5) / rows) * h - halfH;
      if (halfH - Math.abs(y) > band) continue;
      for (var col = 0; col < cols; col++) {
        var x = ((col + 0.5) / cols) * w - halfW;
        edgeOf(x, y, halfW, halfH, corner, at);
        var depth = -at.distance;
        if (depth < -half || depth > GLOW_REACH) continue;
        var facing = at.y;
        if (facing <= 0) continue;

        var inside = Math.max(0, depth);
        var along = inside / RIM_WIDTH;
        var line = along < 1 ? 1 - Math.pow(along, 1.5) : 0;
        var glow = GLOW * Math.exp(-inside / GLOW_FALL) * (1 - inside / GLOW_REACH);
        var alpha = shine * Math.pow(facing, 3) * Math.max(line, glow) * clamp((depth + half) * density, 0, 1);
        if (alpha <= 0) continue;

        var idx = (row * cols + col) * 4;
        data[idx] = data[idx + 1] = data[idx + 2] = 255;
        data[idx + 3] = Math.round(255 * alpha);
      }
    }
    return { columns: cols, rows: rows, data: data };
  }

  function lensMaps(shape, density) {
    var w = shape.width;
    var h = shape.height;
    var cols = Math.max(1, Math.round(w * density));
    var rows = Math.max(1, Math.round(h * density));
    var across = new Uint8ClampedArray(cols * rows * 4);
    var down = new Uint8ClampedArray(cols * rows * 4);
    var mask = new Uint8ClampedArray(cols * rows * 4);
    var halfW = w / 2;
    var halfH = h / 2;
    var r = clamp(shape.radius, 0, Math.min(halfW, halfH));
    var depth = depthOf(w, h);
    var round = clamp(Math.max(r, depth), 0, Math.min(halfW, halfH));
    var at = { distance: 0, x: 0, y: 0 };

    for (var row = 0; row < rows; row++) {
      var y = ((row + 0.5) / rows) * h - halfH;
      for (var col = 0; col < cols; col++) {
        var x = ((col + 0.5) / cols) * w - halfW;
        var idx = (row * cols + col) * 4;
        edgeOf(x, y, halfW, halfH, r, at);
        var dist = at.distance;

        if (dist >= 0 || depth <= 0 || -dist >= depth) {
          across[idx] = across[idx + 1] = across[idx + 2] = 128;
          across[idx + 3] = 255;
          down[idx] = down[idx + 1] = down[idx + 2] = 128;
          down[idx + 3] = 255;
          mask[idx] = mask[idx + 1] = mask[idx + 2] = 128;
          mask[idx + 3] = 0;
          continue;
        }

        var px = 0;
        var py = 0;
        var qx = Math.abs(x) - halfW + round;
        var qy = Math.abs(y) - halfH + round;
        if (qx > 0 && qy > 0) {
          var len = Math.hypot(qx, qy);
          px = (x < 0 ? -1 : 1) * (qx / len);
          py = (y < 0 ? -1 : 1) * (qy / len);
        } else if (qx > qy) {
          px = x < 0 ? -1 : 1;
        } else {
          py = y < 0 ? -1 : 1;
        }

        var falloff = bezel(-dist / depth);
        var vx = Math.round((0.5 - 0.5 * px * falloff) * 255);
        var vy = Math.round((0.5 - 0.5 * py * falloff) * 255);
        var cov = Math.round(255 * Math.min(1, falloff * 20, -dist));

        across[idx] = across[idx + 1] = across[idx + 2] = vx;
        across[idx + 3] = 255;
        down[idx] = down[idx + 1] = down[idx + 2] = vy;
        down[idx + 3] = 255;
        mask[idx] = mask[idx + 1] = mask[idx + 2] = 128;
        mask[idx + 3] = cov;
      }
    }
    return { columns: cols, rows: rows, across: across, down: down, mask: mask, depth: depth };
  }

  var optics = {
    bezel: bezel,
    edgeOf: edgeOf,
    depthOf: depthOf,
    rimMap: rimMap,
    alongRimMap: alongRimMap,
    lensMaps: lensMaps
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = optics;
  }
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  // Safari parses url(#...) in backdrop-filter and drops the whole filter chain; only Chromium refracts live backdrop via SVG.
  var SUPPORTS_BACKDROP_SVG = /Chrom(?:e|ium)\//.test(navigator.userAgent);
  var REDUCED_MOTION = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var rimCache = new Map();
  var lensCache = new Map();
  var filterCache = new Map();
  var paletteCtx = null;
  var defsEl = null;
  var filterSeq = 0;

  function lruSet(map, key, val, onEvict) {
    map.delete(key);
    map.set(key, val);
    if (map.size > MAX_CACHE) {
      var oldest = map.keys().next().value;
      var oldVal = map.get(oldest);
      map.delete(oldest);
      if (onEvict) onEvict(oldVal);
    }
  }

  function svgEl(tag, attrs) {
    var el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (var k in attrs) el.setAttribute(k, String(attrs[k]));
    }
    return el;
  }

  function getDefs() {
    if (defsEl && defsEl.isConnected) return defsEl;
    var old = document.getElementById(CONTAINER_ID);
    if (old) old.remove();
    var svg = svgEl('svg', {
      id: CONTAINER_ID,
      'aria-hidden': 'true',
      style: 'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none;left:-9999px;top:-9999px'
    });
    defsEl = svgEl('defs');
    svg.appendChild(defsEl);
    document.body.appendChild(svg);
    return defsEl;
  }

  function encodePng(cols, rows, rgba) {
    var c = document.createElement('canvas');
    c.width = cols;
    c.height = rows;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return '';
    var img = ctx.createImageData(cols, rows);
    img.data.set(rgba);
    ctx.putImageData(img, 0, 0);
    return c.toDataURL();
  }

  function parseColor(color) {
    if (!paletteCtx) paletteCtx = document.createElement('canvas').getContext('2d');
    if (!paletteCtx) return [0, 0, 0, 0];
    paletteCtx.fillStyle = '#0000';
    paletteCtx.fillStyle = color || 'transparent';
    var v = String(paletteCtx.fillStyle);
    if (v[0] === '#') {
      return [parseInt(v.slice(1, 3), 16), parseInt(v.slice(3, 5), 16), parseInt(v.slice(5, 7), 16), 1];
    }
    var m = v.match(/[\d.]+/g);
    if (!m) return [0, 0, 0, 0];
    return [+m[0], +m[1], +m[2], m.length > 3 ? +m[3] : 1];
  }

  function readShape(el, cs) {
    var w = Math.round(el.offsetWidth);
    var h = Math.round(el.offsetHeight);
    if (w < 2 || h < 2) return null;
    var rawR = cs.borderTopLeftRadius || '0px';
    var r = rawR.indexOf('%') !== -1
      ? (Math.min(w, h) * parseFloat(rawR)) / 100
      : (parseFloat(rawR) || 0);
    return { width: w, height: h, radius: clamp(Math.round(r * 2) / 2, 0, Math.min(w, h) / 2) };
  }

  function rimTileUrl(shape, shine, edge, dpr) {
    var key = [shape.width, shape.height, shape.radius, shine.toFixed(3), edge ? edge.join(',') : 'along', dpr].join('|');
    var cached = rimCache.get(key);
    if (cached) return cached;
    var map = edge ? rimMap(shape, shine, dpr, edge) : alongRimMap(shape, shine, dpr);
    var url = encodePng(map.columns, map.rows, map.data);
    if (url) lruSet(rimCache, key, url);
    return url;
  }

  function slicedRimUrl(shape, shine, edge, dpr) {
    var corner = shape.radius;
    var past = edge ? TILE_PAST : GLOW_REACH;
    var most = 2 * (corner + past) + TILE_BETWEEN;
    var wide = shape.width > most;
    var tall = shape.height > most;
    if (!wide && !tall) return rimTileUrl(shape, shine, edge, dpr);

    var tile = {
      width: wide ? Math.ceil(most) : shape.width,
      height: tall ? Math.ceil(most) : shape.height,
      radius: corner
    };
    var pic = rimTileUrl(tile, shine, edge, dpr);
    if (!pic) return '';

    function slices(size, tiled, stretch) {
      var end = stretch ? (tiled - TILE_BETWEEN) / 2 : size / 2;
      var list = [[0, end, 0, end], [size - end, end, tiled - end, end]];
      if (stretch) list.push([end, size - 2 * end, end, TILE_BETWEEN]);
      return list;
    }

    var xs = slices(shape.width, tile.width, wide);
    var ys = slices(shape.height, tile.height, tall);
    var body = '';
    for (var i = 0; i < xs.length; i++) {
      for (var j = 0; j < ys.length; j++) {
        body += "<svg x='" + xs[i][0] + "' y='" + ys[j][0] +
          "' width='" + xs[i][1] + "' height='" + ys[j][1] +
          "' viewBox='" + xs[i][2] + ' ' + ys[j][2] + ' ' + xs[i][3] + ' ' + ys[j][3] +
          "' preserveAspectRatio='none'><use href='#t'/></svg>";
      }
    }
    var markup = "<svg xmlns='http://www.w3.org/2000/svg' width='" + shape.width + "' height='" + shape.height + "'>" +
      "<defs><image id='t' width='" + tile.width + "' height='" + tile.height + "' preserveAspectRatio='none' href='" + pic + "'/></defs>" +
      body + '</svg>';
    return 'data:image/svg+xml,' + encodeURIComponent(markup);
  }

  function getBackdropFilterId(shape, bend, dispersion, dpr) {
    var key = [shape.width, shape.height, shape.radius, bend.toFixed(2), dispersion.toFixed(2), dpr].join('|');
    var existing = filterCache.get(key);
    if (existing && document.getElementById(existing)) return existing;

    var mapKey = [shape.width, shape.height, shape.radius, dpr].join('|');
    var encoded = lensCache.get(mapKey);
    if (!encoded) {
      var raw = lensMaps(shape, dpr);
      encoded = {
        across: encodePng(raw.columns, raw.rows, raw.across),
        down: encodePng(raw.columns, raw.rows, raw.down),
        mask: encodePng(raw.columns, raw.rows, raw.mask),
        depth: raw.depth
      };
      if (!encoded.across) return '';
      lruSet(lensCache, mapKey, encoded);
    }

    var id = 'lg-f-' + (++filterSeq);
    var w = shape.width;
    var h = shape.height;
    var reach = encoded.depth * bend;
    var spectrum = [1 + 0.2 * dispersion, 1 + 0.1 * dispersion, 1];

    var filter = svgEl('filter', {
      id: id,
      filterUnits: 'userSpaceOnUse',
      primitiveUnits: 'userSpaceOnUse',
      x: 0,
      y: 0,
      width: w,
      height: h,
      'color-interpolation-filters': 'sRGB'
    });

    var rect = { x: 0, y: 0, width: w, height: h };
    filter.appendChild(svgEl('feImage', Object.assign({ href: encoded.across, preserveAspectRatio: 'none', result: 'across' }, rect)));
    filter.appendChild(svgEl('feImage', Object.assign({ href: encoded.down, preserveAspectRatio: 'none', result: 'down' }, rect)));
    filter.appendChild(svgEl('feImage', Object.assign({ href: encoded.mask, preserveAspectRatio: 'none', result: 'mask' }, rect)));
    filter.appendChild(svgEl('feFlood', Object.assign({ 'flood-color': 'rgb(128,128,128)', result: 'neutral' }, rect)));

    ['across', 'down'].forEach(function (axis) {
      filter.appendChild(svgEl('feComposite', { in: axis, in2: 'neutral', operator: 'over', result: axis + '-g' }));
      var ct = svgEl('feComponentTransfer', { in: axis + '-g', result: axis + '-p' });
      ct.appendChild(svgEl('feFuncA', { type: 'linear', slope: 0, intercept: 0.5 }));
      filter.appendChild(ct);
    });

    for (var c = 0; c < 3; c++) {
      var sc = (reach * spectrum[c]).toFixed(2);
      filter.appendChild(svgEl('feDisplacementMap', Object.assign({
        in: 'SourceGraphic',
        in2: 'across-p',
        xChannelSelector: 'R',
        yChannelSelector: 'A',
        scale: sc,
        result: 'ax-' + c
      }, rect)));
      filter.appendChild(svgEl('feDisplacementMap', {
        in: 'ax-' + c,
        in2: 'down-p',
        xChannelSelector: 'A',
        yChannelSelector: 'R',
        scale: sc,
        result: 'ray-' + c
      }));
      filter.appendChild(svgEl('feColorMatrix', {
        in: 'ray-' + c,
        type: 'matrix',
        values: CHANNELS[c],
        result: 'ch-' + c
      }));
    }

    filter.appendChild(svgEl('feComposite', { in: 'ch-0', in2: 'ch-1', operator: 'arithmetic', k2: 1, k3: 1, result: 'ch-01' }));
    filter.appendChild(svgEl('feComposite', { in: 'ch-01', in2: 'ch-2', operator: 'arithmetic', k2: 1, k3: 1, result: 'spread' }));
    filter.appendChild(svgEl('feColorMatrix', {
      in: 'spread',
      type: 'matrix',
      values: '3 0 0 0 0  0 3 0 0 0  0 0 3 0 0  0 0 0 1 0',
      result: 'bent'
    }));

    filter.appendChild(svgEl('feComposite', { in: 'bent', in2: 'mask', operator: 'in', result: 'inside' }));
    filter.appendChild(svgEl('feComposite', { in: 'SourceGraphic', in2: 'mask', operator: 'out', result: 'outside' }));
    filter.appendChild(svgEl('feComposite', { in: 'inside', in2: 'outside', operator: 'arithmetic', k2: 1, k3: 1 }));

    getDefs().appendChild(filter);
    lruSet(filterCache, key, id, function (evictedId) {
      var node = document.getElementById(evictedId);
      if (node) node.remove();
    });
    return id;
  }

  var instances = new WeakMap();

  function attach(el) {
    if (!el || instances.has(el)) return;
    el.classList.add('lg-glass');

    var fittedW = 0;
    var fittedH = 0;
    var lastRim = '';
    var lastFilter = '';
    var settleTimer = 0;
    var pressOrigin = null;
    var interactive = el.hasAttribute('data-lg-interactive');

    function paintRim() {
      var cs = getComputedStyle(el);
      var shape = readShape(el, cs);
      if (!shape || shape.radius < 2) {
        if (lastRim) {
          el.style.removeProperty('--lg-rim');
          el.removeAttribute('data-rim');
          lastRim = '';
        }
        return;
      }
      var shineRaw = parseFloat(cs.getPropertyValue('--lg-rim-shine'));
      var shine = isFinite(shineRaw) ? clamp(shineRaw, 0, 1) : 0.45;
      var litAlong = cs.getPropertyValue('--lg-rim-lit').trim() === 'along';
      var edge = litAlong ? null : parseColor(cs.getPropertyValue('--lg-edge').trim() || 'rgba(0,0,0,0.08)');
      var dpr = Math.min(window.devicePixelRatio || 1, 3);
      var url = slicedRimUrl(shape, shine, edge, dpr);
      if (!url || url === lastRim) return;
      el.style.setProperty('--lg-rim', 'url("' + url + '")');
      el.setAttribute('data-rim', litAlong ? 'along' : '');
      lastRim = url;
    }

    function fitRefraction() {
      paintRim();
      var cs = getComputedStyle(el);
      var shape = readShape(el, cs);
      if (!shape) return;
      var area = shape.width * shape.height;
      if (!SUPPORTS_BACKDROP_SVG || REDUCED_MOTION || area > MAX_FILTER_AREA || shape.radius < 2) {
        if (lastFilter) {
          el.style.removeProperty('--lg-filter');
          el.classList.remove('liquid-glass-active');
          lastFilter = '';
        }
        fittedW = fittedH = 0;
        return;
      }
      var bendRaw = parseFloat(cs.getPropertyValue('--lg-bend'));
      var dispRaw = parseFloat(cs.getPropertyValue('--lg-dispersion'));
      var bend = isFinite(bendRaw) ? clamp(bendRaw, 0, 4) : 2.3;
      var disp = isFinite(dispRaw) ? clamp(dispRaw, 0, 2) : 0.8;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var fid = getBackdropFilterId(shape, bend, disp, dpr);
      if (!fid) return;
      if (fid !== lastFilter) {
        el.style.setProperty('--lg-filter', 'url("#' + fid + '") var(--lg-finish)');
        el.classList.add('liquid-glass-active');
        lastFilter = fid;
      }
      fittedW = shape.width;
      fittedH = shape.height;
    }

    function onGeometryChange() {
      paintRim();
      if (fittedW && (el.offsetWidth > fittedW + 1 || el.offsetHeight > fittedH + 1)) {
        el.style.removeProperty('--lg-filter');
        lastFilter = '';
        fittedW = fittedH = 0;
      }
      clearTimeout(settleTimer);
      settleTimer = setTimeout(fitRefraction, STILL_MS);
    }

    if (typeof ResizeObserver !== 'undefined') {
      var ro = new ResizeObserver(onGeometryChange);
      ro.observe(el);
    }

    el.addEventListener('transitionend', function (e) {
      if (e.target === el && (e.propertyName === 'border-radius' || e.propertyName === 'width' || e.propertyName === 'height')) {
        fitRefraction();
      }
    });

    el.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      var rect = el.getBoundingClientRect();
      el.style.setProperty('--lg-x', (e.clientX - rect.left).toFixed(1) + 'px');
      el.style.setProperty('--lg-y', (e.clientY - rect.top).toFixed(1) + 'px');
      if (interactive && pressOrigin && !REDUCED_MOTION) {
        var dx = Math.tanh((e.clientX - pressOrigin.x) / 36) * 3;
        var dy = Math.tanh((e.clientY - pressOrigin.y) / 36) * 3;
        el.style.setProperty('--lg-pull-x', dx.toFixed(2) + 'px');
        el.style.setProperty('--lg-pull-y', dy.toFixed(2) + 'px');
      }
    }, { passive: true });

    el.addEventListener('pointerdown', function (e) {
      el.setAttribute('data-pressed', '');
      if (interactive && !REDUCED_MOTION) {
        pressOrigin = { x: e.clientX, y: e.clientY };
        el.style.setProperty('--lg-press-scale', '1.03');
      }
    }, { passive: true });

    function release() {
      el.removeAttribute('data-pressed');
      if (pressOrigin) {
        pressOrigin = null;
        el.style.removeProperty('--lg-press-scale');
        el.style.removeProperty('--lg-pull-x');
        el.style.removeProperty('--lg-pull-y');
      }
    }
    el.addEventListener('pointerup', release, { passive: true });
    el.addEventListener('pointercancel', release, { passive: true });
    el.addEventListener('pointerleave', release, { passive: true });

    var api = { paintRim: paintRim, refit: fitRefraction };
    instances.set(el, api);
    fitRefraction();
  }

  function bindPillGroup(rootEl, itemSel, thumbSel, hoverPreview) {
    if (!rootEl || rootEl._lgPillBound) return;
    rootEl._lgPillBound = true;
    var thumb = rootEl.querySelector(thumbSel);
    if (!thumb) return;

    function activeItem() {
      return rootEl.querySelector('[aria-current="page"], [data-selected], .is-active, [aria-pressed="true"]');
    }

    function place(target, instant) {
      if (!target) {
        thumb.style.opacity = '0';
        return;
      }
      var rRect = rootEl.getBoundingClientRect();
      var tRect = target.getBoundingClientRect();
      if (!tRect.width) return;
      if (instant) thumb.style.transition = 'none';
      thumb.style.width = tRect.width.toFixed(1) + 'px';
      thumb.style.transform = 'translateX(' + (tRect.left - rRect.left).toFixed(1) + 'px)';
      thumb.style.opacity = '1';
      if (instant) {
        thumb.offsetWidth;
        thumb.style.removeProperty('transition');
      }
    }

    place(activeItem(), true);
    requestAnimationFrame(function () { place(activeItem(), true); });

    var items = rootEl.querySelectorAll(itemSel);
    for (var i = 0; i < items.length; i++) {
      (function (item) {
        if (hoverPreview) {
          item.addEventListener('pointerenter', function () {
            rootEl.setAttribute('data-hovering', '');
            place(item, false);
          }, { passive: true });
        }
        item.addEventListener('click', function () {
          requestAnimationFrame(function () { place(activeItem() || item, false); });
        });
      })(items[i]);
    }

    if (hoverPreview) {
      rootEl.addEventListener('pointerleave', function () {
        rootEl.removeAttribute('data-hovering');
        place(activeItem(), false);
      }, { passive: true });
    }

    rootEl.addEventListener('pointerdown', function () {
      rootEl.setAttribute('data-lifted', '');
    }, { passive: true });
    function unlift() { rootEl.removeAttribute('data-lifted'); }
    rootEl.addEventListener('pointerup', unlift, { passive: true });
    rootEl.addEventListener('pointercancel', unlift, { passive: true });
    rootEl.addEventListener('pointerleave', unlift, { passive: true });

    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(function () { place(activeItem(), true); }).observe(rootEl);
    }
    var mo = new MutationObserver(function () { place(activeItem(), false); });
    mo.observe(rootEl, { attributes: true, subtree: true, attributeFilter: ['class', 'aria-pressed', 'data-selected'] });
  }

  function bindSlider(sliderEl) {
    if (!sliderEl || sliderEl._lgSliderBound) return;
    sliderEl._lgSliderBound = true;
    var input = sliderEl.querySelector('input[type="range"]');
    if (!input) return;

    function sync() {
      var min = parseFloat(input.min);
      var max = parseFloat(input.max);
      var val = parseFloat(input.value);
      if (!isFinite(min)) min = 0;
      if (!isFinite(max) || max === min) max = min + 100;
      var p = clamp((val - min) / (max - min), 0, 1);
      sliderEl.style.setProperty('--lg-progress', p.toFixed(4));
    }

    sync();
    input.addEventListener('input', sync);
    input.addEventListener('change', sync);
    input.addEventListener('pointerdown', function () {
      sliderEl.setAttribute('data-lifted', '');
    }, { passive: true });
    function settle() { sliderEl.removeAttribute('data-lifted'); }
    input.addEventListener('pointerup', settle, { passive: true });
    input.addEventListener('pointercancel', settle, { passive: true });
    window.addEventListener('pointerup', settle, { passive: true });
  }

  function bindMenu(menuEl) {
    if (!menuEl || menuEl._lgMenuBound) return;
    menuEl._lgMenuBound = true;
    var plate = menuEl.querySelector('.lg-menu-plate');
    if (!plate) {
      plate = document.createElement('span');
      plate.className = 'lg-menu-plate';
      plate.setAttribute('aria-hidden', 'true');
      menuEl.insertBefore(plate, menuEl.firstChild);
    }

    menuEl.addEventListener('pointermove', function (e) {
      var item = e.target.closest('.option-item');
      if (!item || item.classList.contains('disabled') || !menuEl.contains(item)) {
        plate.style.opacity = '0';
        return;
      }
      plate.style.transform = 'translateY(' + item.offsetTop + 'px)';
      plate.style.height = item.offsetHeight + 'px';
      plate.style.opacity = '1';
    }, { passive: true });

    menuEl.addEventListener('pointerleave', function () {
      plate.style.opacity = '0';
    }, { passive: true });
  }

  function scan() {
    var list = document.querySelectorAll('[data-liquid-glass]');
    for (var i = 0; i < list.length; i++) attach(list[i]);

    var segs = document.querySelectorAll('[data-lg-segmented]');
    for (var s = 0; s < segs.length; s++) bindPillGroup(segs[s], 'button', '.lg-segmented-thumb', false);

    var sliders = document.querySelectorAll('[data-lg-slider]');
    for (var k = 0; k < sliders.length; k++) bindSlider(sliders[k]);

    var menus = document.querySelectorAll('[data-lg-menu]');
    for (var m = 0; m < menus.length; m++) bindMenu(menus[m]);
  }

  function refit(el) {
    var inst = instances.get(el);
    if (inst) inst.refit();
  }

  function repaintAll() {
    var list = document.querySelectorAll('.lg-glass');
    for (var i = 0; i < list.length; i++) {
      var inst = instances.get(list[i]);
      if (inst) inst.refit();
    }
  }

  function init() {
    scan();
    var toneObserver = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var m = mutations[i];
        if (m.oldValue !== m.target.getAttribute(m.attributeName)) {
          requestAnimationFrame(repaintAll);
          return;
        }
      }
    });
    toneObserver.observe(document.documentElement, {
      attributes: true,
      attributeOldValue: true,
      subtree: true,
      attributeFilter: ['data-tone', 'data-theme']
    });
    window.addEventListener('resize', repaintAll, { passive: true });
  }

  root.LiquidGlass = Object.assign({ attach: attach, scan: scan, refit: refit, repaintAll: repaintAll }, optics);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
