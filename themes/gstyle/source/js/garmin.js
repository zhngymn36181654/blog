(function () {
  const root = document.getElementById('garminApp');
  if (!root) return;

  const statusEl = document.getElementById('garminStatus');
  const dateSel = document.getElementById('garminDateSelect');
  const bodyEl = document.getElementById('garminBody');
  const tipEl = document.getElementById('garminTip');

  let payload = null;
  let selectedDate = null;
  let activeTab = 'daily';

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmt(v, d, fb) {
    const digits = d === undefined ? 0 : d;
    const fallback = fb === undefined ? '—' : fb;
    return v === null || v === undefined || Number.isNaN(v) ? fallback : Number(v).toFixed(digits);
  }

  function pickDefaultDate(series) {
    const rich = series.filter(function (s) {
      const count = ['rhr', 'hrv', 'sleep_hours', 'stress', 'body_battery_high'].filter(function (k) {
        return s[k] !== null && s[k] !== undefined;
      }).length;
      return s.has_metrics && count >= 2;
    });
    if (rich.length) return rich[rich.length - 1].date;
    const valid = series.filter(function (s) { return s.has_metrics; });
    return valid.length ? valid[valid.length - 1].date : series[series.length - 1].date;
  }

  function scale(vals, pad) {
    const ratio = pad === undefined ? 0.12 : pad;
    const clean = vals.filter(function (v) { return v !== null && v !== undefined && Number.isFinite(v); });
    if (!clean.length) return [0, 100];
    let lo = Math.min.apply(null, clean);
    let hi = Math.max.apply(null, clean);
    if (hi === lo) { lo -= 4; hi += 4; }
    const p = (hi - lo) * ratio;
    return [lo - p, hi + p];
  }

  function pathFrom(pts) {
    let d = '';
    let pen = false;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (!p) { pen = false; continue; }
      d += (pen ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1);
      pen = true;
    }
    return d;
  }

  function axes(W, H, L, R, T, B, lLo, lHi, lCol, rLo, rHi, rCol, dec) {
    const digits = dec === undefined ? 0 : dec;
    let s = '';
    for (let i = 0; i <= 3; i++) {
      const f = i / 3;
      const y = T + (1 - f) * (H - T - B);
      const lv = lLo + f * (lHi - lLo);
      s += '<line x1="' + L + '" y1="' + y.toFixed(1) + '" x2="' + (W - R) + '" y2="' + y.toFixed(1) + '" stroke="#e9edf2" stroke-width="1"/>';
      s += '<text x="' + (L - 6) + '" y="' + (y + 3).toFixed(1) + '" text-anchor="end" font-size="10" fill="' + lCol + '" font-family="var(--g-mono)">' + lv.toFixed(digits) + '</text>';
      if (rLo !== null && rLo !== undefined && rHi !== null && rHi !== undefined) {
        const rv = rLo + f * (rHi - rLo);
        s += '<text x="' + (W - R + 6) + '" y="' + (y + 3).toFixed(1) + '" text-anchor="start" font-size="10" fill="' + rCol + '" font-family="var(--g-mono)">' + rv.toFixed(digits) + '</text>';
      }
    }
    return s;
  }

  function xTicks(items, xFn, yPos) {
    if (!items.length) return '';
    const raw = [0, Math.floor((items.length - 1) / 3), Math.floor(((items.length - 1) * 2) / 3), items.length - 1];
    const uniq = raw.filter(function (v, i) { return raw.indexOf(v) === i; });
    return uniq.map(function (i) {
      return '<text x="' + xFn(i).toFixed(1) + '" y="' + yPos + '" text-anchor="middle" font-size="10" fill="#64748b" font-family="var(--g-mono)">' + (items[i].date || '').slice(5) + '</text>';
    }).join('');
  }

  function hitZones(series, xFn, W, H, L, R, T, B) {
    const bw = (W - L - R) / Math.max(series.length, 1);
    return series.map(function (_, i) {
      return '<rect data-idx="' + i + '" x="' + (xFn(i) - bw / 2).toFixed(1) + '" y="' + T + '" width="' + Math.max(bw, 8).toFixed(1) + '" height="' + (H - T - B) + '" fill="transparent"/>';
    }).join('');
  }

  function posTip(e) {
    tipEl.style.left = Math.min(window.innerWidth - 260, e.clientX + 12) + 'px';
    tipEl.style.top = Math.max(8, e.clientY - 20) + 'px';
  }

  function wireTip(container, items, fmtFn) {
    container.querySelectorAll('[data-idx]').forEach(function (el) {
      const i = Number(el.dataset.idx);
      el.style.cursor = 'pointer';
      el.addEventListener('mouseenter', function (e) {
        tipEl.innerHTML = fmtFn(items[i]);
        tipEl.hidden = false;
        posTip(e);
      });
      el.addEventListener('mousemove', posTip);
      el.addEventListener('mouseleave', function () { tipEl.hidden = true; });
      el.addEventListener('click', function () {
        if (items[i].date) {
          selectedDate = items[i].date;
          render();
        }
      });
    });
  }

  function drawAnsChart(el, series) {
    const W = 450, H = 190, L = 34, R = 34, T = 10, B = 22;
    const n = Math.max(series.length, 2);
    const x = function (i) { return L + (i / (n - 1)) * (W - L - R); };
    const hasHrv = series.some(function (d) { return d.hrv !== null && d.hrv !== undefined; });
    const hScale = scale(series.reduce(function (a, d) { a.push(d.hrv, d.hrv_band_low, d.hrv_band_high); return a; }, []));
    const rScale = scale(series.map(function (d) { return d.rhr; }));
    const yH = function (v) { return T + (1 - (v - hScale[0]) / (hScale[1] - hScale[0])) * (H - T - B); };
    const yR = function (v) { return T + (1 - (v - rScale[0]) / (rScale[1] - rScale[0])) * (H - T - B); };

    const top = [], bot = [];
    series.forEach(function (d, i) {
      if (d.hrv_band_high != null && d.hrv_band_low != null) {
        top.push(x(i).toFixed(1) + ',' + yH(d.hrv_band_high).toFixed(1));
        bot.unshift(x(i).toFixed(1) + ',' + yH(d.hrv_band_low).toFixed(1));
      }
    });
    const band = top.length >= 2 ? '<polygon points="' + top.concat(bot).join(' ') + '" fill="rgba(15,118,110,0.09)"/>' : '';
    const selI = series.findIndex(function (d) { return d.date === selectedDate; });
    const selLine = selI >= 0 ? '<line x1="' + x(selI) + '" y1="' + T + '" x2="' + x(selI) + '" y2="' + (H - B) + '" stroke="#94a3b8" stroke-dasharray="2,2"/>' : '';

    const hPath = pathFrom(series.map(function (d, i) { return d.hrv != null ? [x(i), yH(d.hrv)] : null; }));
    const rPath = pathFrom(series.map(function (d, i) { return d.rhr != null ? [x(i), yR(d.rhr)] : null; }));
    const dots = series.map(function (d, i) {
      let s = '';
      if (d.hrv != null) s += '<circle cx="' + x(i).toFixed(1) + '" cy="' + yH(d.hrv).toFixed(1) + '" r="' + (d.date === selectedDate ? 3.8 : 2.3) + '" fill="#0f766e"/>';
      if (d.rhr != null) s += '<circle cx="' + x(i).toFixed(1) + '" cy="' + yR(d.rhr).toFixed(1) + '" r="' + (d.date === selectedDate ? 3.5 : 1.8) + '" fill="#be123c"/>';
      return s;
    }).join('');

    el.innerHTML =
      '<svg viewBox="0 0 ' + W + ' ' + H + '">' +
      axes(W, H, L, R, T, B, hasHrv ? hScale[0] : rScale[0], hasHrv ? hScale[1] : rScale[1], hasHrv ? '#0f766e' : '#be123c', rScale[0], rScale[1], '#be123c', 0) +
      band + selLine +
      '<path d="' + hPath + '" fill="none" stroke="#0f766e" stroke-width="1.8"/>' +
      '<path d="' + rPath + '" fill="none" stroke="#be123c" stroke-width="1.5" stroke-dasharray="3,2"/>' +
      dots + xTicks(series, x, H - 5) + hitZones(series, x, W, H, L, R, T, B) +
      '</svg>';

    wireTip(el, series, function (d) {
      return '<strong>' + d.date + '</strong><br/>HRV: ' + fmt(d.hrv, 0) + ' ms<br/>静息心率: ' + fmt(d.rhr, 0) + ' bpm';
    });
  }

  function drawSleepRespChart(el, series) {
    const W = 450, H = 190, L = 34, R = 34, T = 10, B = 22;
    const n = Math.max(series.length, 2);
    const x = function (i) { return L + (i / (n - 1)) * (W - L - R); };
    const rScale = scale(series.map(function (d) { return d.respiration; }), 0.2);
    const yS = function (v) { return T + (1 - Math.max(0, Math.min(10, v)) / 10) * (H - T - B); };
    const yR = function (v) { return T + (1 - (v - rScale[0]) / (rScale[1] - rScale[0])) * (H - T - B); };
    const bw = Math.max(3, ((W - L - R) / n) * 0.55);

    const bars = series.map(function (d, i) {
      if (d.sleep_hours == null) return '';
      const topY = yS(d.sleep_hours);
      const bh = Math.max(0, yS(0) - topY);
      return '<rect x="' + (x(i) - bw / 2).toFixed(1) + '" y="' + topY.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + bh.toFixed(1) + '" fill="' + (d.date === selectedDate ? '#64748b' : '#cbd5e1') + '"/>';
    }).join('');
    const rPath = pathFrom(series.map(function (d, i) { return d.respiration != null ? [x(i), yR(d.respiration)] : null; }));
    const selI = series.findIndex(function (d) { return d.date === selectedDate; });
    const selLine = selI >= 0 ? '<line x1="' + x(selI) + '" y1="' + T + '" x2="' + x(selI) + '" y2="' + (H - B) + '" stroke="#94a3b8" stroke-dasharray="2,2"/>' : '';

    el.innerHTML =
      '<svg viewBox="0 0 ' + W + ' ' + H + '">' +
      axes(W, H, L, R, T, B, 0, 10, '#64748b', rScale[0], rScale[1], '#be123c', 0) +
      bars + selLine +
      '<path d="' + rPath + '" fill="none" stroke="#be123c" stroke-width="1.6"/>' +
      xTicks(series, x, H - 5) + hitZones(series, x, W, H, L, R, T, B) +
      '</svg>';

    wireTip(el, series, function (d) {
      return '<strong>' + d.date + '</strong><br/>睡眠: ' + fmt(d.sleep_hours, 1) + ' 小时<br/>呼吸频率: ' + fmt(d.respiration, 1) + ' 次/分';
    });
  }

  function drawStressBbChart(el, series) {
    const W = 450, H = 190, L = 34, R = 16, T = 10, B = 22;
    const n = Math.max(series.length, 2);
    const x = function (i) { return L + (i / (n - 1)) * (W - L - R); };
    const y = function (v) { return T + (1 - Math.max(0, Math.min(100, v)) / 100) * (H - T - B); };

    const bbPath = pathFrom(series.map(function (d, i) { return d.body_battery_high != null ? [x(i), y(d.body_battery_high)] : null; }));
    const stPath = pathFrom(series.map(function (d, i) { return d.stress != null ? [x(i), y(d.stress)] : null; }));
    const selI = series.findIndex(function (d) { return d.date === selectedDate; });
    const selLine = selI >= 0 ? '<line x1="' + x(selI) + '" y1="' + T + '" x2="' + x(selI) + '" y2="' + (H - B) + '" stroke="#94a3b8" stroke-dasharray="2,2"/>' : '';

    el.innerHTML =
      '<svg viewBox="0 0 ' + W + ' ' + H + '">' +
      axes(W, H, L, R, T, B, 0, 100, '#64748b', null, null, null, 0) +
      selLine +
      '<path d="' + bbPath + '" fill="none" stroke="#1d4ed8" stroke-width="1.8"/>' +
      '<path d="' + stPath + '" fill="none" stroke="#b45309" stroke-width="1.6"/>' +
      xTicks(series, x, H - 5) + hitZones(series, x, W, H, L, R, T, B) +
      '</svg>';

    wireTip(el, series, function (d) {
      return '<strong>' + d.date + '</strong><br/>最高电量: ' + fmt(d.body_battery_high, 0) + '（低 ' + fmt(d.body_battery_low, 0) + '）<br/>平均压力: ' + fmt(d.stress, 0);
    });
  }

  function drawLoadEfChart(el, series, efPoints) {
    const W = 450, H = 190, L = 34, R = 36, T = 10, B = 22;
    const n = Math.max(series.length, 2);
    const x = function (i) { return L + (i / (n - 1)) * (W - L - R); };
    const lScale = scale([0].concat(series.reduce(function (a, d) { a.push(d.daily_load, d.atl, d.ctl); return a; }, [])));
    const yL = function (v) { return T + (1 - (v - lScale[0]) / (lScale[1] - lScale[0])) * (H - T - B); };
    const bw = Math.max(3, ((W - L - R) / n) * 0.5);

    const efByDate = {};
    efPoints.forEach(function (p) { efByDate[p.date] = p.ef; });
    const efVals = Object.keys(efByDate).map(function (k) { return efByDate[k]; });
    const eScale = efVals.length ? scale(efVals, 0.25) : [0.8, 1.6];
    const yE = function (v) { return T + (1 - (v - eScale[0]) / (eScale[1] - eScale[0])) * (H - T - B); };

    const bars = series.map(function (d, i) {
      if (!d.daily_load) return '';
      const topY = yL(d.daily_load);
      return '<rect x="' + (x(i) - bw / 2).toFixed(1) + '" y="' + topY.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(0, yL(0) - topY).toFixed(1) + '" fill="#e2e8f0"/>';
    }).join('');
    const ctlPath = pathFrom(series.map(function (d, i) { return [x(i), yL(d.ctl)]; }));
    const atlPath = pathFrom(series.map(function (d, i) { return [x(i), yL(d.atl)]; }));
    const efDots = series.map(function (d, i) {
      return efByDate[d.date] != null
        ? '<circle cx="' + x(i).toFixed(1) + '" cy="' + yE(efByDate[d.date]).toFixed(1) + '" r="3.6" fill="#0f766e" stroke="#fff" stroke-width="1"/>'
        : '';
    }).join('');
    const selI = series.findIndex(function (d) { return d.date === selectedDate; });
    const selLine = selI >= 0 ? '<line x1="' + x(selI) + '" y1="' + T + '" x2="' + x(selI) + '" y2="' + (H - B) + '" stroke="#94a3b8" stroke-dasharray="2,2"/>' : '';

    el.innerHTML =
      '<svg viewBox="0 0 ' + W + ' ' + H + '">' +
      axes(W, H, L, R, T, B, lScale[0], lScale[1], '#64748b', efVals.length ? eScale[0] : null, efVals.length ? eScale[1] : null, '#0f766e', efVals.length ? 2 : 0) +
      bars + selLine +
      '<path d="' + ctlPath + '" fill="none" stroke="#1d4ed8" stroke-width="1.8"/>' +
      '<path d="' + atlPath + '" fill="none" stroke="#b45309" stroke-width="1.5"/>' +
      efDots + xTicks(series, x, H - 5) + hitZones(series, x, W, H, L, R, T, B) +
      '</svg>';

    wireTip(el, series, function (d) {
      return '<strong>' + d.date + '</strong><br/>运动负荷: ' + fmt(d.daily_load, 0) +
        (efByDate[d.date] != null ? '<br/>跑步效率: ' + efByDate[d.date].toFixed(3) + ' 米/心跳' : '');
    });
  }

  function renderTable() {
    const panel = document.getElementById('garminTabPanel');
    if (!panel || !payload) return;
    if (activeTab === 'acts') {
      const rows = (payload.recent_activities || []).map(function (a) {
        return '<tr>' +
          '<td class="garmin-num">' + a.calendar_date + '</td>' +
          '<td>' + esc(a.name || a.activity_type) + '</td>' +
          '<td class="garmin-num">' + (a.distance_km > 0 ? a.distance_km.toFixed(2) + ' km' : '—') + '</td>' +
          '<td class="garmin-num">' + a.duration_min.toFixed(0) + ' min</td>' +
          '<td class="garmin-num">' + (a.pace_str || '—') + '</td>' +
          '<td class="garmin-num">' + (a.avg_hr ? Math.round(a.avg_hr) : '—') + '</td>' +
          '<td class="garmin-num">' + fmt(a.computed_load, 0) + '</td>' +
          '<td class="garmin-num">' + (a.ef_m_per_beat ? a.ef_m_per_beat.toFixed(3) : '—') + '</td>' +
          '</tr>';
      }).join('');
      panel.innerHTML =
        '<table class="garmin-table"><thead><tr><th>日期</th><th>项目</th><th>距离</th><th>时长</th><th>配速</th><th>均心率</th><th>负荷</th><th>效率 EF</th></tr></thead>' +
        '<tbody>' + (rows || '<tr><td colspan="8" class="garmin-muted">暂无运动记录</td></tr>') + '</tbody></table>';
      return;
    }

    const days = payload.series.filter(function (x) { return x.has_metrics; }).slice(-21).reverse();
    const rows = days.map(function (d) {
      const hb = d.human_brief || {};
      return '<tr class="clickable ' + (d.date === selectedDate ? 'active' : '') + '" data-pick="' + d.date + '">' +
        '<td class="garmin-num">' + d.date + '</td>' +
        '<td class="g-' + (hb.tone || 'muted') + '">' + esc(hb.short_label || '—') + '</td>' +
        '<td class="garmin-num">' + fmt(d.rhr, 0) + '</td>' +
        '<td class="garmin-num">' + fmt(d.hrv, 0) + '</td>' +
        '<td class="garmin-num">' + fmt(d.respiration, 1) + '</td>' +
        '<td class="garmin-num">' + (d.sleep_hours != null ? d.sleep_hours.toFixed(1) + 'h' : '—') + '</td>' +
        '<td class="garmin-num">' + fmt(d.stress, 0) + '</td>' +
        '<td class="garmin-num">' + fmt(d.body_battery_high, 0) + '</td>' +
        '<td class="garmin-num">' + (d.daily_load > 0 ? fmt(d.daily_load, 0) : '—') + '</td>' +
        '</tr>';
    }).join('');
    panel.innerHTML =
      '<table class="garmin-table"><thead><tr><th>日期</th><th>状态</th><th>静息心率</th><th>HRV</th><th>呼吸</th><th>睡眠</th><th>压力</th><th>电量高</th><th>运动负荷</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table>';

    panel.querySelectorAll('tr[data-pick]').forEach(function (tr) {
      tr.addEventListener('click', function () {
        selectedDate = tr.dataset.pick;
        render();
      });
    });
  }

  function render() {
    if (!payload || !payload.has_data || !payload.series || !payload.series.length) {
      statusEl.textContent = '';
      dateSel.innerHTML = '<option>—</option>';
      bodyEl.innerHTML = '<div class="garmin-empty">' + esc((payload && payload.message) || '暂无同步数据。') + '</div>';
      return;
    }

    statusEl.textContent = payload.last_sync ? '更新于 ' + payload.last_sync : '';
    const validDates = payload.series.filter(function (s) { return s.has_metrics; }).map(function (s) { return s.date; }).reverse();
    if (!selectedDate || validDates.indexOf(selectedDate) === -1) {
      selectedDate = pickDefaultDate(payload.series);
    }

    dateSel.innerHTML = validDates.map(function (d) {
      return '<option value="' + d + '"' + (d === selectedDate ? ' selected' : '') + '>' + d + '</option>';
    }).join('');

    const day = payload.series.find(function (s) { return s.date === selectedDate; }) || payload.series[payload.series.length - 1];
    const hb = day.human_brief;

    const actionsHtml = (hb.actions || []).map(function (a) {
      return '<li class="' + a.level + '"><span class="garmin-advice-tag g-' + a.level + '">' + esc(a.tag) + '</span><span>' + esc(a.text) + '</span></li>';
    }).join('');

    const statesHtml = (hb.states || []).map(function (s) {
      return '<div class="garmin-state"><span class="garmin-state-label">' + esc(s.label) + '</span><span class="garmin-state-val g-' + s.level + '">' + esc(s.value) + '</span></div>';
    }).join('');

    bodyEl.innerHTML =
      '<section class="garmin-section garmin-summary">' +
      '<div class="garmin-headline-row"><h2 class="garmin-headline g-' + hb.tone + '">' + esc(hb.headline) + '</h2><span class="garmin-muted garmin-small garmin-num">' + day.date + '</span></div>' +
      '<ul class="garmin-advice">' + actionsHtml + '</ul>' +
      '<div class="garmin-states">' + statesHtml + '</div>' +
      '</section>' +
      '<section class="garmin-section"><h2>趋势图</h2><div class="garmin-charts">' +
      '<div><div class="garmin-chart-head"><h3>1. 心率与 HRV</h3><div class="garmin-legend"><span><i style="background:#0f766e"></i>HRV (ms)</span><span><i style="background:#be123c"></i>静息心率 (bpm)</span></div></div><p class="garmin-chart-sub">HRV 走低同时静息心率上扬，通常说明偏累或将要生病</p><div id="gChartAns" class="garmin-chart-box"></div></div>' +
      '<div><div class="garmin-chart-head"><h3>2. 睡眠与呼吸频率</h3><div class="garmin-legend"><span><i style="background:#94a3b8;height:8px"></i>睡眠 (h)</span><span><i style="background:#be123c"></i>呼吸 (次/分)</span></div></div><p class="garmin-chart-sub">呼吸频率平时很稳，突然偏快常早于感冒或疲劳出现</p><div id="gChartSleep" class="garmin-chart-box"></div></div>' +
      '<div><div class="garmin-chart-head"><h3>3. 压力与身体电量</h3><div class="garmin-legend"><span><i style="background:#1d4ed8"></i>最高电量</span><span><i style="background:#b45309"></i>平均压力</span></div></div><p class="garmin-chart-sub">看每天的精神消耗与恢复充电是否平衡</p><div id="gChartStress" class="garmin-chart-box"></div></div>' +
      '<div><div class="garmin-chart-head"><h3>4. 运动负荷与跑步效率</h3><div class="garmin-legend"><span><i style="background:#1d4ed8"></i>长期体能</span><span><i style="background:#b45309"></i>短期疲劳</span><span><i style="background:#0f766e"></i>效率 EF</span></div></div><p class="garmin-chart-sub">' + esc(payload.ef_interpretation || '看运动量积累与心肺效率变化') + '</p><div id="gChartLoad" class="garmin-chart-box"></div></div>' +
      '</div></section>' +
      '<section class="garmin-section"><div class="garmin-tabs">' +
      '<button class="garmin-tab ' + (activeTab === 'daily' ? 'active' : '') + '" data-tab="daily">每日记录（近 21 天）</button>' +
      '<button class="garmin-tab ' + (activeTab === 'acts' ? 'active' : '') + '" data-tab="acts">近期运动（' + (payload.recent_activities || []).length + ' 条）</button>' +
      '</div><div id="garminTabPanel" class="garmin-table-wrap"></div></section>';

    drawAnsChart(document.getElementById('gChartAns'), payload.series);
    drawSleepRespChart(document.getElementById('gChartSleep'), payload.series);
    drawStressBbChart(document.getElementById('gChartStress'), payload.series);
    drawLoadEfChart(document.getElementById('gChartLoad'), payload.series, payload.ef_points || []);
    renderTable();

    bodyEl.querySelectorAll('.garmin-tab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        activeTab = btn.dataset.tab;
        bodyEl.querySelectorAll('.garmin-tab').forEach(function (b) { b.classList.toggle('active', b === btn); });
        renderTable();
      });
    });
  }

  dateSel.addEventListener('change', function (e) {
    selectedDate = e.target.value;
    render();
  });

  fetch(root.dataset.src, { cache: 'no-store' })
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function (data) {
      payload = data;
      render();
    })
    .catch(function () {
      bodyEl.innerHTML = '<div class="garmin-empty">暂未加载到 Garmin 数据。</div>';
    });
})();
