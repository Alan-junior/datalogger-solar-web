// ============================================================================
// Parser de CSV da Planilha, Normalização, Resumo Diário e Exportação CSV
// ============================================================================

import { SENSOR_KEYS } from './config.js';

function stripAccents(str) {
  return String(str || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');
}

function normalizeHeader(raw) {
  return stripAccents(raw)
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

const HEADER_ALIASES = {
  data: 'data',
  date: 'data',
  dia: 'data',
  hora: 'hora',
  time: 'hora',
  horario: 'hora',
  par_1: 'par_1',
  par1: 'par_1',
  zts300_par_1: 'par_1',
  par_2: 'par_2',
  par2: 'par_2',
  zts300_par_2: 'par_2',
  par_3: 'par_3',
  par3: 'par_3',
  zts300_par_3: 'par_3',
  par_4: 'par_4',
  par4: 'par_4',
  zts300_par_4: 'par_4',
  par_5: 'par_5',
  par5: 'par_5',
  zts300_par_5: 'par_5',
  sht_temp_1: 'sht_temp_1',
  sht45_1_temp: 'sht_temp_1',
  temp_ar_1: 'sht_temp_1',
  sht_umidade_1: 'sht_rh_1',
  sht_rh_1: 'sht_rh_1',
  umidade_1: 'sht_rh_1',
  sht_temp_2: 'sht_temp_2',
  sht45_2_temp: 'sht_temp_2',
  temp_ar_2: 'sht_temp_2',
  sht_umidade_2: 'sht_rh_2',
  sht_rh_2: 'sht_rh_2',
  umidade_2: 'sht_rh_2',
  ds_temp_1: 'ds_temp_1',
  ds18b20_1: 'ds_temp_1',
  temp_painel_1: 'ds_temp_1',
  ds_temp_2: 'ds_temp_2',
  ds18b20_2: 'ds_temp_2',
  temp_painel_2: 'ds_temp_2',
  // Colunas de Resumo_Diario
  amostras: 'amostras',
  par_pico_max: 'par_pico',
  par_pico: 'par_pico',
  hora_do_pico_solar: 'hora_pico',
  hora_pico: 'hora_pico',
  dli_medio: 'dli',
  dli: 'dli',
  temp_ar_media: 'temp_ar_media',
  temp_ar_max: 'temp_ar_max',
  umidade_media: 'umidade_media',
  temp_painel_media: 'temp_painel_media',
  temp_painel_max: 'temp_painel_max',
  delta_t_max_painel_ar: 'delta_t_max',
  delta_t_max: 'delta_t_max',
};

function mapHeader(raw) {
  const norm = normalizeHeader(raw);
  return HEADER_ALIASES[norm] || null;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function parseNumber(val) {
  if (val === null || val === undefined || val === '' || val === '-') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  let s = String(val).trim();
  if (!s) return null;
  // Trata formatos brasileiros e internacionais (ex.: "1.234,56" ou "26,45" ou "26.45")
  const hasComma = s.includes(',');
  const hasDot = s.includes('.');
  if (hasComma && hasDot) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    s = s.replace(',', '.');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function excelSerialToDate(serial) {
  // Base Excel 1899-12-30 (compensa bug de 1900)
  const utcDays = Math.floor(serial - 25569);
  const utcValue = utcDays * 86400;
  const dateInfo = new Date(utcValue * 1000);
  const fractionalDay = serial - Math.floor(serial) + 1e-7;
  let totalSeconds = Math.floor(86400 * fractionalDay);
  const secs = totalSeconds % 60;
  totalSeconds -= secs;
  const hours = Math.floor(totalSeconds / 3600);
  const mins = Math.floor(totalSeconds / 60) % 60;
  return {
    date: `${dateInfo.getUTCFullYear()}-${pad2(dateInfo.getUTCMonth() + 1)}-${pad2(dateInfo.getUTCDate())}`,
    time: `${pad2(hours)}:${pad2(mins)}:${pad2(secs)}`,
  };
}

export function normalizeDate(val) {
  if (val === null || val === undefined || val === '') return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return `${val.getFullYear()}-${pad2(val.getMonth() + 1)}-${pad2(val.getDate())}`;
  }
  if (typeof val === 'number' && val > 25000 && val < 80000) {
    return excelSerialToDate(val).date;
  }
  const s = String(val).trim();
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`;
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (m) return `${m[3]}-${pad2(m[2])}-${pad2(m[1])}`;
  return '';
}

export function normalizeTime(val) {
  if (val === null || val === undefined || val === '') return '00:00:00';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return `${pad2(val.getHours())}:${pad2(val.getMinutes())}:${pad2(val.getSeconds())}`;
  }
  if (typeof val === 'number' && val >= 0 && val < 1) {
    let totalSec = Math.round(val * 86400);
    totalSec = ((totalSec % 86400) + 86400) % 86400;
    const hh = Math.floor(totalSec / 3600);
    const mm = Math.floor((totalSec % 3600) / 60);
    const ss = totalSec % 60;
    return `${pad2(hh)}:${pad2(mm)}:${pad2(ss)}`;
  }
  const s = String(val).trim();
  const m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (m) return `${pad2(m[1])}:${pad2(m[2])}:${pad2(m[3] || 0)}`;
  return '00:00:00';
}

export function normalizeReadingObject(raw) {
  const data = normalizeDate(raw.data);
  if (!data) return null;
  const hora = normalizeTime(raw.hora);
  const ts = Date.parse(`${data}T${hora}`);
  const item = {
    data,
    hora,
    timestamp: Number.isFinite(ts) ? ts : 0,
  };
  let hasAnySensor = false;
  for (const key of SENSOR_KEYS) {
    const n = parseNumber(raw[key]);
    item[key] = n !== null ? Number(n.toFixed(2)) : null;
    if (n !== null) hasAnySensor = true;
  }
  return hasAnySensor ? item : item;
}

export function deduplicateAndSort(readings) {
  const map = new Map();
  for (const r of readings) {
    if (!r || !r.data) continue;
    const key = `${r.data} ${r.hora}`;
    map.set(key, r);
  }
  const arr = Array.from(map.values());
  arr.sort((a, b) => a.timestamp - b.timestamp || a.data.localeCompare(b.data) || a.hora.localeCompare(b.hora));
  return arr;
}

export function detectDelimiter(text) {
  const firstLines = text.split(/\r?\n/, 5).filter((l) => l.trim().length > 0);
  const sample = firstLines.join('\n');
  const counts = {
    ';': (sample.match(/;/g) || []).length,
    ',': (sample.match(/,/g) || []).length,
    '\t': (sample.match(/\t/g) || []).length,
  };
  if (counts[';'] >= counts[','] && counts[';'] >= counts['\t'] && counts[';'] > 0) return ';';
  if (counts['\t'] > counts[',']) return '\t';
  return ',';
}

// Parser RFC 4180 completo (suporta campos entre aspas e quebras de linha escapadas)
export function parseCSVRows(text, delimiter) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const delim = delimiter || detectDelimiter(clean);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

export function rowsToReadings(matrix, fallbackDate = '') {
  if (!Array.isArray(matrix) || matrix.length < 2) return [];
  const headerIdx = matrix.findIndex((r) => r.some((cell) => {
    const mapped = mapHeader(cell);
    return mapped === 'data' || mapped === 'par_1' || mapped === 'sht_temp_1';
  }));
  if (headerIdx === -1) return [];

  const colMap = matrix[headerIdx].map(mapHeader);
  const hasSensorCol = colMap.some((k) => k && SENSOR_KEYS.includes(k));
  if (!hasSensorCol) return [];

  const results = [];
  for (let i = headerIdx + 1; i < matrix.length; i++) {
    const row = matrix[i];
    const obj = {};
    for (let c = 0; c < colMap.length; c++) {
      const key = colMap[c];
      if (!key) continue;
      if (key === 'data' || key === 'hora' || SENSOR_KEYS.includes(key)) {
        obj[key] = row[c];
      }
    }
    if (!obj.data && fallbackDate) obj.data = fallbackDate;
    const norm = normalizeReadingObject(obj);
    if (norm) results.push(norm);
  }
  return results;
}

export function rowsToSummary(matrix) {
  if (!Array.isArray(matrix) || matrix.length < 2) return [];
  const colMap = matrix[0].map(mapHeader);
  const out = [];
  for (let i = 1; i < matrix.length; i++) {
    const row = matrix[i];
    const obj = {};
    for (let c = 0; c < colMap.length; c++) {
      const key = colMap[c];
      if (key) obj[key] = row[c];
    }
    const data = normalizeDate(obj.data);
    if (!data) continue;
    out.push({
      data,
      amostras: parseNumber(obj.amostras),
      par_pico: parseNumber(obj.par_pico),
      hora_pico: obj.hora_pico ? normalizeTime(obj.hora_pico) : '-',
      dli: parseNumber(obj.dli),
      temp_ar_media: parseNumber(obj.temp_ar_media),
      temp_ar_max: parseNumber(obj.temp_ar_max),
      umidade_media: parseNumber(obj.umidade_media),
      temp_painel_media: parseNumber(obj.temp_painel_media),
      temp_painel_max: parseNumber(obj.temp_painel_max),
      delta_t_max: parseNumber(obj.delta_t_max),
    });
  }
  return out.sort((a, b) => a.data.localeCompare(b.data));
}

export function parseCSVText(text) {
  const matrix = parseCSVRows(text);
  const readings = deduplicateAndSort(rowsToReadings(matrix));
  if (readings.length > 0) {
    return { readings, summary: [], kind: 'readings' };
  }
  const summary = rowsToSummary(matrix);
  if (summary.length > 0) {
    return { readings: [], summary, kind: 'summary' };
  }
  return { readings: [], summary: [], kind: 'unknown' };
}

// Calcula métricas diárias diretamente das leituras (usa dt real entre amostras, limitado a 1h)
export function computeDailySummary(readings) {
  const byDay = new Map();
  for (const r of readings) {
    if (!r.data) continue;
    if (!byDay.has(r.data)) byDay.set(r.data, []);
    byDay.get(r.data).push(r);
  }

  const days = Array.from(byDay.keys()).sort();
  const summary = [];

  for (const day of days) {
    const list = byDay.get(day).slice().sort((a, b) => a.timestamp - b.timestamp);
    // Estima o intervalo típico do dia via mediana das diferenças positivas
    const diffs = [];
    for (let i = 1; i < list.length; i++) {
      const dt = (list[i].timestamp - list[i - 1].timestamp) / 1000;
      if (dt >= 5 && dt <= 3600) diffs.push(dt);
    }
    diffs.sort((a, b) => a - b);
    const defaultDt = diffs.length > 0 ? diffs[Math.floor(diffs.length / 2)] : 60;

    let parMax = -Infinity;
    let horaPico = '-';
    let dliAccum = 0;
    let parCount = 0;

    let sumAir = 0, cntAir = 0, maxAir = -Infinity;
    let sumRh = 0, cntRh = 0;
    let sumPanel = 0, cntPanel = 0, maxPanel = -Infinity;
    let maxDelta = -Infinity;

    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      let dt = defaultDt;
      if (i > 0) {
        const rawDt = (r.timestamp - list[i - 1].timestamp) / 1000;
        if (rawDt >= 5 && rawDt <= 3600) dt = rawDt;
      }

      const pars = [];
      for (const k of ['par_1', 'par_2', 'par_3', 'par_4', 'par_5']) {
        const v = r[k];
        if (v !== null && v !== undefined) {
          pars.push(v);
          if (v > parMax) {
            parMax = v;
            horaPico = r.hora;
          }
        }
      }
      if (pars.length > 0) {
        const meanPar = pars.reduce((a, b) => a + b, 0) / pars.length;
        dliAccum += meanPar * dt;
        parCount++;
      }

      const airs = [];
      for (const k of ['sht_temp_1', 'sht_temp_2']) {
        const v = r[k];
        if (v !== null && v !== undefined) {
          airs.push(v);
          sumAir += v;
          cntAir++;
          if (v > maxAir) maxAir = v;
        }
      }
      for (const k of ['sht_rh_1', 'sht_rh_2']) {
        const v = r[k];
        if (v !== null && v !== undefined) {
          sumRh += v;
          cntRh++;
        }
      }

      const panels = [];
      for (const k of ['ds_temp_1', 'ds_temp_2']) {
        const v = r[k];
        if (v !== null && v !== undefined) {
          panels.push(v);
          sumPanel += v;
          cntPanel++;
          if (v > maxPanel) maxPanel = v;
        }
      }

      if (airs.length > 0 && panels.length > 0) {
        const meanAir = airs.reduce((a, b) => a + b, 0) / airs.length;
        const meanPanel = panels.reduce((a, b) => a + b, 0) / panels.length;
        const delta = meanPanel - meanAir;
        if (delta > maxDelta) maxDelta = delta;
      }
    }

    summary.push({
      data: day,
      amostras: list.length,
      par_pico: parCount > 0 && Number.isFinite(parMax) ? Number(parMax.toFixed(1)) : null,
      hora_pico: horaPico,
      dli: parCount > 0 ? Number((dliAccum / 1_000_000).toFixed(3)) : null,
      temp_ar_media: cntAir > 0 ? Number((sumAir / cntAir).toFixed(2)) : null,
      temp_ar_max: Number.isFinite(maxAir) ? Number(maxAir.toFixed(2)) : null,
      umidade_media: cntRh > 0 ? Number((sumRh / cntRh).toFixed(1)) : null,
      temp_painel_media: cntPanel > 0 ? Number((sumPanel / cntPanel).toFixed(2)) : null,
      temp_painel_max: Number.isFinite(maxPanel) ? Number(maxPanel.toFixed(2)) : null,
      delta_t_max: Number.isFinite(maxDelta) ? Number(maxDelta.toFixed(2)) : null,
    });
  }

  return summary;
}

// Proteção contra CSV/Formula Injection em células textuais sem corromper números negativos
function escapeCsvCell(value, delimiter) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    return delimiter === ';' ? String(value).replace('.', ',') : String(value);
  }
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(?:[.,]\d+)?$/.test(text.trim())) {
    text = `'${text}`;
  }
  if (text.includes(delimiter) || text.includes('"') || text.includes('\n') || text.includes('\r')) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildReadingsCSV(readings, delimiter = ';') {
  const headers = ['data', 'hora', ...SENSOR_KEYS];
  const lines = [headers.join(delimiter)];
  for (const r of readings) {
    lines.push(headers.map((h) => escapeCsvCell(r[h], delimiter)).join(delimiter));
  }
  return '\uFEFF' + lines.join('\r\n');
}

export function buildSummaryCSV(summary, delimiter = ';') {
  const headers = [
    'data',
    'amostras',
    'par_pico_umol_m2_s',
    'hora_pico',
    'dli_mol_m2_dia',
    'temp_ar_media_c',
    'temp_ar_max_c',
    'umidade_media_pct',
    'temp_painel_media_c',
    'temp_painel_max_c',
    'delta_t_max_c',
  ];
  const keys = [
    'data',
    'amostras',
    'par_pico',
    'hora_pico',
    'dli',
    'temp_ar_media',
    'temp_ar_max',
    'umidade_media',
    'temp_painel_media',
    'temp_painel_max',
    'delta_t_max',
  ];
  const lines = [headers.join(delimiter)];
  for (const row of summary) {
    lines.push(keys.map((k) => escapeCsvCell(row[k], delimiter)).join(delimiter));
  }
  return '\uFEFF' + lines.join('\r\n');
}

export function triggerDownload(content, filename, mimeType = 'text/csv;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
