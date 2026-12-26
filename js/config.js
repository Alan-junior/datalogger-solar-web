// ============================================================================
// Configuração do Dashboard Público · Datalogger Solar UFPel
// ============================================================================
// Após publicar o arquivo apps_script/apps_script_public_api.gs como Web App
// SOMENTE LEITURA no Google Apps Script, você pode colar a URL pública abaixo
// para que todo visitante do GitHub Pages já veja os dados ao vivo.
// ATENÇÃO: NUNCA coloque aqui a URL de produção da Orange Pi (com doPost/Config).

export const SITE_CONFIG = {
  // Ex.: 'https://script.google.com/macros/s/SUA_IMPLANTACAO_SOMENTE_LEITURA/exec'
  DEFAULT_APPS_SCRIPT_URL: '',
  // Alternativa: URL de planilha/aba publicada como CSV no Google Sheets
  DEFAULT_CSV_URL: '',
  // Intervalo padrão (segundos) para atualização automática quando conectado ao vivo
  AUTO_REFRESH_SECONDS: 60,
  // Quantidade inicial de dias carregados no modo Apps Script
  DEFAULT_DAYS: 7,
  // Limite máximo de linhas em memória para manter performance fluida no navegador
  MAX_READINGS_MEMORY: 25000,
  TIMEZONE_LABEL: 'America/Sao_Paulo (UTC−3)',
  STORAGE_KEY: 'ufpel_solar_dashboard_settings_v1',
};

export const SENSORS = [
  {
    key: 'par_1',
    label: 'ZTS300 PAR 1',
    short: 'PAR 1',
    unit: 'µmol/m²/s',
    group: 'par',
    groupLabel: 'Radiação PAR',
    decimals: 0,
    colorLight: '#176b50',
    colorDark: '#39b88a',
  },
  {
    key: 'par_2',
    label: 'ZTS300 PAR 2',
    short: 'PAR 2',
    unit: 'µmol/m²/s',
    group: 'par',
    groupLabel: 'Radiação PAR',
    decimals: 0,
    colorLight: '#b8681f',
    colorDark: '#f09f54',
  },
  {
    key: 'par_3',
    label: 'ZTS300 PAR 3',
    short: 'PAR 3',
    unit: 'µmol/m²/s',
    group: 'par',
    groupLabel: 'Radiação PAR',
    decimals: 0,
    colorLight: '#286aa0',
    colorDark: '#6cb2ec',
  },
  {
    key: 'par_4',
    label: 'ZTS300 PAR 4',
    short: 'PAR 4',
    unit: 'µmol/m²/s',
    group: 'par',
    groupLabel: 'Radiação PAR',
    decimals: 0,
    colorLight: '#8e4585',
    colorDark: '#d88ed0',
  },
  {
    key: 'par_5',
    label: 'ZTS300 PAR 5',
    short: 'PAR 5',
    unit: 'µmol/m²/s',
    group: 'par',
    groupLabel: 'Radiação PAR',
    decimals: 0,
    colorLight: '#7b6c1d',
    colorDark: '#dfd06f',
  },
  {
    key: 'sht_temp_1',
    label: 'SHT45 1 · Temp. Ar',
    short: 'Temp. Ar 1',
    unit: '°C',
    group: 'temp_air',
    groupLabel: 'Ambiente (SHT45)',
    decimals: 2,
    colorLight: '#2471a3',
    colorDark: '#63b3ed',
  },
  {
    key: 'sht_rh_1',
    label: 'SHT45 1 · Umidade',
    short: 'Umidade 1',
    unit: '%RH',
    group: 'humidity',
    groupLabel: 'Ambiente (SHT45)',
    decimals: 1,
    colorLight: '#0f766e',
    colorDark: '#4fd1c5',
  },
  {
    key: 'sht_temp_2',
    label: 'SHT45 2 · Temp. Ar',
    short: 'Temp. Ar 2',
    unit: '°C',
    group: 'temp_air',
    groupLabel: 'Ambiente (SHT45)',
    decimals: 2,
    colorLight: '#1d4ed8',
    colorDark: '#93c5fd',
  },
  {
    key: 'sht_rh_2',
    label: 'SHT45 2 · Umidade',
    short: 'Umidade 2',
    unit: '%RH',
    group: 'humidity',
    groupLabel: 'Ambiente (SHT45)',
    decimals: 1,
    colorLight: '#0369a1',
    colorDark: '#38bdf8',
  },
  {
    key: 'ds_temp_1',
    label: 'DS18B20 1 · Painel',
    short: 'Painel 1',
    unit: '°C',
    group: 'temp_panel',
    groupLabel: 'Painel Solar (DS18B20)',
    decimals: 2,
    colorLight: '#b9382c',
    colorDark: '#f87171',
  },
  {
    key: 'ds_temp_2',
    label: 'DS18B20 2 · Painel',
    short: 'Painel 2',
    unit: '°C',
    group: 'temp_panel',
    groupLabel: 'Painel Solar (DS18B20)',
    decimals: 2,
    colorLight: '#c2410c',
    colorDark: '#fb923c',
  },
];

export const SENSOR_MAP = Object.fromEntries(SENSORS.map((s) => [s.key, s]));
export const SENSOR_KEYS = SENSORS.map((s) => s.key);
