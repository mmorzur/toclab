const palette = ['#255ce3', '#9d4a09', '#653cb0', '#08758b'];
const plot = { left: 56, right: 347, top: 35, bottom: 210 };
const sample = (curve) => Array.from({ length: 49 }, (_, i) => curve(i / 48));
const interpolate = (start, end, t) => start + (end - start) * t;
const line = (from, to) => (t) => from.map((value, i) => interpolate(value, to[i], t));

function idealGasCurve(startV, endV, constant, exponent) {
  return (t) => {
    const v = interpolate(startV, endV, t);
    return [v, constant / v ** exponent];
  };
}

const gamma = 5 / 3;
const hotReference = 1.38;
const coldReference = 1;
const adiabaticRatio = (coldReference / hotReference) ** (1 / (gamma - 1));
const v1 = 4.4;
const v4 = 2.4;
const v2 = v1 * adiabaticRatio;
const v3 = v4 * adiabaticRatio;

const carnot = {
  area: true,
  project: ([v, p]) => [
    interpolate(plot.left, plot.right, (v - 1.15) / 3.55),
    interpolate(plot.bottom, plot.top, (p - 0.15) / 0.90),
  ],
  curves: [
    idealGasCurve(v1, v2, coldReference * v1 ** (gamma - 1), gamma),
    idealGasCurve(v2, v3, hotReference, 1),
    idealGasCurve(v3, v4, hotReference * v3 ** (gamma - 1), gamma),
    idealGasCurve(v4, v1, coldReference, 1),
  ],
  states: ['Fin de la expansión isotérmica fría', 'Fin de la compresión adiabática', 'Fin de la compresión isotérmica caliente', 'Fin de la expansión adiabática'],
  offsets: [[11, 2], [10, -10], [-9, -10], [-14, 12]],
  processes: [
    ['Compresión adiabática', 'Disminuye v y aumentan p y T. El gas recibe trabajo y Q = 0.'],
    ['Compresión isotérmica', 'El gas cede calor al foco caliente (−Q). T se mantiene constante.'],
    ['Expansión adiabática', 'Aumenta v y disminuyen p y T. El gas realiza trabajo y Q = 0.'],
    ['Expansión isotérmica', 'El gas absorbe calor del foco frío (+Q). T se mantiene constante.'],
  ],
};

const vaporPoint = (p) => 0.37 + 0.58 * Math.sqrt(1 - p) * (0.38 + 0.62 * (1 - p));
const liquidPoint = (p) => 0.37 - 0.24 * Math.sqrt(1 - p);
const lowPressure = 0.25;
const highPressure = 0.72;
const suction = [vaporPoint(lowPressure), lowPressure];
const discharge = [0.65, highPressure];
const dischargeGap = discharge[0] - vaporPoint(highPressure);
const liquid = [liquidPoint(highPressure), highPressure];
const mixture = [0.42, lowPressure];

const vapor = {
  project: ([v, p]) => [interpolate(plot.left, plot.right, v), interpolate(plot.bottom, plot.top, p)],
  curves: [
    (t) => {
      const p = interpolate(lowPressure, highPressure, t);
      return [vaporPoint(p) + dischargeGap * t, p];
    },
    line(discharge, liquid),
    line(liquid, mixture),
    line(mixture, suction),
  ],
  states: ['Vapor saturado', 'Vapor sobrecalentado', 'Líquido saturado', 'Mezcla de líquido y vapor'],
  offsets: [[11, 9], [8, -11], [-9, -11], [-10, 12]],
  processes: [
    ['Compresor', 'El vapor se comprime y aumenta su presión. Recibe trabajo (+W).'],
    ['Condensador', 'El refrigerante cede calor (−Q) a presión alta. Sale como líquido.'],
    ['Válvula de expansión', 'Baja la presión con entalpía aproximadamente constante. Se forma una mezcla de líquido y vapor.'],
    ['Evaporador', 'La mezcla absorbe calor (+Q) a presión baja. Sale como vapor.'],
  ],
};

function position([x, y]) {
  return `${x.toFixed(2)},${y.toFixed(2)}`;
}

function toPath(points) {
  return 'M' + points.map(position).join('L');
}

function guide(y) {
  return `<path class="pv-guide" d="M${plot.left},${y}H${plot.right}"/>`;
}

function annotations(config) {
  if (config === carnot) {
    return `
      <text class="pv-chart-note pv-note-hot" x="192" y="83">T caliente · −Q</text>
      <text class="pv-chart-note pv-note-cold" x="241" y="158">T fría · +Q</text>`;
  }

  const left = sample((t) => {
    const p = 1 - (1 - t) ** 2;
    return config.project([liquidPoint(p), p]);
  });
  const right = sample((t) => {
    const p = 1 - t ** 2;
    return config.project([vaporPoint(p), p]);
  });
  const dome = toPath([...left, ...right]);
  return `
    ${guide(config.project(suction)[1])}
    ${guide(config.project(discharge)[1])}
    <path class="pv-dome-fill" d="${dome}Z"/>
    <path class="pv-dome" d="${dome}"/>
    <text class="pv-chart-note" x="174" y="22">Campana de saturación</text>
    <text class="pv-chart-note" x="119" y="142">Líquido + vapor</text>
    <text class="pv-chart-note pv-note-hot" x="349" y="70" text-anchor="end">Alta p · −Q</text>
    <text class="pv-chart-note pv-note-cold" x="349" y="139" text-anchor="end">Baja p · +Q</text>`;
}

function makePlot(svg, config) {
  const chartId = svg.id;
  const projectCurve = (curve) => (t) => config.project(curve(t));
  const curves = config.curves.map(projectCurve);
  const states = curves.map((curve) => curve(0));
  const axisId = chartId + '-arrow';
  const tracks = curves.map((curve, index) => {
    const tip = curve(0.51);
    const tail = curve(0.46);
    const angle = Math.atan2(tip[1] - tail[1], tip[0] - tail[0]) * 180 / Math.PI;
    const dashed = config === vapor && index === 2 ? ' pv-throttle' : '';
    return `
      <g class="pv-process" data-process="${index}" style="--process-color:${palette[index]}">
        <path class="pv-path${dashed}" d="${toPath(sample(curve))}"/>
        <path class="pv-direction" d="M-6,-4 L0,0 -6,4" transform="translate(${position(tip)}) rotate(${angle.toFixed(1)})"/>
      </g>`;
  }).join('');
  const stateMarkup = states.map(([x, y], i) => {
    const [dx, dy] = config.offsets[i];
    return `<g><title>${i + 1}. ${config.states[i]}</title><circle cx="${x}" cy="${y}" r="3.3" class="pv-state"/><text x="${x + dx}" y="${y + dy}" class="pv-state-label">${i + 1}</text></g>`;
  }).join('');
  const area = config.area ? `<path class="pv-cycle-fill" d="${toPath(curves.flatMap(sample))}Z"/>` : '';
  svg.insertAdjacentHTML('beforeend', `
    <defs>
      <marker id="${axisId}" viewBox="0 0 9 9" refX="7" refY="4.5" markerWidth="6" markerHeight="6" orient="auto">
        <path d="M0,1 L7,4.5 0,8" class="pv-axis-arrow"/>
      </marker>
    </defs>
    ${area}
    ${annotations(config)}
    <path class="pv-axis" d="M${plot.left},${plot.bottom}H${plot.right + 7}" marker-end="url(#${axisId})"/>
    <path class="pv-axis" d="M${plot.left},${plot.bottom}V${plot.top - 9}" marker-end="url(#${axisId})"/>
    <text class="pv-axis-text" transform="translate(22,103) rotate(-90)" text-anchor="middle">p · presión</text>
    <text class="pv-axis-text" x="202" y="240" text-anchor="middle">v · volumen específico</text>
    ${tracks}
    ${stateMarkup}
    <circle class="pv-tracer" r="5.4" aria-hidden="true"/>`);

  const groups = [...svg.querySelectorAll('.pv-process')];
  const tracer = svg.querySelector('.pv-tracer');
  let previousPhase = -1;
  return (phase, progress, valid) => {
    if (phase !== previousPhase) {
      groups.forEach((group, index) => group.classList.toggle('active', index === phase));
      tracer.style.setProperty('--process-color', palette[phase]);
      previousPhase = phase;
    }
    tracer.classList.toggle('pv-tracer-hidden', !valid);
    const positionOnCurve = config === vapor && phase === 2 ? Number(progress >= 0.5) : progress;
    const [x, y] = curves[phase](positionOnCurve);
    tracer.setAttribute('cx', x);
    tracer.setAttribute('cy', y);
  };
}

export function createPvView(container) {
  const configs = [carnot, vapor];
  const plots = [...container.querySelectorAll('.pv-plot')].map((svg, index) => makePlot(svg, configs[index]));
  const titles = [...container.querySelectorAll('.pv-process-title')];
  const descriptions = [...container.querySelectorAll('.pv-process-copy')];
  let previousPhase = -1;
  return {
    showPhase(phase, progress, valid) {
      if (phase !== previousPhase) {
        const segment = `${phase + 1} → ${(phase + 1) % 4 + 1}`;
        configs.forEach(({ processes }, index) => {
          const [name, description] = processes[phase];
          titles[index].textContent = `${segment} · ${name}`;
          descriptions[index].textContent = description;
          titles[index].parentElement.style.setProperty('--process-color', palette[phase]);
        });
        previousPhase = phase;
      }
      plots.forEach((update) => update(phase, progress, valid));
    },
  };
}
