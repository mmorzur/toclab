"use strict";

const byId = (id) => document.getElementById(id);
const cycle = 720;
const offsets = [0, 180, 540, 360];
const rodRatio = 3.8;
const linerRadius3D = .805;
const linerBoreFraction = .83;
const crownOffset3D = .154;
const nominalPistonHeight3D = .56;
const crankWebRadius3D = .179;
const counterweightRadius3D = .252;
const counterweightOffset3D = .57;
const referenceDeck3D = 2.36;
const referenceCrankRadius = .42;
const sparkWindow = 7;
const chartPalette = {
  ink:"#101b30", muted:"#536176", paper:"#f9fafc", white:"#ffffff",
  line:"#dfe5ed", axes:"#68788c", work:"#255ce312"
};
const phaseInk = {intake:"#255ce3", compression:"#6852a3", expansion:"#865705", exhaust:"#536176"};
const phases = [
  {name:"Admisión", color:"#60d7fa", ink:phaseInk.intake, down:true, intake:true, exhaust:false,
    desc:"El cigüeñal arrastra el pistón hacia el PMI. La mezcla de aire y combustible entra por la válvula de admisión."},
  {name:"Compresión", color:"#bda6ff", ink:phaseInk.compression, down:false, intake:false, exhaust:false,
    desc:"El pistón sube con las dos válvulas cerradas. Disminuye el volumen de la mezcla y aumentan su presión y temperatura."},
  {name:"Expansión", color:"#ffc16d", ink:phaseInk.expansion, down:true, intake:false, exhaust:false,
    desc:"Una chispa inicia la combustión cerca del PMS. Los gases empujan el pistón hacia el PMI y transmiten trabajo al cigüeñal."},
  {name:"Escape", color:"#a5b7cc", ink:phaseInk.exhaust, down:false, intake:false, exhaust:true,
    desc:"El pistón sube y expulsa los gases quemados a través de la válvula de escape."}
];
const transformations = [
  {pair:"1 → 2", name:"Compresión adiabática", detail:"Disminuye V y aumenta p.", note:"El gas se comprime sin intercambio de calor en este modelo ideal.", color:phases[1].ink},
  {pair:"2 → 3", name:"Aporte de calor isócoro", detail:"V permanece en su mínimo.", note:"El aporte de calor idealizado eleva la presión a volumen constante. Se asocia a la combustión cerca del PMS.", color:"#ac4b21"},
  {pair:"3 → 4", name:"Expansión adiabática", detail:"Aumenta V y disminuye p.", note:"El gas se expande y realiza trabajo sin intercambio de calor en este modelo ideal.", color:phases[2].ink},
  {pair:"4 → 1", name:"Cesión de calor isócora", detail:"V permanece en su máximo.", note:"La masa fija de gas del Otto ideal cede calor a volumen constante hasta recuperar el estado 1.", color:phases[0].ink}
];
const parts = [
  {name:"Culata", key:"head", desc:"Cierra los cilindros por arriba y aloja los conductos de admisión y escape, las válvulas y la bujía."},
  {name:"Válvulas", key:"valves", desc:"Abren o cierran el paso de los gases. El sistema de distribución las sincroniza con el cigüeñal. En un motor 4T, el árbol de levas da una vuelta por cada dos del cigüeñal."},
  {name:"Bujía", key:"spark", desc:"Genera la chispa que inicia la combustión de la mezcla de aire y gasolina."},
  {name:"Cilindro", key:"liner", desc:"Guía el pistón. El diámetro interior del cilindro y la carrera del pistón determinan la cilindrada unitaria."},
  {name:"Pistón", key:"piston", desc:"Se desplaza entre el punto muerto superior (PMS) y el punto muerto inferior (PMI). Esa distancia es la carrera. Las guías PMS y PMI marcan las posiciones extremas de la cara superior."},
  {name:"Biela", key:"rod", desc:"Une el pistón a la muñequilla del cigüeñal y transmite las fuerzas entre las dos piezas."},
  {name:"Cigüeñal", key:"crank", desc:"Con las bielas, transforma el movimiento alternativo de los pistones en rotación. Los cuatro cilindros comparten un cigüeñal."}
];
const defaults = {bore:80, stroke:92, compression:10, rpm:3000, torque:150, fuel:15, density:.75, pci:43.5};
const dataInputs = Object.fromEntries(Object.keys(defaults).map(id => [id,byId(id)]));
const number = new Intl.NumberFormat("es-ES",{minimumFractionDigits:2,maximumFractionDigits:2});
const integer = new Intl.NumberFormat("es-ES",{maximumFractionDigits:0});
const decimal = new Intl.NumberFormat("es-ES",{maximumFractionDigits:3});
const state = {angle:36, playing:false, selected:0, part:null, partsOpen:false, process:null, panel:"simulacion", geometry:{...defaults}};
let animation = 0;
let lastFrame = null;
let lastSnapshot = "";
let lastGraphNote = "";

const mod = (value, base) => ((value % base) + base) % base;
const localAngle = (angle, index) => mod(angle + offsets[index], cycle);
const phaseIndex = (angle) => Math.floor(angle / 180);
const rad = (angle) => angle * Math.PI / 180;

function travel(angle) {
  const a = rad(angle);
  const sin = Math.sin(a);
  return (1 - Math.cos(a) + rodRatio - Math.sqrt(rodRatio ** 2 - sin ** 2)) / 2;
}

function engineLayout({bore,stroke}) {
  // Use the liner bore as the model scale. The crank pin still follows a circle.
  const visualBore=2*linerRadius3D*linerBoreFraction;
  const visualStroke=visualBore*stroke/bore;
  const crankRadius=visualStroke/2;
  const crownAtPms=crankRadius*(1+rodRatio)+crownOffset3D;
  const crownAtPmi=crownAtPms-visualStroke;
  const deck=crownAtPms+.19;
  const caseGrowth=Math.max(0,crankRadius-referenceCrankRadius);
  // Limit the skirt on very short strokes so it clears the crankshaft at the PMI.
  const crankEnvelope=Math.max(crankRadius+crankWebRadius3D,counterweightOffset3D*crankRadius+counterweightRadius3D);
  const pistonHeight=Math.min(nominalPistonHeight3D,crownAtPmi-crankEnvelope-.04);
  return {
    visualStroke,crankRadius,crownAtPms,crownAtPmi,deck,pistonHeight,
    headShift:deck-referenceDeck3D,linerBottom:crownAtPmi-2*pistonHeight/3,
    linerTop:deck-.005,caseGrowth
  };
}

function strokeCategory(ratio) {
  return ratio<1?"Subcuadrado":ratio>1?"Supercuadrado":"Cuadrado";
}

function clearanceVolume(unit, compression) {
  return unit / (compression - 1);
}

function volumes(geometry) {
  const unit = Math.PI * (geometry.bore / 10) ** 2 * (geometry.stroke / 10) / 4;
  const chamber = clearanceVolume(unit, geometry.compression);
  return {unit, chamber, total:unit * 4, max:unit + chamber};
}

function measurements(data) {
  const rotation = Math.PI * 2 * data.rpm / 60;
  const power = data.torque * rotation / 1000;
  const mass = data.fuel * data.density;
  const chemical = mass * data.pci / 3.6;
  const cyclesPerSecond = data.rpm / 120;
  return {
    ...volumes(data), ratio:data.bore/data.stroke, rotation, power, chemical,
    efficiency:chemical > 0 ? power / chemical * 100 : null,
    specific:power > 0 && data.fuel > 0 ? mass * 1000 / power : null,
    work:cyclesPerSecond > 0 ? power / cyclesPerSecond : null,
    fires:cyclesPerSecond * 4
  };
}

const phaseButtons = phases.map((phase, index) => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "phase-button";
  button.style.setProperty("--phase-color",phase.ink);
  button.innerHTML = '<span class="dot" aria-hidden="true"></span>' + phase.name;
  button.addEventListener("click",() => seek(mod(index * 180 + (index === 2 ? 0 : 90) - offsets[state.selected],cycle)));
  byId("phase-buttons").append(button);
  return button;
});

const partButtons = parts.map((part) => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "part";
  button.textContent = part.name;
  button.addEventListener("click",() => setPart(part.key));
  button.setAttribute("aria-pressed","false");
  byId("parts-list").append(button);
  return button;
});

const processButtons = transformations.map((process, index) => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "process";
  button.style.setProperty("--phase-color",process.color);
  button.innerHTML = '<span class="process-index">' + process.pair + '</span><span><b>' + process.name + '</b><small>' + process.detail + '</small></span>';
  button.addEventListener("click",() => {
    const target = [270,360,450,540][index];
    seek(mod(target - offsets[state.selected],cycle));
    state.process = index;
    render();
  });
  byId("process-buttons").append(button);
  return button;
});

const setPressed = (button,value) => button.setAttribute("aria-pressed",String(value));
const cylinderButtons = Array.from(document.querySelectorAll("[data-cylinder]"));

function selectCylinder(index) {
  state.selected = index;
  state.process = null;
  cylinderButtons.forEach((button,i) => setPressed(button,index === i));
  render();
}

function setPart(key) {
  state.part = key;
  if (key && engine3D) engine3D.showExterior(false);
  partButtons.forEach((button,index) => setPressed(button,parts[index].key === key));
  const part = parts.find(item => item.key === key);
  byId("part-description").textContent = part ? part.desc : "Selecciona una pieza para destacarla en el cilindro de referencia.";
  render();
}

function setParts(open) {
  state.partsOpen = open;
  const toggle = byId("toggle-parts");
  toggle.setAttribute("aria-expanded",String(open));
  setPressed(toggle,open);
  byId("part-panel").hidden = !open;
  setPart(open ? state.part : null);
}

function setPlayback(playing) {
  state.playing = playing;
  byId("play-label").textContent = playing ? "Pausar" : "Reproducir";
  byId("play-icon").setAttribute("d",playing ? "M6 4h3v12H6zm6 0h3v12h-3z" : "m6 4 10 6-10 6Z");
  cancelAnimationFrame(animation);
  lastFrame = null;
  if (playing) {
    if (state.angle === cycle) state.angle = 0;
    state.process = null;
    animation = requestAnimationFrame(animate);
  }
}

function animate(time) {
  const elapsed = lastFrame === null ? 0 : Math.min((time - lastFrame) / 1000,.06);
  lastFrame = time;
  state.angle = mod(state.angle + elapsed * 90 * Number(byId("speed").value),cycle);
  render();
  animation = requestAnimationFrame(animate);
}

function seek(angle) {
  setPlayback(false);
  state.process = null;
  state.angle = angle;
  render();
}

function step(delta) {
  const next = Math.floor(state.angle) + delta;
  seek(next < 0 || next > cycle ? mod(next,cycle) : next);
}

byId("play").addEventListener("click",() => setPlayback(!state.playing));
byId("back-step").addEventListener("click",() => step(-15));
byId("next-step").addEventListener("click",() => step(15));
byId("reset").addEventListener("click",() => seek(0));
byId("angle").addEventListener("input",event => seek(Number(event.target.value)));
byId("toggle-parts").addEventListener("click",() => setParts(!state.partsOpen));
cylinderButtons.forEach((button,index) => button.addEventListener("click",() => selectCylinder(index)));

const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
function switchTab(tab) {
  state.panel = tab.getAttribute("aria-controls");
  const carnotVisible = state.panel === "carnot";
  byId("motor-hero").hidden = carnotVisible;
  byId("carnot-hero").hidden = !carnotVisible;
  byId("motor-footer").hidden = carnotVisible;
  byId("motor-references").hidden = carnotVisible;
  byId("carnot-footer").hidden = !carnotVisible;
  for (const item of tabs) {
    const active = item === tab;
    item.setAttribute("aria-selected",String(active));
    item.tabIndex = active ? 0 : -1;
    byId(item.getAttribute("aria-controls")).hidden = !active;
  }
  if (state.panel === "simulacion") render();
  else setPlayback(false);
  if (!carnotVisible) carnot.pause();
}
tabs.forEach((tab,index) => {
  tab.addEventListener("click",() => switchTab(tab));
  tab.addEventListener("keydown",event => {
    const keys = ["ArrowLeft","ArrowRight","Home","End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : mod(index + (event.key === "ArrowRight" ? 1 : -1),tabs.length);
    tabs[next].focus();
    switchTab(tabs[next]);
  });
});

const fullscreen = byId("fullscreen");
fullscreen.hidden = !document.fullscreenEnabled;
fullscreen.addEventListener("click",async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    fullscreen.title = "Esta vista no admite pantalla completa.";
  }
});
document.addEventListener("fullscreenchange",() => {
  const label = document.fullscreenElement ? "Salir de pantalla completa" : "Pantalla completa";
  fullscreen.setAttribute("aria-label",label);
  fullscreen.querySelector("span").textContent = label;
});

const metricSpecs = [
  ["total","Cilindrada total","cm³","Vₜ = 4 · Vᵤ"],
  ["unit","Cilindrada unitaria","cm³","Vᵤ = π · D² · L / 4 (D y L en cm)"],
  ["chamber","Volumen de cámara en el PMS","cm³","Vcc = Vᵤ / (r − 1)"],
  ["max","Volumen en el PMI","cm³","Vₘₐₓ = Vᵤ + Vcc"],
  ["ratio","Relación diámetro/carrera","","D/L"],
  ["rotation","Velocidad angular","rad/s","ω = 2π · n / 60"],
  ["power","Potencia útil","kW","P = M · ω / 1 000"],
  ["work","Trabajo útil por ciclo","kJ","W = P / (n / 120)"],
  ["chemical","Potencia química","kW","Pq = q · ρ · PCI / 3,6"],
  ["efficiency","Rendimiento útil","%","η = 100 · P / Pq"],
  ["specific","Consumo específico","g/(kW·h)","ce = 1 000 · q · ρ / P"],
  ["fires","Encendidos del motor","s⁻¹","4 · n / (2 · 60)"]
];

const metricOutputs = new Map(metricSpecs.map(([key,name,unit,formula]) => {
  const div = document.createElement("div");
  div.className = "metric";
  div.innerHTML = '<dt>' + name + '</dt><dd><strong><span>—</span> <span class="metric-unit">' + unit + '</span></strong><small>' + formula + '</small></dd>';
  byId("metrics").append(div);
  return [key,div.querySelector("strong span")];
}));

function updateMeasurements() {
  const data = {};
  for (const [id,input] of Object.entries(dataInputs)) {
    data[id] = input.validity.valid ? input.valueAsNumber : NaN;
  }
  for (const key of ["bore","stroke","compression"]) {
    if (Number.isFinite(data[key])) state.geometry[key] = data[key];
  }
  const invalid = Object.values(data).some(value => !Number.isFinite(value));
  const calc = measurements(data);
  const geometry=state.geometry;
  const modelRatio=geometry.bore/geometry.stroke;
  byId("engine-shape").textContent=strokeCategory(modelRatio);
  byId("engine-dimensions").textContent="D "+decimal.format(geometry.bore)+" mm · L "+decimal.format(geometry.stroke)+" mm · D/L "+number.format(modelRatio);
  byId("geometry-explanation").textContent=Number.isFinite(calc.ratio)
    ? strokeCategory(calc.ratio)+" · "+(calc.ratio<1
      ? "La carrera es mayor que el diámetro."
      : calc.ratio>1 ? "El diámetro es mayor que la carrera." : "El diámetro y la carrera son iguales.")
    : "Introduce un diámetro y una carrera válidos para calcular D/L.";
  for (const [key,element] of metricOutputs) {
    element.textContent = Number.isFinite(calc[key]) ? number.format(calc[key]) : "—";
  }
  const inconsistent = (calc.chemical === 0 && calc.power > 0) || calc.efficiency > 100;
  byId("input-message").hidden = !invalid && !inconsistent;
  byId("input-message").textContent = invalid
    ? "Revisa los campos resaltados. Los resultados que dependen de esos datos aparecen con un guion."
    : inconsistent ? "Datos incompatibles: la potencia útil supera la potencia química suministrada." : "";
  byId("energy-note").textContent = calc.chemical === 0 || calc.power === 0
    ? "El cálculo del rendimiento requiere potencia química mayor que cero. El consumo específico se muestra cuando hay potencia útil y consumo."
    : "La potencia útil y el rendimiento corresponden al punto de ensayo. El diagrama p–V representa un ciclo ideal.";
  if (state.panel === "simulacion") render();
}

Object.values(dataInputs).forEach(input => input.addEventListener("input",updateMeasurements));

const compressionTarget = byId("compression-target");
const calculatorFields = {
  unit:byId("calculator-unit"),
  chamber:byId("calculator-chamber"),
  compression:byId("calculator-compression")
};
const compressionCalculations = {
  compression:{
    label:"Relación de compresión", formula:"r = (Vᵤ + Vcc) / Vcc", units:"∶ 1", minimum:1,
    inputs:["unit", "chamber"], calculate:(unit, chamber) => 1 + unit / chamber,
    substitute:(unit, chamber) => `(${unit} + ${chamber}) / ${chamber}`
  },
  unit:{
    label:"Cilindrada unitaria", formula:"Vᵤ = (r − 1) · Vcc", units:"cm³", minimum:0,
    inputs:["compression", "chamber"], calculate:(compression, chamber) => (compression - 1) * chamber,
    substitute:(compression, chamber) => `(${compression} − 1) · ${chamber} cm³`
  },
  chamber:{
    label:"Volumen de cámara", formula:"Vcc = Vᵤ / (r − 1)", units:"cm³", minimum:0,
    inputs:["unit", "compression"], calculate:clearanceVolume,
    substitute:(unit, compression) => `${unit} cm³ / (${compression} − 1)`
  }
};

function formatCalculation(value) {
  if (value > 1 && value < 1.001) return String(value).replace(".",",");
  if (value < .001 || value >= 1e8) return value.toExponential(3).replace(".",",");
  return decimal.format(value);
}

function updateCompressionCalculator() {
  const target = compressionTarget.value;
  const calculation = compressionCalculations[target];
  const result = byId("compression-result");
  const formula = byId("compression-formula");
  const message = byId("compression-message");
  for (const [quantity, input] of Object.entries(calculatorFields)) {
    input.disabled = quantity === target;
    input.closest(".field").hidden = input.disabled;
    input.setCustomValidity("");
  }
  let problem = "";
  const values = calculation.inputs.map(quantity => {
    const input = calculatorFields[quantity];
    const value = input.valueAsNumber;
    if (!Number.isFinite(value)) {
      input.setCustomValidity("Introduce un valor numérico en cada campo.");
    } else if (value <= compressionCalculations[quantity].minimum) {
      input.setCustomValidity(quantity === "compression" ? "Introduce una relación de compresión mayor que 1." : "Introduce un volumen mayor que 0.");
    }
    if (!input.validity.valid && !problem) problem = input.validationMessage;
    return value;
  });
  const calculated = calculation.calculate(...values);
  if (!problem && (!Number.isFinite(calculated) || calculated <= calculation.minimum)) {
    problem = "El resultado queda fuera del intervalo de cálculo.";
  }
  byId("compression-result-label").textContent = calculation.label;
  result.value = problem ? "—" : `${formatCalculation(calculated)} ${calculation.units}`;
  if (!problem) calculatorFields[target].value = String(calculated);
  formula.textContent = problem ? calculation.formula : `${calculation.formula} = ${calculation.substitute(...values.map(formatCalculation))}`;
  message.textContent = problem;
  message.hidden = !problem;
}

compressionTarget.addEventListener("change", updateCompressionCalculator);
Object.values(calculatorFields).forEach(input => input.addEventListener("input", updateCompressionCalculator));
byId("reset-data").addEventListener("click",() => {
  for (const [id,initial] of Object.entries(defaults)) dataInputs[id].value = initial;
  for (const input of Object.values(calculatorFields)) input.value = input.defaultValue;
  compressionTarget.value = "compression";
  updateMeasurements();
  updateCompressionCalculator();
});
updateCompressionCalculator();

const motor = byId("motor");
const motor3d = byId("motor-3d");
let engine3D = null;
const pv = byId("pv");
const motorCtx = motor.getContext("2d");
const pvCtx = pv.getContext("2d");

function sizeCanvas(canvas,ctx,width,height) {
  const density = Math.min(window.devicePixelRatio || 1,2);
  const actualWidth = Math.max(1,Math.round(canvas.clientWidth * density));
  const actualHeight = Math.max(1,Math.round(canvas.clientHeight * density));
  if (canvas.width !== actualWidth || canvas.height !== actualHeight) {
    canvas.width = actualWidth;
    canvas.height = actualHeight;
  }
  ctx.setTransform(actualWidth / width,0,0,actualHeight / height,0,0);
}

function roundRect(ctx,x,y,w,h,r,fill,stroke,lineWidth=1) {
  ctx.beginPath();
  ctx.roundRect(x,y,w,h,r);
  if (fill) {ctx.fillStyle=fill;ctx.fill();}
  if (stroke) {ctx.strokeStyle=stroke;ctx.lineWidth=lineWidth;ctx.stroke();}
}

function line(ctx,points,stroke,width=1) {
  ctx.beginPath();
  points.forEach(([x,y],index) => index === 0 ? ctx.moveTo(x,y) : ctx.lineTo(x,y));
  ctx.strokeStyle=stroke;
  ctx.lineWidth=width;
  ctx.lineCap="round";
  ctx.lineJoin="round";
  ctx.stroke();
}

function circle(ctx,x,y,r,fill,stroke,width=1) {
  ctx.beginPath();
  ctx.arc(x,y,r,0,2*Math.PI);
  if (fill) {ctx.fillStyle=fill;ctx.fill();}
  if (stroke) {ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();}
}

function label(ctx,text,x,y,{color="#d7e4f4",size=14,weight=650,align="left"}={}) {
  ctx.fillStyle=color;
  ctx.font=weight + " " + size + "px system-ui, sans-serif";
  ctx.textAlign=align;
  ctx.textBaseline="middle";
  ctx.fillText(text,x,y);
}

function gradient(ctx,x1,y1,x2,y2,stops) {
  const fill=ctx.createLinearGradient(x1,y1,x2,y2);
  stops.forEach(([pos,color]) => fill.addColorStop(pos,color));
  return fill;
}

function bolt(ctx,x,y,r=4) {
  circle(ctx,x,y,r,"#27394e","#7288a3",.8);
  line(ctx,[[x-1.5,y+1],[x+1.5,y-1]],"#8c9fb4",.9);
}

function arrow(ctx,x,y,direction,color,length=14) {
  const end = y + length * direction;
  line(ctx,[[x,y],[x,end],[x-4,end-5*direction]],color,1.8);
  line(ctx,[[x,end],[x+4,end-5*direction]],color,1.8);
}

const centerX = [143,328,512,697];
const shaftY = 289;
const crankRadius = 34;
const topPinY = shaftY - crankRadius * (1 + rodRatio);
const pistonStroke = 2 * crankRadius;
const deck = 94;
const highlights = {
  head:(ctx,x,y,joint) => roundRect(ctx,x-64,61,128,34,5,null,"#f9d68b",2),
  valves:(ctx,x,y,joint) => {
    roundRect(ctx,x-45,59,33,53,5,null,"#f9d68b",2);
    roundRect(ctx,x+12,59,33,53,5,null,"#f9d68b",2);
  },
  spark:(ctx,x,y,joint) => roundRect(ctx,x-13,49,26,55,6,null,"#f9d68b",2),
  liner:(ctx,x,y,joint) => {
    roundRect(ctx,x-54,94,11,118,3,null,"#f9d68b",2);
    roundRect(ctx,x+43,94,11,118,3,null,"#f9d68b",2);
  },
  piston:(ctx,x,y,joint) => roundRect(ctx,x-43,y-17,86,32,4,null,"#f9d68b",2),
  rod:(ctx,x,y,joint) => line(ctx,[[x,y],[joint.x,joint.y]],"#edae38",3),
  crank:(ctx,x,y,joint) => {
    roundRect(ctx,54,shaftY-11,714,22,8,null,"#f9d68b",2);
    circle(ctx,joint.x,joint.y,13,null,"#f9d68b",2);
  }
};

function drawValve(ctx,x,side,open,color,phaseAngle) {
  const mouth=x+side*28;
  const pipeStart=x+side*58;
  const pipeEnd=x+side*37;
  line(ctx,[[pipeStart,55],[pipeEnd,55],[mouth,68],[mouth,87]],"#29435b",15);
  line(ctx,[[pipeStart,55],[pipeEnd,55],[mouth,68],[mouth,87]],"#101d2c",9);
  if (open) {
    const points = side<0 ? [[pipeStart,55],[pipeEnd,55],[mouth,68],[mouth,88]] : [[mouth,88],[mouth,68],[pipeEnd,55],[pipeStart,55]];
    line(ctx,points,color+"aa",2.5);
    const direction = side<0 ? 1 : -1;
    const flow = mod(phaseAngle,38) / 38;
    circle(ctx,mouth,68+20*(direction>0?flow:1-flow),2.9,color);
    line(ctx,[[pipeStart-5,51],[pipeStart,55],[pipeStart-5,59]],color,1.5);
  }
  const height=open?9:0;
  line(ctx,[[mouth,72+height],[mouth,deck+height]],open?color:"#a7bdce",3);
  line(ctx,[[mouth-10,deck+height],[mouth+10,deck+height]],open?color:"#8da5ba",4.5);
  line(ctx,[[mouth-11,deck],[mouth-7,deck]],"#546a82",2);
  line(ctx,[[mouth+7,deck],[mouth+11,deck]],"#546a82",2);
}

function drawSparkPlug(ctx,x,firing) {
  roundRect(ctx,x-6,54,12,25,3,"#c5d6e6","#eff7ff");
  line(ctx,[[x-7,60],[x+7,60]],"#718ba6",2);
  roundRect(ctx,x-8,74,16,9,2,"#5f768e","#a9bcd1");
  line(ctx,[[x,83],[x,96],[x+4,96]],"#abbfd2",2.1);
  if (!firing) return;
  const glow=ctx.createRadialGradient(x,99,1,x,99,29);
  glow.addColorStop(0,"#ffe4aeb0");
  glow.addColorStop(1,"#ffc16100");
  circle(ctx,x,99,29,glow);
  line(ctx,[[x+5,96],[x-4,103],[x+3,104],[x-1,114]],"#fff5c7",3.2);
  line(ctx,[[x-9,99],[x-18,103]],"#ffc16d",1.5);
  line(ctx,[[x+10,101],[x+18,105]],"#ffc16d",1.5);
}

function drawCylinder(ctx,index,angle) {
  const x=centerX[index];
  const a=localAngle(angle,index);
  const phase=phases[phaseIndex(a)];
  const selected=index===state.selected;
  const t=rad(a);
  const pinY=topPinY + pistonStroke*travel(a);
  const crown=pinY-16;
  const joint={x:x+crankRadius*Math.sin(t),y:shaftY-crankRadius*Math.cos(t)};
  const firing=a>=360 && a<360+sparkWindow;

  if (selected) {
    roundRect(ctx,x-78,14,156,351,9,"#255ce32b","#6d8fcf",1.3);
    line(ctx,[[x-69,15],[x+69,15]],"#9fbaff",2);
  }
  label(ctx,"CILINDRO " + (index+1),x,35,{color:selected?"#f9d68b":"#d0dcee",size:15,weight:760,align:"center"});

  roundRect(ctx,x-55,90,110,124,4,"#121d2b","#40536a",1.3);
  const wall=gradient(ctx,x-55,0,x-43,0,[[0,"#32465e"],[.55,"#899fb2"],[1,"#4f647a"]]);
  roundRect(ctx,x-54,92,11,120,2,wall,"#607890",1);
  roundRect(ctx,x+43,92,11,120,2,wall,"#607890",1);

  ctx.save();
  ctx.beginPath();
  ctx.rect(x-42,deck,84,Math.max(0,crown-deck));
  ctx.clip();
  const gas=gradient(ctx,x,deck,x,Math.max(deck+1,crown),[[0,phase.color+"98"],[.64,phase.color+"48"],[1,phase.color+"20"]]);
  ctx.fillStyle=gas;
  ctx.fillRect(x-42,deck,84,crown-deck);
  for (let i=0;i<20;i++) {
    const px=x-38+mod(i*25.19 + 2*Math.sin(i+a*.046),75);
    const py=deck+mod(i*.173 +(phase.down?1:-1)*a*.0025,1)*(crown-deck);
    circle(ctx,px,py,1.05+(i%3)*.24,phase.color+(i%3?"92":"e4"));
  }
  ctx.restore();

  roundRect(ctx,x-65,62,130,32,4,gradient(ctx,x,62,x,94,[[0,"#647994"],[.3,"#425671"],[1,"#263b52"]]),"#7890ab",1);
  line(ctx,[[x-60,65],[x+60,65]],"#a1b5ca80",1);
  bolt(ctx,x-56,79);
  bolt(ctx,x+56,79);
  drawValve(ctx,x,-1,phase.intake,phases[0].color,a);
  drawValve(ctx,x,1,phase.exhaust,phases[3].color,a);
  drawSparkPlug(ctx,x,firing);

  const crankMetal=gradient(ctx,x-25,shaftY,x+25,shaftY,[[0,"#3e5471"],[.52,"#7892ae"],[1,"#314761"]]);
  circle(ctx,x,shaftY,26,crankMetal,"#6c86a2",1.2);
  line(ctx,[[x,shaftY],[joint.x,joint.y]],"#2c4058",23);
  line(ctx,[[x,shaftY],[joint.x,joint.y]],"#728ba8",17);
  circle(ctx,x,shaftY,10,"#293c53","#8da3bb",1.3);
  bolt(ctx,x,shaftY,4);

  line(ctx,[[x,pinY],[joint.x,joint.y]],"#23354a",16);
  line(ctx,[[x,pinY],[joint.x,joint.y]],"#7d91aa",11);
  line(ctx,[[x,pinY],[joint.x,joint.y]],"#b3c3d6",3.2);
  circle(ctx,joint.x,joint.y,13,"#59718d","#a0b5cc",1.3);
  circle(ctx,joint.x,joint.y,7,"#263b52","#15273b",1.2);
  bolt(ctx,joint.x,joint.y,3.6);

  const piston=gradient(ctx,x-42,crown,x+42,crown,[[0,"#657994"],[.22,"#b8c9dc"],[.52,"#8ba0b7"],[.78,"#a0b4cb"],[1,"#566d88"]]);
  roundRect(ctx,x-42,crown,84,31,3,piston,"#d5e5f2",1.1);
  line(ctx,[[x-40,crown+6],[x+40,crown+6]],"#122439",2.1);
  line(ctx,[[x-40,crown+11],[x+40,crown+11]],"#364b65",2);
  circle(ctx,x,pinY+3,6.5,"#435a77","#d1dfed",1);

  if (a % 180 >= 1) arrow(ctx,x+68,134,phase.down?1:-1,phase.color);
  const labelSizes=[103,128,119,85];
  const tagWidth=labelSizes[phaseIndex(a)];
  roundRect(ctx,x-tagWidth/2,338,tagWidth,24,5,phase.color+"1a",phase.color+"66",1);
  label(ctx,phase.name,x,350,{color:phase.color,align:"center",size:15,weight:750});

  if (selected && state.part) highlights[state.part](ctx,x,pinY,joint);
}

function drawMotor() {
  const ctx=motorCtx;
  sizeCanvas(motor,ctx,840,375);
  ctx.clearRect(0,0,840,375);
  ctx.fillStyle=gradient(ctx,0,0,0,375,[[0,"#1c2940"],[.56,"#142239"],[1,"#101b30"]]);
  ctx.fillRect(0,0,840,375);
  for (let x=20;x<840;x+=20) line(ctx,[[x,0],[x,375]],"#6d89a916",.7);
  for (let y=20;y<375;y+=20) line(ctx,[[0,y],[840,y]],"#6d89a916",.7);
  roundRect(ctx,62,203,716,115,9,"#15223585","#32475b",1);
  const axle=gradient(ctx,0,shaftY-10,0,shaftY+11,[[0,"#7187a0"],[.36,"#3c526f"],[.67,"#273a54"],[1,"#142239"]]);
  roundRect(ctx,49,shaftY-9,736,18,7,axle,"#778da2",1);
  for (const x of [68,235,420,606,765]) {
    roundRect(ctx,x-7,shaftY-15,14,30,4,"#4d6682","#8a9fb4",1);
    line(ctx,[[x,shaftY-12],[x,shaftY+12]],"#364d67",1);
  }
  for (let i=0;i<4;i++) drawCylinder(ctx,i,state.angle);
  ctx.save();
  ctx.setLineDash([3,4]);
  line(ctx,[[28,topPinY-16],[67,topPinY-16]],"#93aabf",1);
  line(ctx,[[28,topPinY-16+pistonStroke],[67,topPinY-16+pistonStroke]],"#93aabf",1);
  ctx.restore();
  if (motor.clientWidth>=545) {
    label(ctx,"PMS",24,topPinY-26,{color:"#adbed1",size:12});
    label(ctx,"PMI",24,topPinY-26+pistonStroke,{color:"#adbed1",size:12});
  }
}

motor.addEventListener("click",event => {
  const r = motor.getBoundingClientRect();
  const x = (event.clientX-r.left)/r.width*840;
  const y = (event.clientY-r.top)/r.height*375;
  const index = centerX.findIndex(center => Math.abs(x-center)<79);
  if (index>=0 && y>=14 && y<=358) selectCylinder(index);
});
motor.addEventListener("pointermove",event => {
  const r=motor.getBoundingClientRect();
  const x=(event.clientX-r.left)/r.width*840;
  motor.style.cursor=centerX.some(center => Math.abs(x-center)<79)?"pointer":"default";
});

function createEngineView(canvas) {
  const ctx=canvas.getContext("2d");
  if (!ctx) return null;
  const {tau,add,sub,mul,ringMesh,cube,disc,
    begin,paint,across,block,cylinder,bead,flush,project,overlayPoint}=createMotorRenderer(ctx);
  const hex=ringMesh(6);
  const cutShell=ringMesh(15,{start:.91*Math.PI,end:2.09*Math.PI,inner:linerBoreFraction});
  const trimShell=ringMesh(15,{start:.91*Math.PI,end:2.09*Math.PI,inner:.86});
  const fullTrim=ringMesh(16,{inner:.86});
  const gasShell=ringMesh(11,{start:.06*Math.PI,end:.94*Math.PI,sidesOnly:true});
  const pistonBand=ringMesh(20,{sidesOnly:true,doubleSided:false});
  const pistonCap=ringMesh(20);
  const metal={
    cast:"#5e7690", dark:"#344b65", base:"#283d55", edge:"#89a8c3",
    polished:"#afc5db", shade:"#667f9b", line:"#213248", ivory:"#e0eef7"
  };
  const centers=[-3.09,-1.03,1.03,3.09];
  const highlighted="#edae38", selectedTrim="#9fbaff";
  let model=engineLayout(state.geometry);
  const chamberRadius=.647;

  function tube(points,radius,color,options) {
    for (let i=1;i<points.length;i++) across(disc,points[i-1],points[i],radius,radius,color,options);
    for (const p of points.slice(1,-1)) bead(p,radius,color,options);
  }

  function shaft(x1,x2,y,z,radius,color,mesh=disc) {
    across(mesh,[x1,y,z],[x2,y,z],radius,radius,color);
  }

  function drawFrame(exterior) {
    const {caseGrowth,linerBottom,deck,headShift}=model;
    const bedY=(y)=>y-caseGrowth;
    const rearZ=-.91-caseGrowth;
    const rearBottom=bedY(-.48);
    const rearTop=linerBottom+.095;
    block([0,bedY(-.73),-.06],[8.70,.20,1.88+2*caseGrowth],metal.base);
    block([0,bedY(-.49),-.88-caseGrowth],[8.43,.28,.23],metal.cast);
    block([0,bedY(-.49),.76+caseGrowth],[8.50,.28,.19],metal.dark);
    block([0,(rearBottom+rearTop)/2,rearZ],[8.46,rearTop-rearBottom,.23],metal.dark);
    block([0,linerBottom+.335,rearZ],[8.38,.17,.23],metal.cast);
    for (const x of [-4.14,-2.06,0,2.06,4.14]) {
      block([x,-.34-caseGrowth/2,-.025],[.23,.58+caseGrowth,1.30+2*caseGrowth],metal.base);
      cylinder([x,bedY(-.33),.67+caseGrowth],.075,.065,metal.edge);
      cylinder([x,bedY(-.33),-.68-caseGrowth],.075,.065,metal.edge);
      shaft(x-.105,x+.105,0,0,.245,metal.shade);
    }
    if (exterior) {
      const headY=(y)=>y+headShift;
      const jacketBottom=linerBottom-.025;
      const jacketTop=deck-.03;
      const jacketHeight=jacketTop-jacketBottom;
      const lowerBottom=bedY(-.395);
      const lowerTop=jacketBottom+.055;
      const lowerHeight=lowerTop-lowerBottom;
      block([0,bedY(-.43),.04],[8.53,.12,1.86+2*caseGrowth],metal.edge);
      block([0,bedY(-.53),.04],[8.55,.13,1.78+2*caseGrowth],metal.cast);
      block([0,headY(2.32),-.02],[8.56,.15,1.77],metal.edge);
      block([0,headY(2.79),-.12],[8.15,.15,1.49],metal.cast);
      for (const x of centers) {
        block([x,lowerBottom+lowerHeight/2,-.03],[2.105,lowerHeight,1.74+2*caseGrowth],metal.dark);
        block([x,jacketBottom+jacketHeight/2,-.025],[2.105,jacketHeight,1.67],metal.cast);
        block([x,headY(2.59),-.04],[2.10,.39,1.68],metal.dark);
        block([x,headY(2.874),-.23],[1.65,.035,.67],metal.shade);
        block([x,jacketBottom+jacketHeight*.5,.825],[1.62,jacketHeight*.75,.16],metal.shade);
        for (const fraction of [.23,.42,.61,.80]) {
          block([x,jacketBottom+jacketHeight*fraction,.912],[1.43,.055,.051],metal.edge);
        }
        for (const side of [-1,1]) {
          const rib=x+side*.71;
          const boltY=lowerBottom+lowerHeight*.23;
          block([rib,lowerBottom+lowerHeight*.57,.872+caseGrowth],[.092,lowerHeight*.59,.12],metal.cast);
          across(hex,[rib,boltY,.90+caseGrowth],[rib,boltY,.957+caseGrowth],.061,.061,metal.shade);
          across(hex,[rib,headY(2.565),.797],[rib,headY(2.565),.862],.057,.057,metal.edge);
        }
      }
    }
  }

  function drawCrank(x,a,color) {
    const y=model.crankRadius*Math.cos(a);
    const z=model.crankRadius*Math.sin(a);
    shaft(x-.93,x-.40,0,0,.13,color);
    shaft(x+.40,x+.93,0,0,.13,color);
    for (const offset of [-.34,.34]) {
      const webX=x+offset;
      across(cube,[webX,-y*.65,-z*.65],[webX,y,z],.135,.17,color);
      shaft(webX-.073,webX+.073,-y*counterweightOffset3D,-z*counterweightOffset3D,counterweightRadius3D,color);
      shaft(webX-.08,webX+.08,y,z,crankWebRadius3D,color);
    }
    shaft(x-.33,x+.33,y,z,.113,color);
    return [x,y,z];
  }

  function drawFlywheel(angle,color) {
    shaft(4.14,4.46,0,0,.16,color);
    shaft(4.37,4.57,0,0,.49,metal.cast);
    shaft(4.50,4.59,0,0,.435,metal.edge);
    shaft(4.58,4.71,0,0,.15,color,hex);
    for (let i=0;i<6;i++) {
      const a=angle+tau*i/6;
      shaft(4.577,4.60,.33*Math.cos(a),.33*Math.sin(a),.046,metal.line,hex);
    }
    shaft(-4.51,-4.14,0,0,.14,color);
    shaft(-4.48,-4.36,0,0,.36,metal.dark);
    shaft(-4.51,-4.48,0,0,.31,metal.shade);
  }

  const headPoint=(x,y,z)=>[x,y+model.headShift,z];

  function drawHead(x,headColor,contactColor) {
    paint(cutShell,headPoint(x,2.47,0),[.885,.22,.885],headColor);
    block(headPoint(x,2.57,-.53),[1.65,.29,.54],headColor);
    block(headPoint(x,2.34,-.60),[1.69,.11,.58],contactColor);
    for (const side of [-1,1]) {
      const screwX=x+side*.72;
      cylinder(headPoint(screwX,2.59,-.34),.085,.10,metal.dark,{finish:.78});
      paint(hex,headPoint(screwX,2.66,-.34),[.078,.065,.078],metal.edge);
    }
  }

  function drawValve(x,y,z,open,activeColor,metalColor,exhaust) {
    const down=open?.09:0;
    cylinder(headPoint(x,y+.201-down,z),.035,.44,metalColor);
    cylinder(headPoint(x,y-down,z),.178,.046,open?activeColor:metalColor,{glow:open?.38:0});
    cylinder(headPoint(x,y+.425-down,z),.081,.035,metal.shade);
    for (let i=0;i<4;i++) {
      paint(fullTrim,headPoint(x,y+.268+i*.039-down,z),[.068,.015,.068],metal.edge,{finish:.65});
    }
    const side=exhaust?1:-1;
    const points=[headPoint(x,2.61,z-.105),headPoint(x+side*.15,2.68,z-.38),headPoint(x+side*.23,2.72,z-.69),headPoint(x+side*.24,2.72,z-.91)];
    const color=open?activeColor:metal.dark;
    tube(points,.070,color,{glow:open?.30:0});
    paint(fullTrim,points.at(-1),[.10,.07,.10],open?activeColor:metal.shade);
    if (open) {
      const u=mod(state.angle,40)/40;
      const path=exhaust?points:[...points].reverse();
      const t=u*(path.length-1);
      const k=Math.floor(t);
      bead(add(path[k],mul(sub(path[k+1],path[k]),t-k)),.082,activeColor,{glow:.86});
    }
  }

  function drawPlug(x,z,metalColor) {
    cylinder(headPoint(x,2.69,z),.078,.36,metal.ivory,{finish:.62});
    for (const y of [2.65,2.71,2.77]) cylinder(headPoint(x,y,z),.092,.024,metal.ivory);
    paint(hex,headPoint(x,2.51,z),[.113,.105,.113],metalColor,{finish:.72});
    cylinder(headPoint(x,2.42,z),.052,.11,metal.edge);
    tube([headPoint(x,2.40,z),headPoint(x,2.325,z),headPoint(x+.052,2.325,z)],.018,metalColor);
    cylinder(headPoint(x,2.894,z),.038,.065,metal.shade);
  }

  function drawIgnition(x,phaseAngle) {
    const z=.135;
    const top=2.329;
    const light={finish:0,glow:1};
    const flicker=Math.sin(phaseAngle*2.1)*.018;
    tube([headPoint(x+.052,top,z),headPoint(x-.025+flicker,2.286,z+.012),headPoint(x+.038,2.274,z+.025),headPoint(x-.048,2.220,z+.034)],.019,"#fff3bf",light);
    for(let i=0;i<8;i++) {
      const a=i*tau/8+flicker;
      const extent=.14+(i%3)*.033;
      const tip=headPoint(x+extent*Math.cos(a),2.261+(i%2)*.027,z+extent*Math.sin(a));
      across(disc,headPoint(x+.074*Math.cos(a),2.271,z+.074*Math.sin(a)),tip,.012,.012,"#ffc16d",light);
    }
  }

  function drawCylinderAssembly(index) {
    const x=centers[index];
    const phaseAngle=localAngle(state.angle,index);
    const phase=phases[phaseIndex(phaseAngle)];
    const a=rad(phaseAngle);
    const active=index===state.selected;
    const part=label=>active && state.part===label;
    const color=(label,fallback)=>part(label)?highlighted:fallback;
    const rim=active?selectedTrim:metal.edge;
    const crown=model.crownAtPms-model.visualStroke*travel(phaseAngle);
    const pinY=crown-crownOffset3D;
    const pin=[x,pinY,0];
    const rodEnd=drawCrank(x,a,color("crank",metal.shade));
    const rodColor=color("rod",metal.polished);

    across(cube,pin,rodEnd,.15,.12,rodColor,{finish:.8});
    across(cube,[x+.025,pinY,0],[x+.025,rodEnd[1],rodEnd[2]],.055,.127,color("rod",metal.shade));
    shaft(x-.20,x+.20,rodEnd[1],rodEnd[2],.155,rodColor);
    shaft(x-.212,x+.212,rodEnd[1],rodEnd[2],.090,metal.dark);
    shaft(x-.222,x+.222,rodEnd[1],rodEnd[2],.061,metal.edge,hex);
    shaft(x-.64,x+.64,pinY,0,.075,color("piston",metal.edge));

    const linerColor=color("liner",metal.cast);
    const linerMiddle=(model.linerTop+model.linerBottom)/2;
    const linerHeight=model.linerTop-model.linerBottom;
    paint(cutShell,[x,linerMiddle,0],[linerRadius3D,linerHeight,linerRadius3D],linerColor);
    paint(trimShell,[x,model.linerBottom+.025,0],[.842,.08,.842],color("liner",metal.shade));
    paint(trimShell,[x,model.linerTop-.026,0],[.858,.065,.858],color("liner",rim));
    for (const side of [-1,1]) {
      const sx=x+.744*side;
      block([sx,linerMiddle,.235],[.043,linerHeight-.06,.04],color("liner",rim));
    }
    const pistonColor=color("piston",metal.polished);
    paint(pistonCap,[x,crown-.022,0],[.654,.044,.654],pistonColor,{finish:.8});
    const bands=[
      [.044,.061,metal.line],[.061,.088,pistonColor],[.088,.106,metal.line],
      [.106,model.pistonHeight,pistonColor]
    ];
    for (const [top,bottom,band] of bands) {
      paint(pistonBand,[x,crown-(top+bottom)/2,0],[.654,bottom-top,.654],band,{finish:.75});
    }
    // Las caras visibles del bulón son coaxiales con su eje X, paralelo al cigüeñal.
    const pinCoverRadius=Math.min(.116,model.pistonHeight-crownOffset3D-.05);
    for (const side of [-1,1]) {
      shaft(x+side*.634,x+side*.666,pinY,0,pinCoverRadius,color("piston","#b58956"));
      shaft(x+side*.665,x+side*.674,pinY,0,pinCoverRadius*.535,metal.dark);
    }

    drawHead(x,color("head",metal.cast),color("head",rim));
    drawValve(x-.366,2.389,.113,phase.intake,phases[0].color,color("valves",metal.polished),false);
    drawValve(x+.366,2.389,.113,phase.exhaust,phases[3].color,color("valves",metal.polished),true);
    drawPlug(x,.135,color("spark",metal.polished));
    if (phaseAngle>=360 && phaseAngle<360+sparkWindow) drawIgnition(x,phaseAngle);
    return {x,crown,phaseAngle,phase};
  }

  function drawCharge({x,crown,phaseAngle,phase}) {
    const height=model.deck-crown;
    paint(gasShell,[x,crown+height/2,0],[chamberRadius,height,chamberRadius],phase.color,{glow:.78,alpha:phaseAngle>=360&&phaseAngle<380?.46:.32,finish:0});
    for (let i=0;i<19;i++) {
      const angle=i*2.399963+i*.014;
      const dispersal=.092+.463*Math.sqrt(mod(i*.618,1));
      const y=crown+.028+mod(i*.173+phaseAngle*(phase.exhaust?-.0031:.0028),1)*Math.max(.02,height-.060);
      const center=[x+dispersal*Math.cos(angle),y,dispersal*Math.sin(angle)];
      bead(center,.018+(i%4)*.004,phase.color,{glow:.94,finish:0,alpha:.77});
    }
  }

  const startingView={azimuth:.21,elevation:.233,zoom:1};
  const view={...startingView,exterior:false};

  const fov=.54;
  const pointers=new Map();
  let press=null;

  function drawPistonGuide() {
    const x=centers[state.selected];
    const side=state.selected===3?1:-1;
    for (const [y,title] of [[model.crownAtPms,"PMS"],[model.crownAtPmi,"PMI"]]) {
      const from=overlayPoint([x,y,.67]);
      const to=overlayPoint([x+side*.87,y,.67]);
      if (!from||!to||to[0]<28||to[0]>canvas.clientWidth-28||to[1]<43||to[1]>canvas.clientHeight-28) continue;
      ctx.save();
      ctx.setLineDash([3,3]);
      line(ctx,[from,to],"#abc3fa",1.25);
      ctx.restore();
      const labelX=to[0]+side*6;
      roundRect(ctx,labelX-19,to[1]-10,38,20,4,"#101b30","#536d9a");
      label(ctx,title,labelX,to[1],{color:"#d9e3f6",size:11,align:"center"});
    }
  }

  function draw() {
    if (!canvas.clientWidth || !canvas.clientHeight) return;
    model=engineLayout(state.geometry);
    const top=model.deck+.57, bottom=-.83-model.caseGrowth;
    begin(view,fov,[.085,(top+bottom)/2-.08,0],11.12,top-bottom+1.92,
      [-.86-model.caseGrowth,4.7,1.59+model.caseGrowth],2);
    drawFrame(view.exterior);
    drawFlywheel(rad(state.angle),state.part==="crank"?highlighted:metal.shade);
    if (view.exterior) {
      for (const x of centers) cylinder(headPoint(x,2.85,.135),.069,.115,metal.ivory);
      block(headPoint(centers[state.selected],2.36,.895),[1.56,.084,.038],selectedTrim);
    } else {
      const chambers=centers.map((_,i)=>drawCylinderAssembly(i));
      chambers.forEach(drawCharge);
    }
    flush();
    if (!view.exterior && state.part==="piston") drawPistonGuide();
  }

  const reset=()=>{Object.assign(view,startingView);draw();};
  function zoomBy(factor) {
    view.zoom=Math.min(2.05,Math.max(.61,view.zoom*factor));
    draw();
  }
  function orbit(dx,dy) {
    view.azimuth=mod(view.azimuth+dx+Math.PI,tau)-Math.PI;
    view.elevation=Math.min(1.12,Math.max(-.08,view.elevation+dy));
    draw();
  }

  function showExterior(exterior) {
    view.exterior=exterior;
    setPressed(byId("view-section"),!exterior);
    setPressed(byId("view-exterior"),exterior);
    draw();
  }

  function pick(event) {
    const rect=canvas.getBoundingClientRect();
    const click=[(event.clientX-rect.left)/rect.width*2-1,1-(event.clientY-rect.top)/rect.height*2];
    let candidate=null;
    for (const [index,x] of centers.entries()) {
      const world=[x,model.linerBottom+.43*(model.linerTop-model.linerBottom),0];
      const p=project(...world);
      if (p[2]<=0) continue;
      const dx=click[0]-p[0]/p[2];
      const dy=click[1]-p[1]/p[2];
      if (Math.abs(dx)>.20*view.zoom || Math.abs(dy)>.57*view.zoom) continue;
      const score=Math.hypot(dx,dy*.44)+p[2]*.004;
      if (!candidate || score<candidate.score) candidate={score,index};
    }
    if (candidate) selectCylinder(candidate.index);
  }

  canvas.addEventListener("pointerdown",event=>{
    if (event.pointerType==="mouse" && event.button!==0) return;
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId,[event.clientX,event.clientY]);
    if (pointers.size===1) press={x:event.clientX,y:event.clientY,moved:false};
    else if (press) press.moved=true;
    canvas.classList.add("dragging");
  });

  canvas.addEventListener("pointermove",event=>{
    const previous=pointers.get(event.pointerId);
    if (!previous) return;
    const current=[event.clientX,event.clientY];
    pointers.set(event.pointerId,current);
    if (pointers.size===1 && press) {
      press.moved ||= Math.hypot(current[0]-press.x,current[1]-press.y)>5;
      if (press.moved) orbit((previous[0]-current[0])*.009,(current[1]-previous[1])*.008);
    } else if (pointers.size===2) {
      const other=[...pointers].find(([id])=>id!==event.pointerId)[1];
      const oldDistance=Math.hypot(...sub(previous,other));
      if (oldDistance>1) zoomBy(Math.hypot(...sub(current,other))/oldDistance);
    }
  });

  function release(event) {
    const wasPressed=pointers.delete(event.pointerId);
    if (pointers.size===0) {
      canvas.classList.remove("dragging");
      if (wasPressed && event.type==="pointerup" && press && !press.moved) pick(event);
      press=null;
    }
  }
  for (const type of ["pointerup","pointercancel","lostpointercapture"]) canvas.addEventListener(type,release);
  canvas.addEventListener("wheel",event=>{
    if (event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const step=event.deltaMode===1?.046:event.deltaMode===2?.22:.0012;
    zoomBy(Math.exp(-event.deltaY*step));
  },{passive:false});

  canvas.addEventListener("keydown",event=>{
    const steps={ArrowLeft:[-.11,0],ArrowRight:[.11,0],ArrowUp:[0,.09],ArrowDown:[0,-.09]};
    if (event.key in steps) {
      event.preventDefault();
      orbit(...steps[event.key]);
    } else if (["Home","+","-","="].includes(event.key)) {
      event.preventDefault();
      if (event.key==="Home") reset();
      else zoomBy(event.key==="-"?1/1.17:1.17);
    }
  });

  byId("view-section").addEventListener("click",()=>showExterior(false));
  byId("view-exterior").addEventListener("click",()=>{
    if (state.part) setPart(null);
    showExterior(true);
  });
  byId("camera-plus").addEventListener("click",()=>zoomBy(1.17));
  byId("camera-minus").addEventListener("click",()=>zoomBy(1/1.17));
  byId("camera-reset").addEventListener("click",reset);

  return {draw,showExterior};
}

function activateFallback() {
  engine3D=null;
  motor3d.hidden=true;
  motor.hidden=false;
  byId("scene-toolbar").hidden=true;
  byId("camera-help").hidden=true;
  byId("fallback-note").hidden=false;
  byId("motor-title").textContent="Motor en sección";
  render();
}

function drawGraph(local) {
  const ctx=pvCtx;
  sizeCanvas(pv,ctx,620,310);
  ctx.clearRect(0,0,620,310);
  const geometry=state.geometry;
  const volume=volumes(geometry);
  const gamma=1.4;
  const pressure={
    low:1, compressed:geometry.compression**gamma,
    expanded:2.4, ignited:2.4 * geometry.compression**gamma
  };
  const x0=75, x1=526, y0=239, y1=32;
  const xMin=0, xMax=volume.max*1.14, pMax=pressure.ignited*1.12;
  const xy=(v,p)=>[x0+(x1-x0)*(v-xMin)/(xMax-xMin),y0-(y0-y1)*p/pMax];
  const adiabat=(v,pAtMax)=>pAtMax*(volume.max/v)**gamma;
  const heatCycle=[
    t=>{const v=volume.max-volume.unit*t;return xy(v,adiabat(v,pressure.low));},
    t=>xy(volume.chamber,pressure.compressed+(pressure.ignited-pressure.compressed)*t),
    t=>{const v=volume.chamber+volume.unit*t;return xy(v,adiabat(v,pressure.expanded));},
    t=>xy(volume.max,pressure.expanded+(pressure.low-pressure.expanded)*t)
  ];
  let process=state.process;
  let progress=.5;
  if (process===0) progress=1-travel(local);
  if (process===2) progress=travel(local);
  if (process===null) {
    if (Math.abs(local-360)<.65) process=1;
    else if (Math.abs(local-540)<.65) process=3;
    else if (local>=180 && local<360) {
      process=0;
      progress=1-travel(local);
    } else if (local>=360 && local<540) {
      process=2;
      progress=travel(local);
    }
  }
  roundRect(ctx,24,11,572,281,9,chartPalette.paper,chartPalette.line);
  for (let i=1;i<=4;i++) {
    const column=x0+(x1-x0)*i/5;
    const row=y0-(y0-y1)*i/5;
    line(ctx,[[column,y1],[column,y0]],chartPalette.line,1);
    line(ctx,[[x0,row],[x1,row]],chartPalette.line,1);
    label(ctx,integer.format(pMax*i/5),x0-8,row,{color:chartPalette.muted,size:12,align:"right"});
  }
  line(ctx,[[x0,y1],[x0,y0],[x1+20,y0]],chartPalette.axes,1.25);
  label(ctx,"p/p₁",x0-8,y1,{color:chartPalette.ink,size:14,align:"right"});
  label(ctx,"V (cm³)",x1+52,y0+23,{color:chartPalette.ink,size:14,align:"right"});
  const curves=heatCycle.map(curve=>Array.from({length:81},(_,index)=>curve(index/80)));
  ctx.beginPath();
  curves.flat().forEach(([x,y],index)=>index === 0 ? ctx.moveTo(x,y) : ctx.lineTo(x,y));
  ctx.closePath();
  ctx.fillStyle=chartPalette.work;
  ctx.fill();
  curves.forEach((points,index) => {
    const color=transformations[index].color;
    line(ctx,points,index===process?color:color+"b6",index===process?3.6:2.1);
    if (index===3) return;
    const pos=index===0?.79:index===1?.57:.26;
    const [x,y]=heatCycle[index](pos);
    const [nextX,nextY]=heatCycle[index](pos+.025);
    const a=Math.atan2(nextY-y,nextX-x);
    line(ctx,[[x-7*Math.cos(a-.56),y-7*Math.sin(a-.56)],[x,y],[x-7*Math.cos(a+.56),y-7*Math.sin(a+.56)]],color,2);
  });
  const nodes=[heatCycle[0](0),heatCycle[1](0),heatCycle[2](0),heatCycle[3](0)];
  nodes.forEach(([x,y],i) => {
    circle(ctx,x,y,3.4,chartPalette.white,chartPalette.ink,1);
    const shifts=[[11,4],[-11,1],[8,-12],[12,-13]];
    label(ctx,String(i+1),x+shifts[i][0],y+shifts[i][1],{color:chartPalette.ink,size:14,align:i===1?"right":"left"});
  });
  label(ctx,"PMS",nodes[1][0],263,{color:chartPalette.muted,size:12,align:"center"});
  label(ctx,"PMI",nodes[0][0],263,{color:chartPalette.muted,size:12,align:"center"});
  if (process!==null) {
    const [x,y]=heatCycle[process](progress);
    circle(ctx,x,y,8,transformations[process].color+"3b");
    circle(ctx,x,y,4.6,chartPalette.white,transformations[process].color,2);
  }
  processButtons.forEach((button,index) => setPressed(button,index===process));
  const note=process===null
    ? phaseIndex(local)===0
      ? "Admisión mecánica. El punto 1 del Otto ideal corresponde al final de la admisión, en el PMI."
      : "Escape mecánico. Con la válvula de escape abierta, el pistón sube y expulsa los gases a baja presión."
    : transformations[process].note;
  if (note!==lastGraphNote) {
    byId("graph-note").textContent=note;
    lastGraphNote=note;
  }
}

function updateInspector(local) {
  const index=phaseIndex(local);
  const check=state.selected+"-"+Math.floor(local)+"-"+Math.floor(state.angle)+"-"+state.geometry.bore+"-"+state.geometry.stroke+"-"+state.geometry.compression;
  if (lastSnapshot===check) return;
  lastSnapshot=check;
  const phase=phases[index];
  const volume=volumes(state.geometry);
  const atDeadCenter=local%180<.3;
  const burning=local>=360 && local<360+sparkWindow;
  byId("angle").value=Math.floor(state.angle);
  byId("angle").setAttribute("aria-valuetext", Math.floor(state.angle)+"°, cilindro "+(state.selected+1)+", "+phase.name);
  byId("angle-value").textContent=Math.floor(state.angle)+"°";
  byId("cylinder-title").textContent="Cilindro "+(state.selected+1);
  byId("local-angle").textContent=Math.floor(local)+"° del cilindro";
  byId("phase-badge").textContent=phase.name;
  byId("phase-badge").style.setProperty("--phase-color",phase.ink);
  byId("phase-description").textContent=phase.desc;
  byId("piston-direction").textContent=atDeadCenter
    ? local<1||Math.abs(local-360)<1 ? "En el PMS" : "En el PMI"
    : phase.down?"Baja hacia el PMI":"Sube hacia el PMS";
  byId("intake-state").textContent=phase.intake?"Abierta":"Cerrada";
  byId("intake-state").classList.toggle("open",phase.intake);
  byId("exhaust-state").textContent=phase.exhaust?"Abierta":"Cerrada";
  byId("exhaust-state").classList.toggle("open",phase.exhaust);
  byId("spark-state").textContent=burning?"Chispa de encendido":"Sin chispa";
  byId("spark-state").classList.toggle("open",burning);
  const fraction=travel(local);
  byId("position-mm").textContent=number.format(state.geometry.stroke*fraction)+" mm";
  byId("cylinder-volume").textContent=number.format(volume.chamber+volume.unit*fraction)+" cm³";
  phaseButtons.forEach((button,i) => setPressed(button,index===i));
  cylinderButtons.forEach((button,i) => {
    const status=phases[phaseIndex(localAngle(state.angle,i))];
    const tag=button.querySelector(".cyl-phase");
    tag.textContent=status.name;
    tag.style.setProperty("--phase-color",status.ink);
    button.setAttribute("aria-label","Cilindro "+(i+1)+" · "+status.name);
  });
}

function render() {
  const local=localAngle(state.angle,state.selected);
  updateInspector(local);
  if (state.panel!=="simulacion") return;
  if (engine3D) engine3D.draw();
  else drawMotor();
  drawGraph(local);
}

const observer=new ResizeObserver(() => {
  if (state.panel==="simulacion" && !state.playing) render();
});
observer.observe(motor);
observer.observe(motor3d);
observer.observe(pv);
try {
  engine3D=createEngineView(motor3d);
} catch (error) {
  console.warn("No se pudo iniciar la vista 3D del motor",error);
}
if (!engine3D) activateFallback();
updateMeasurements();

const carnot = (() => {
  const gamma = 1.4;
  const coldTemperature = 480;
  const hotTemperature = 600;
  const basePressure = 1;
  const isothermalVolumeRatio = 1.65;
  const adiabaticVolumeRatio = (hotTemperature / coldTemperature) ** (1 / (gamma - 1));
  const minimumVolume = 1 / (isothermalVolumeRatio * adiabaticVolumeRatio);
  const pistonTop = 82;
  const chamberHeightAtPmi = 84;
  const pistonY = volume => pistonTop + chamberHeightAtPmi * volume;

  // Use V/V₁ and absolute pressure in bar. State 1 is the cold state at maximum volume.
  const closedState = (volume, temperature) => ({
    volume, pressure:basePressure * temperature / (coldTemperature * volume)
  });
  const points = [
    {volume:minimumVolume, pressure:basePressure},
    closedState(1, coldTemperature),
    closedState(1 / isothermalVolumeRatio, coldTemperature),
    closedState(minimumVolume, hotTemperature),
    closedState(1 / adiabaticVolumeRatio, hotTemperature)
  ];
  const stages = [
    {from:0,to:1,power:0,valve:"inlet",color:phaseInk.intake,name:"Admisión",detail:"Entra gas · 1 bar",
      heat:"—",description:"El pistón baja del PMS al PMI con la admisión abierta. Entra gas y la presión se mantiene en 1 bar. Al cerrar la válvula, comienza el ciclo ideal en el estado 1."},
    {from:1,to:2,power:1,focus:"cold",color:"#167083",name:"Compresión isotérmica",detail:"T constante · 480 K",
      heat:"Cede calor (Q₂)",description:"El pistón sube desde el PMI. El volumen disminuye y la presión aumenta. El gas cede calor al foco frío y permanece a 480 K."},
    {from:2,to:3,power:gamma,color:phaseInk.compression,name:"Compresión adiabática",detail:"Q = 0 · sube T",
      heat:"Q = 0",description:"El pistón sigue subiendo hasta el PMS. El gas se comprime sin intercambiar calor, alcanza 600 K y llega a su presión máxima en el estado 3."},
    {from:3,to:4,power:1,focus:"hot",color:phaseInk.expansion,name:"Expansión isotérmica",detail:"T constante · 600 K",
      heat:"Absorbe calor (Q₁)",description:"El pistón baja desde el PMS y el gas realiza trabajo. Absorbe calor del foco caliente y permanece a 600 K mientras cae la presión."},
    {from:4,to:1,power:gamma,color:"#ac4b21",name:"Expansión adiabática",detail:"Q = 0 · baja T",
      heat:"Q = 0",description:"El gas sigue expandiéndose sin intercambiar calor. La temperatura baja a 480 K y el pistón vuelve al PMI. Allí el gas recupera el estado 1 a 1 bar."},
    {from:1,to:0,power:0,valve:"outlet",color:phaseInk.exhaust,name:"Escape",detail:"Sale gas · 1 bar",
      heat:"—",description:"Terminada la expansión de Carnot, se abre el escape en el PMI. El pistón sube, expulsa gas a 1 bar y llega al PMS en el punto 0."}
  ];
  const idealStages = stages.filter(stage => !stage.valve);
  const slider = byId("carnot-position");
  const auxiliaryControl = byId("carnot-auxiliary");
  const graph = byId("carnot-chart");
  const curves = byId("carnot-curves");
  const axes = byId("carnot-axes");
  const nodes = byId("carnot-nodes");
  const marker = byId("carnot-marker");
  const badge = byId("carnot-badge");
  const piston = byId("carnot-piston");
  const pistonDirection = byId("carnot-direction");
  const gas = byId("carnot-gas");
  const heat = byId("carnot-heat");
  const valveControls = ["inlet", "outlet"].map(name => ({
    name,
    status:byId("carnot-" + name),
    drawing:byId("carnot-" + name + "-valve"),
    flow:byId("carnot-" + name + "-flow"),
    label:byId("carnot-" + name + "-label")
  }));
  let sequence = stages;
  let position = 0;
  let playing = false;
  let frame = 0;
  let lastTime = null;
  let displayedStage = null;

  function svg(tag, attributes, parent, content) {
    const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    if (content !== undefined) element.textContent = content;
    parent.append(element);
    return element;
  }

  const pressureLimit = Math.ceil(points[3].pressure);
  const x = volume => 62 + 452 * volume;
  const y = pressure => 248 - 216 * pressure / pressureLimit;
  const plotPoint = point => [x(point.volume), y(point.pressure)];

  function sample(stage, progress) {
    const start = points[stage.from];
    const end = points[stage.to];
    if (progress === 0) return start;
    if (progress === 1) return end;
    const volume = start.volume + (end.volume - start.volume) * progress;
    return {volume, pressure:start.pressure * (start.volume / volume) ** stage.power};
  }

  const axisColor = chartPalette.axes;
  const gridColor = chartPalette.line;
  for (const volume of [.2, .4, .6, .8, 1]) {
    svg("line", {x1:x(volume), x2:x(volume), y1:27, y2:y(0), stroke:gridColor}, axes);
    svg("text", {x:x(volume), y:267, "text-anchor":"middle", "font-size":14}, axes, decimal.format(volume));
  }
  for (let pressure = 1; pressure <= pressureLimit; pressure++) {
    svg("line", {x1:x(0), x2:552, y1:y(pressure), y2:y(pressure), stroke:gridColor}, axes);
    svg("text", {x:51, y:y(pressure) + 5, "text-anchor":"end", "font-size":14}, axes, String(pressure));
  }
  const cylinderGuides = byId("carnot-cylinder-guides");
  for (const [label, volume] of [["PMS",minimumVolume],["PMI",1]]) {
    const column = x(volume);
    const height = pistonY(volume);
    svg("line", {x1:column, x2:column, y1:29, y2:y(0), stroke:axisColor, "stroke-dasharray":"2 6", opacity:.62}, axes);
    svg("text", {x:column, y:287, "text-anchor":"middle", "font-size":14}, axes, label);
    svg("line", {x1:67, x2:97, y1:height, y2:height, stroke:axisColor, "stroke-dasharray":"3 4"}, cylinderGuides);
    svg("text", {x:62, y:height + 4, "text-anchor":"end", "font-size":13}, cylinderGuides, label);
  }
  svg("path", {d:"M62 23V248H558", fill:"none", stroke:axisColor, "stroke-width":1.6}, axes);
  svg("text", {x:18, y:20, class:"axis-label", "font-size":16}, axes, "p (bar)");
  svg("text", {x:565, y:269, class:"axis-label", "text-anchor":"end", "font-size":16}, axes, "V/V₁");

  const idealPaths = idealStages.map(stage => Array.from({length:41}, (_, index) => plotPoint(sample(stage, index / 40))));
  const polyline = points => "M" + points.map(point => point.join(",")).join("L");
  byId("carnot-area").setAttribute("d", polyline(idealPaths.flat()) + "Z");
  const curveElements = new Map(idealStages.map((stage, index) => [stage, svg("path", {
    d:polyline(idealPaths[index]), fill:"none", stroke:stage.color, "stroke-width":2.6
  }, curves)]));
  const auxiliaryPath = svg("path", {d:polyline([plotPoint(points[0]), plotPoint(points[1])]),
    fill:"none", stroke:phaseInk.exhaust, "stroke-width":2.4, "stroke-dasharray":"6 5"}, curves);

  function arrow(stage, progress, parent) {
    const [px, py] = plotPoint(sample(stage, progress));
    const [nextX, nextY] = plotPoint(sample(stage, progress + .02));
    const angle = Math.atan2(nextY - py, nextX - px) * 180 / Math.PI;
    return svg("path", {d:"M-7 -5L0 0L-7 5", transform:`translate(${px} ${py}) rotate(${angle})`,
      fill:"none", stroke:stage.color, "stroke-width":2.4}, parent);
  }

  idealStages.forEach(stage => arrow(stage, .61, curves));
  const admissionArrow = arrow(stages[0], .63, curves);
  const exhaustArrow = arrow(stages.at(-1), .63, curves);
  const labelOffsets = [[-5,21],[10,7],[5,19],[-14,-9],[5,-11]];
  const nodeElements = points.map((point, index) => {
    const [px, py] = plotPoint(point);
    const [dx, dy] = labelOffsets[index];
    const group = svg("g", {}, nodes);
    svg("circle", {cx:px, cy:py, r:4, fill:chartPalette.white, stroke:chartPalette.ink, "stroke-width":1.4}, group);
    const text = svg("text", {x:px + dx, y:py + dy, "font-size":17, class:"node-label"}, group, String(index));
    return {group, text};
  });

  const buttons = new Map(stages.map(stage => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "process";
    button.style.setProperty("--phase-color", stage.color);
    if (stage.valve) button.setAttribute("data-auxiliary", "");
    button.innerHTML = `<span class="process-index">${stage.from} → ${stage.to}</span><span><b>${stage.name}</b><small>${stage.detail}</small></span>`;
    button.addEventListener("click", () => seek(sequence.indexOf(stage) + .44));
    byId("carnot-phase-buttons").append(button);
    return [stage, button];
  }));

  const activeIndex = () => Math.min(Math.floor(position), sequence.length - 1);

  function showStage(stage) {
    displayedStage = stage;
    badge.textContent = `${stage.from} → ${stage.to} · ${stage.name}`;
    badge.style.setProperty("--phase-color", stage.color);
    byId("carnot-description").textContent = stage.description;
    const mass = {inlet:"Aumenta", outlet:"Disminuye"};
    byId("carnot-mass").textContent = mass[stage.valve] ?? "Constante";
    byId("carnot-heat-status").textContent = stage.heat;
    gas.setAttribute("fill", stage.color);
    heat.setAttribute("stroke", stage.color);
    heat.setAttribute("opacity", stage.focus ? "1" : "0");
    if (stage.focus) heat.setAttribute("d", stage.focus === "hot" ? "M170 42v39m-6-7 6 7 6-7" : "M170 81V42m-6 7 6-7 6 7");
    for (const valve of valveControls) {
      const open = stage.valve === valve.name;
      const center = valve.name === "inlet" ? 134 : 206;
      valve.status.textContent = open ? "Abierta" : "Cerrada";
      valve.status.classList.toggle("open", open);
      valve.drawing.setAttribute("d", open ? `M${center - 4} 65l8 12` : `M${center - 8} 74h16`);
      valve.drawing.setAttribute("stroke", open ? stage.color : phaseInk.exhaust);
      valve.flow.style.display = open ? "" : "none";
      valve.label.style.fill = open ? stage.color : "";
    }
    for (const [process, button] of buttons) setPressed(button, process === stage);
    for (const [process, curve] of curveElements) {
      curve.setAttribute("stroke-width", process === stage ? "4" : "2.6");
    }
    auxiliaryPath.setAttribute("stroke", stage.valve ? stage.color : phaseInk.exhaust);
    admissionArrow.style.display = stage.valve === "inlet" ? "" : "none";
    exhaustArrow.style.display = stage.valve === "outlet" ? "" : "none";
    marker.setAttribute("stroke", stage.color);
  }

  function renderCarnot() {
    const index = activeIndex();
    const stage = sequence[index];
    const progress = position - index;
    const point = sample(stage, progress);
    const [px, py] = plotPoint(point);
    if (stage !== displayedStage) showStage(stage);
    marker.setAttribute("cx", px);
    marker.setAttribute("cy", py);
    const currentNode = progress < .002 ? stage.from : progress > .998 ? stage.to : -1;
    nodeElements.forEach(({text}, index) => text.classList.toggle("is-current", index === currentNode));
    const height = pistonY(point.volume);
    gas.setAttribute("height", height - pistonTop);
    piston.setAttribute("transform", `translate(0 ${height})`);
    if (point.volume === minimumVolume) pistonDirection.textContent = "En el PMS";
    else if (point.volume === 1) pistonDirection.textContent = "En el PMI";
    else pistonDirection.textContent = points[stage.to].volume > points[stage.from].volume ? "Baja" : "Sube";
    byId("carnot-volume").textContent = number.format(point.volume);
    byId("carnot-pressure").textContent = number.format(point.pressure) + " bar";
    byId("carnot-temperature").textContent = stage.valve ? "—" : integer.format(coldTemperature * point.pressure * point.volume / basePressure) + " K";
    slider.value = position;
    slider.setAttribute("aria-valuetext", `${stage.name}, ${Math.round(progress * 100)} % de la fase`);
  }

  function setPlaying(value) {
    playing = value;
    cancelAnimationFrame(frame);
    lastTime = null;
    byId("carnot-play-label").textContent = playing ? "Pausar" : "Reproducir";
    byId("carnot-play-icon").setAttribute("d", playing ? "M6 4h3v12H6zm6 0h3v12h-3z" : "m6 4 10 6-10 6Z");
    if (playing) {
      if (position === sequence.length) position = 0;
      frame = requestAnimationFrame(animateCarnot);
    }
  }

  function animateCarnot(time) {
    const elapsed = lastTime === null ? 0 : Math.min((time - lastTime) / 1000, .06);
    lastTime = time;
    position = mod(position + elapsed * Number(byId("carnot-speed").value) / 2.5, sequence.length);
    renderCarnot();
    frame = requestAnimationFrame(animateCarnot);
  }

  function seek(target) {
    setPlaying(false);
    position = target;
    renderCarnot();
  }

  function updateSequence() {
    const enabled = auxiliaryControl.checked;
    const oldIndex = activeIndex();
    const oldStage = sequence[oldIndex];
    const progress = position - oldIndex;
    sequence = enabled ? stages : idealStages;
    slider.max = sequence.length;
    slider.style.setProperty("--divisions",sequence.length);
    auxiliaryPath.style.display = enabled ? "" : "none";
    nodeElements[0].group.style.display = enabled ? "" : "none";
    byId("carnot-auxiliary-note").hidden = !enabled;
    graph.setAttribute("aria-label", "Ciclo de Carnot directo. El lazo horario empieza en el punto 1, en el volumen máximo." +
      (enabled ? " La admisión y el escape comparten un tramo discontinuo a 1 bar entre los puntos 0 y 1." : ""));
    for (const [stage, button] of buttons) button.hidden = Boolean(stage.valve && !enabled);
    const newIndex = sequence.indexOf(oldStage);
    seek(newIndex < 0 ? 0 : newIndex + progress);
  }

  byId("carnot-play").addEventListener("click", () => setPlaying(!playing));
  byId("carnot-previous").addEventListener("click", () => seek(mod(activeIndex() - 1, sequence.length) + .44));
  byId("carnot-next").addEventListener("click", () => seek(mod(activeIndex() + 1, sequence.length) + .44));
  byId("carnot-reset").addEventListener("click", () => seek(0));
  slider.addEventListener("input", () => seek(slider.valueAsNumber));
  auxiliaryControl.addEventListener("change", updateSequence);
  updateSequence();
  return {pause:() => setPlaying(false)};
})();

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    setPlayback(false);
    carnot.pause();
  }
});
