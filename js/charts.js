// ============================================================================
// Gráficos Interativos em HTML5 Canvas (Zero dependências, HiDPI, Light/Dark)
// - Suporte a múltiplas séries com toggle via legenda acessível
// - Tooltip flutuante com crosshair (mouse e toque)
// - Zoom por arrasto horizontal + duplo clique / botão para restaurar
// - Lacunas reais (null interrompe a linha)
// - Redimensionamento automático via ResizeObserver
// ============================================================================

function isDarkModeActive() {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const content = meta ? meta.content.trim() : 'light dark';
  return content === 'dark' ||
    (content === 'light dark' && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

// Canvas 2D não resolve funções CSS light-dark() em custom properties não computadas;
// por isso lemos tokens hex/rgba concretos conforme o esquema ativo.
function getThemeColors(el) {
  const cs = getComputedStyle(el || document.documentElement);
  const dark = isDarkModeActive();
  const pick = (name, fallback) => {
    const v = cs.getPropertyValue(name).trim();
    return v && !v.includes('light-dark(') ? v : fallback;
  };
  return {
    text: dark ? pick('--muted-dark', '#a5b9b4') : pick('--muted-light', '#566865'),
    ink: dark ? pick('--ink-dark', '#edf3ef') : pick('--ink-light', '#162826'),
    grid: dark ? 'rgba(237, 243, 239, 0.14)' : 'rgba(22, 40, 38, 0.10)',
    crosshair: dark ? 'rgba(165, 185, 180, 0.60)' : 'rgba(23, 63, 56, 0.42)',
    selection: dark ? 'rgba(212, 168, 79, 0.22)' : 'rgba(212, 168, 79, 0.20)',
    selectionBorder: pick('--gold', '#d4a84f'),
    surface: dark ? pick('--surface-dark', '#15211f') : pick('--surface-light', '#ffffff'),
  };
}

function niceTicks(minVal, maxVal, targetCount = 5) {
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return [0, 1];
  let low = minVal;
  let high = maxVal;
  if (low === high) {
    const pad = Math.abs(low) * 0.1 || 1;
    low -= pad;
    high += pad;
  }
  const range = high - low;
  const roughStep = range / Math.max(1, targetCount - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / mag;
  let niceStep = mag;
  if (norm > 5) niceStep = 10 * mag;
  else if (norm > 2.5) niceStep = 5 * mag;
  else if (norm > 1.5) niceStep = 2 * mag;

  const tickMin = Math.floor(low / niceStep) * niceStep;
  const tickMax = Math.ceil(high / niceStep) * niceStep;
  const ticks = [];
  for (let v = tickMin; v <= tickMax + niceStep * 0.001; v += niceStep) {
    ticks.push(Number(v.toFixed(6)));
  }
  return ticks;
}

function formatAxisNumber(val) {
  const abs = Math.abs(val);
  if (abs >= 1000) return Math.round(val).toString();
  if (abs >= 100) return Number(val.toFixed(0)).toString();
  if (abs >= 10) return Number(val.toFixed(1)).toString();
  return Number(val.toFixed(2)).toString();
}

function formatShortTimestamp(ms, spanDays) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  const hhmm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const ddmm = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  return spanDays > 1.2 ? `${ddmm} ${hhmm}` : hhmm;
}

function formatFullTimestamp(ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export class LineChart {
  constructor(container, options = {}) {
    this.container = container;
    this.options = {
      unit: options.unit || '',
      decimals: options.decimals ?? 1,
      minZero: Boolean(options.minZero),
      onZoomChange: options.onZoomChange || null,
      emptyText: options.emptyText || 'Sem leituras no período selecionado',
    };

    this.points = [];
    this.series = [];
    this.hiddenKeys = new Set();
    this.zoomRange = null; // [startIdx, endIdx]
    this.hoverIdx = null;
    this.dragStartX = null;
    this.dragCurrentX = null;
    this.plotRect = null;
    this.visiblePoints = [];

    this._buildDOM();
    this._bindEvents();
  }

  _buildDOM() {
    this.container.innerHTML = '';
    this.container.classList.add('canvas-chart-root');

    this.legendEl = document.createElement('div');
    this.legendEl.className = 'chart-legend';
    this.legendEl.setAttribute('role', 'group');
    this.legendEl.setAttribute('aria-label', 'Séries do gráfico');

    this.stageEl = document.createElement('div');
    this.stageEl.className = 'chart-stage';

    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', 'Gráfico de série temporal');

    this.tooltipEl = document.createElement('div');
    this.tooltipEl.className = 'chart-tooltip';
    this.tooltipEl.hidden = true;

    this.resetBtn = document.createElement('button');
    this.resetBtn.type = 'button';
    this.resetBtn.className = 'btn btn-ghost btn-xs chart-reset-zoom';
    this.resetBtn.textContent = 'Restaurar zoom';
    this.resetBtn.hidden = true;

    this.stageEl.append(this.canvas, this.tooltipEl);
    this.container.append(this.legendEl, this.stageEl);
  }

  _bindEvents() {
    this._lastSize = '';
    this._rafPending = false;
    this.resizeObserver = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      const key = rect ? `${Math.round(rect.width)}x${Math.round(rect.height)}` : '';
      if (key && key === this._lastSize) return;
      this._lastSize = key;
      if (!this._rafPending) {
        this._rafPending = true;
        requestAnimationFrame(() => {
          this._rafPending = false;
          this.draw();
        });
      }
    });
    this.resizeObserver.observe(this.stageEl);

    this.resetBtn.addEventListener('click', () => this.resetZoom());
    this.canvas.addEventListener('dblclick', () => this.resetZoom());

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !this.plotRect || this.visiblePoints.length < 4) return;
      const x = this._localX(e);
      if (x < this.plotRect.left || x > this.plotRect.right) return;
      this.dragStartX = x;
      this.dragCurrentX = x;
      this.canvas.setPointerCapture(e.pointerId);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.plotRect || this.visiblePoints.length === 0) return;
      const x = this._localX(e);
      if (this.dragStartX !== null) {
        this.dragCurrentX = Math.max(this.plotRect.left, Math.min(this.plotRect.right, x));
        this.tooltipEl.hidden = true;
        this.draw();
        return;
      }
      if (x < this.plotRect.left || x > this.plotRect.right) {
        if (this.hoverIdx !== null) {
          this.hoverIdx = null;
          this.tooltipEl.hidden = true;
          this.draw();
        }
        return;
      }
      const idx = this._nearestIndex(x);
      if (idx !== this.hoverIdx) {
        this.hoverIdx = idx;
        this._updateTooltip(idx, x, this._localY(e));
        this.draw();
      } else {
        this._positionTooltip(x, this._localY(e));
      }
    });

    const finishDrag = (e) => {
      if (this.dragStartX === null) return;
      const startX = Math.min(this.dragStartX, this.dragCurrentX);
      const endX = Math.max(this.dragStartX, this.dragCurrentX);
      this.dragStartX = null;
      this.dragCurrentX = null;
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {}

      if (endX - startX > 18 && this.plotRect && this.visiblePoints.length >= 4) {
        const iStart = this._nearestIndex(startX);
        const iEnd = this._nearestIndex(endX);
        const baseOffset = this.zoomRange ? this.zoomRange[0] : 0;
        const absStart = baseOffset + Math.min(iStart, iEnd);
        const absEnd = baseOffset + Math.max(iStart, iEnd);
        if (absEnd - absStart >= 2) {
          this.zoomRange = [absStart, absEnd];
          this.resetBtn.hidden = false;
          this.hoverIdx = null;
          if (this.options.onZoomChange) this.options.onZoomChange(this.zoomRange);
        }
      }
      this.draw();
    };

    this.canvas.addEventListener('pointerup', finishDrag);
    this.canvas.addEventListener('pointercancel', finishDrag);
    this.canvas.addEventListener('pointerleave', () => {
      if (this.dragStartX !== null) return;
      this.hoverIdx = null;
      this.tooltipEl.hidden = true;
      this.draw();
    });
  }

  _localX(e) {
    const rect = this.canvas.getBoundingClientRect();
    return e.clientX - rect.left;
  }

  _localY(e) {
    const rect = this.canvas.getBoundingClientRect();
    return e.clientY - rect.top;
  }

  _nearestIndex(x) {
    const { left, width } = this.plotRect;
    const pts = this.visiblePoints;
    if (pts.length <= 1) return 0;
    const tMin = pts[0].timestamp;
    const tMax = pts[pts.length - 1].timestamp;
    if (tMax <= tMin) return 0;
    const ratio = Math.max(0, Math.min(1, (x - left) / width));
    const targetT = tMin + ratio * (tMax - tMin);

    let lo = 0;
    let hi = pts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pts[mid].timestamp < targetT) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0 && Math.abs(pts[lo - 1].timestamp - targetT) < Math.abs(pts[lo].timestamp - targetT)) {
      return lo - 1;
    }
    return lo;
  }

  setData(points, series, resetZoom = false) {
    this.points = Array.isArray(points) ? points : [];
    this.series = Array.isArray(series) ? series : [];
    if (resetZoom) {
      this.zoomRange = null;
      this.resetBtn.hidden = true;
    }
    this._renderLegend();
    this.draw();
  }

  resetZoom() {
    this.zoomRange = null;
    this.resetBtn.hidden = true;
    this.hoverIdx = null;
    this.tooltipEl.hidden = true;
    this.draw();
  }

  _getColor(s) {
    return isDarkModeActive() ? (s.colorDark || s.colorLight) : (s.colorLight || s.colorDark);
  }

  _renderLegend() {
    this.legendEl.innerHTML = '';
    for (const s of this.series) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'legend-chip';
      const active = !this.hiddenKeys.has(s.key);
      btn.setAttribute('aria-pressed', String(active));
      const dot = document.createElement('span');
      dot.className = 'legend-dot';
      dot.style.backgroundColor = this._getColor(s);
      if (s.dashed) dot.classList.add('dashed');
      const txt = document.createElement('span');
      txt.textContent = s.label;
      btn.append(dot, txt);

      btn.addEventListener('click', () => {
        if (this.hiddenKeys.has(s.key)) this.hiddenKeys.delete(s.key);
        else if (this.hiddenKeys.size < this.series.length - 1) this.hiddenKeys.add(s.key);
        btn.setAttribute('aria-pressed', String(!this.hiddenKeys.has(s.key)));
        this.draw();
      });
      this.legendEl.append(btn);
    }
    this.legendEl.append(this.resetBtn);
  }

  _updateLegendColors() {
    const dots = this.legendEl.querySelectorAll('.legend-dot');
    this.series.forEach((s, idx) => {
      if (dots[idx]) dots[idx].style.backgroundColor = this._getColor(s);
    });
  }

  _updateTooltip(idx, pointerX, pointerY) {
    const pt = this.visiblePoints[idx];
    if (!pt) {
      this.tooltipEl.hidden = true;
      return;
    }

    this.tooltipEl.innerHTML = '';
    const title = document.createElement('div');
    title.className = 'tooltip-time';
    title.textContent = formatFullTimestamp(pt.timestamp);
    this.tooltipEl.append(title);

    let hasAny = false;
    for (const s of this.series) {
      if (this.hiddenKeys.has(s.key)) continue;
      const val = typeof s.accessor === 'function' ? s.accessor(pt) : pt[s.key];
      const row = document.createElement('div');
      row.className = 'tooltip-row';

      const left = document.createElement('span');
      left.className = 'tooltip-label';
      const sw = document.createElement('span');
      sw.className = 'legend-dot';
      sw.style.backgroundColor = this._getColor(s);
      const name = document.createElement('span');
      name.textContent = s.short || s.label;
      left.append(sw, name);

      const valEl = document.createElement('strong');
      valEl.className = 'tooltip-val';
      if (val !== null && val !== undefined && Number.isFinite(val)) {
        const dec = s.decimals ?? this.options.decimals;
        valEl.textContent = `${val.toFixed(dec)}${this.options.unit ? ' ' + this.options.unit : ''}`;
        hasAny = true;
      } else {
        valEl.textContent = '—';
      }
      row.append(left, valEl);
      this.tooltipEl.append(row);
    }

    this.tooltipEl.hidden = false;
    if (!hasAny && this.series.length === 0) this.tooltipEl.hidden = true;
    this._positionTooltip(pointerX, pointerY);
  }

  _positionTooltip(x, y) {
    if (this.tooltipEl.hidden) return;
    const sw = this.stageEl.clientWidth;
    const sh = this.stageEl.clientHeight;
    const tw = this.tooltipEl.offsetWidth || 160;
    const th = this.tooltipEl.offsetHeight || 80;
    let left = x + 14;
    if (left + tw > sw - 6) left = x - tw - 14;
    left = Math.max(6, left);
    let top = Math.max(6, Math.min(sh - th - 6, y - 24));
    this.tooltipEl.style.left = `${left}px`;
    this.tooltipEl.style.top = `${top}px`;
  }

  _sliceVisible() {
    if (!this.zoomRange) return this.points;
    const [a, b] = this.zoomRange;
    const start = Math.max(0, Math.min(a, this.points.length - 1));
    const end = Math.max(start, Math.min(b, this.points.length - 1));
    return this.points.slice(start, end + 1);
  }

  draw() {
    this._updateLegendColors();
    const width = this.stageEl.clientWidth;
    const height = this.stageEl.clientHeight;
    if (width < 40 || height < 40) return;

    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    const ctx = this.canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const theme = getThemeColors(this.container);
    const rawPts = this._sliceVisible();
    this.visiblePoints = rawPts;

    const activeSeries = this.series.filter((s) => !this.hiddenKeys.has(s.key));
    let minVal = Infinity;
    let maxVal = -Infinity;
    let validCount = 0;

    for (const pt of rawPts) {
      for (const s of activeSeries) {
        const v = typeof s.accessor === 'function' ? s.accessor(pt) : pt[s.key];
        if (v !== null && v !== undefined && Number.isFinite(v)) {
          if (v < minVal) minVal = v;
          if (v > maxVal) maxVal = v;
          validCount++;
        }
      }
    }

    if (rawPts.length === 0 || validCount === 0) {
      ctx.fillStyle = theme.text;
      ctx.font = '13px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.options.emptyText, width / 2, height / 2);
      this.plotRect = null;
      return;
    }

    if (this.options.minZero && minVal > 0) minVal = 0;
    const ticks = niceTicks(minVal, maxVal, 5);
    const yMin = ticks[0];
    const yMax = ticks[ticks.length - 1];

    const leftPad = Math.max(46, Math.min(68, width * 0.1));
    const rightPad = 24;
    const topPad = 14;
    const bottomPad = 30;
    const plotW = Math.max(10, width - leftPad - rightPad);
    const plotH = Math.max(10, height - topPad - bottomPad);
    this.plotRect = { left: leftPad, right: width - rightPad, top: topPad, bottom: topPad + plotH, width: plotW, height: plotH };

    const tMin = rawPts[0].timestamp;
    const tMax = rawPts[rawPts.length - 1].timestamp;
    const tSpan = Math.max(1, tMax - tMin);
    const spanDays = tSpan / 86400000;

    const xOf = (ts) => (rawPts.length === 1 ? leftPad + plotW / 2 : leftPad + ((ts - tMin) / tSpan) * plotW);
    const yOf = (val) => topPad + plotH - ((val - yMin) / Math.max(1e-9, yMax - yMin)) * plotH;

    // Grade horizontal + rótulos eixo Y
    ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 1;
    for (const tk of ticks) {
      const y = Math.round(yOf(tk)) + 0.5;
      ctx.strokeStyle = theme.grid;
      ctx.beginPath();
      ctx.moveTo(leftPad, y);
      ctx.lineTo(leftPad + plotW, y);
      ctx.stroke();

      ctx.fillStyle = theme.text;
      ctx.fillText(formatAxisNumber(tk), leftPad - 8, y);
    }

    // Rótulos eixo X (alinha pontas para nunca cortar texto nas bordas)
    const xTickCount = Math.max(2, Math.min(7, Math.floor(plotW / 100)));
    ctx.textBaseline = 'top';
    ctx.fillStyle = theme.text;
    for (let i = 0; i <= xTickCount; i++) {
      const ratio = i / xTickCount;
      const tVal = tMin + ratio * tSpan;
      const x = leftPad + ratio * plotW;
      ctx.textAlign = i === 0 ? 'left' : (i === xTickCount ? 'right' : 'center');
      ctx.fillText(formatShortTimestamp(tVal, spanDays), x, topPad + plotH + 8);
    }

    // Downsampling leve para séries muito grandes mantendo fluidez
    const stride = rawPts.length > plotW * 2 ? Math.ceil(rawPts.length / (plotW * 2)) : 1;

    // Desenho das séries com corte em valores null ou lacunas muito grandes
    const medianGap = (() => {
      if (rawPts.length < 3) return Infinity;
      const gaps = [];
      for (let i = 1; i < Math.min(rawPts.length, 60); i++) {
        const g = rawPts[i].timestamp - rawPts[i - 1].timestamp;
        if (g > 0) gaps.push(g);
      }
      gaps.sort((a, b) => a - b);
      return gaps.length ? gaps[Math.floor(gaps.length / 2)] : Infinity;
    })();
    const maxBreakGap = Number.isFinite(medianGap) ? Math.max(medianGap * 4.5, 35 * 60 * 1000) : Infinity;

    for (const s of activeSeries) {
      const color = this._getColor(s);
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = s.lineWidth || 2;
      if (s.dashed) ctx.setLineDash([6, 4]);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      ctx.beginPath();
      let started = false;
      let prevTs = null;
      for (let i = 0; i < rawPts.length; i += stride) {
        const pt = rawPts[i];
        const v = typeof s.accessor === 'function' ? s.accessor(pt) : pt[s.key];
        if (v === null || v === undefined || !Number.isFinite(v)) {
          started = false;
          prevTs = null;
          continue;
        }
        const x = xOf(pt.timestamp);
        const y = yOf(v);
        if (!started || (prevTs !== null && pt.timestamp - prevTs > maxBreakGap)) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
        prevTs = pt.timestamp;
      }
      ctx.stroke();

      // Se houver poucos pontos, desenha marcadores
      if (rawPts.length <= 40) {
        ctx.setLineDash([]);
        ctx.fillStyle = color;
        for (const pt of rawPts) {
          const v = typeof s.accessor === 'function' ? s.accessor(pt) : pt[s.key];
          if (v === null || v === undefined || !Number.isFinite(v)) continue;
          ctx.beginPath();
          ctx.arc(xOf(pt.timestamp), yOf(v), 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // Seleção de zoom por arrasto
    if (this.dragStartX !== null && this.dragCurrentX !== null) {
      const sx = Math.min(this.dragStartX, this.dragCurrentX);
      const sw = Math.abs(this.dragCurrentX - this.dragStartX);
      ctx.fillStyle = theme.selection;
      ctx.fillRect(sx, topPad, sw, plotH);
      ctx.strokeStyle = theme.selectionBorder;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(sx, topPad, sw, plotH);
    }

    // Crosshair + destaque no ponto sob o cursor
    if (this.hoverIdx !== null && rawPts[this.hoverIdx]) {
      const pt = rawPts[this.hoverIdx];
      const hx = xOf(pt.timestamp);
      ctx.save();
      ctx.strokeStyle = theme.crosshair;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, topPad);
      ctx.lineTo(hx, topPad + plotH);
      ctx.stroke();
      ctx.restore();

      for (const s of activeSeries) {
        const v = typeof s.accessor === 'function' ? s.accessor(pt) : pt[s.key];
        if (v === null || v === undefined || !Number.isFinite(v)) continue;
        const hy = yOf(v);
        ctx.fillStyle = this._getColor(s);
        ctx.beginPath();
        ctx.arc(hx, hy, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = theme.surface;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    this.canvas.setAttribute(
      'aria-label',
      `Gráfico com ${rawPts.length} leituras, faixa de ${formatAxisNumber(minVal)} a ${formatAxisNumber(maxVal)} ${this.options.unit}`
    );
  }

  destroy() {
    this.resizeObserver.disconnect();
  }
}

export class BarChart {
  constructor(container, options = {}) {
    this.container = container;
    this.options = {
      unit: options.unit || '',
      decimals: options.decimals ?? 2,
      emptyText: options.emptyText || 'Sem resumo diário disponível',
    };
    this.items = []; // [{ label, values: [{ key, label, value, colorLight, colorDark }] }]
    this.hoverIdx = null;
    this.plotRect = null;
    this._buildDOM();
    this._bindEvents();
  }

  _buildDOM() {
    this.container.innerHTML = '';
    this.container.classList.add('canvas-chart-root');
    this.legendEl = document.createElement('div');
    this.legendEl.className = 'chart-legend';
    this.stageEl = document.createElement('div');
    this.stageEl.className = 'chart-stage';
    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('role', 'img');
    this.tooltipEl = document.createElement('div');
    this.tooltipEl.className = 'chart-tooltip';
    this.tooltipEl.hidden = true;
    this.stageEl.append(this.canvas, this.tooltipEl);
    this.container.append(this.legendEl, this.stageEl);
  }

  _bindEvents() {
    this._lastSize = '';
    this._rafPending = false;
    this.resizeObserver = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      const key = rect ? `${Math.round(rect.width)}x${Math.round(rect.height)}` : '';
      if (key && key === this._lastSize) return;
      this._lastSize = key;
      if (!this._rafPending) {
        this._rafPending = true;
        requestAnimationFrame(() => {
          this._rafPending = false;
          this.draw();
        });
      }
    });
    this.resizeObserver.observe(this.stageEl);

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.plotRect || this.items.length === 0) return;
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      if (x < this.plotRect.left || x > this.plotRect.right) {
        this.hoverIdx = null;
        this.tooltipEl.hidden = true;
        this.draw();
        return;
      }
      const groupW = this.plotRect.width / this.items.length;
      const idx = Math.max(0, Math.min(this.items.length - 1, Math.floor((x - this.plotRect.left) / groupW)));
      this.hoverIdx = idx;
      this._showTooltip(idx, x, y);
      this.draw();
    });

    this.canvas.addEventListener('pointerleave', () => {
      this.hoverIdx = null;
      this.tooltipEl.hidden = true;
      this.draw();
    });
  }

  _getColor(s) {
    return isDarkModeActive() ? (s.colorDark || s.colorLight) : (s.colorLight || s.colorDark);
  }

  setData(items, seriesDefs) {
    this.items = Array.isArray(items) ? items : [];
    this.seriesDefs = Array.isArray(seriesDefs) ? seriesDefs : [];
    this._renderLegend();
    this.draw();
  }

  _renderLegend() {
    this.legendEl.innerHTML = '';
    for (const s of this.seriesDefs) {
      const chip = document.createElement('span');
      chip.className = 'legend-chip static';
      const dot = document.createElement('span');
      dot.className = 'legend-dot';
      dot.style.backgroundColor = this._getColor(s);
      const txt = document.createElement('span');
      txt.textContent = s.label;
      chip.append(dot, txt);
      this.legendEl.append(chip);
    }
  }

  _showTooltip(idx, x, y) {
    const item = this.items[idx];
    if (!item) return;
    this.tooltipEl.innerHTML = '';
    const title = document.createElement('div');
    title.className = 'tooltip-time';
    title.textContent = item.fullLabel || item.label;
    this.tooltipEl.append(title);

    for (const s of this.seriesDefs) {
      const val = item[s.key];
      const row = document.createElement('div');
      row.className = 'tooltip-row';
      const left = document.createElement('span');
      left.className = 'tooltip-label';
      const sw = document.createElement('span');
      sw.className = 'legend-dot';
      sw.style.backgroundColor = this._getColor(s);
      const lbl = document.createElement('span');
      lbl.textContent = s.short || s.label;
      left.append(sw, lbl);
      const vEl = document.createElement('strong');
      vEl.className = 'tooltip-val';
      vEl.textContent = val !== null && val !== undefined && Number.isFinite(val)
        ? `${val.toFixed(s.decimals ?? this.options.decimals)} ${s.unit ?? this.options.unit}`.trim()
        : '—';
      row.append(left, vEl);
      this.tooltipEl.append(row);
    }

    this.tooltipEl.hidden = false;
    const sw = this.stageEl.clientWidth;
    const sh = this.stageEl.clientHeight;
    const tw = this.tooltipEl.offsetWidth || 160;
    const th = this.tooltipEl.offsetHeight || 70;
    const left = x + 14 + tw > sw - 6 ? Math.max(6, x - tw - 14) : x + 14;
    const top = Math.max(6, Math.min(sh - th - 6, y - 20));
    this.tooltipEl.style.left = `${left}px`;
    this.tooltipEl.style.top = `${top}px`;
  }

  draw() {
    const dots = this.legendEl.querySelectorAll('.legend-dot');
    this.seriesDefs?.forEach((s, i) => {
      if (dots[i]) dots[i].style.backgroundColor = this._getColor(s);
    });

    const width = this.stageEl.clientWidth;
    const height = this.stageEl.clientHeight;
    if (width < 40 || height < 40) return;

    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    const ctx = this.canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const theme = getThemeColors(this.container);
    if (!this.items.length || !this.seriesDefs?.length) {
      ctx.fillStyle = theme.text;
      ctx.font = '13px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.options.emptyText, width / 2, height / 2);
      this.plotRect = null;
      return;
    }

    let maxVal = -Infinity;
    for (const item of this.items) {
      for (const s of this.seriesDefs) {
        const v = item[s.key];
        if (Number.isFinite(v) && v > maxVal) maxVal = v;
      }
    }
    if (!Number.isFinite(maxVal) || maxVal <= 0) maxVal = 1;

    const ticks = niceTicks(0, maxVal, 5);
    const yMax = ticks[ticks.length - 1];

    // Para poucos ticks ou bordas, alinha texto para não cortar
    const leftPad = Math.max(46, Math.min(62, width * 0.1));
    const rightPad = 20;
    const topPad = 16;
    const bottomPad = 34;
    const plotW = Math.max(10, width - leftPad - rightPad);
    const plotH = Math.max(10, height - topPad - bottomPad);
    this.plotRect = { left: leftPad, right: width - rightPad, top: topPad, bottom: topPad + plotH, width: plotW, height: plotH };

    const yOf = (val) => topPad + plotH - (Math.max(0, val) / Math.max(1e-9, yMax)) * plotH;

    ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const tk of ticks) {
      const y = Math.round(yOf(tk)) + 0.5;
      ctx.strokeStyle = theme.grid;
      ctx.beginPath();
      ctx.moveTo(leftPad, y);
      ctx.lineTo(leftPad + plotW, y);
      ctx.stroke();
      ctx.fillStyle = theme.text;
      ctx.fillText(formatAxisNumber(tk), leftPad - 8, y);
    }

    const groupW = plotW / this.items.length;
    const barGap = 4;
    const innerW = groupW * 0.72;
    const barW = Math.max(6, Math.min(48, (innerW - barGap * (this.seriesDefs.length - 1)) / this.seriesDefs.length));
    const totalBarsW = barW * this.seriesDefs.length + barGap * (this.seriesDefs.length - 1);
    const labelStride = Math.max(1, Math.ceil(this.items.length / Math.max(2, Math.floor(plotW / 58))));

    this.items.forEach((item, idx) => {
      const gx = leftPad + idx * groupW;
      if (this.hoverIdx === idx) {
        ctx.fillStyle = theme.selection;
        ctx.fillRect(gx + 2, topPad, groupW - 4, plotH);
      }
      const startX = gx + (groupW - totalBarsW) / 2;
      this.seriesDefs.forEach((s, si) => {
        const v = item[s.key];
        if (!Number.isFinite(v) || v <= 0) return;
        const bx = startX + si * (barW + barGap);
        const by = yOf(v);
        const bh = Math.max(1, topPad + plotH - by);
        ctx.fillStyle = this._getColor(s);
        const rad = Math.min(4, barW / 2, bh);
        ctx.beginPath();
        ctx.moveTo(bx, by + bh);
        ctx.lineTo(bx, by + rad);
        ctx.quadraticCurveTo(bx, by, bx + rad, by);
        ctx.lineTo(bx + barW - rad, by);
        ctx.quadraticCurveTo(bx + barW, by, bx + barW, by + rad);
        ctx.lineTo(bx + barW, by + bh);
        ctx.closePath();
        ctx.fill();
      });

      if (idx % labelStride === 0 || idx === this.items.length - 1) {
        ctx.fillStyle = theme.text;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(item.label, gx + groupW / 2, topPad + plotH + 8);
      }
    });
  }

  destroy() {
    this.resizeObserver.disconnect();
  }
}
