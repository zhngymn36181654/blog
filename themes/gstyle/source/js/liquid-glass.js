(function () {
  'use strict';

  var PARAMS = {
    baseScale: 18,
    iridescence: 1,
    depth: 5,
    preBlur: 0.4,
    brightness: 1.03
  };

  var CONTAINER_ID = 'lg-svg-container';

  function supportsBackdropFilterUrl() {
    var el = document.createElement('div');
    try {
      el.style.backdropFilter = 'url(#lg-detect)';
      return el.style.backdropFilter.indexOf('url') !== -1;
    } catch (_) {
      return false;
    }
  }

  function svgToDataUri(svg) {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function createDisplacementMap(w, h, radius, depth) {

    var gy1 = Math.max(0, Math.min(49, Math.ceil((radius / h) * 15)));
    var gy2 = Math.max(51, Math.min(100, Math.floor(100 - (radius / h) * 15)));
    var gx1 = Math.max(0, Math.min(49, Math.ceil((radius / w) * 15)));
    var gx2 = Math.max(51, Math.min(100, Math.floor(100 - (radius / w) * 15)));

    var innerW = w - 2 * depth;
    var innerH = h - 2 * depth;

    var svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' +
        '<style>.mix{mix-blend-mode:screen}</style>' +
        '<defs>' +
          '<linearGradient id="gY" x1="0" x2="0" y1="' + gy1 + '%" y2="' + gy2 + '%">' +
            '<stop offset="0%" stop-color="#0F0"/>' +
            '<stop offset="100%" stop-color="#000"/>' +
          '</linearGradient>' +
          '<linearGradient id="gX" x1="' + gx1 + '%" x2="' + gx2 + '%" y1="0" y2="0">' +
            '<stop offset="0%" stop-color="#F00"/>' +
            '<stop offset="100%" stop-color="#000"/>' +
          '</linearGradient>' +
        '</defs>' +

        '<rect width="' + w + '" height="' + h + '" fill="#808080"/>' +
        '<g filter="blur(2px)">' +
          '<rect width="' + w + '" height="' + h + '" fill="#000080"/>' +
          '<rect width="' + w + '" height="' + h + '" fill="url(#gY)" class="mix"/>' +
          '<rect width="' + w + '" height="' + h + '" fill="url(#gX)" class="mix"/>' +

          '<rect x="' + depth + '" y="' + depth + '" width="' + innerW + '" height="' + innerH + '" rx="' + radius + '" ry="' + radius + '" fill="#808080" filter="blur(' + depth + 'px)"/>' +
        '</g>' +
      '</svg>';

    return svgToDataUri(svg);
  }

  function createSpecularMap(w, h, radius) {
    var svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' +
        '<defs>' +
          '<linearGradient id="sH" x1="0" x2="0" y1="0" y2="1">' +
            '<stop offset="0%" stop-color="#555"/>' +
            '<stop offset="15%" stop-color="#000"/>' +
            '<stop offset="85%" stop-color="#000"/>' +
            '<stop offset="100%" stop-color="#333"/>' +
          '</linearGradient>' +
        '</defs>' +
        '<rect width="' + w + '" height="' + h + '" fill="#000"/>' +
        '<rect width="' + w + '" height="' + h + '" rx="' + radius + '" ry="' + radius + '" fill="url(#sH)"/>' +
      '</svg>';

    return svgToDataUri(svg);
  }

  function buildFilter(id, w, h, radius, depth, params) {
    var dispUri  = createDisplacementMap(w, h, radius, depth);
    var specUri  = createSpecularMap(w, h, radius);

    var sR = params.baseScale + params.iridescence;
    var sG = params.baseScale;
    var sB = Math.max(0, params.baseScale - params.iridescence);

    var matR = '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0';
    var matG = '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0';
    var matB = '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0';

    var img = function (uri, result) {
      return '<feImage href="' + uri + '" result="' + result + '" ' +
             'x="0" y="0" width="' + w + '" height="' + h + '" preserveAspectRatio="none"/>';
    };

    var filter =
      '<svg xmlns="http://www.w3.org/2000/svg" style="position:absolute;width:0;height:0;overflow:hidden">' +
      '<defs>' +
      '<filter id="' + id + '" filterUnits="userSpaceOnUse" ' +
        'x="0" y="0" width="' + w + '" height="' + h + '" color-interpolation-filters="sRGB">' +

        img(dispUri, 'map') +

        '<feGaussianBlur in="SourceGraphic" stdDeviation="' + params.preBlur + '" result="preblur"/>' +

        '<feDisplacementMap in="preblur" in2="map" scale="' + sR + '" ' +
          'xChannelSelector="R" yChannelSelector="G" result="dR_raw"/>' +
        '<feColorMatrix in="dR_raw" type="matrix" values="' + matR + '" result="dispR"/>' +

        '<feDisplacementMap in="preblur" in2="map" scale="' + sG + '" ' +
          'xChannelSelector="R" yChannelSelector="G" result="dG_raw"/>' +
        '<feColorMatrix in="dG_raw" type="matrix" values="' + matG + '" result="dispG"/>' +

        '<feDisplacementMap in="preblur" in2="map" scale="' + sB + '" ' +
          'xChannelSelector="R" yChannelSelector="G" result="dB_raw"/>' +
        '<feColorMatrix in="dB_raw" type="matrix" values="' + matB + '" result="dispB"/>' +

        '<feBlend in="dispR" in2="dispG" mode="screen" result="rg"/>' +
        '<feBlend in="rg" in2="dispB" mode="screen" result="refracted"/>' +

        img(specUri, 'specMap') +
        '<feBlend in="refracted" in2="specMap" mode="screen"/>' +

      '</filter>' +
      '</defs>' +
      '</svg>';

    return filter;
  }

  function applyGlass(nav) {
    var w = Math.round(nav.offsetWidth);
    var h = Math.round(nav.offsetHeight);
    if (w < 1 || h < 1) return;

    var cs = getComputedStyle(nav);
    var br = parseFloat(cs.borderTopLeftRadius) || 0;

    var id = 'lg-nav-' + Date.now();
    var filterSvg = buildFilter(id, w, h, br, PARAMS.depth, PARAMS);

    var old = document.getElementById(CONTAINER_ID);
    if (old) old.remove();

    var container = document.createElement('div');
    container.id = CONTAINER_ID;
    container.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none;';
    container.innerHTML = filterSvg;
    document.body.appendChild(container);

    var val = 'url(#' + id + ') brightness(' + PARAMS.brightness + ')';
    nav.style.setProperty('--lg-filter', val);
    nav.classList.add('liquid-glass-active');
  }

  function init() {

    if (!supportsBackdropFilterUrl()) return;

    var nav = document.querySelector('.ac-ln-shell');
    if (!nav) return;

    function sync() {
      applyGlass(nav);
    }

    sync();

    var resizeTimer;
    var ro = new ResizeObserver(function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(sync, 100);
    });
    ro.observe(nav);

    var winTimer;
    window.addEventListener('resize', function () {
      clearTimeout(winTimer);
      winTimer = setTimeout(sync, 150);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
