// ============================================================================
// Gerador Determinístico de Dados de Demonstração (5 dias)
// Usado exclusivamente quando nenhuma planilha/arquivo real foi carregado.
// ============================================================================

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatDateLocal(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function generateDemoDataset(days = 5) {
  const rand = mulberry32(20261221);
  const readings = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Perfil de nuvens por dia (0 = limpo, 1 = nublado parcial)
  const dayWeather = [0.1, 0.35, 0.05, 0.55, 0.18];

  for (let dOffset = days - 1; dOffset >= 0; dOffset--) {
    const dayDate = new Date(today);
    dayDate.setDate(today.getDate() - dOffset);
    const dateStr = formatDateLocal(dayDate);
    const cloudiness = dayWeather[(days - 1 - dOffset) % dayWeather.length];
    const baseTemp = 20 + (rand() - 0.5) * 4;
    const stepMinutes = 10;

    for (let mins = 0; mins < 24 * 60; mins += stepMinutes) {
      const hour = mins / 60;
      const hh = Math.floor(hour);
      const mm = mins % 60;
      const timeStr = `${pad2(hh)}:${pad2(mm)}:00`;

      // Curva solar realista entre 05:30 e 19:30 (verão no RS)
      let solar = 0;
      if (hour >= 5.5 && hour <= 19.5) {
        const phase = ((hour - 5.5) / 14.0) * Math.PI;
        solar = Math.pow(Math.sin(phase), 1.35);
      }

      // Passagem de nuvens suaves
      const cloudDip =
        cloudiness > 0
          ? 1 -
            cloudiness *
              Math.max(
                0,
                0.55 * Math.sin(hour * 1.9 + dOffset * 1.7) +
                  0.45 * Math.cos(hour * 3.7 - dOffset)
              )
          : 1;
      const peakPar = 1780 * Math.max(0.2, cloudDip);
      const parBase = solar * peakPar;

      const tArBase = baseTemp + 9.5 * Math.sin(((hour - 8) / 24) * Math.PI * 2);
      const tAr1 = Number((tArBase + (rand() - 0.5) * 0.4).toFixed(2));
      const tAr2 = Number((tArBase + 0.35 + (rand() - 0.5) * 0.4).toFixed(2));

      const rhBase = Math.min(96, Math.max(32, 82 - (tArBase - baseTemp) * 3.6 + (rand() - 0.5) * 2.5));
      const rh1 = Number(rhBase.toFixed(1));
      const rh2 = Number(Math.min(98, Math.max(30, rhBase - 1.2 + (rand() - 0.5) * 1.4)).toFixed(1));

      // Painel solar aquece significativamente acima do ar sob irradiância alta
      const heating = solar * 24.5 * Math.max(0.35, cloudDip);
      const ds1 = Number((tArBase + heating + (rand() - 0.5) * 0.8).toFixed(2));
      const ds2 = Number((tArBase + heating * 0.96 + 0.6 + (rand() - 0.5) * 0.8).toFixed(2));

      // Pequena diferença espacial entre os 5 sensores PAR (ex.: sombreamento parcial em PAR 5)
      const parFactors = [1.0, 0.985, 1.015, 0.965, 0.92];
      const pars = parFactors.map((f, idx) => {
        if (parBase < 2) return Number((rand() * 0.8).toFixed(0));
        // Simula pequena falha pontual de 1 leitura em PAR 4 apenas para demonstrar status
        if (dOffset === 1 && idx === 3 && hh === 14 && mm === 20) return null;
        return Number(Math.max(0, parBase * f + (rand() - 0.5) * 26).toFixed(0));
      });

      readings.push({
        data: dateStr,
        hora: timeStr,
        timestamp: Date.parse(`${dateStr}T${timeStr}`),
        par_1: pars[0],
        par_2: pars[1],
        par_3: pars[2],
        par_4: pars[3],
        par_5: pars[4],
        sht_temp_1: tAr1,
        sht_rh_1: rh1,
        sht_temp_2: tAr2,
        sht_rh_2: rh2,
        ds_temp_1: ds1,
        ds_temp_2: ds2,
      });
    }
  }

  return readings;
}
