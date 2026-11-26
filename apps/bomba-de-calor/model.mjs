export const limits = {
  indoor: { min: -20, max: 45, label: 'temperatura interior', unit: '°C' },
  outdoor: { min: -30, max: 60, label: 'temperatura exterior', unit: '°C' },
  factor: { min: 1, max: 100, label: 'fracción de Carnot', unit: '%' },
  power: { min: 0.01, max: 20, label: 'potencia de entrada', unit: 'kW' },
  minutes: { min: 0.1, max: 1440, label: 'tiempo', unit: 'min' },
  heat: { min: 0.01, max: 1000000, label: 'calor útil', unit: 'kJ' },
};

export const defaults = {
  mode: 'heat', indoor: 24, outdoor: 6, factor: 40, fluid: 'generic',
  given: 'power', power: 1, minutes: 1, heat: 90,
};

export const presets = {
  winter: { ...defaults, indoor: 25, outdoor: 10, factor: 35, power: 4, minutes: 300 },
  summer: { ...defaults, mode: 'cool', indoor: 25, outdoor: 35, factor: 35, power: 4, minutes: 300 },
  comparison: { ...defaults, indoor: 20, outdoor: 5, factor: 100 },
};

export const fluids = {
  generic: { name: 'Genérico', info: 'La animación muestra cambios de estado comunes a un circuito de compresión de vapor.' },
  r32: { name: 'R-32', info: 'Difluorometano (CH₂F₂). En un equipo real, sus propiedades afectan a las presiones de trabajo.' },
  r290: { name: 'R-290', info: 'Propano (C₃H₈). Sus propiedades y su inflamabilidad condicionan el diseño del equipo.' },
  r134a: { name: 'R-134a', info: '1,1,1,2-tetrafluoroetano (C₂H₂F₄). Sus propiedades afectan a la relación entre presión y temperatura de saturación.' },
};

const fmtLimit = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 5 });

export function calculate(input) {
  const heating = input.mode === 'heat';
  const keys = ['indoor', 'outdoor', 'factor', 'minutes', input.given === 'power' ? 'power' : 'heat'];
  const errors = {};
  for (const key of keys) {
    const { min, max, label, unit } = limits[key];
    if (!Number.isFinite(input[key]) || input[key] < min || input[key] > max) {
      errors[key] = `Para ${label}, introduce un valor entre ${fmtLimit.format(min)} y ${fmtLimit.format(max)} ${unit}.`;
    }
  }
  if (Object.keys(errors).length) return { errors };

  const delta = (input.indoor - input.outdoor) * (heating ? 1 : -1);
  if (delta < 1) {
    return { errors: { outdoor: heating
      ? 'Para calefacción, fija el exterior al menos 1 °C por debajo del interior.'
      : 'Para refrigeración, fija el exterior al menos 1 °C por encima del interior.' } };
  }

  const hot = (heating ? input.indoor : input.outdoor) + 273.15;
  const cold = (heating ? input.outdoor : input.indoor) + 273.15;
  const ideal = (heating ? hot : cold) / delta;
  const cop = ideal * input.factor / 100;
  if (heating && cop <= 1) {
    const threshold = Math.floor(100 * Math.round((100 / ideal) * 1e9) / 1e9) / 100;
    return { errors: { factor: `Con estas temperaturas, usa más del ${fmtLimit.format(threshold)} % de Carnot para que la máquina extraiga calor del foco frío (COP > 1).` } };
  }

  const seconds = input.minutes * 60;
  const work = input.given === 'power' ? input.power * seconds : input.heat / cop;
  const useful = input.given === 'power' ? cop * work : input.heat;
  const qCold = heating ? useful - work : useful;
  const qHot = heating ? useful : useful + work;
  return {
    errors, heating, delta, hot, cold, ideal, cop, seconds, work, useful, qCold, qHot,
    powerIn: work / seconds, powerUseful: useful / seconds,
  };
}
