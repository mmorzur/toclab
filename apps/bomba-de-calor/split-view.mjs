const colors = {
  cold: '#8bd7fb',
  hot: '#f9d68b',
  work: '#c5adff',
  neutral: '#91a8c6',
};
const home = { yaw: 0.26, pitch: 0.31 };
const fanCenter = [2.75, -0.24, 0.734];
const compressor = [4.15, -0.68, 0.86];
const valve = [4.17, -1.11, 0.87];
const electricity = [[0.05, -1.3, 1.55], [1.42, -1.3, 1.55], [3.97, -0.94, 1.13], compressor];
const parts = [
  [-4.44, 1.32, 0.51],
  [4.58, 0.34, 0.78],
  compressor,
  valve,
  [-0.02, 0.79, -0.12],
];
const heatGuides = [
  [[-5.17, 1.1, 0.56], [-4.54, 1.1, 0.56]],
  [[1.04, 0.24, 0.67], [1.80, 0.24, 0.67]],
];
const tubes = [
  [[-1.32, 1.21, -0.1], [-0.81, 1.21, -0.1], [0.83, -0.21, -0.1], [1.89, -0.21, -0.1]],
  [[-1.32, 1.04, -0.21], [-0.88, 1.04, -0.21], [0.76, -0.4, -0.21], [1.89, -0.4, -0.21]],
];

function mix(a, b, t) {
  return a.map((value, index) => value + (b[index] - value) * t);
}

function bend([a, b, c, d], t) {
  return mix(mix(mix(a, b, t), mix(b, c, t), t), mix(mix(b, c, t), mix(c, d, t), t), t);
}

function ellipse([x, y, z], rx, ry, segments = 32) {
  return Array.from({ length: segments }, (_, index) => {
    const angle = index * 2 * Math.PI / segments;
    return [x + Math.cos(angle) * rx, y + Math.sin(angle) * ry, z];
  });
}

function panel(left, bottom, right, top, z) {
  return [[left, bottom, z], [right, bottom, z], [right, top, z], [left, top, z]];
}

function housing(center, size, bevel, fills) {
  const [x, y, z] = center;
  const [width, height, depth] = size;
  const left = x - width / 2;
  const right = x + width / 2;
  const top = y + height / 2;
  const bottom = y - height / 2;
  const perimeter = [
    [left + bevel, bottom], [right - bevel, bottom], [right, bottom + bevel],
    [right, top - bevel], [right - bevel, top], [left + bevel, top],
    [left, top - bevel], [left, bottom + bevel],
  ];
  const front = perimeter.map(([px, py]) => [px, py, z + depth / 2]);
  const back = perimeter.map(([px, py]) => [px, py, z - depth / 2]);
  const sides = perimeter.map((_, index) => {
    const next = (index + 1) % perimeter.length;
    const fill = index === 4 ? fills.top : index === 0 ? fills.base : fills.side;
    return { points: [back[index], back[next], front[next], front[index]], fill };
  });
  return [{ points: back, fill: fills.side }, ...sides, { points: front, fill: fills.front, gloss: width > 1 }];
}

const cabinets = [
  ...[2.12, 4.26].flatMap(x => housing([x, -1.39, .1], [.38, .11, 1.4], .03, {
    top: '#98abc0', front: '#586e87', side: '#415064', base: '#283951',
  })),
  ...housing([-3.04, 1.29, 0], [3.45, 1.02, 0.88], 0.12, {
    top: '#f4f7fc', front: '#e6ebf4', side: '#9baac0', base: '#8999b1',
  }),
  ...housing([3.19, -0.3, 0.1], [2.87, 2.18, 1.24], 0.1, {
    top: '#e2e9f3', front: '#c6d0df', side: '#879bb7', base: '#61748e',
  }),
];

function indoorAir(index) {
  const x = -4.08 + index * 0.54;
  return [[x, 0.98, 0.47], [x, 0.89, 1.05], [x - 0.12, 0.12, 1.82], [x - 0.25, -0.32, 2.38]];
}

function outdoorAir(index) {
  const x = fanCenter[0] + (index % 2 - 0.5) * 0.39;
  const y = fanCenter[1] + (Math.floor(index / 2) - 1) * 0.33;
  const spread = (index % 2 - 0.5) * 0.45;
  return [[x, y, 0.79], [x, y - 0.08, 1.48], [x + spread, y - 0.26, 2.22], [x + spread, y - 0.4, 2.98]];
}

const inletAir = [
  [[-4.08, 2.54, -0.7], [-4.08, 2.31, -0.49], [-4.08, 2.06, -0.22], [-4.08, 1.82, -0.08]],
  [[-3.07, 2.54, -0.7], [-3.07, 2.31, -0.49], [-3.07, 2.06, -0.22], [-3.07, 1.82, -0.08]],
  [[-2.06, 2.54, -0.7], [-2.06, 2.31, -0.49], [-2.06, 2.06, -0.22], [-2.06, 1.82, -0.08]],
  [[4.76, 1.23, -0.97], [4.66, 1.05, -0.8], [4.54, 0.88, -0.56], [4.27, 0.78, -0.41]],
];

// Las curvas son fijas. Solo cambian la proyección y las partículas.
const streams = [inletAir, Array.from({length: 5}, (_, i) => indoorAir(i)),
  Array.from({length: 6}, (_, i) => outdoorAir(i))].map(group => group.map(path => ({
    path, positions: Array.from({length: 21}, (_, i) => bend(path, i / 20)),
  })));

export function createSplitView(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  let state = { heating: true, valid: true, phase: 0 };
  let yaw = home.yaw;
  let pitch = home.pitch;
  let elapsed = 0;
  let drag = null;
  let viewport;
  let camera;

  function setViewport() {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return false;
    const density = Math.min(devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(width * density);
    const pixelHeight = Math.round(height * density);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    ctx.setTransform(density, 0, 0, density, 0, 0);
    viewport = { width, height, scale: Math.min(width / 11.9, height / 5.45) };
    camera = { sn: Math.sin(yaw), cs: Math.cos(yaw), sp: Math.sin(pitch), cp: Math.cos(pitch) };
    return true;
  }

  function project([x, y, z]) {
    const { width, height, scale } = viewport;
    const { cs, sn, sp, cp } = camera;
    const depth = x * sn + z * cs;
    return [width * 0.51 + (x * cs - z * sn) * scale, height * 0.52 - (y * cp - depth * sp) * scale, y * sp + depth * cp];
  }

  function polygon(points, fill, stroke) {
    ctx.beginPath();
    points.forEach(([x, y], index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
  }

  function face(points, fill, stroke) {
    polygon(points.map(project), fill, stroke);
  }

  function line(points, tone, width = 1, alpha = 1, dashed = false) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = tone;
    if (dashed) ctx.setLineDash([4, 5]);
    ctx.beginPath();
    points.forEach((point, index) => {
      const [x, y] = project(point);
      if (index) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.stroke();
    ctx.restore();
  }

  function arrow(from, to, tone, alpha = 1) {
    const a = project(from);
    const [x, y] = project(to);
    const angle = Math.atan2(y - a[1], x - a[0]);
    const size = viewport.width < 500 ? 6 : 9;
    ctx.save();
    ctx.strokeStyle = tone;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 1.65;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x - size * Math.cos(angle - 0.48), y - size * Math.sin(angle - 0.48));
    ctx.lineTo(x, y);
    ctx.lineTo(x - size * Math.cos(angle + 0.48), y - size * Math.sin(angle + 0.48));
    ctx.stroke();
    ctx.restore();
  }

  function background() {
    const { width, height } = viewport;
    const wash = ctx.createLinearGradient(0, 0, 0, height);
    wash.addColorStop(0, '#14223b');
    wash.addColorStop(1, '#101b30');
    ctx.fillStyle = wash;
    // Evita acumular píxeles semitransparentes en el borde de un visor fraccional.
    ctx.fillRect(0, 0, Math.ceil(width), Math.ceil(height));
    for (let x = -6; x <= 6; x++) line([[x, -1.43, -2.8], [x, -1.43, 3.8]], '#344967', 0.75, 0.42);
    for (let z = -2.8; z <= 3.9; z += 0.65) line([[-6, -1.43, z], [6, -1.43, z]], '#344967', 0.75, 0.42);
    for (let x = -5.1; x <= -0.88; x += 0.55) line([[x, -1.4, -0.55], [x, 2.2, -0.55]], '#344967', 0.7, 0.37);
    line([[-5.13, 2.2, -0.55], [-0.89, 2.2, -0.55]], '#344967', 0.7, 0.52);
    face([[-4.74, -1.424, -0.25], [-1.3, -1.424, -0.25], [-0.98, -1.424, 0.7], [-4.89, -1.424, 0.7]], '#101a2e90');
    face([[1.74, -1.424, -0.54], [4.58, -1.424, -0.54], [4.98, -1.424, 1.06], [1.55, -1.424, 1.06]], '#0b1327aa');
    for (const tube of tubes) {
      line(tube, '#723f30', 5);
      line(tube, '#cd8055', 3.5);
      line(tube, '#ffdcaf', 1);
    }
  }

  function coil(left, bottom, right, top, z, tone, active) {
    face(panel(left, bottom, right, top, z), '#15243b', active ? tone : '#546683');
    const fingers = [];
    for (let i = 0; i < 6; i++) {
      const x = left + 0.1 + (right - left - 0.2) * i / 5;
      const y = i % 2 ? bottom + 0.09 : top - 0.09;
      fingers.push([x, y, z + 0.008]);
      fingers.push([x, i % 2 ? top - 0.09 : bottom + 0.09, z + 0.008]);
    }
    line(fingers, tone, active ? 2 : 1.4, active ? 1 : 0.78);
    for (let i = 1; i <= 12; i++) {
      const x = left + (right - left) * i / 13;
      line([[x, bottom + 0.04, z + 0.004], [x, top - 0.04, z + 0.004]], '#7588a5', 0.5, 0.36);
    }
  }

  function fan() {
    face(ellipse(fanCenter, 0.735, 0.735), '#23324a', '#7f90a9');
    face(ellipse([fanCenter[0], fanCenter[1], 0.746], 0.659, 0.659), '#101a2d', '#5f7392');
    const spin = elapsed * 2.6;
    for (let index = 0; index < 5; index++) {
      const angle = spin + index * 2 * Math.PI / 5;
      const shape = [[0.12, -0.06], [0.37, -0.13], [0.62, 0], [0.6, 0.15], [0.44, 0.22], [0.18, 0.11]];
      face(shape.map(([x, y]) => [
        fanCenter[0] + x * Math.cos(angle) - y * Math.sin(angle),
        fanCenter[1] + x * Math.sin(angle) + y * Math.cos(angle), 0.758,
      ]), '#7488a4', '#435873');
    }
    for (let i = 0; i < 4; i++) {
      const x = .7 * Math.cos(i * Math.PI / 4), y = .7 * Math.sin(i * Math.PI / 4);
      line([[fanCenter[0]-x, fanCenter[1]-y, .77], [fanCenter[0]+x, fanCenter[1]+y, .77]], '#bbcde0', 1, .6);
    }
    for (const radius of [.21, .31, .41, .5, .59, .68]) {
      const ring = ellipse([fanCenter[0], fanCenter[1], 0.772], radius, radius);
      line([...ring, ring[0]], '#adc0d5', 0.65, 0.5);
    }
    face(ellipse([fanCenter[0], fanCenter[1], 0.787], 0.153, 0.153), '#b5c5d8', '#607894');
    face(ellipse([fanCenter[0], fanCenter[1], 0.79], 0.063, 0.063), '#4f6886');
  }

  function drawUnits() {
    cabinets.map(({ points, fill, gloss }) => {
      const screen = points.map(project);
      if (gloss) {
        const paint = ctx.createLinearGradient(...screen[5].slice(0, 2), ...screen[1].slice(0, 2));
        paint.addColorStop(0, '#fff');
        paint.addColorStop(.42, fill);
        paint.addColorStop(1, '#879db6');
        fill = paint;
      }
      return { screen, fill, depth: screen.reduce((sum, point) => sum + point[2], 0) / screen.length };
    }).sort((a, b) => a.depth - b.depth).forEach(({ screen, fill }) => polygon(screen, fill, '#7c8ba1'));

    const indoorTone = state.heating ? colors.hot : colors.cold;
    const outdoorTone = state.heating ? colors.cold : colors.hot;
    const indoorActive = state.valid && state.phase === (state.heating ? 1 : 3);
    const outdoorActive = state.valid && state.phase === (state.heating ? 3 : 1);

    face(panel(-4.63, 0.855, -1.48, 1.04, 0.465), '#203049', '#75869e');
    for (const y of [0.893, 0.938, 0.98]) line([[-4.55, y, 0.478], [-1.56, y, 0.478]], '#89a6c2', 1);
    for (const z of [-0.24, -0.16, -0.08, 0.0, 0.08, 0.16]) {
      line([[-4.22, 1.805, z], [-1.76, 1.805, z]], '#8598b2', 0.95);
    }
    coil(-4.35, 1.16, -1.78, 1.54, 0.454, indoorTone, indoorActive);
    line([[-4.59, 1.66, 0.445], [-1.51, 1.66, 0.445]], '#a6b5ca', 0.9);
    line([[-1.78, 1.11, 0.453], [-1.6, 1.11, 0.453]], state.valid ? '#158268' : '#82342f', 2);

    face(panel(3.59, -1.24, 4.51, 0.665, 0.734), '#293a53', '#7188a6');
    coil(3.68, 0.03, 4.43, 0.57, 0.757, outdoorTone, outdoorActive);
    line([[3.66, -0.11, 0.76], [4.44, -0.11, 0.76]], '#627a9a', 1);
    fan();

    const compTone = state.valid && state.phase === 0 ? colors.work : '#9aaec9';
    face(panel(3.88, -0.91, 4.31, -0.48, 0.789), '#526c91', compTone);
    face(ellipse([4.095, -0.49, 0.793], 0.215, 0.095), '#a2b5cf', compTone);
    line([[4.1, -0.44, 0.8], [4.1, -0.29, 0.8], [3.79, -0.18, 0.8]], '#eda875', 1.7);
    line([[3.94, -0.89, 0.8], [3.82, -1.10, 0.8], [4.0, -1.11, 0.8]], '#eda875', 1.5);
    face([[4.0, -1.03, 0.85], [4.34, -1.19, 0.85], [4.34, -1.03, 0.85], [4.0, -1.19, 0.85]],
      '#15243b', state.valid && state.phase === 2 ? '#f9d68b' : '#b2c3d9');
  }

  function airflow({path, positions}, tone, index, intake = false) {
    const on = state.valid;
    line(positions, tone, intake ? 1 : 1.25, on ? (intake ? 0.44 : 0.5) : 0.16, intake);
    arrow(positions[18], positions[20], tone, on ? 0.83 : 0.3);
    if (!on) return;
    for (const offset of [0, 0.46]) {
      const phase = (elapsed * (intake ? 0.61 : 0.79) + index * 0.17 + offset + 0.23) % 1;
      const start = Math.max(0, phase - 0.078);
      line([bend(path, start), bend(path, (start + phase) / 2), bend(path, phase)], tone, 2.1, 0.92);
    }
  }

  function badge(label, [worldX, worldY, worldZ], tone, offsetX = 0, offsetY = 0, small = false) {
    const { width, height } = viewport;
    const compact = width < 510;
    const fontSize = small ? (compact ? 9 : 11) : (compact ? 10 : 12);
    ctx.font = '700 ' + fontSize + 'px system-ui';
    const badgeWidth = ctx.measureText(label).width + (compact ? 10 : 14);
    const [anchorX, anchorY] = project([worldX, worldY, worldZ]);
    const boxHeight = fontSize + 9;
    const x = Math.max(4, Math.min(width - badgeWidth - 4, anchorX + offsetX - badgeWidth / 2));
    const y = Math.max(4, Math.min(height - boxHeight - 4, anchorY + offsetY - boxHeight / 2));
    ctx.beginPath();
    ctx.roundRect(x, y, badgeWidth, boxHeight, 4);
    ctx.fillStyle = '#112039f5';
    ctx.fill();
    ctx.strokeStyle = tone;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = tone;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(label, x + badgeWidth / 2, y + boxHeight / 2 + 0.5);
  }

  function annotations() {
    const compact = viewport.width < 580;
    const indoorTone = state.heating ? colors.hot : colors.cold;
    const outdoorTone = state.heating ? colors.cold : colors.hot;
    badge((compact ? 'INT. ' : 'INTERIOR  ') + state.indoor, [-3.03, 2.51, -0.43], indoorTone, 0, -8);
    badge((compact ? 'EXT. ' : 'EXTERIOR  ') + state.outdoor, [3.16, 1.20, 0.05], outdoorTone, 0, -9);
    badge(state.heating ? '−Q' : '+Q', mix(...heatGuides[0], 0.5), indoorTone, 0, compact ? 15 : 17);
    badge(state.heating ? '+Q' : '−Q', mix(...heatGuides[1], 0.5), outdoorTone, 0, compact ? 12 : 16);
    badge(compact ? '−W' : 'RED ELÉCTRICA  −W', electricity[0], colors.work, compact ? 0 : -9, 12);
    badge('+W', compressor, colors.work, compact ? -17 : -29, compact ? 16 : 19);

    if (!state.showParts) return;
    const labels = compact ? ['1', '2', '3', '4', '5'] : [
      '1  Batería interior', '2  Batería exterior', '3  Compresor', '4  Válvula', '5  Tuberías',
    ];
    const offsets = compact ? [[-9, -10], [9, -11], [12, -7], [13, 4], [0, -10]]
      : [[31, -30], [38, -21], [47, -5], [46, 15], [0, -20]];
    const active = [state.heating ? 1 : 3, state.heating ? 3 : 1, 0, 2, -1];
    parts.forEach((point, index) => {
      const tone = state.phase === active[index] && state.valid ? '#f4f7ff' : '#a9bdd9';
      badge(labels[index], point, tone, ...offsets[index], true);
    });
  }

  function draw() {
    if (!setViewport()) return;
    background();
    drawUnits();
    const indoorTone = state.heating ? colors.hot : colors.cold;
    const outdoorTone = state.heating ? colors.cold : colors.hot;
    streams[0].forEach((stream, i) => airflow(stream, colors.neutral, i, true));
    streams[1].forEach((stream, i) => airflow(stream, indoorTone, i));
    streams[2].forEach((stream, i) => airflow(stream, outdoorTone, i));
    for (const [index, hot] of [[0, state.heating], [1, !state.heating]]) {
      const [air, unit] = heatGuides[index];
      const [from, to] = hot ? [unit, air] : [air, unit];
      const tone = hot ? colors.hot : colors.cold;
      line([from, to], tone, 2.15, state.valid ? 0.92 : 0.23);
      arrow(from, to, tone, state.valid ? 1 : 0.32);
    }
    const workAlpha = !state.valid ? 0.22 : state.phase === 0 ? 0.96 : 0.61;
    line(electricity, colors.work, 1.65, workAlpha, true);
    arrow(electricity[2], electricity[3], colors.work, workAlpha);
    annotations();
  }

  function orbit(dx, dy) {
    yaw = Math.max(-0.48, Math.min(0.55, yaw + dx));
    pitch = Math.max(0.1, Math.min(0.53, pitch + dy));
    draw();
  }

  function reset() {
    yaw = home.yaw;
    pitch = home.pitch;
    draw();
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (event.pointerType === 'touch' && !canvas.hasPointerCapture(event.pointerId) && Math.abs(dx) < 4) return;
    if (!canvas.hasPointerCapture(event.pointerId)) canvas.setPointerCapture(event.pointerId);
    drag.x = event.clientX;
    drag.y = event.clientY;
    orbit(dx * 0.008, dy * 0.005);
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(name, () => { drag = null; });
  }
  canvas.addEventListener('keydown', (event) => {
    const moves = { ArrowLeft: [-0.09, 0], ArrowRight: [0.09, 0], ArrowUp: [0, 0.055], ArrowDown: [0, -0.055] };
    if (event.key === 'Home') {
      event.preventDefault();
      reset();
    } else if (event.key in moves) {
      event.preventDefault();
      orbit(...moves[event.key]);
    }
  });
  new ResizeObserver(draw).observe(canvas);

  return {
    draw,
    reset,
    update(next) { state = next; draw(); },
    advance(deltaMs, visible) {
      elapsed += deltaMs / 1000;
      if (visible) draw();
    },
    restart() { elapsed = 0; },
  };
}
