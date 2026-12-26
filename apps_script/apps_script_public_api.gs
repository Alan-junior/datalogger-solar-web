// ============================================================================
// GOOGLE APPS SCRIPT - API PÚBLICA SOMENTE LEITURA (GITHUB PAGES)
// Datalogger de Radiação Solar · UFPel
// ============================================================================
// IMPORTANTE (SEGURANÇA):
// - Implante este arquivo como um NOVO Web App SEPARADO do script de produção
//   usado pela Orange Pi (google_apps_script.gs).
// - Ele NÃO expõe nem altera as abas "Config" ou "Reles", e NÃO retorna IPs,
//   Tailscale, MAC wlan0, login UFPel ou comandos remotos.
// - No repositório público do GitHub, mantenha SPREADSHEET_ID como placeholder;
//   preencha o ID real apenas dentro do editor do Google Apps Script.
// ============================================================================

var SPREADSHEET_ID = 'COLE_AQUI_O_ID_DA_SUA_PLANILHA';
var TIMEZONE = 'America/Sao_Paulo';
var NOME_ABA_RESUMO = 'Resumo_Diario';
var ABAS_BLOQUEADAS = { 'config': true, 'reles': true };

var CACHE_TTL_SEG = 60; // Cache curto para evitar estourar cotas em acessos públicos
var MAX_ROWS_RESPONSE = 10000;
var MAX_SHEETS_BUNDLE = 14;

var CAMPOS_SENSORES = [
  'par_1', 'par_2', 'par_3', 'par_4', 'par_5',
  'sht_temp_1', 'sht_rh_1', 'sht_temp_2', 'sht_rh_2',
  'ds_temp_1', 'ds_temp_2'
];

// Mapeia cabeçalhos da planilha para chaves padronizadas
var MAPA_CABECALHOS = {
  'data': 'data',
  'hora': 'hora',
  'par_1 (umol/m2/s)': 'par_1', 'par_1': 'par_1',
  'par_2 (umol/m2/s)': 'par_2', 'par_2': 'par_2',
  'par_3 (umol/m2/s)': 'par_3', 'par_3': 'par_3',
  'par_4 (umol/m2/s)': 'par_4', 'par_4': 'par_4',
  'par_5 (umol/m2/s)': 'par_5', 'par_5': 'par_5',
  'sht_temp_1 (c)': 'sht_temp_1', 'sht_temp_1': 'sht_temp_1',
  'sht_umidade_1 (%)': 'sht_rh_1', 'sht_rh_1': 'sht_rh_1',
  'sht_temp_2 (c)': 'sht_temp_2', 'sht_temp_2': 'sht_temp_2',
  'sht_umidade_2 (%)': 'sht_rh_2', 'sht_rh_2': 'sht_rh_2',
  'ds_temp_1 (c)': 'ds_temp_1', 'ds_temp_1': 'ds_temp_1',
  'ds_temp_2 (c)': 'ds_temp_2', 'ds_temp_2': 'ds_temp_2'
};

function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var action = String(params.action || 'bundle').toLowerCase().trim();
    var sheetParam = String(params.sheet || '').trim();
    var fromParam = normalizarDataParam(params.from);
    var toParam = normalizarDataParam(params.to);
    var daysParam = Math.min(Math.max(parseInt(params.days || '7', 10) || 7, 1), 90);
    var limitParam = Math.min(Math.max(parseInt(params.limit || '5000', 10) || 5000, 1), MAX_ROWS_RESPONSE);

    var cacheKey = 'pubapi_v1_' + [action, sheetParam, fromParam, toParam, daysParam, limitParam].join('|');
    var cache = CacheService.getScriptCache();
    var cached = cache.get(cacheKey);
    if (cached) {
      return respostaJSONTexto(cached);
    }

    var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    var payload;

    if (action === 'manifest') {
      payload = montarManifest(ss);
    } else if (action === 'summary') {
      payload = {
        status: 'ok',
        generated_at: Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss'),
        summary: lerResumoDiario(ss)
      };
    } else if (action === 'data') {
      payload = lerDados(ss, sheetParam, fromParam, toParam, limitParam);
    } else if (action === 'latest') {
      payload = lerUltimaLeitura(ss);
    } else {
      // bundle padrão: manifesto + resumo + últimos N dias de leituras
      payload = montarBundle(ss, fromParam, toParam, daysParam, limitParam);
    }

    var jsonStr = JSON.stringify(payload);
    // CacheService aceita até 100 KB por chave
    if (jsonStr.length < 95000) {
      cache.put(cacheKey, jsonStr, CACHE_TTL_SEG);
    }
    return respostaJSONTexto(jsonStr);
  } catch (err) {
    return respostaJSON({ status: 'error', message: 'Falha ao ler dados da planilha.' });
  }
}

// Rejeita explicitamente requisições POST (API estritamente somente leitura)
function doPost() {
  return respostaJSON({ status: 'error', message: 'Endpoint somente leitura.' });
}

function listarAbasDeDados(ss) {
  var sheets = ss.getSheets();
  var result = [];
  for (var i = 0; i < sheets.length; i++) {
    var name = sheets[i].getName();
    var low = name.toLowerCase().trim();
    if (ABAS_BLOQUEADAS[low] || name === NOME_ABA_RESUMO) continue;
    var rows = Math.max(sheets[i].getLastRow() - 1, 0);
    if (rows <= 0) continue;
    var isDaily = /^\d{4}-\d{2}-\d{2}$/.test(name);
    var isMonthly = /^\d{4}-\d{2}$/.test(name);
    if (isDaily || isMonthly || low === 'dados') {
      result.push({ name: name, rows: rows, type: isDaily ? 'daily' : (isMonthly ? 'monthly' : 'single') });
    }
  }
  result.sort(function (a, b) {
    return b.name.localeCompare(a.name); // Mais recente primeiro
  });
  return result;
}

function montarManifest(ss) {
  var dataSheets = listarAbasDeDados(ss);
  var resumoSheet = ss.getSheetByName(NOME_ABA_RESUMO);
  return {
    status: 'ok',
    service: 'Datalogger Solar UFPel - Public Read-Only API',
    timezone: TIMEZONE,
    generated_at: Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss'),
    sheets: dataSheets,
    has_summary: !!resumoSheet
  };
}

function montarBundle(ss, fromParam, toParam, daysParam, limitParam) {
  var manifest = montarManifest(ss);
  var selectedSheets = [];

  if (fromParam || toParam) {
    for (var i = 0; i < manifest.sheets.length; i++) {
      var shInfo = manifest.sheets[i];
      if (shInfo.type === 'daily') {
        if (fromParam && shInfo.name < fromParam) continue;
        if (toParam && shInfo.name > toParam) continue;
      } else if (shInfo.type === 'monthly') {
        var fMonth = fromParam ? fromParam.slice(0, 7) : '';
        var tMonth = toParam ? toParam.slice(0, 7) : '';
        if (fMonth && shInfo.name < fMonth) continue;
        if (tMonth && shInfo.name > tMonth) continue;
      }
      selectedSheets.push(shInfo.name);
      if (selectedSheets.length >= MAX_SHEETS_BUNDLE) break;
    }
  } else {
    var cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - (daysParam - 1));
    var cutoffStr = Utilities.formatDate(cutoff, TIMEZONE, 'yyyy-MM-dd');
    fromParam = cutoffStr;

    for (var j = 0; j < manifest.sheets.length; j++) {
      var s = manifest.sheets[j];
      if (s.type === 'daily' && s.name < cutoffStr) continue;
      selectedSheets.push(s.name);
      if (selectedSheets.length >= MAX_SHEETS_BUNDLE) break;
    }
    // Se não houver abas dentro do intervalo, traz a aba mais recente disponível
    if (selectedSheets.length === 0 && manifest.sheets.length > 0) {
      selectedSheets.push(manifest.sheets[0].name);
      fromParam = '';
    }
  }

  var readings = [];
  for (var k = 0; k < selectedSheets.length; k++) {
    var sheet = ss.getSheetByName(selectedSheets[k]);
    if (!sheet) continue;
    var rows = extrairLeiturasDaAba(sheet, fromParam, toParam);
    for (var r = 0; r < rows.length; r++) {
      readings.push(rows[r]);
    }
  }

  readings.sort(function (a, b) {
    var ka = a.data + ' ' + a.hora;
    var kb = b.data + ' ' + b.hora;
    return ka.localeCompare(kb);
  });

  if (readings.length > limitParam) {
    readings = readings.slice(readings.length - limitParam);
  }

  return {
    status: 'ok',
    service: manifest.service,
    timezone: TIMEZONE,
    generated_at: manifest.generated_at,
    sheets: manifest.sheets,
    loaded_sheets: selectedSheets,
    readings: readings,
    summary: lerResumoDiario(ss)
  };
}

function lerDados(ss, sheetParam, fromParam, toParam, limitParam) {
  var manifest = montarManifest(ss);
  var targetNames = [];

  if (sheetParam) {
    var low = sheetParam.toLowerCase();
    if (ABAS_BLOQUEADAS[low] || sheetParam === NOME_ABA_RESUMO) {
      return { status: 'error', message: 'Aba não permitida.' };
    }
    var allowed = manifest.sheets.some(function (s) { return s.name === sheetParam; });
    if (!allowed) {
      return { status: 'error', message: 'Aba não encontrada.' };
    }
    targetNames.push(sheetParam);
  } else {
    for (var i = 0; i < manifest.sheets.length && targetNames.length < MAX_SHEETS_BUNDLE; i++) {
      var sh = manifest.sheets[i];
      if (sh.type === 'daily') {
        if (fromParam && sh.name < fromParam) continue;
        if (toParam && sh.name > toParam) continue;
      }
      targetNames.push(sh.name);
    }
  }

  var readings = [];
  for (var k = 0; k < targetNames.length; k++) {
    var sheet = ss.getSheetByName(targetNames[k]);
    if (!sheet) continue;
    var rows = extrairLeiturasDaAba(sheet, fromParam, toParam);
    for (var r = 0; r < rows.length; r++) readings.push(rows[r]);
  }

  readings.sort(function (a, b) {
    return (a.data + ' ' + a.hora).localeCompare(b.data + ' ' + b.hora);
  });
  if (readings.length > limitParam) {
    readings = readings.slice(readings.length - limitParam);
  }

  return {
    status: 'ok',
    generated_at: Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss'),
    loaded_sheets: targetNames,
    count: readings.length,
    readings: readings
  };
}

function lerUltimaLeitura(ss) {
  var sheets = listarAbasDeDados(ss);
  if (sheets.length === 0) {
    return { status: 'ok', latest: null };
  }
  var sheet = ss.getSheetByName(sheets[0].name);
  var rows = extrairLeiturasDaAba(sheet, '', '');
  var latest = rows.length > 0 ? rows[rows.length - 1] : null;
  return {
    status: 'ok',
    generated_at: Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss'),
    sheet: sheets[0].name,
    latest: latest
  };
}

function extrairLeiturasDaAba(sheet, fromParam, toParam) {
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 2) return [];

  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = values[0];
  var colMap = [];

  for (var c = 0; c < headers.length; c++) {
    var norm = String(headers[c] || '').toLowerCase().trim();
    colMap.push(MAPA_CABECALHOS[norm] || null);
  }

  var out = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var obj = {};
    for (var col = 0; col < colMap.length; col++) {
      var key = colMap[col];
      if (!key) continue;
      var val = row[col];
      if (key === 'data') {
        obj.data = formatarDataCelula(val);
      } else if (key === 'hora') {
        obj.hora = formatarHoraCelula(val);
      } else {
        if (val === '' || val === null || val === undefined) {
          obj[key] = null;
        } else {
          var num = typeof val === 'number' ? val : parseFloat(String(val).replace(',', '.'));
          obj[key] = isNaN(num) ? null : Number(num.toFixed(2));
        }
      }
    }
    if (!obj.data) continue;
    if (fromParam && obj.data < fromParam) continue;
    if (toParam && obj.data > toParam) continue;
    if (!obj.hora) obj.hora = '00:00:00';
    for (var s = 0; s < CAMPOS_SENSORES.length; s++) {
      if (!(CAMPOS_SENSORES[s] in obj)) obj[CAMPOS_SENSORES[s]] = null;
    }
    out.push(obj);
  }
  return out;
}

function lerResumoDiario(ss) {
  var sheet = ss.getSheetByName(NOME_ABA_RESUMO);
  if (!sheet || sheet.getLastRow() < 2) return [];

  var lastRow = sheet.getLastRow();
  var lastCol = Math.min(sheet.getLastColumn(), 11);
  var values = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  var out = [];

  for (var i = 0; i < values.length; i++) {
    var r = values[i];
    var dataStr = formatarDataCelula(r[0]);
    if (!dataStr) continue;
    out.push({
      data: dataStr,
      amostras: paraNumero(r[1]),
      par_pico: paraNumero(r[2]),
      hora_pico: formatarHoraCelula(r[3]) || '-',
      dli: paraNumero(r[4]),
      temp_ar_media: paraNumero(r[5]),
      temp_ar_max: paraNumero(r[6]),
      umidade_media: paraNumero(r[7]),
      temp_painel_media: paraNumero(r[8]),
      temp_painel_max: paraNumero(r[9]),
      delta_t_max: paraNumero(r[10])
    });
  }

  out.sort(function (a, b) {
    return a.data.localeCompare(b.data);
  });
  return out;
}

function formatarDataCelula(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, TIMEZONE, 'yyyy-MM-dd');
  }
  var s = String(val || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  var m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return m[3] + '-' + m[2] + '-' + m[1];
  return '';
}

function formatarHoraCelula(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, TIMEZONE, 'HH:mm:ss');
  }
  var s = String(val || '').trim();
  if (/^\d{1,2}:\d{2}(:\d{2})?/.test(s)) {
    var parts = s.split(':');
    var hh = ('0' + parts[0]).slice(-2);
    var mm = ('0' + parts[1]).slice(-2);
    var ss = parts[2] ? ('0' + parts[2].slice(0, 2)).slice(-2) : '00';
    return hh + ':' + mm + ':' + ss;
  }
  return s === '-' ? '-' : '';
}

function normalizarDataParam(val) {
  var s = String(val || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function paraNumero(val) {
  if (val === '' || val === null || val === undefined || val === '-') return null;
  var n = typeof val === 'number' ? val : parseFloat(String(val).replace(',', '.'));
  return isNaN(n) ? null : n;
}

function respostaJSON(obj) {
  return respostaJSONTexto(JSON.stringify(obj));
}

function respostaJSONTexto(str) {
  return ContentService.createTextOutput(str)
    .setMimeType(ContentService.MimeType.JSON);
}
