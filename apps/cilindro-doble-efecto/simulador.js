(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const buttons = selector => [...document.querySelectorAll(selector)];
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const playbackSelect = $('playback-speed');
  let playbackRate = Number(playbackSelect.value);
  const numbers = Object.fromEntries(['D','d','L','p','Q','n'].map(key => [key, $(key)]));
  const fmt = (value, decimals = 2) => {
    if (value !== 0 && Math.abs(value) < .5 * 10 ** -decimals) return value.toExponential(2).replace('.',',');
    return value.toLocaleString('es-ES', { maximumFractionDigits: decimals });
  };
  const unit = (value, suffix, decimals) => fmt(value, decimals) + ' ' + suffix;
  const base = { D: 50, d: 20, L: 100, p: 6, Q: 12, n: 10 };
  const experimentB = { ...base, d: 32 };
  const labels = { D:'Diámetro del émbolo', d:'Diámetro del vástago', L:'Carrera', p:'Presión', Q:'Caudal', n:'Cadencia' };

  function model(config) {
    // Secciones en m², carrera en m, presión en Pa y caudal en m³/s.
    const A = Math.PI / 4 * (config.D / 1000) ** 2;
    const B = Math.PI / 4 * ((config.D - config.d) / 1000) * ((config.D + config.d) / 1000);
    const length = config.L / 1000;
    const pressure = config.p * 1e5;
    const flow = config.Q / 60000;
    const stroke = area => ({
      area, force: pressure * area, speed: flow / area,
      volume: area * length * 1000, time: area * length / flow
    });
    const a = stroke(A), b = stroke(B);
    const volume = a.volume + b.volume;
    const time = a.time + b.time;
    return { a, b, volume, time, maxRate: 60 / time, mean: volume * config.n, free: volume * config.n * (config.p + 1) };
  }

  let mode = 'air', data = null, result = null;
  let position = 0, elapsed = 0, direction = 'advance', phase = 'ready', cycling = false, previousFrame = 0, request = 0;
  const canvas = $('circuit');
  const ctx = canvas.getContext('2d');
  const canvasFont = getComputedStyle(document.body).getPropertyValue('--sans').trim();
  const feed = '#6595ff', out = '#ffc465', dim = '#93a7c7', bright = '#edf4ff';
  const tones = new Map([feed,out,dim].map(hex => [hex,[1,3,5].map(i => parseInt(hex.slice(i,i+2),16))]));
  let exploringParts = false;

  function traceFlow(points, color, count, drawParticle, offset = 0) {
    if (reducedMotion.matches || !result || (phase !== 'running' && phase !== 'paused')) return;
    const segments = [];
    let length = 0;
    for (let i=1;i<points.length;i++) {
      const start = points[i-1];
      const delta = points[i].map((coordinate,axis) => coordinate-start[axis]);
      const size = Math.hypot(...delta);
      if (!size) continue;
      segments.push({start,delta,size,begin:length});
      length += size;
    }
    if (!length) return;
    const strokeProgress = direction === 'advance' ? position : 1-position;
    const shift = (strokeProgress * 2.4 + offset) % 1;
    for (let i=0;i<count;i++) {
      const distance = ((i/count + shift) % 1)*length;
      const segment = segments.find(part => distance < part.begin+part.size) ?? segments.at(-1);
      drawParticle(segment.start.map((coordinate,axis) =>
        coordinate+segment.delta[axis]*(distance-segment.begin)/segment.size),color);
    }
  }

  function paintParticle(context,x,y,color,radius) {
    context.beginPath();
    context.arc(x,y,radius,0,Math.PI*2);
    context.fillStyle = color;
    context.fill();
    context.beginPath();
    context.arc(x,y,radius*.48,0,Math.PI*2);
    context.fillStyle = '#fff8e9';
    context.fill();
  }

  function path(points, color, width = 2) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    points.forEach(([x,y], i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
    ctx.stroke();
  }

  function arrow(points, color, width = 2.4) {
    path(points, color, width);
    const [x,y] = points.at(-1), [u,v] = points.at(-2);
    const angle = Math.atan2(y-v,x-u);
    path([[x-8*Math.cos(angle-.46), y-8*Math.sin(angle-.46)], [x,y],
      [x-8*Math.cos(angle+.46), y-8*Math.sin(angle+.46)]], color, width);
  }

  function rect(x,y,w,h,fill,stroke) {
    if (fill) { ctx.fillStyle = fill; ctx.fillRect(x,y,w,h); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.strokeRect(x,y,w,h); }
  }

  function label(value,x,y,color = bright,size = 15, align = 'left') {
    ctx.fillStyle = color;
    ctx.font = '650 ' + size + 'px ' + canvasFont;
    ctx.textAlign = align;
    ctx.fillText(value,x,y);
  }

  function dot(x,y,color,radius = 4) {
    ctx.beginPath(); ctx.arc(x,y,radius,0,Math.PI*2); ctx.fillStyle = color; ctx.fill();
  }

  function draw() {
    ctx.setTransform(1.5,0,0,1.5,0,0);
    rect(0,0,700,370,'#101b30');
    for (let x=10;x<700;x+=16) for (let y=10;y<370;y+=16) dot(x,y,'#273752',.8);
    const advancing = direction === 'advance';
    const aColor = result ? (advancing ? feed : out) : dim;
    const bColor = result ? (advancing ? out : feed) : dim;
    const piston = 163 + 155 * position;
    const rodSize = data ? 10 + 26 * data.d / data.D : 20;
    const rodEnd = piston + 289;
    const rodLabel = (rodEnd + 425) / 2;
    label(exploringParts ? 'A · Cámara plena' : 'A',94,34,aColor,19);
    label(exploringParts ? 'B · Cámara anular' : 'B',284,34,bColor,19);
    if (exploringParts) {
      label('Vástago',rodLabel,63,bright,17,'center');
      label('Émbolo',piston+6,63,bright,17,'center');
    }
    rect(94,71,331,107,'#253552',dim);
    rect(108,83,piston-108,83, advancing && result ? '#263f78' : '#513c32');
    rect(piston+12,83,404-piston,83, !advancing && result ? '#263f78' : '#513c32');
    if (!result) rect(108,83,308,83,'#233047');
    const steel = ctx.createLinearGradient(0,109,0,143);
    steel.addColorStop(0,'#e1ebff'); steel.addColorStop(.55,'#a4b7d5'); steel.addColorStop(1,'#667d9e');
    rect(piston+8,124.5-rodSize/2,rodEnd-piston-8,rodSize,steel);
    rect(piston,83,12,83,steel,bright);
    rect(94,71,13,107,'#475e81',dim);
    rect(416,71,9,53-rodSize/2,'#475e81');
    rect(416,125+rodSize/2,9,53-rodSize/2,'#475e81');
    if (exploringParts) {
      path([[rodLabel,68],[rodLabel,101]],dim,1.2);
      path([[piston+6,68],[piston+6,83]],dim,1.2);
    }
    drawValve(advancing,aColor,bColor,piston,rodSize);
    if (phase === 'running') {
      const x = rodEnd + 18;
      arrow(advancing ? [[x,125],[x+38,125]] : [[x+38,125],[x,125]],feed,3);
    }
  }

  function drawValve(advancing, aColor, bColor, piston, rodSize) {
    const air = mode === 'air';
    const supply = result ? feed : dim;
    const exhaust = result ? out : dim;
    const fixed = 250, width = 126;
    const { a, b, p, leftEscape, rightEscape } = valvePorts(fixed,air);
    const valveTop = 241, valveBottom = 299;
    path([[154,178],[154,204],[a,204],[a,valveTop]],aColor,3);
    path([[397,178],[397,204],[b,204],[b,valveTop]],bColor,3);
    dot(154,178,aColor); dot(397,178,bColor);

    // The working ports and the external plumbing stay at the same coordinates.
    arrow([[p,332],[p,valveBottom]],supply,3);
    if (air) {
      arrow([[leftEscape,valveBottom],[leftEscape,327]],advancing ? dim : exhaust,2.4);
      arrow([[rightEscape,valveBottom],[rightEscape,327]],advancing ? exhaust : dim,2.4);
      label(exploringParts ? '5 · Escape' : '5',leftEscape-5,347,advancing ? dim : exhaust,16,'right');
      label(exploringParts ? '1 · Aire' : '1',p,353,supply,16,'center');
      label(exploringParts ? '3 · Escape' : '3',rightEscape+5,347,advancing ? exhaust : dim,16);
    } else {
      arrow([[rightEscape,valveBottom],[rightEscape,327]],exhaust,2.4);
      label(exploringParts ? 'P · Bomba' : 'P',p-3,350,supply,16,'right');
      label(exploringParts ? 'T · Depósito' : 'T',rightEscape+4,350,exhaust,16);
    }

    // The two position boxes always keep the same order and slide as one symbol.
    const first = advancing ? fixed : fixed-width;
    for (const [index,isAdvance] of [true,false].entries()) {
      const x = first + index * width;
      const active = isAdvance === advancing;
      rect(x,valveTop,width,valveBottom-valveTop,active ? '#243b60' : '#16243b',dim);
      drawValveBox(x,isAdvance,air,active ? supply : dim,active ? exhaust : dim);
      label(isAdvance ? 'Avance' : 'Retroceso',x+width/2,228,active ? bright : dim,14,'center');
    }
    ctx.strokeStyle = bright;
    ctx.lineWidth = 2;
    ctx.strokeRect(fixed-1,valveTop-1,width+2,valveBottom-valveTop+2);
    if (exploringParts) {
      label(air ? 'Válvula 5/2' : 'Válvula 4/2',592,257,bright,19,'center');
      label('Posición activa',592,280,dim,16,'center');
      path([[520,276],[520,312],[376,312],[376,301]],dim,1.3);
    }

    const chamberA = [[a,valveTop],[a,204],[154,204],[154,178],[154,116],[piston-7,116]];
    const chamberB = [[b,valveTop],[b,204],[397,204],[397,178],[397,137+rodSize/2],[piston+19,137+rodSize/2]];
    const inlet = advancing ? chamberA : chamberB;
    const outlet = advancing ? chamberB : chamberA;
    const exit = air && !advancing ? leftEscape : rightEscape;
    const drawParticle = ([x,y],color) => paintParticle(ctx,x,y,color,3.8);
    traceFlow([[p,332],[p,valveBottom],...inlet],feed,12,drawParticle);
    traceFlow([...outlet.reverse(),[exit,valveBottom],[exit,327]],out,12,drawParticle,.04);
  }

  function valvePorts(x,air) {
    return { a:x+28,b:x+98,p:x+(air ? 63 : 28),leftEscape:x+13,rightEscape:x+(air ? 113 : 98) };
  }

  function drawValveBox(x, advancing, air, supply, exhaust) {
    const { a, b, p, leftEscape, rightEscape } = valvePorts(x,air);
    const top = 241, bottom = 299;
    arrow([[p,bottom],[advancing ? a : b,top]],supply);
    if (advancing || air) {
      arrow([[advancing ? b : a,top],[advancing ? rightEscape : leftEscape,bottom]],exhaust);
    } else {
      path([[a,top],[a+28,top+19]],exhaust,2.4);
      arrow([[a+42,top+29],[rightEscape,bottom]],exhaust);
    }
    if (air) {
      const capped = advancing ? leftEscape : rightEscape;
      path([[capped,bottom],[capped,bottom-10]],dim,1.4);
      path([[capped-5,bottom-10],[capped+5,bottom-10]],dim,1.4);
    }
  }

  const view3d = $('view3d');
  const ctx3d = view3d.getContext('2d');
  const layer = createDepthLayer();
  const initialOrbit = { yaw:-21, pitch:19 };
  const orbit = { ...initialOrbit };
  let view = '3d';

  function draw3d() {
    const g = ctx3d;
    g.setTransform(1.5,0,0,1.5,0,0);
    const light = g.createRadialGradient(320,130,0,320,130,395);
    light.addColorStop(0,'#344964');
    light.addColorStop(1,'#0a1426');
    g.fillStyle = light;
    g.fillRect(0,0,700,370);
    const yaw = orbit.yaw * Math.PI / 180;
    const pitch = orbit.pitch * Math.PI / 180;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const project = (x,y,z) => {
      const depth = z*cy-x*sy;
      return [317+x*cy+z*sy,181-y*cp+depth*sp,depth*cp+y*sp];
    };
    // Proyección ortográfica. La profundidad crece hacia el observador.
    layer.begin(700,370,1.5);
    const face = (points,color) => {
      const xy = [], reciprocalDepth = [];
      for (const point of points) {
        const [x,y,z] = project(...point);
        xy.push(x,y);
        reciprocalDepth.push(500+z);
      }
      layer.face({xy,reciprocalDepth},color);
    };
    const point = (x,r,a) => [x,r*Math.sin(a),r*Math.cos(a)];
    const steps = 32;
    const tau = 2*Math.PI;
    function wall(x1,x2,r,start,sweep,paint) {
      for(let i=0;i<steps;i++) {
        const a = start+sweep*i/steps, b = start+sweep*(i+1)/steps;
        face([point(x1,r,a),point(x2,r,a),point(x2,r,b),point(x1,r,b)],paint((a+b)/2));
      }
    }
    function cap(x,outer,inner,paint) {
      for(let i=0;i<steps;i++) {
        const a=tau*i/steps,b=tau*(i+1)/steps;
        face([point(x,inner,a),point(x,outer,a),point(x,outer,b),point(x,inner,b)],paint);
      }
    }
    function metal(angle, light = 52) {
      const a = angle-pitch;
      const v = 2.2*light + 54*Math.sin(a) + 72*Math.max(0,Math.cos(a-.38))**18;
      return [v-18,v,v+21];
    }
    const advancing = direction === 'advance';
    const colorA = result ? advancing ? feed : out : dim;
    const colorB = result ? advancing ? out : feed : dim;
    const tubeStart = -216, tubeEnd = 118, radius = 68;
    const piston = -168+198*position;
    const rodRadius = data ? Math.max(4,60*data.d/data.D) : 26;
    const rodEnd = piston+323;
    const shellStart = Math.PI*.43, shellSweep = Math.PI*1.14;
    const chamberTint = (color,a) => tones.get(color).map(c => c*(.52-.21*Math.sin(a)));
    const seal = [25,37,54];
    wall(tubeStart,tubeEnd,radius,shellStart,shellSweep,a => metal(a,39));
    wall(tubeStart,piston,63,shellStart,shellSweep,a => chamberTint(colorA,a));
    wall(piston+12,tubeEnd,63,shellStart,shellSweep,a => chamberTint(colorB,a));
    for (const a of [shellStart,shellStart+shellSweep]) {
      face([point(tubeStart,63,a),point(tubeEnd,63,a),point(tubeEnd,radius,a),point(tubeStart,radius,a)],[207,223,242]);
    }
    for (const [x1,x2,inner] of [[-229,-215,0],[117,132,rodRadius]]) {
      wall(x1,x2,71,0,tau,a => metal(a,47));
      cap(x1,71,inner,[98,123,151]);
      cap(x2,71,inner,[148,174,201]);
    }
    wall(piston,piston+13,62,0,tau,a => metal(a,50));
    for (const x of [piston+2,piston+9]) wall(x,x+3,63,0,tau,() => seal);
    cap(piston,62,0,[140,161,190]);
    cap(piston+13,62,rodRadius,[187,205,225]);
    const bush = Math.min(67,rodRadius+10);
    wall(132,139,bush,0,tau,a => metal(a,39));
    cap(139,bush,rodRadius+3,[167,184,205]);
    cap(139,rodRadius+3,rodRadius,seal);
    wall(piston+12,rodEnd,rodRadius,0,tau,a => metal(a,66));
    cap(rodEnd,rodRadius,0,[212,230,248]);
    for (let x=rodEnd-13;x<rodEnd-1;x+=3) wall(x,x+1,rodRadius+.3,0,tau,a => metal(a,36));
    for (const [x,color] of [[-189,colorA],[91,colorB]]) {
      for(let i=0;i<16;i++) {
        const a=tau*i/16,b=tau*(i+1)/16;
        const port = (y,t,r=10) => [x+r*Math.cos(t),y,-21+r*Math.sin(t)];
        face([port(57,a),port(90,a),port(90,b),port(57,b)],tones.get(color));
        face([port(66,a,14),port(77,a,14),port(77,b,14),port(66,b,14)],metal(a,54));
        for (const [y,r] of [[77,14],[90,10]]) {
          face([port(y,a,r),port(y,b,r),port(y,b,7),port(y,a,7)],[201,219,240]);
        }
        face([[x,90,-21],port(90,a,7),port(90,b,7)],seal);
      }
    }
    const drawParticle = (point,color) => {
      const [x,y,depth] = project(...point);
      const dot = {xy:[x,y],depth:1/(500+depth),worldRadius:0,alpha:1};
      layer.sphere({...dot,depth:1/(501+depth),radius:1.75,rgb:[255,248,233]});
      layer.sphere({...dot,radius:3.65,rgb:tones.get(color)});
    };
    for (const [portX, nearPiston, radius, incoming] of [
      [-189,piston-7,43,advancing],
      [91,piston+20,(rodRadius+63)/2,!advancing]
    ]) {
      const color = incoming ? feed : out;
      for (const [index,angle] of [.27*Math.PI,.46*Math.PI].entries()) {
        const track = point(portX,radius,angle);
        const points = [[portX,112,-21],[portX,89,-21],[portX,54,-21],track,point(nearPiston,radius,angle)];
        traceFlow(incoming ? points : points.reverse(),color,5,drawParticle,index*.08);
      }
    }
    layer.composite(g,700,370);
    function annotation(text,x,y,target,color,align) {
      const [px,py] = project(...target);
      g.beginPath();
      g.moveTo(x,y+7);
      g.lineTo(px,py);
      g.strokeStyle = color;
      g.lineWidth = 1.15;
      g.stroke();
      g.beginPath(); g.arc(px,py,3,0,tau);
      g.fillStyle = color; g.fill();
      g.textAlign = align;
      g.font = '650 ' + (view3d.clientWidth < 430 ? 23 : 18) + 'px ' + canvasFont;
      g.fillText(text,x,y);
    }
    if (!exploringParts) return;
    annotation('A · Cámara plena',91,48,[-189,90,-21],colorA,'left');
    annotation('B · Cámara anular',419,48,[91,90,-21],colorB,'left');
    annotation('Émbolo',284,327,[piston+7,-47,30],bright,'center');
    annotation('Vástago',575,308,[Math.max(rodEnd-16,139),0,rodRadius],bright,'center');
  }

  function drawPhase() {
    const surface = $('phaseGraph');
    const graph = surface.getContext('2d');
    const compact = surface.clientWidth < 470;
    const width = compact ? 340 : 640, height = compact ? 175 : 208;
    graph.setTransform(surface.width/width,0,0,surface.height/height,0,0);
    graph.clearRect(0,0,width,height);
    const left = compact ? 48 : 83;
    const right = width - (compact ? 30 : 45);
    const middle = (left+right)/2;
    const top = compact ? 32 : 45, bottom = compact ? 122 : 154;
    const line = (points,color,width=1) => {
      graph.strokeStyle=color;
      graph.lineWidth=width;
      graph.beginPath();
      for (const [i,[x,y]] of points.entries()) i ? graph.lineTo(x,y) : graph.moveTo(x,y);
      graph.stroke();
    };
    const text = (value,x,y,align='center',color='#435774') => {
      graph.font='650 ' + (compact ? 13 : 17) + 'px ' + canvasFont;
      graph.fillStyle=color;
      graph.textAlign=align;
      graph.fillText(value,x,y);
    };
    graph.fillStyle='#eef4ff'; graph.fillRect(left,top,middle-left,bottom-top);
    graph.fillStyle='#fff5e0'; graph.fillRect(middle,top,right-middle,bottom-top);
    graph.setLineDash([5,4]);
    line([[left,top],[right,top]],'#a4b3cc');
    line([[middle,top],[middle,bottom]],'#a4b3cc');
    line([[right,top],[right,bottom]],'#a4b3cc');
    graph.setLineDash([]);
    line([[left,31],[left,bottom],[right+11,bottom]],'#536176',1.5);
    text('x (mm)',left,21,'left');
    text(result ? fmt(data.L) : 'L',left-8,top+6,'right');
    text('0',left-8,bottom+5,'right');
    text('Paso 0',left,bottom+23);
    text('Paso 1',middle,bottom+23);
    text('Paso 2',right,bottom+23);
    text('A+ · Avance',(left+middle)/2,bottom+45,'center','#194ccb');
    text('A− · Retroceso',(middle+right)/2,bottom+45,'center','#81540b');
    line([[left,bottom],[middle,top]],result ? '#255ce3' : '#a6b0bd',3);
    line([[middle,top],[right,bottom]],result ? '#b67513' : '#a6b0bd',3);
    if (result) {
      const y = bottom-(bottom-top)*position;
      const x = direction === 'advance' ? left+(middle-left)*position : right-(right-middle)*position;
      graph.beginPath();
      graph.arc(x,y,7,0,2*Math.PI);
      graph.fillStyle='#101b30'; graph.fill();
      graph.strokeStyle='#fff'; graph.lineWidth=2; graph.stroke();
    }
  }

  function syncView() {
    if (view === '3d') draw3d();
    else draw();
  }

  function updatePartsCaption() {
    $('parts-caption').hidden = !exploringParts;
    $('parts-caption').textContent = view === '3d'
      ? 'El émbolo separa la cámara plena (A) de la anular (B). El vástago se desplaza con el émbolo.'
      : 'La distribuidora alimenta una cámara y comunica la otra con el escape o el depósito.';
  }

  $('explore-parts').addEventListener('click',() => {
    exploringParts = !exploringParts;
    $('explore-parts').setAttribute('aria-pressed',String(exploringParts));
    updatePartsCaption();
    syncView();
  });

  function setView(next) {
    view = next;
    const is3d = view === '3d';
    buttons('[data-view]').forEach(control => control.setAttribute('aria-pressed',String(control.dataset.view === view)));
    canvas.hidden = is3d;
    view3d.hidden = $('camera-controls').hidden = $('camera-help').hidden = !is3d;
    updatePartsCaption();
    syncView();
  }

  buttons('[data-view]').forEach(button => button.addEventListener('click',() => setView(button.dataset.view)));

  function rotateView(dx, dy) {
    orbit.yaw = Math.max(-65,Math.min(65,orbit.yaw+dx));
    orbit.pitch = Math.max(-35,Math.min(55,orbit.pitch+dy));
    draw3d();
  }

  $('camera-reset').addEventListener('click',() => {
    Object.assign(orbit,initialOrbit);
    draw3d();
  });

  let drag = null;
  view3d.addEventListener('pointerdown',event => {
    if (drag || !event.isPrimary || event.button !== 0) return;
    if (event.pointerType === 'mouse') {
      event.preventDefault();
      view3d.focus({preventScroll:true});
    }
    view3d.setPointerCapture(event.pointerId);
    drag = { id:event.pointerId, x:event.clientX, y:event.clientY };
    view3d.classList.add('dragging');
  });
  view3d.addEventListener('pointermove',event => {
    if (event.pointerId !== drag?.id) return;
    const degreesPerPixel = 165 / Math.max(view3d.clientWidth,280);
    rotateView((event.clientX-drag.x)*degreesPerPixel,(drag.y-event.clientY)*degreesPerPixel);
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  function endDrag(event) {
    if (event.pointerId !== drag?.id) return;
    drag = null;
    view3d.classList.remove('dragging');
  }
  for (const event of ['pointerup','pointercancel','lostpointercapture']) {
    view3d.addEventListener(event,endDrag);
  }
  const cameraKeys = {
    ArrowLeft:[-6,0], ArrowRight:[6,0], ArrowUp:[0,6], ArrowDown:[0,-6]
  };
  view3d.addEventListener('keydown',event => {
    if (!Object.hasOwn(cameraKeys,event.key)) return;
    event.preventDefault();
    rotateView(...cameraKeys[event.key]);
  });

  function render() {
    syncView();
    drawPhase();
    $('travel').value = position;
    const distance = result ? unit(position * data.L,'mm',1) : '— mm';
    $('readout').textContent = 'x = ' + distance + ' · t físico = ' + unit(elapsed,'s',2);
    const states = {
      ready:'Preparado', running:direction === 'advance' ? 'Avance' : 'Retroceso',
      paused:'En pausa', finished:position >= 1 ? 'Vástago extendido' : 'Vástago retraído'
    };
    const state = result ? states[phase] : 'Parámetros inválidos';
    if ($('state').textContent !== state) $('state').textContent = state;
    $('step').disabled = !result;
    $('pause').disabled = !result || !['running','paused'].includes(phase);
    $('pause').textContent = phase === 'paused' ? 'Reanudar' : 'Pausar';
    const p = mode === 'air' ? '1' : 'P', e = mode === 'air' ? (direction === 'advance' ? '3' : '5') : 'T';
    const route = direction === 'advance' ? p + ' → A · B → ' + e : p + ' → B · A → ' + e;
    const routeText = result ? route : 'Revisa los parámetros';
    if ($('route').textContent !== routeText) $('route').textContent = routeText;
    const advancing = direction === 'advance';
    for (const [id, supply] of [['pressureA', advancing], ['pressureB', !advancing]]) {
      const reading = result ? unit(supply ? data.p : 0,'bar') : '—';
      const cell = $(id);
      if (cell.textContent !== reading) cell.textContent = reading;
      cell.classList.toggle('supply', !!result && supply);
    }
  }

  function stop() {
    cancelAnimationFrame(request);
    request = 0;
    previousFrame = 0;
  }

  function resetMotion() {
    stop();
    position = 0;
    elapsed = 0;
    direction = 'advance';
    phase = 'ready';
    cycling = false;
  }

  function updatePlaybackDuration() {
    $('playback-duration').textContent = result
      ? 'Duración aproximada de la animación del ciclo · ' + unit(result.time / playbackRate,'s',2)
      : '';
  }

  function tick(timestamp) {
    // El factor de reproducción convierte el intervalo de pantalla en tiempo del modelo.
    let dt = previousFrame ? (timestamp - previousFrame) / 1000 * playbackRate : 0;
    previousFrame = timestamp;
    while (phase === 'running' && dt > 0) {
      const advance = direction === 'advance';
      const duration = advance ? result.a.time : result.b.time;
      const remaining = (advance ? 1 - position : position) * duration;
      const step = Math.min(dt, remaining);
      dt -= step;
      elapsed += step;
      if (step < remaining) {
        position += (advance ? 1 : -1) * step / duration;
      } else {
        position = advance ? 1 : 0;
        if (cycling && advance) direction = 'retreat';
        else phase = 'finished';
      }
    }
    render();
    if (phase === 'running') request = requestAnimationFrame(tick);
    else stop();
  }

  function move(command) {
    if (!result) return;
    stop();
    cycling = command === 'cycle';
    if (cycling) position = 0;
    direction = command === 'retreat' ? 'retreat' : 'advance';
    elapsed = 0;
    phase = (direction === 'advance' && position >= 1) || (direction === 'retreat' && position <= 0) ? 'finished' : 'running';
    render();
    if (phase === 'running') request = requestAnimationFrame(tick);
  }

  function recalculate() {
    resetMotion();
    const values = {}, messages = [];
    for (const [key,input] of Object.entries(numbers)) {
      const value = input.valueAsNumber;
      const invalid = !Number.isFinite(value) || value < Number(input.min) || value > Number(input.max);
      input.setAttribute('aria-invalid', String(invalid));
      if (invalid) messages.push(labels[key] + ' entre ' + fmt(Number(input.min)) + ' y ' + input.max + '.');
      values[key] = value;
    }
    if (values.d >= values.D) {
      numbers.d.setAttribute('aria-invalid','true');
      messages.push('El vástago debe tener un diámetro menor que el émbolo.');
    }
    $('errors').hidden = !messages.length;
    $('errors').textContent = messages.join(' ');
    data = messages.length ? null : values;
    result = data ? model(data) : null;
    buttons('[data-move]').forEach(button => { button.disabled = !result; });
    const air = mode === 'air';
    $('returnLabel').textContent = air ? 'Escape a la atmósfera' : 'Retorno al depósito';
    $('modeNote').textContent = air ? 'Aire comprimido · válvula 5/2' : 'Aceite hidráulico · válvula 4/2';
    $('flowNote').textContent = air ? 'Q se mide a la presión de trabajo en la cámara.' : 'Q es el caudal de aceite que entra en la cámara.';
    $('calcIntro').textContent = air ? 'Modo neumático · Aire comprimido' : 'Modo hidráulico · Aceite en circuito cerrado';
    $('metricFa').textContent = result ? unit(result.a.force,'N') : '—';
    $('metricFr').textContent = result ? unit(result.b.force,'N') : '—';
    $('metricT').textContent = result ? unit(result.time,'s',3) : '—';
    $('metricV').textContent = result ? unit(result.volume,'L',4) : '—';
    $('results').hidden = !result;
    $('invalidBank').hidden = !!result;
    $('phaseTimes').textContent = result
      ? 'Duraciones calculadas · A+ ' + unit(result.a.time,'s',3) + ' · A− ' + unit(result.b.time,'s',3)
      : 'Corrige los parámetros para recuperar la posición y las duraciones.';
    if (result) displayCalculations();
    updatePlaybackDuration();
    render();
  }

  function applyConfig(nextMode, config) {
    mode = nextMode;
    buttons('[data-mode]').forEach(button => button.setAttribute('aria-pressed', String(mode === button.dataset.mode)));
    for (const key of Object.keys(numbers)) numbers[key].value = config[key];
    recalculate();
  }

  function tableRow(title, ...cells) {
    return '<tr><th scope="row">' + title + '</th>' + cells.map(cell => '<td>' + cell + '</td>').join('') + '</tr>';
  }

  function work(expression, resultText) {
    return '<span class="formula">' + expression + '</span><br><strong>' + resultText + '</strong>';
  }

  function displayCalculations() {
    const {a,b,volume,time,maxRate,mean,free} = result;
    const A = fmt(a.area * 1e6,4), B = fmt(b.area * 1e6,4);
    const q = fmt(data.Q,4);
    const row = (title, first, second, renderValue) => tableRow(title, work(first,renderValue(a)), work(second,renderValue(b)));
    $('strokes').innerHTML = [
      row('Área efectiva', 'π · ' + fmt(data.D) + '² / 4', 'π · (' + fmt(data.D) + '² − ' + fmt(data.d) + '²) / 4', s => unit(s.area * 1e6,'mm²',4)),
      row('Fuerza · F = p · A', ...[A,B].map(area => fmt(data.p,4) + ' · 10⁵ Pa · ' + area + ' · 10⁻⁶ m²'), s => unit(s.force,'N')),
      row('Volumen · V = A · L', ...[A,B].map(area => area + ' mm² · ' + fmt(data.L) + ' mm ÷ 10⁶'), s => unit(s.volume,'L',5)),
      row('Velocidad · v = Q / A', ...[A,B].map(area => '(' + q + ' ÷ 60 000) m³/s ÷ (' + area + ' · 10⁻⁶ m²)'), s => unit(s.speed,'m/s',5)),
      row('Tiempo · t = L / v', ...[a,b].map(s => '(' + fmt(data.L) + ' ÷ 1 000) m ÷ ' + fmt(s.speed,7) + ' m/s'), s => unit(s.time,'s',4))
    ].join('');
    const totals = [
      tableRow('Volumen por ciclo · Vₐ + Vᵦ', unit(a.volume,'L',5) + ' + ' + unit(b.volume,'L',5), unit(volume,'L/ciclo',5)),
      tableRow('Tiempo activo · tₐ + tᵦ', unit(a.time,'s',4) + ' + ' + unit(b.time,'s',4), unit(time,'s',4)),
      tableRow('Cadencia máxima ideal · 60 / t', '60 s/min ÷ ' + unit(time,'s',4), unit(maxRate,'ciclos/min')),
      tableRow(mode === 'air' ? 'Caudal medio a presión de trabajo · V · n' : 'Caudal medio de aceite hacia el cilindro · V · n',
        unit(volume,'L/ciclo',5) + ' × ' + unit(data.n,'ciclos/min',4), unit(mean,'L/min',4))
    ];
    if (mode === 'air') totals.push(tableRow('Caudal equivalente de aire libre · Qₘ · pₐᵦₛ / pᵣₑ𝒻',
      unit(mean,'L/min',4) + ' × (' + fmt(data.p,4) + ' + 1) bar / 1 bar', unit(free,'L/min a 1 bar abs.',4)));
    $('totals').innerHTML = totals.join('');
    $('cadenceMsg').textContent = data.n > maxRate * (1 + 1e-10)
      ? 'La cadencia solicitada excede el máximo ideal. Los caudales medios calculados son los requeridos para esa cadencia.'
      : 'La cadencia solicitada puede alcanzarse con el caudal indicado en el modelo ideal.';
  }

  const tabs = buttons('[role=tab]');
  function pauseMotion() {
    if (phase !== 'running') return;
    stop();
    phase = 'paused';
    render();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseMotion();
  });

  function selectTab(selected, focus = false) {
    if (selected.id !== 'tab-sim') pauseMotion();
    for (const tab of tabs) {
      const active = tab === selected;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      $(tab.getAttribute('aria-controls')).hidden = !active;
    }
    if (focus) selected.focus({preventScroll:true});
  }
  for (const tab of tabs) {
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', event => {
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
      event.preventDefault();
      const offset = event.key === 'ArrowRight' ? 1 : -1;
      const adjacent = (tabs.indexOf(tab)+offset+tabs.length) % tabs.length;
      const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1) : tabs[adjacent];
      selectTab(next,true);
    });
  }

  $('open-bank').addEventListener('click',() => selectTab($('tab-bank'),true));
  const modeInputs = {air:base,oil:{...base,p:60}};
  buttons('[data-mode]').forEach(button => button.addEventListener('click', () => {
    const next = button.dataset.mode;
    if (next === mode) return;
    if (data) modeInputs[mode] = data;
    applyConfig(next,modeInputs[next]);
  }));
  Object.values(numbers).forEach(input => input.addEventListener('input',recalculate));
  playbackSelect.addEventListener('change',() => {
    playbackRate = Number(playbackSelect.value);
    updatePlaybackDuration();
  });
  buttons('[data-move]').forEach(button => button.addEventListener('click',() => move(button.dataset.move)));
  $('reset').addEventListener('click',() => { resetMotion(); render(); });
  $('step').addEventListener('click', () => {
    if (!result) return;
    stop();
    // Desde un extremo comienza la carrera opuesta. A mitad, termina la actual.
    if (position === 0) {
      direction = 'advance';
      elapsed = 0;
    } else if (position === 1) direction = 'retreat';
    const forward = direction === 'advance';
    elapsed += forward ? (1 - position) * result.a.time : position * result.b.time;
    position = forward ? 1 : 0;
    cycling = false;
    phase = 'finished';
    render();
  });
  $('pause').addEventListener('click',() => {
    if (phase === 'running') return pauseMotion();
    if (phase === 'paused') {
      phase = 'running';
      request = requestAnimationFrame(tick);
    }
    render();
  });

  for (const [id, config, labelText] of [['caseA',base,'A'],['caseB',experimentB,'B']]) {
    $(id).addEventListener('click',() => {
      applyConfig('air',config);
      $('experimentState').textContent = 'Caso ' + labelText + ' cargado. Abre Simulación para accionar el cilindro.';
    });
  }
  buttons('[name=prediction]').forEach(input => input.addEventListener('change',() => {
    $('feedback').textContent = '';
    $('comparison').hidden = true;
  }));
  $('compare').addEventListener('click',() => {
    const selected = document.querySelector('[name=prediction]:checked');
    if (!selected) {
      $('feedback').textContent = 'Selecciona una predicción para comprobarla.';
      return;
    }
    const first = model(base), second = model(experimentB);
    const delta = (a,b) => unit((b/a-1)*100,'%',1);
    $('feedback').textContent = (selected.value === 'a' ? 'Predicción correcta. ' : 'Revisa tu predicción. ') +
      'En retroceso disminuye el área anular, así que a presión fija la fuerza baja y a caudal fijo la velocidad sube. El avance conserva el área plena.';
    const rows = [
      ['Área anular',first.b.area*1e6,second.b.area*1e6,'mm²'],
      ['Fuerza de retroceso',first.b.force,second.b.force,'N'],
      ['Velocidad de retroceso',first.b.speed,second.b.speed,'m/s'],
      ['Fuerza de avance',first.a.force,second.a.force,'N']
    ];
    $('comparison').innerHTML = '<table><thead><tr><th scope="col">Magnitud</th><th scope="col">A · 20 mm</th><th scope="col">B · 32 mm</th><th scope="col">Variación</th></tr></thead><tbody>' +
      rows.map(([name,a,b,suffix]) => tableRow(name,unit(a,suffix,4),unit(b,suffix,4),delta(a,b))).join('') + '</tbody></table>';
    $('comparison').hidden = false;
  });

  applyConfig('air',base);
  new ResizeObserver(drawPhase).observe($('phaseGraph'));
  new ResizeObserver(() => { if (view === '3d') draw3d(); }).observe(view3d);
})();
