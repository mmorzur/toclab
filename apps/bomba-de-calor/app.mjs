import { calculate, defaults, fluids, limits, presets } from './model.mjs';
import { createSplitView } from './split-view.mjs';
import { createPvView } from './pv-view.mjs';

const element = (id) => document.getElementById(id);
const getAll = (selector) => [...document.querySelectorAll(selector)];
const number = (value, places = 2) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: places }).format(value);
const energy = (value) => {
  if (value >= 10000) return `${number(value / 1000)} MJ`;
  if (value >= 0.01) return `${number(value)} kJ`;
  return `${number(value * 1000, 3)} J`;
};
const fine = (value) => number(value, value < 0.01 ? 6 : 2);
const computeValue = (value) => number(value, Math.abs(value) < 0.01 ? 8 : 5);
const degrees = (value) => Number.isFinite(value) ? `${number(value, 3)} °C` : '—';

const phases = [
  { title: 'Compresión', copy: 'El compresor recibe vapor a baja presión. Al aportar trabajo, suben su presión y su temperatura.', transfer: 'work' },
  { title: 'Condensación', copy: 'El refrigerante a alta presión cede calor al foco caliente y sale como líquido.', transfer: 'qHot' },
  { title: 'Expansión', copy: 'Al atravesar la válvula, bajan la presión y la temperatura. A la salida suele haber una mezcla de líquido y vapor.', transfer: null },
  { title: 'Evaporación', copy: 'El refrigerante a baja presión absorbe calor del foco frío y sale como vapor hacia el compresor.', transfer: 'qCold' },
];
const presetNotes = {
  winter: 'Caso PAU 2026/27 · Invernadero en invierno. Se busca el calor cedido al interior en 5 h.',
  summer: 'Caso PAU 2026/27 · Invernadero en verano. Se busca el calor extraído del interior en 5 h.',
};
const tabs = getAll('[role=tab]');
const phaseButtons = getAll('[data-phase-button]');
const viewButtons = getAll('[data-sim-view]');
const splitView = createSplitView(element('split-canvas'));
const pvView = createPvView(element('pv-view'));
const simulationViews = {
  split: ['Equipo split reversible', 'Compresión de vapor · vista 3D'],
  diagram: ['Circuito frigorífico', 'Compresión de vapor · esquema 2D'],
  pv: ['Diagramas p-v', 'Presión frente a volumen específico'],
};
const modeButtons = getAll('[data-mode]');
const presetButtons = getAll('[data-preset]');
const paths = phases.map((_, index) => element(`segment-${index}`));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

let input = { ...defaults };
let output;
let currentTab = 'sim';
let simulationView = 'split';
let selectedPreset = null;
let phase = 0;
let phaseProgress = 0.13;
let playing = false;
let previousTime = null;
let frame = 0;

function write(id, value) {
  element(id).textContent = value;
}

function reflectInputs() {
  for (const key of Object.keys(limits)) {
    const value = input[key];
    element(key).value = Number.isFinite(value) ? (key === 'factor' ? Number(value.toFixed(7)) : value) : '';
  }
  element('factor-range').value = Number.isFinite(input.factor) ? input.factor : defaults.factor;
  element('given').value = input.given;
  element('fluid').value = input.fluid;
}

function showErrors() {
  for (const key of Object.keys(limits)) {
    const error = output.errors[key];
    const field = element(key);
    const message = element(`${key}-error`);
    field.setAttribute('aria-invalid', String(Boolean(error)));
    message.hidden = !error;
    message.textContent = error ?? '';
  }
  const invalid = Object.keys(output.errors).length > 0;
  const energyError = ['minutes', 'power', 'heat'].some((key) => Boolean(output.errors[key]));
  const alert = element('input-alert');
  const message = energyError && currentTab !== 'bank'
    ? 'Corrige el dato de energía en Banco de pruebas.'
    : 'Corrige los valores señalados para calcular las lecturas.';
  if (invalid && alert.textContent !== message) alert.textContent = message;
  alert.hidden = !invalid;
  element('bank-computation').hidden = invalid;
  element('viewer').classList.toggle('is-invalid', invalid);
  element('play').disabled = invalid;
  element('next').disabled = invalid;
  phaseButtons.forEach((button) => { button.disabled = invalid; });
  if (invalid && playing) pause();
}

function renderMode() {
  const heating = input.mode === 'heat';
  for (const button of modeButtons) button.setAttribute('aria-pressed', String(button.dataset.mode === input.mode));
  write('mode-hint', heating ? 'El calor útil se entrega al interior.' : 'El calor útil se extrae del interior.');
  for (const key of ['indoor', 'outdoor']) {
    const hot = (key === 'indoor') === heating;
    const role = element(`${key}-role`);
    role.textContent = hot ? 'Foco caliente' : 'Foco frío';
    role.classList.toggle('hot-text', hot);
    role.classList.toggle('cold-text', !hot);
  }
  const fluid = fluids[input.fluid];
  write('viewer-fluid', input.fluid === 'generic' ? 'Refrigerante genérico' : `Refrigerante ${fluid.name}`);
  write('fluid-info', fluid.info);
  write('viewer-mode', heating ? 'Calefacción · Bomba de calor' : 'Refrigeración · Máquina frigorífica');
  write('cop-mode', heating ? 'calefacción' : 'refrigeración');
  element('given-symbol').innerHTML = heating ? 'Q<sub>c</sub>' : 'Q<sub>f</sub>';
  element('power-field').hidden = input.given !== 'power';
  element('heat-field').hidden = input.given !== 'heat';
  write('bank-case', presetNotes[selectedPreset] ?? (input.given === 'power' ? 'Se calcula el trabajo a partir de la potencia y el tiempo.' : 'Se calcula el trabajo a partir del calor útil y el COP.'));
  for (const button of presetButtons) button.setAttribute('aria-pressed', String(button.dataset.preset === selectedPreset));

  const coldPlace = heating ? 'Exterior' : 'Interior';
  const hotPlace = heating ? 'Interior' : 'Exterior';
  const cold = degrees(heating ? input.outdoor : input.indoor);
  const hot = degrees(heating ? input.indoor : input.outdoor);
  for (const prefix of ['', 'mobile-']) {
    write(`${prefix}cold-place`, coldPlace);
    write(`${prefix}cold-temp`, cold);
    write(`${prefix}hot-place`, hotPlace);
    write(`${prefix}hot-temp`, hot);
  }
  write('diagram-description', `El foco frío es ${coldPlace.toLowerCase()} (${cold}) y el foco caliente es ${hotPlace.toLowerCase()} (${hot}). El evaporador absorbe calor del foco frío, el compresor recibe trabajo y el condensador cede calor al foco caliente. La válvula reduce la presión antes del evaporador.`);
}

function renderCalculation() {
  const result = output;
  const isHeating = result.heating;
  const usefulSymbol = isHeating ? 'Q<sub>c</sub>' : 'Q<sub>f</sub>';
  const otherSymbol = isHeating ? 'Q<sub>f</sub>' : 'Q<sub>c</sub>';
  const cold = number(result.cold, 3);
  const hot = number(result.hot, 3);
  const sign = isHeating ? '−' : '+';
  const remaining = isHeating ? result.qCold : result.qHot;
  const calcMarker = input.given === 'power'
    ? [
        ['Trabajo de entrada', `W = P<sub>entrada</sub> × t = ${fine(input.power)} kW × ${fine(result.seconds)} s = <strong>${fine(result.work)} kJ</strong>`],
        ['Calor útil', `${usefulSymbol} = COP × W ≈ ${computeValue(result.cop)} × ${computeValue(result.work)} kJ ≈ <strong>${fine(result.useful)} kJ</strong>`],
      ]
    : [
        ['Calor útil dado', `${usefulSymbol} = <strong>${fine(result.useful)} kJ</strong>`],
        ['Trabajo de entrada', `W = ${usefulSymbol} / COP ≈ ${computeValue(result.useful)} kJ / ${computeValue(result.cop)} ≈ <strong>${fine(result.work)} kJ</strong>`],
      ];
  const lines = [
    ['Temperaturas absolutas', `T<sub>f</sub> = ${number(result.cold - 273.15, 3)} + 273,15 = ${cold} K<br>T<sub>c</sub> = ${number(result.hot - 273.15, 3)} + 273,15 = ${hot} K`],
    ['Salto térmico', `ΔT = ${hot} − ${cold} = <strong>${number(result.delta, 3)} K</strong>`],
    ['COP ideal', `COP<sub>Carnot</sub> = T<sub>${isHeating ? 'c' : 'f'}</sub> / ΔT = ${isHeating ? hot : cold} / ${number(result.delta, 3)} ≈ <strong>${number(result.ideal)}</strong>`],
    ['COP del caso', `COP = (${number(input.factor, 4)} / 100) × COP<sub>Carnot</sub> ≈ (${number(input.factor, 4)} / 100) × ${computeValue(result.ideal)} ≈ <strong>${fine(result.cop)}</strong>`],
    ...calcMarker,
    ['Calor en el otro foco', `${otherSymbol} = ${usefulSymbol} ${sign} W ≈ ${fine(result.useful)} ${sign} ${fine(result.work)} ≈ <strong>${fine(remaining)} kJ</strong>`],
    ['Potencias medias', `P<sub>entrada</sub> = W / t ≈ ${fine(result.work)} / ${fine(result.seconds)} = <strong>${fine(result.powerIn)} kW</strong><br>P<sub>útil</sub> = ${usefulSymbol} / t ≈ ${fine(result.useful)} / ${fine(result.seconds)} = <strong>${fine(result.powerUseful)} kW</strong>`],
  ];
  element('calculation').innerHTML = lines.map(([label, formula]) => `<div><dt>${label}</dt><dd>${formula}</dd></div>`).join('');
  const coldFraction = result.qCold / result.qHot * 100;
  const bars = [
    ['Q<sub>f</sub>', 'cold', result.qCold, coldFraction],
    ['W', 'work', result.work, 100 - coldFraction],
    ['Q<sub>c</sub>', 'hot', result.qHot, 100],
  ];
  element('balance-bars').innerHTML = bars.map(([label, cssClass, amount, width]) =>
    `<div class="balance-row"><span>${label}</span><div class="bar" aria-hidden="true"><div class="bar-${cssClass}" style="width:${width}%"></div></div><output>${energy(amount)}</output></div>`
  ).join('');
}

function renderReadings() {
  const valid = output.cop !== undefined;
  write('period-text', Number.isFinite(input.minutes) ? `Intervalo de ${number(input.minutes)} min` : 'Intervalo pendiente');
  write('metric-cop', valid ? fine(output.cop) : '—');
  write('ideal-text', valid ? `Carnot: ${number(output.ideal)}` : 'Carnot: —');
  for (const [id, key] of [['metric-cold', 'qCold'], ['metric-hot', 'qHot'], ['metric-work', 'work']]) {
    write(id, valid ? energy(output[key]) : '—');
  }
  if (valid) renderCalculation();
}

function renderSplitReadings() {
  const heating = input.mode === 'heat';
  const valid = output.cop !== undefined;
  write('split-mode', heating ? 'Calefacción' : 'Refrigeración');
  write('split-cop', 'COP ' + (valid ? fine(output.cop) : '—'));
  write('pv-mode', heating
    ? 'Calefacción · El evaporador toma calor del exterior y el condensador lo cede al interior.'
    : 'Refrigeración · El evaporador toma calor del interior y el condensador lo cede al exterior.');
  for (const [unit, hot] of [['indoor', heating], ['outdoor', !heating]]) {
    element(`split-${unit}-card`).dataset.thermal = hot ? 'hot' : 'cold';
    write(`split-${unit}-sign`, hot ? '−Q' : '+Q');
    write(`split-${unit}-role`, hot ? 'Condensador · cede calor' : 'Evaporador · absorbe calor');
    write(`split-${unit}-heat`, valid ? energy(hot ? output.qHot : output.qCold) : '—');
  }
  write('split-work', valid ? energy(output.work) : '—');
}

function refreshSimulationDraw() {
  if (currentTab !== 'sim') return;
  if (simulationView === 'split') {
    splitView?.update({
      heating: input.mode === 'heat', valid: output.cop !== undefined, phase,
      indoor: degrees(input.indoor), outdoor: degrees(input.outdoor),
      showParts: element('split-details').open,
    });
  } else {
    moveSimulationTracer();
  }
}

function selectSimulationView(view) {
  simulationView = view;
  const showSplit = view === 'split';
  element('split-viewer').hidden = !showSplit;
  element('split-details').hidden = !showSplit;
  const showPv = view === 'pv';
  element('viewer').hidden = view !== 'diagram';
  element('pv-view').hidden = !showPv;
  element('sim-phase-grid').hidden = showPv;
  element('phase-detail').hidden = showPv;
  for (const button of viewButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.simView === view));
  }
  const [title, subtitle] = simulationViews[view];
  write('sim-view-title', title);
  write('sim-view-subtitle', subtitle);
  refreshSimulationDraw();
}

function moveSimulationTracer() {
  const progress = reducedMotion.matches ? 0.55 : phaseProgress;
  if (simulationView === 'pv') {
    pvView.showPhase(phase, progress, output.cop !== undefined);
    return;
  }
  const path = paths[phase];
  const point = path.getPointAtLength(path.getTotalLength() * progress);
  element('tracer').setAttribute('cx', point.x);
  element('tracer').setAttribute('cy', point.y);
}

function renderPhase() {
  const state = phases[phase];
  element('viewer').dataset.phase = phase;
  for (const button of phaseButtons) button.setAttribute('aria-pressed', String(Number(button.dataset.phaseButton) === phase));
  write('phase-count', `Fase ${phase + 1} de ${phases.length}`);
  write('phase-title', state.title);
  write('phase-copy', state.copy);
  const texts = {
    work: 'Trabajo aportado al compresor (W)',
    qHot: 'Calor cedido al foco caliente (Qc)',
    qCold: 'Calor absorbido del foco frío (Qf)',
  };
  const phaseEnergy = element('phase-energy');
  phaseEnergy.textContent = state.transfer
    ? `${texts[state.transfer]}: ${output.cop === undefined ? '—' : energy(output[state.transfer])}`
    : 'La expansión se representa sin intercambio de calor ni trabajo externo.';
  refreshSimulationDraw();
}

function renderPlayback() {
  const status = element('run-status');
  const invalid = output.cop === undefined;
  status.textContent = invalid ? 'Datos inválidos' : playing ? 'En marcha' : 'En pausa';
  status.classList.toggle('invalid', invalid);
  status.classList.toggle('running', playing);
  element('play').dataset.playing = String(playing);
  write('play-text', playing ? 'Pausar' : 'Reproducir');
}

function pause() {
  playing = false;
  previousTime = null;
  cancelAnimationFrame(frame);
  renderPlayback();
}

function tick(time) {
  if (!playing) return;
  const deltaMs = previousTime === null ? 0 : (time - previousTime) * Number(element('speed').value);
  phaseProgress += deltaMs / 2300;
  previousTime = time;
  if (phaseProgress >= 1) {
    const steps = Math.floor(phaseProgress);
    phase = (phase + steps) % phases.length;
    phaseProgress -= steps;
    renderPhase();
  }
  if (!reducedMotion.matches) {
    // El reloj del equipo sigue la secuencia incluso cuando se consulta la gráfica.
    splitView?.advance(deltaMs, simulationView === 'split');
    if (simulationView !== 'split') moveSimulationTracer();
  }
  frame = requestAnimationFrame(tick);
}

function setPhase(index) {
  pause();
  phase = index;
  phaseProgress = 0.13;
  renderPhase();
}

function render() {
  output = calculate(input);
  renderMode();
  showErrors();
  renderReadings();
  renderSplitReadings();
  renderPlayback();
  renderPhase();
}

function announceReadings() {
  const message = output.cop === undefined
    ? Object.values(output.errors).join(' ')
    : `COP ${fine(output.cop)}. Calor absorbido ${energy(output.qCold)}, calor cedido ${energy(output.qHot)}, trabajo ${energy(output.work)}.`;
  write('reading-announcement', message);
}

function updateInput(key, value) {
  input[key] = value;
  if (key !== 'fluid') selectedPreset = null;
  render();
}

function selectTab(name, targetFocus) {
  if (name !== 'sim') pause();
  currentTab = name;
  for (const tab of tabs) {
    const selected = tab.getAttribute('aria-controls') === name;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    element(tab.getAttribute('aria-controls')).hidden = !selected;
    if (selected && targetFocus === 'tab') tab.focus();
  }
  const readings = element('readings');
  if (name === 'sim') {
    element('pv-view').after(readings);
    refreshSimulationDraw();
  } else {
    element(name).after(readings);
  }
  showErrors();
  if (targetFocus === 'panel') element(name).focus();
}

function loadPreset(id) {
  selectedPreset = id in presetNotes ? id : null;
  input = { ...presets[id] };
  splitView?.restart();
  setPhase(0);
  reflectInputs();
  render();
  announceReadings();
}

for (const key of Object.keys(limits)) {
  const field = element(key);
  field.addEventListener('input', () => {
    updateInput(key, field.valueAsNumber);
    if (key === 'factor' && Number.isFinite(input.factor)) element('factor-range').value = input.factor;
  });
  field.addEventListener('change', announceReadings);
}
for (const key of ['given', 'fluid']) {
  element(key).addEventListener('change', ({ target }) => {
    updateInput(key, target.value);
    if (key === 'given') announceReadings();
  });
}
element('factor-range').addEventListener('input', ({ target }) => {
  element('factor').value = target.value;
  updateInput('factor', target.valueAsNumber);
});
element('factor-range').addEventListener('change', announceReadings);

for (const button of modeButtons) {
  button.addEventListener('click', () => {
    const mode = button.dataset.mode;
    if (mode === input.mode) return;
    if (Number.isFinite(input.indoor) && Number.isFinite(input.outdoor)) {
      const difference = Math.max(1, Math.abs(input.indoor - input.outdoor));
      const proposed = input.indoor + (mode === 'heat' ? -difference : difference);
      input.outdoor = Number(Math.max(limits.outdoor.min, Math.min(limits.outdoor.max, proposed)).toFixed(5));
      element('outdoor').value = input.outdoor;
    }
    updateInput('mode', mode);
    announceReadings();
  });
}

tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => selectTab(tab.getAttribute('aria-controls')));
  tab.addEventListener('keydown', (event) => {
    const indexes = { ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 };
    if (!(event.key in indexes)) return;
    event.preventDefault();
    selectTab(tabs[indexes[event.key]].getAttribute('aria-controls'), 'tab');
  });
});

element('play').addEventListener('click', () => {
  if (playing) {
    pause();
    return;
  }
  playing = true;
  renderPlayback();
  frame = requestAnimationFrame(tick);
});
element('next').addEventListener('click', () => setPhase((phase + 1) % phases.length));
element('cycle-reset').addEventListener('click', () => {
  splitView?.restart();
  setPhase(0);
});
for (const button of viewButtons) {
  button.addEventListener('click', () => selectSimulationView(button.dataset.simView));
}
element('split-details').addEventListener('toggle', refreshSimulationDraw);
element('split-camera-reset').addEventListener('click', () => splitView?.reset());
for (const button of phaseButtons) button.addEventListener('click', () => setPhase(Number(button.dataset.phaseButton)));
for (const button of presetButtons) button.addEventListener('click', () => loadPreset(button.dataset.preset));
for (const button of getAll('[data-experiment]')) {
  button.addEventListener('click', () => {
    loadPreset(button.dataset.experiment);
    selectTab(button.dataset.experimentTab ?? 'sim', 'panel');
  });
}
element('all-reset').addEventListener('click', () => {
  input = { ...defaults };
  selectedPreset = null;
  splitView?.restart();
  setPhase(0);
  reflectInputs();
  render();
  announceReadings();
});
element('sources-link').addEventListener('click', () => {
  selectTab('bank');
  const model = document.querySelector('.model');
  model.open = true;
  model.querySelector('summary').focus();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && playing) pause();
});

reducedMotion.addEventListener('change', refreshSimulationDraw);
reflectInputs();
render();
selectTab('sim');

if (!splitView) {
  viewButtons.find((button) => button.dataset.simView === 'split').disabled = true;
  selectSimulationView('diagram');
}
