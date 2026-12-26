// ============================================================================
// Aplicação Principal · Datalogger Solar UFPel (GitHub Pages)
// ============================================================================

import { SITE_CONFIG, SENSORS, SENSOR_KEYS, SENSOR_MAP } from './config.js';
import { generateDemoDataset } from './demo-data.js';
import {
  normalizeReadingObject,
  deduplicateAndSort,
  parseCSVText,
  computeDailySummary,
  buildReadingsCSV,
  buildSummaryCSV,
  triggerDownload,
} from './parser.js';
import { LineChart, BarChart } from './charts.js';

const VALID_TABS = ['visao-geral', 'graficos', 'resumo', 'dados', 'fonte'];
const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

// Estado global
const state = {
  sourceType: 'demo', // 'demo' | 'apps_script' | 'csv_url'
  sourceLabel: 'Dados de demonstração (5 dias simulados)',
  lastUpdated: null,
  rawReadings: [],
  externalSummary: [], // vindo da aba Resumo_Diario quando existir
  filteredReadings: [],
  summaryRows: [],
  summaryOrigin: 'computed', // 'sheet' | 'computed'
  activePreset: '7',
  filterFrom: '',
  filterTo: '',
  activeTab: 'visao-geral',
  table: {
    search: '',
    missingOnly: false,
    page: 1,
    pageSize: 50,
    sortCol: 0,
    sortDir: 'descending',
  },
  summarySort: {
    col: 0,
    dir: 'descending',
  },
  settings: {
    appsScriptUrl: SITE_CONFIG.DEFAULT_APPS_SCRIPT_URL,
    csvUrl: SITE_CONFIG.DEFAULT_CSV_URL,
    fetchDays: SITE_CONFIG.DEFAULT_DAYS,
    autoRefreshSec: SITE_CONFIG.AUTO_REFRESH_SECONDS,
  },
};

let autoRefreshTimer = null;
let toastTimer = null;

// Instâncias dos gráficos
const charts = {
  overview: null,
  par: null,
  temp: null,
  rh: null,
  delta: null,
  summaryDli: null,
  summaryPeak: null,
  summaryTemp: null,
};

// Referências DOM rápidas
const $ = (id) => document.getElementById(id);

// ==================== Utilidades ====================
function fmtNum(val, decimals = 1) {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtDateBR(iso) {
  if (!iso || iso.length < 10) return iso || '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function fmtDateShort(iso) {
  if (!iso || iso.length < 10) return iso || '—';
  const [, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}`;
}

function meanOf(values) {
  const valid = values.filter((v) => v !== null && v !== undefined && Number.isFinite(v));
  if (!valid.length) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

function showToast(message, kind = 'info', durationMs = 5000) {
  const el = $('global-toast');
  if (!el) return;
  el.textContent = message;
  el.className = 'alert-banner' + (kind === 'success' ? ' success' : kind === 'error' ? ' error' : '');
  el.hidden = false;
  clearTimeout(toastTimer);
  if (durationMs > 0) {
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, durationMs);
  }
}

function isSafeHttpUrl(raw) {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) return true;
    return false;
  } catch {
    return false;
  }
}

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SITE_CONFIG.STORAGE_KEY) || 'null');
    if (saved && typeof saved === 'object') {
      if (typeof saved.appsScriptUrl === 'string') state.settings.appsScriptUrl = saved.appsScriptUrl.trim();
      if (typeof saved.csvUrl === 'string') state.settings.csvUrl = saved.csvUrl.trim();
      if (Number.isFinite(Number(saved.fetchDays))) state.settings.fetchDays = Math.max(1, Math.min(90, Number(saved.fetchDays)));
      if (Number.isFinite(Number(saved.autoRefreshSec))) state.settings.autoRefreshSec = Math.max(0, Number(saved.autoRefreshSec));
    }
  } catch {}
  $('input-apps-script-url').value = state.settings.appsScriptUrl;
  $('input-csv-url').value = state.settings.csvUrl;
  $('input-fetch-days').value = String(state.settings.fetchDays);
  $('input-auto-refresh').value = String(state.settings.autoRefreshSec);
}

function saveSettings() {
  try {
    localStorage.setItem(SITE_CONFIG.STORAGE_KEY, JSON.stringify(state.settings));
  } catch {}
}

// ==================== Tema Claro / Escuro ====================
function getStoredTheme() {
  try {
    const v = localStorage.getItem('color-scheme');
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

function applyThemePreference(pref) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  try {
    if (pref === 'light' || pref === 'dark') {
      localStorage.setItem('color-scheme', pref);
      if (meta) meta.content = pref;
    } else {
      localStorage.removeItem('color-scheme');
      if (meta) meta.content = 'light dark';
    }
  } catch {
    if (meta) meta.content = pref === 'light' || pref === 'dark' ? pref : 'light dark';
  }
  syncThemeControls();
  redrawAllCharts();
}

function syncThemeControls() {
  const stored = getStoredTheme();
  const sysIsDark = darkQuery.matches;
  const sysLabel = $('theme-system-label');
  if (sysLabel) {
    sysLabel.textContent = `Sistema (atualmente ${sysIsDark ? 'escuro' : 'claro'})`;
  }
  const value = stored || 'system';
  const radio = document.querySelector(`input[name="theme-pref"][value="${value}"]`);
  if (radio) radio.checked = true;
}

function toggleQuickTheme() {
  const stored = getStoredTheme();
  const sysScheme = darkQuery.matches ? 'dark' : 'light';
  const currentRendered = stored || sysScheme;
  const target = currentRendered === 'dark' ? 'light' : 'dark';
  // Se o destino coincidir com o sistema, remove o override para voltar a seguir o SO
  if (target === sysScheme) applyThemePreference('system');
  else applyThemePreference(target);
}

// ==================== Abas Acessíveis ====================
function initTabs() {
  const tablist = document.querySelector('.tablist');
  const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
  const panels = Array.from(document.querySelectorAll('[role="tabpanel"]'));

  function selectTab(tabId, { focus = false, updateHash = true } = {}) {
    if (!VALID_TABS.includes(tabId)) tabId = 'visao-geral';
    state.activeTab = tabId;

    for (const t of tabs) {
      const active = t.dataset.tab === tabId;
      t.setAttribute('aria-selected', String(active));
      t.tabIndex = active ? 0 : -1;
      if (active) {
        t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        if (focus) t.focus();
      }
    }

    for (const p of panels) {
      const active = p.dataset.panel === tabId;
      if (active) {
        p.removeAttribute('hidden');
        p.tabIndex = 0;
      } else {
        p.hidden = 'until-found';
        p.removeAttribute('tabindex');
      }
    }

    $('filter-bar').hidden = tabId === 'fonte';

    if (updateHash && location.hash !== `#${tabId}`) {
      history.replaceState(null, '', `#${tabId}`);
    }

    // Redesenha gráficos quando a aba fica visível (dimensões deixam de ser 0)
    requestAnimationFrame(() => redrawAllCharts());
  }

  for (const tab of tabs) {
    tab.addEventListener('click', () => selectTab(tab.dataset.tab));
  }

  tablist.addEventListener('keydown', (e) => {
    const idx = tabs.findIndex((t) => t === document.activeElement);
    if (idx === -1) return;
    let nextIdx = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      selectTab(tabs[nextIdx].dataset.tab, { focus: true });
    }
  });

  // Find-in-page revela a aba correspondente via beforematch
  for (const panel of panels) {
    panel.addEventListener('beforematch', () => selectTab(panel.dataset.panel));
  }

  window.addEventListener('hashchange', () => {
    const hashTab = location.hash.replace('#', '');
    if (VALID_TABS.includes(hashTab)) selectTab(hashTab, { updateHash: false });
  });

  $('btn-go-source').addEventListener('click', () => selectTab('fonte'));
  $('btn-open-charts').addEventListener('click', () => selectTab('graficos'));

  const initialHash = location.hash.replace('#', '');
  selectTab(VALID_TABS.includes(initialHash) ? initialHash : 'visao-geral', { updateHash: false });
}

// ==================== Fontes de Dados ====================
function scheduleAutoRefresh() {
  clearInterval(autoRefreshTimer);
  autoRefreshTimer = null;
  const sec = Number(state.settings.autoRefreshSec) || 0;
  if (sec > 0 && (state.sourceType === 'apps_script' || state.sourceType === 'csv_url')) {
    autoRefreshTimer = setInterval(() => {
      refreshActiveSource({ silent: true });
    }, sec * 1000);
  }
}

function setDataset({ sourceType, sourceLabel, readings, externalSummary = [] }) {
  state.sourceType = sourceType;
  state.sourceLabel = sourceLabel;
  state.lastUpdated = new Date();
  state.rawReadings = deduplicateAndSort(readings).slice(-SITE_CONFIG.MAX_READINGS_MEMORY);
  state.externalSummary = Array.isArray(externalSummary) ? externalSummary : [];
  state.table.page = 1;

  updateHeaderStatus();
  applyPreset(state.activePreset, { silentRender: true });
  recomputeAndRenderAll(true);
  scheduleAutoRefresh();
}

function loadDemoData() {
  const demo = generateDemoDataset(5);
  state.activePreset = 'all';
  setDataset({
    sourceType: 'demo',
    sourceLabel: 'Dados simulados (demonstração)',
    readings: demo,
    externalSummary: [],
  });
}

async function fetchFromAppsScript(url, days, { silent = false } = {}) {
  if (!isSafeHttpUrl(url)) {
    throw new Error('URL inválida. Informe uma URL https:// válida do Google Apps Script.');
  }
  const sep = url.includes('?') ? '&' : '?';
  const target = `${url}${sep}action=bundle&days=${encodeURIComponent(days)}&limit=${SITE_CONFIG.MAX_READINGS_MEMORY}`;
  const resp = await fetch(target, { method: 'GET', cache: 'no-store' });
  if (!resp.ok) throw new Error(`Erro HTTP ${resp.status} ao consultar Google Apps Script.`);
  const data = await resp.json();

  if (data.status === 'error') {
    throw new Error(data.message || 'O Apps Script retornou um erro.');
  }

  // Aviso de segurança caso o usuário cole por engano o endpoint de produção da Orange Pi
  if (data.config && (data.config.comando_remoto !== undefined || data.relays)) {
    showToast(
      'Aviso de segurança: esta URL parece ser o endpoint de produção (Config/Reles). Substitua pela implantação separada apps_script_public_api.gs!',
      'error',
      12000
    );
  }

  const rawRows = Array.isArray(data.readings) ? data.readings : [];
  const readings = rawRows.map(normalizeReadingObject).filter(Boolean);
  const summary = Array.isArray(data.summary) ? data.summary : [];

  if (!readings.length && !summary.length) {
    throw new Error(
      'A URL respondeu, mas não retornou leituras. Verifique se você implantou apps_script_public_api.gs (não o script antigo da Orange Pi).'
    );
  }

  setDataset({
    sourceType: 'apps_script',
    sourceLabel: `Google Sheets ao vivo (${(data.loaded_sheets || []).length || 1} aba(s))`,
    readings,
    externalSummary: summary,
  });

  if (!silent) {
    showToast(`Conectado ao Google Sheets: ${readings.length} leitura(s) carregada(s).`, 'success');
  }
}

async function fetchFromCsvUrl(url, { silent = false } = {}) {
  if (!isSafeHttpUrl(url)) {
    throw new Error('URL inválida. Informe uma URL https:// válida de CSV publicado.');
  }
  const resp = await fetch(url, { method: 'GET', cache: 'no-store' });
  if (!resp.ok) throw new Error(`Erro HTTP ${resp.status} ao baixar CSV.`);
  const text = await resp.text();
  const parsed = parseCSVText(text);
  if (!parsed.readings.length && !parsed.summary.length) {
    throw new Error('Não foram encontradas colunas de sensores reconhecidas neste CSV.');
  }

  setDataset({
    sourceType: 'csv_url',
    sourceLabel: 'Planilha Google (CSV público)',
    readings: parsed.readings,
    externalSummary: parsed.summary,
  });

  if (!silent) {
    showToast(`CSV online carregado: ${parsed.readings.length} leitura(s).`, 'success');
  }
}

async function refreshActiveSource({ silent = false } = {}) {
  const btn = $('btn-refresh');
  btn.disabled = true;
  try {
    if (state.sourceType === 'apps_script' && state.settings.appsScriptUrl) {
      await fetchFromAppsScript(state.settings.appsScriptUrl, state.settings.fetchDays, { silent });
    } else if (state.sourceType === 'csv_url' && state.settings.csvUrl) {
      await fetchFromCsvUrl(state.settings.csvUrl, { silent });
    } else if (state.sourceType === 'demo') {
      loadDemoData();
      if (!silent) showToast('Dados de demonstração atualizados.', 'success', 2500);
    }
  } catch (err) {
    if (!silent) showToast(err.message || 'Falha ao atualizar dados.', 'error', 8000);
  } finally {
    btn.disabled = false;
  }
}

// ==================== Filtros ====================
function getAvailableDateBounds() {
  if (!state.rawReadings.length) return { min: '', max: '' };
  return {
    min: state.rawReadings[0].data,
    max: state.rawReadings[state.rawReadings.length - 1].data,
  };
}

function applyPreset(preset, { silentRender = false } = {}) {
  state.activePreset = preset;
  document.querySelectorAll('.preset-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.range === preset);
  });

  const bounds = getAvailableDateBounds();
  if (!bounds.max) {
    state.filterFrom = '';
    state.filterTo = '';
  } else if (preset === 'all') {
    state.filterFrom = bounds.min;
    state.filterTo = bounds.max;
  } else {
    const days = Number(preset) || 7;
    const endDt = new Date(`${bounds.max}T00:00:00`);
    const startDt = new Date(endDt);
    startDt.setDate(endDt.getDate() - (days - 1));
    const pad = (n) => String(n).padStart(2, '0');
    const calcFrom = `${startDt.getFullYear()}-${pad(startDt.getMonth() + 1)}-${pad(startDt.getDate())}`;
    state.filterFrom = calcFrom < bounds.min ? bounds.min : calcFrom;
    state.filterTo = bounds.max;
  }

  $('filter-from').value = state.filterFrom;
  $('filter-to').value = state.filterTo;
  state.table.page = 1;

  if (!silentRender) recomputeAndRenderAll(true);
}

function filterData() {
  const f = state.filterFrom;
  const t = state.filterTo;
  state.filteredReadings = state.rawReadings.filter((r) => {
    if (f && r.data < f) return false;
    if (t && r.data > t) return false;
    return true;
  });

  if (state.filteredReadings.length > 0) {
    state.summaryRows = computeDailySummary(state.filteredReadings);
    state.summaryOrigin = 'computed';
  } else if (state.externalSummary.length > 0) {
    state.summaryRows = state.externalSummary.filter((row) => {
      if (f && row.data < f) return false;
      if (t && row.data > t) return false;
      return true;
    });
    state.summaryOrigin = 'sheet';
  } else {
    state.summaryRows = [];
    state.summaryOrigin = 'computed';
  }

  const dayCount = new Set(state.filteredReadings.map((r) => r.data)).size || state.summaryRows.length;
  $('filter-summary').textContent = `${state.filteredReadings.length.toLocaleString('pt-BR')} leitura(s) · ${dayCount} dia(s)`;
}

// ==================== Renderização ====================
function updateHeaderStatus() {
  const badge = $('source-badge');
  const demoBanner = $('demo-banner');
  const subtitle = $('header-source-status');

  badge.className = 'source-pill';
  if (state.sourceType === 'apps_script' || state.sourceType === 'csv_url') {
    badge.textContent = 'Google Sheets';
    badge.classList.add('live');
    demoBanner.hidden = true;
  } else {
    badge.textContent = 'Demonstração';
    demoBanner.hidden = false;
  }

  const updatedStr = state.lastUpdated
    ? state.lastUpdated.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '—';
  subtitle.textContent = `${state.sourceLabel} · Atualizado às ${updatedStr}`;
}

function renderOverview() {
  const rows = state.filteredReadings;
  const latest = rows.length ? rows[rows.length - 1] : null;
  const summary = state.summaryRows;

  // KPI 1: PAR médio atual
  if (latest) {
    const parVals = ['par_1', 'par_2', 'par_3', 'par_4', 'par_5'].map((k) => latest[k]);
    const parNow = meanOf(parVals);
    $('kpi-par-now').textContent = fmtNum(parNow, 0);
    $('kpi-par-now-sub').textContent = `µmol/m²/s · ${parVals.filter((v) => v !== null).length}/5 ativos`;
    $('overview-last-ts').textContent = `Última leitura: ${fmtDateBR(latest.data)} às ${latest.hora}`;
  } else {
    $('kpi-par-now').textContent = '—';
    $('kpi-par-now-sub').textContent = 'Sem leituras';
    $('overview-last-ts').textContent = 'Última leitura: —';
  }

  // KPI 2: Pico PAR
  let peakVal = -Infinity;
  let peakInfo = 'µmol/m²/s';
  for (const s of summary) {
    if (s.par_pico !== null && s.par_pico > peakVal) {
      peakVal = s.par_pico;
      peakInfo = `µmol/m²/s · ${fmtDateShort(s.data)} ${s.hora_pico}`;
    }
  }
  $('kpi-par-peak').textContent = Number.isFinite(peakVal) ? fmtNum(peakVal, 0) : '—';
  $('kpi-par-peak-sub').textContent = peakInfo;

  // KPI 3: DLI médio
  const dliAvg = meanOf(summary.map((s) => s.dli));
  $('kpi-dli-avg').textContent = fmtNum(dliAvg, 2);
  $('kpi-dli-avg-sub').textContent = `mol/m²/dia · média de ${summary.filter((s) => s.dli !== null).length} dia(s)`;

  // KPI 4: ΔT máximo
  let maxDelta = -Infinity;
  let deltaDay = '°C';
  for (const s of summary) {
    if (s.delta_t_max !== null && s.delta_t_max > maxDelta) {
      maxDelta = s.delta_t_max;
      deltaDay = `°C · ${fmtDateShort(s.data)}`;
    }
  }
  $('kpi-delta-max').textContent = Number.isFinite(maxDelta) ? `+${fmtNum(maxDelta, 1)}` : '—';
  $('kpi-delta-max-sub').textContent = deltaDay;

  // Cards agrupados dos 11 sensores
  const groupsContainer = $('sensor-groups');
  groupsContainer.textContent = '';

  const groups = [
    { title: 'Radiação PAR (ZTS300)', keys: ['par_1', 'par_2', 'par_3', 'par_4', 'par_5'] },
    { title: 'Ambiente (SHT45)', keys: ['sht_temp_1', 'sht_rh_1', 'sht_temp_2', 'sht_rh_2'] },
    { title: 'Painel Solar (DS18B20)', keys: ['ds_temp_1', 'ds_temp_2'] },
  ];

  for (const grp of groups) {
    const section = document.createElement('div');
    const heading = document.createElement('h3');
    heading.className = 'sensor-group-title';
    heading.textContent = grp.title;
    const grid = document.createElement('div');
    grid.className = 'sensor-grid';

    for (const key of grp.keys) {
      const def = SENSOR_MAP[key];
      const val = latest ? latest[key] : null;
      const isOk = val !== null && val !== undefined;

      const vals = [];
      for (const r of rows) {
        if (r[key] !== null && r[key] !== undefined) vals.push(r[key]);
      }
      const minV = vals.length ? Math.min(...vals) : null;
      const maxV = vals.length ? Math.max(...vals) : null;
      const avgV = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;

      const card = document.createElement('article');
      card.className = `sensor-card ${latest ? (isOk ? 'ok' : 'missing') : ''}`;

      const top = document.createElement('div');
      top.className = 'sensor-card-top';
      const nameEl = document.createElement('span');
      nameEl.className = 'sensor-name';
      nameEl.textContent = def.label;
      const badgeEl = document.createElement('span');
      badgeEl.className = 'sensor-badge';
      badgeEl.textContent = latest ? (isOk ? 'OK' : 'Ausente') : 'Sem dados';
      top.append(nameEl, badgeEl);

      const valWrap = document.createElement('div');
      valWrap.className = 'sensor-value';
      valWrap.textContent = isOk ? fmtNum(val, def.decimals) : '—';
      if (isOk) {
        const unitEl = document.createElement('span');
        unitEl.className = 'sensor-unit';
        unitEl.textContent = def.unit;
        valWrap.append(unitEl);
      }

      const statsEl = document.createElement('div');
      statsEl.className = 'sensor-stats';
      statsEl.textContent = vals.length
        ? `Mín ${fmtNum(minV, def.decimals)} · Méd ${fmtNum(avgV, def.decimals)} · Máx ${fmtNum(maxV, def.decimals)}`
        : 'Sem registros no período';

      card.append(top, valWrap, statsEl);
      grid.append(card);
    }

    section.append(heading, grid);
    groupsContainer.append(section);
  }
}

function initCharts() {
  charts.overview = new LineChart($('chart-overview'), { unit: '', decimals: 1, minZero: true });
  charts.par = new LineChart($('chart-par'), { unit: 'µmol/m²/s', decimals: 0, minZero: true });
  charts.temp = new LineChart($('chart-temp'), { unit: '°C', decimals: 2 });
  charts.rh = new LineChart($('chart-rh'), { unit: '%RH', decimals: 1, minZero: true });
  charts.delta = new LineChart($('chart-delta'), { unit: '°C', decimals: 2 });
  charts.summaryDli = new BarChart($('chart-summary-dli'), { unit: 'mol/m²', decimals: 2 });
  charts.summaryPeak = new BarChart($('chart-summary-peak'), { unit: 'µmol/m²/s', decimals: 0 });
  charts.summaryTemp = new BarChart($('chart-summary-temp'), { unit: '°C', decimals: 1 });
}

function renderCharts(resetZoom = false) {
  const rows = state.filteredReadings;

  const parAvgAccessor = (pt) => meanOf([pt.par_1, pt.par_2, pt.par_3, pt.par_4, pt.par_5]);
  const airAvgAccessor = (pt) => meanOf([pt.sht_temp_1, pt.sht_temp_2]);
  const panelAvgAccessor = (pt) => meanOf([pt.ds_temp_1, pt.ds_temp_2]);
  const deltaAccessor = (pt) => {
    const p = panelAvgAccessor(pt);
    const a = airAvgAccessor(pt);
    return p !== null && a !== null ? p - a : null;
  };

  charts.overview.setData(
    rows,
    [
      { key: 'par_avg', label: 'PAR médio (µmol/m²/s)', short: 'PAR méd.', decimals: 0, colorLight: '#176b50', colorDark: '#4cc99a', accessor: parAvgAccessor },
    ],
    resetZoom
  );

  charts.par.setData(
    rows,
    [
      ...['par_1', 'par_2', 'par_3', 'par_4', 'par_5'].map((k) => ({
        key: k,
        label: SENSOR_MAP[k].short,
        short: SENSOR_MAP[k].short,
        decimals: 0,
        colorLight: SENSOR_MAP[k].colorLight,
        colorDark: SENSOR_MAP[k].colorDark,
      })),
      {
        key: 'par_avg',
        label: 'Média PAR',
        short: 'Média',
        decimals: 0,
        dashed: true,
        lineWidth: 2.2,
        colorLight: '#162826',
        colorDark: '#f3f6f2',
        accessor: parAvgAccessor,
      },
    ],
    resetZoom
  );

  charts.temp.setData(
    rows,
    ['ds_temp_1', 'ds_temp_2', 'sht_temp_1', 'sht_temp_2'].map((k) => ({
      key: k,
      label: SENSOR_MAP[k].short,
      short: SENSOR_MAP[k].short,
      decimals: 2,
      colorLight: SENSOR_MAP[k].colorLight,
      colorDark: SENSOR_MAP[k].colorDark,
    })),
    resetZoom
  );

  charts.rh.setData(
    rows,
    ['sht_rh_1', 'sht_rh_2'].map((k) => ({
      key: k,
      label: SENSOR_MAP[k].short,
      short: SENSOR_MAP[k].short,
      decimals: 1,
      colorLight: SENSOR_MAP[k].colorLight,
      colorDark: SENSOR_MAP[k].colorDark,
    })),
    resetZoom
  );

  charts.delta.setData(
    rows,
    [
      {
        key: 'delta_t',
        label: 'ΔT (Painel médio − Ar médio)',
        short: 'ΔT',
        decimals: 2,
        colorLight: '#c2410c',
        colorDark: '#fb923c',
        accessor: deltaAccessor,
      },
    ],
    resetZoom
  );

  // Gráficos do Resumo Diário
  const barItems = state.summaryRows.map((s) => ({
    ...s,
    label: fmtDateShort(s.data),
    fullLabel: fmtDateBR(s.data),
  }));

  charts.summaryDli.setData(barItems, [
    { key: 'dli', label: 'DLI (mol/m²/dia)', short: 'DLI', unit: 'mol/m²', decimals: 2, colorLight: '#176b50', colorDark: '#4cc99a' },
  ]);

  charts.summaryPeak.setData(barItems, [
    { key: 'par_pico', label: 'Pico PAR (µmol/m²/s)', short: 'Pico PAR', unit: 'µmol/m²/s', decimals: 0, colorLight: '#b8681f', colorDark: '#f09f54' },
  ]);

  charts.summaryTemp.setData(barItems, [
    { key: 'temp_painel_max', label: 'Painel máx.', short: 'Painel máx.', unit: '°C', decimals: 1, colorLight: '#b9382c', colorDark: '#f87171' },
    { key: 'temp_ar_max', label: 'Ar máx.', short: 'Ar máx.', unit: '°C', decimals: 1, colorLight: '#2471a3', colorDark: '#63b3ed' },
    { key: 'delta_t_max', label: 'ΔT máx.', short: 'ΔT máx.', unit: '°C', decimals: 1, colorLight: '#c28d24', colorDark: '#e6c15c' },
  ]);
}

function redrawAllCharts() {
  for (const ch of Object.values(charts)) {
    if (ch) ch.draw();
  }
}

// ==================== Tabela de Resumo Diário ====================
function renderSummaryTable() {
  const originEl = $('summary-origin-note');
  originEl.textContent = state.summaryOrigin === 'sheet'
    ? 'Exibindo valores diretamente da aba Resumo_Diario da planilha.'
    : 'Calculado automaticamente com base no intervalo real entre leituras consecutivas (ignora lacunas > 1h para DLI).';

  const tbody = $('summary-tbody');
  tbody.textContent = '';

  const rows = state.summaryRows.slice().sort((a, b) => compareSummary(a, b, state.summarySort.col, state.summarySort.dir));

  if (!rows.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 11;
    td.textContent = 'Sem resumo diário para o período selecionado.';
    tr.append(td);
    tbody.append(tr);
    return;
  }

  for (const s of rows) {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.scope = 'row';
    th.dataset.value = s.data;
    th.textContent = fmtDateBR(s.data);
    tr.append(th);

    const cells = [
      { v: s.amostras, t: s.amostras !== null ? String(s.amostras) : '—' },
      { v: s.par_pico, t: s.par_pico !== null ? `${fmtNum(s.par_pico, 1)} µmol` : '—' },
      { v: s.hora_pico, t: s.hora_pico || '—' },
      { v: s.dli, t: s.dli !== null ? fmtNum(s.dli, 3) : '—' },
      { v: s.temp_ar_media, t: s.temp_ar_media !== null ? `${fmtNum(s.temp_ar_media, 2)} °C` : '—' },
      { v: s.temp_ar_max, t: s.temp_ar_max !== null ? `${fmtNum(s.temp_ar_max, 2)} °C` : '—' },
      { v: s.umidade_media, t: s.umidade_media !== null ? `${fmtNum(s.umidade_media, 1)}%` : '—' },
      { v: s.temp_painel_media, t: s.temp_painel_media !== null ? `${fmtNum(s.temp_painel_media, 2)} °C` : '—' },
      { v: s.temp_painel_max, t: s.temp_painel_max !== null ? `${fmtNum(s.temp_painel_max, 2)} °C` : '—' },
      { v: s.delta_t_max, t: s.delta_t_max !== null ? `+${fmtNum(s.delta_t_max, 2)} °C` : '—' },
    ];
    for (const c of cells) {
      const td = document.createElement('td');
      if (c.v !== null && c.v !== undefined) td.dataset.value = String(c.v);
      td.textContent = c.t;
      tr.append(td);
    }
    tbody.append(tr);
  }
}

function compareSummary(a, b, colIdx, dir) {
  const keys = ['data', 'amostras', 'par_pico', 'hora_pico', 'dli', 'temp_ar_media', 'temp_ar_max', 'umidade_media', 'temp_painel_media', 'temp_painel_max', 'delta_t_max'];
  const k = keys[colIdx] || 'data';
  const factor = dir === 'ascending' ? 1 : -1;
  if (k === 'data' || k === 'hora_pico') return factor * collator.compare(String(a[k] || ''), String(b[k] || ''));
  const av = Number.isFinite(a[k]) ? a[k] : -Infinity;
  const bv = Number.isFinite(b[k]) ? b[k] : -Infinity;
  return factor * (av - bv);
}

// ==================== Tabela de Leituras (Paginada & Ordenável) ====================
function getTableFilteredRows() {
  const q = state.table.search.trim().toLowerCase();
  const missingOnly = state.table.missingOnly;

  return state.filteredReadings.filter((r) => {
    if (missingOnly) {
      const hasNull = SENSOR_KEYS.some((k) => r[k] === null || r[k] === undefined);
      if (!hasNull) return false;
    }
    if (q) {
      const stamp = `${r.data} ${fmtDateBR(r.data)} ${r.hora}`.toLowerCase();
      if (!stamp.includes(q)) return false;
    }
    return true;
  });
}

function sortReadingsRows(rows) {
  const col = state.table.sortCol;
  const factor = state.table.sortDir === 'ascending' ? 1 : -1;
  if (col === 0) {
    return rows.slice().sort((a, b) => factor * (a.timestamp - b.timestamp));
  }
  const key = SENSOR_KEYS[col - 1];
  return rows.slice().sort((a, b) => {
    const av = a[key] !== null && a[key] !== undefined ? a[key] : -Infinity;
    const bv = b[key] !== null && b[key] !== undefined ? b[key] : -Infinity;
    return factor * (av - bv);
  });
}

function renderReadingsTable() {
  const filtered = sortReadingsRows(getTableFilteredRows());
  const total = filtered.length;
  const size = state.table.pageSize;
  const totalPages = Math.max(1, Math.ceil(total / size));
  state.table.page = Math.max(1, Math.min(totalPages, state.table.page));

  const start = (state.table.page - 1) * size;
  const slice = filtered.slice(start, start + size);

  $('table-count-note').textContent = `${total.toLocaleString('pt-BR')} registro(s) no filtro atual.`;
  $('pagination-info').textContent = `Página ${state.table.page} de ${totalPages} (${total.toLocaleString('pt-BR')} linhas)`;
  $('page-first').disabled = state.table.page <= 1;
  $('page-prev').disabled = state.table.page <= 1;
  $('page-next').disabled = state.table.page >= totalPages;
  $('page-last').disabled = state.table.page >= totalPages;

  const tbody = $('readings-tbody');
  tbody.textContent = '';

  if (!slice.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 12;
    td.textContent = 'Nenhuma leitura corresponde ao filtro.';
    tr.append(td);
    tbody.append(tr);
    return;
  }

  for (const r of slice) {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.scope = 'row';
    th.dataset.value = String(r.timestamp);
    th.textContent = `${fmtDateBR(r.data)} ${r.hora}`;
    tr.append(th);

    for (const k of SENSOR_KEYS) {
      const def = SENSOR_MAP[k];
      const td = document.createElement('td');
      const v = r[k];
      if (v === null || v === undefined) {
        td.textContent = '—';
        td.className = 'cell-missing';
      } else {
        td.dataset.value = String(v);
        td.textContent = fmtNum(v, def.decimals);
      }
      tr.append(td);
    }
    tbody.append(tr);
  }
}

function wireSortableTable(tableId, statusId, onSort) {
  const table = $(tableId);
  const statusEl = $(statusId);

  function handleSort(button) {
    const th = button.closest('th');
    if (!th) return;
    const dir = th.getAttribute('aria-sort') === 'ascending' ? 'descending' : 'ascending';
    for (const header of table.tHead.rows[0].cells) {
      header.removeAttribute('aria-sort');
    }
    th.setAttribute('aria-sort', dir);
    onSort(th.cellIndex, dir);
    if (statusEl) {
      statusEl.textContent = `Ordenado por ${button.textContent.trim()}, ${dir === 'ascending' ? 'crescente' : 'decrescente'}.`;
    }
  }

  table.addEventListener('command', (event) => {
    if (event.command === '--sort') handleSort(event.source);
  });

  // Fallback somente quando Invoker Commands não é suportado
  if (!('commandForElement' in HTMLButtonElement.prototype)) {
    for (const btn of table.tHead.querySelectorAll('button[command="--sort"]')) {
      btn.addEventListener('click', () => handleSort(btn));
    }
  }
}

function recomputeAndRenderAll(resetZoom = false) {
  filterData();
  renderOverview();
  renderCharts(resetZoom);
  renderSummaryTable();
  renderReadingsTable();
}

// ==================== Fallback de Fade das Abas ====================
function initTablistFadeFallback() {
  if (CSS.supports && CSS.supports('animation-timeline', 'scroll()')) return;
  const scroller = document.querySelector('.tablist');
  if (!scroller || !scroller.firstElementChild) return;
  const first = scroller.firstElementChild;
  const last = scroller.lastElementChild;
  const obs = new IntersectionObserver(
    (entries) => {
      for (const { target, intersectionRatio } of entries) {
        scroller.classList.toggle(target === first ? 'more-start' : 'more-end', intersectionRatio < 1);
      }
    },
    { root: scroller, threshold: 1, rootMargin: '1px' }
  );
  obs.observe(first);
  obs.observe(last);
}

// ==================== Inicialização ====================
function bindEvents() {
  // Botão atualizar
  $('btn-refresh').addEventListener('click', () => refreshActiveSource());

  // Tema (2 estados no topo + 3 estados em Fonte de Dados)
  $('btn-theme-toggle').addEventListener('click', toggleQuickTheme);
  document.querySelectorAll('input[name="theme-pref"]').forEach((radio) => {
    radio.addEventListener('change', () => applyThemePreference(radio.value));
  });
  darkQuery.addEventListener('change', () => {
    syncThemeControls();
    redrawAllCharts();
  });
  window.addEventListener('storage', (e) => {
    if (e.key === 'color-scheme') {
      const meta = document.querySelector('meta[name="color-scheme"]');
      if (meta) meta.content = e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : 'light dark';
      syncThemeControls();
      redrawAllCharts();
    }
  });

  // Filtros de período
  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyPreset(btn.dataset.range));
  });
  $('filter-from').addEventListener('change', () => {
    state.filterFrom = $('filter-from').value;
    state.activePreset = '';
    document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
    state.table.page = 1;
    recomputeAndRenderAll(true);
  });
  $('filter-to').addEventListener('change', () => {
    state.filterTo = $('filter-to').value;
    state.activePreset = '';
    document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
    state.table.page = 1;
    recomputeAndRenderAll(true);
  });

  // Tabela e paginação
  $('table-search').addEventListener('input', (e) => {
    state.table.search = e.target.value;
    state.table.page = 1;
    renderReadingsTable();
  });
  $('filter-missing-only').addEventListener('change', (e) => {
    state.table.missingOnly = e.target.checked;
    state.table.page = 1;
    renderReadingsTable();
  });
  $('page-size').addEventListener('change', (e) => {
    state.table.pageSize = Number(e.target.value) || 50;
    state.table.page = 1;
    renderReadingsTable();
  });
  $('page-first').addEventListener('click', () => { state.table.page = 1; renderReadingsTable(); });
  $('page-prev').addEventListener('click', () => { state.table.page--; renderReadingsTable(); });
  $('page-next').addEventListener('click', () => { state.table.page++; renderReadingsTable(); });
  $('page-last').addEventListener('click', () => { state.table.page = 999999; renderReadingsTable(); });

  wireSortableTable('readings-table', 'readings-sort-status', (col, dir) => {
    state.table.sortCol = col;
    state.table.sortDir = dir;
    state.table.page = 1;
    renderReadingsTable();
  });

  wireSortableTable('summary-table', 'summary-sort-status', (col, dir) => {
    state.summarySort.col = col;
    state.summarySort.dir = dir;
    renderSummaryTable();
  });

  // Exportações CSV
  const getDelim = () => $('csv-delimiter').value || ';';
  $('btn-export-filtered').addEventListener('click', () => {
    const rows = sortReadingsRows(getTableFilteredRows());
    if (!rows.length) return showToast('Nenhuma leitura filtrada para exportar.', 'error');
    const stamp = `${state.filterFrom || 'inicio'}_a_${state.filterTo || 'fim'}`;
    triggerDownload(buildReadingsCSV(rows, getDelim()), `datalogger_ufpel_filtrado_${stamp}.csv`);
    showToast(`Exportadas ${rows.length} leitura(s) filtrada(s).`, 'success', 3000);
  });
  $('btn-export-all').addEventListener('click', () => {
    if (!state.rawReadings.length) return showToast('Nenhuma leitura carregada.', 'error');
    triggerDownload(buildReadingsCSV(state.rawReadings, getDelim()), 'datalogger_ufpel_completo.csv');
    showToast(`Exportadas ${state.rawReadings.length} leitura(s) completa(s).`, 'success', 3000);
  });
  $('btn-export-summary').addEventListener('click', () => {
    if (!state.summaryRows.length) return showToast('Nenhum resumo diário disponível.', 'error');
    triggerDownload(buildSummaryCSV(state.summaryRows, getDelim()), 'datalogger_ufpel_resumo_diario.csv');
    showToast('Resumo diário exportado em CSV.', 'success', 3000);
  });

  // Formulário Google Sheets ao vivo
  $('sheets-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const appsUrl = $('input-apps-script-url').value.trim();
    const csvUrl = $('input-csv-url').value.trim();
    const days = Number($('input-fetch-days').value) || 7;
    const autoSec = Number($('input-auto-refresh').value) || 0;

    state.settings.appsScriptUrl = appsUrl;
    state.settings.csvUrl = csvUrl;
    state.settings.fetchDays = days;
    state.settings.autoRefreshSec = autoSec;
    saveSettings();

    if (!appsUrl && !csvUrl) {
      showToast('Informe a URL do Web App Apps Script ou a URL CSV publicada.', 'error');
      return;
    }

    try {
      if (appsUrl) {
        await fetchFromAppsScript(appsUrl, days);
      } else {
        await fetchFromCsvUrl(csvUrl);
      }
    } catch (err) {
      showToast(err.message || 'Não foi possível conectar à planilha.', 'error', 9000);
    }
  });

  $('btn-load-demo').addEventListener('click', () => {
    loadDemoData();
    showToast('Dados de demonstração carregados.', 'success', 3000);
  });

  $('btn-clear-settings').addEventListener('click', () => {
    state.settings.appsScriptUrl = '';
    state.settings.csvUrl = '';
    $('input-apps-script-url').value = '';
    $('input-csv-url').value = '';
    try { localStorage.removeItem(SITE_CONFIG.STORAGE_KEY); } catch {}
    showToast('URLs salvas removidas deste navegador.', 'success', 3000);
  });
}

async function boot() {
  syncThemeControls();
  loadSettings();
  initCharts();
  initTabs();
  initTablistFadeFallback();
  bindEvents();

  // Se houver URL configurada (no config.js ou localStorage), tenta carregar ao vivo
  if (state.settings.appsScriptUrl) {
    try {
      await fetchFromAppsScript(state.settings.appsScriptUrl, state.settings.fetchDays, { silent: true });
      return;
    } catch (err) {
      showToast(`Falha ao conectar no Google Sheets (${err.message}). Exibindo demonstração.`, 'error', 8000);
    }
  } else if (state.settings.csvUrl) {
    try {
      await fetchFromCsvUrl(state.settings.csvUrl, { silent: true });
      return;
    } catch (err) {
      showToast(`Falha ao carregar CSV online (${err.message}). Exibindo demonstração.`, 'error', 8000);
    }
  }

  loadDemoData();
}

boot();
