"use strict";

(() => {
  const model=Motor2T;
  const byId=id=>document.getElementById(id);
  const put=(id,value)=>{byId(id).textContent=value;};
  const formatters=new Map();
  const fmt=(value,digits=2)=>{
    if(!formatters.has(digits)) formatters.set(digits,new Intl.NumberFormat("es-ES",{maximumFractionDigits:digits,minimumFractionDigits:digits}));
    return formatters.get(digits).format(value);
  };
  const pressed=(element,value)=>element.setAttribute("aria-pressed",String(value));
  const state={angle:0,playing:false,view:"cut",part:null,zoomGraph:false,geometry:model.geometry(model.geometryDefaults)};
  const tabs=[...document.querySelectorAll('[role="tab"]')];
  const viewButtons=[...document.querySelectorAll("[data-view]")];
  const engineCanvas=byId("engine");
  const graph=byId("pv");
  const graphContext=graph.getContext("2d");
  const seekAngle=byId("angle");
  let engineView;
  try { engineView=createEngineView(engineCanvas); } catch { engineView=null; }
  let frame=0;
  let lastTime=0;
  let graphCurves;

  const parts=[
    ["piston","Pistón","Al subir comprime la mezcla atrapada. Su borde superior abre y cierra las lumbreras al pasar por ellas."],
    ["rod","Biela","Une el bulón del pistón con la muñequilla del cigüeñal."],
    ["crank","Cigüeñal","Gira una vuelta completa por ciclo y transmite el trabajo al eje."],
    ["spark","Bujía","Enciende la mezcla cerca del PMS de compresión. En el modelo se sitúa exactamente en ese punto."],
    ["case","Cárter","Aloja el cigüeñal. En este 2T, el pistón también lo usa como cámara para admitir y precomprimir mezcla fresca."],
    ["intake","Admisión","Conducto exterior que alimenta el cárter. La lámina permite la entrada por diferencia de presión y dificulta el retorno."],
    ["transfer","Transferencia","Comunica el cárter con el cilindro. Se abre después del escape para que entre la mezcla fresca."],
    ["exhaust","Escape","Comunica el cilindro con el exterior. Abre primero durante la bajada y cierra al final del intercambio gaseoso."]
  ];

  function selectView(view) {
    state.view=view;
    engineCanvas.hidden=view==="2d";
    byId("schematic").toggleAttribute("hidden",view!=="2d");
    byId("camera-controls").hidden=view==="2d";
    put("motor-title",view==="2d" ? "Motor en sección 2D" : "Motor en 3D");
    for(const button of viewButtons) pressed(button,button.dataset.view===view);
    put("camera-help",view==="2d" ? "Esquema sin escala" : "Arrastra para girar · +/− o pellizco para acercar");
    render();
  }

  const partButtons=parts.map(([key,name,detail])=>{
    const button=document.createElement("button");
    button.className="outline";
    button.type="button";
    button.textContent=name;
    pressed(button,false);
    button.addEventListener("click",()=>{
      state.part=state.part===key ? null : key;
      partButtons.forEach((item,index)=>pressed(item,parts[index][0]===state.part));
      put("part-detail",state.part ? detail : "Selecciona una pieza para localizarla y conocer su función.");
      if(state.part && engineView && state.view!=="cut") selectView("cut");
      else render();
    });
    byId("part-buttons").append(button);
    return button;
  });

  const phaseButtons=model.phases.map(phase=>{
    const button=document.createElement("button");
    button.className="outline";
    button.type="button";
    button.style.setProperty("--phase",phase.color);
    button.innerHTML='<i class="dot" aria-hidden="true"></i>'+phase.short;
    button.addEventListener("click",()=>seek(phase.angle));
    byId("phase-buttons").append(button);
    return button;
  });

  const processButtons=model.processes.map(process=>{
    const button=document.createElement("button");
    button.className="outline process-button";
    button.type="button";
    button.style.setProperty("--phase",model.phases[Math.max(0,process.phase)].color);
    button.innerHTML='<b>'+process.label+'</b><span>'+process.title+'<small>'+process.detail+'</small></span>';
    button.addEventListener("click",()=>seek(process.angle));
    byId("process-buttons").append(button);
    return button;
  });

  const {exhaustOpen,transferOpen,transferClose,exhaustClose}=model.timing;
  for(const [title,from,to,color] of [
    ["Escape",exhaustOpen,exhaustClose,"#b85d39"],
    ["Transferencia",transferOpen,transferClose,"#13849e"],
    ["Admisión al cárter",exhaustClose,360,"#3164d5"]
  ]) {
    const row=document.createElement("div");
    row.className="timing-row";
    row.innerHTML='<span>'+title+'<small>'+from+'–'+to+'°</small></span><div class="track" role="img" aria-label="'+title+' abierta de '+from+' a '+to+' grados"><div class="period"></div><div class="track-marker"></div></div>';
    row.style.setProperty("--from",from/3.6+"%");
    row.style.setProperty("--length",(to-from)/3.6+"%");
    row.style.setProperty("--timing-color",color);
    byId("timing-rows").append(row);
  }

  function pressState(id,value,openWord,closedWord) {
    const cell=byId(id);
    cell.textContent=value ? openWord : closedWord;
    cell.classList.toggle("open",value);
  }

  function updateInspector(sample) {
    const phase=model.phases[sample.phase];
    const g=state.geometry;
    byId("phase-badge").style.setProperty("--phase",phase.color);
    put("phase-badge",phase.name);
    put("phase-angle",phase.range);
    put("phase-description",phase.text);
    put("movement",sample.movement);
    byId("ignition").classList.toggle("open",sample.spark);
    put("ignition",sample.angle===0 ? "Chispa en el PMS" : sample.spark ? "Instante posterior" : sample.angle===360 ? "Antes de la chispa" : "Sin chispa");
    pressState("exhaust-status",sample.exhaust,"Abierta","Cerrada");
    pressState("transfer-status",sample.transfer,"Abierta","Cerrada");
    pressState("intake-status",sample.intake,"Abierta","Cerrada");
    put("position-mm",fmt(g.stroke*sample.fraction)+" mm");
    put("volume",fmt(sample.volume)+" cm³");
    put("pressure",fmt(sample.pressure)+" bar");
    phaseButtons.forEach((button,index)=>pressed(button,index===sample.phase));
    processButtons.forEach((button,index)=>{
      const process=model.processes[index];
      pressed(button,process.phase===-1 ? sample.angle===0 : index===4 ? sample.phase===2 || sample.phase===3 : sample.phase===process.phase && sample.angle!==0);
    });
  }

  function moveSchematic(sample) {
    const angle=model.rad(sample.angle);
    const crankRadius=31.5;
    const crown=270-crankRadius*(1+model.rodRatio)-12+2*crankRadius*sample.fraction;
    const pinX=210+crankRadius*Math.sin(angle);
    const pinY=270-crankRadius*Math.cos(angle);
    byId("diagram-piston").setAttribute("transform","translate(0 "+crown+")");
    byId("diagram-crank").setAttribute("x2",pinX);
    byId("diagram-crank").setAttribute("y2",pinY);
    byId("diagram-rod").setAttribute("x1",pinX);
    byId("diagram-rod").setAttribute("y1",pinY);
    byId("diagram-rod").setAttribute("y2",crown+12);
    byId("diagram-gas").setAttribute("height",crown-105);
    byId("diagram-gas").setAttribute("fill",model.phases[sample.phase].gas);
    for(const [id,shown] of [["diagram-intake",sample.intake],["diagram-exhaust",sample.exhaust],["diagram-transfer",sample.transfer],["diagram-spark",sample.spark]]) byId(id).setAttribute("opacity",shown ? 1 : 0);
    for(const [key,node] of Object.entries({
      piston:"diagram-piston", rod:"diagram-rod", crank:"diagram-crank", spark:"diagram-plug",
      case:"diagram-case", intake:"diagram-duct-in", transfer:"diagram-duct-transfer", exhaust:"diagram-duct-exhaust"
    })) byId(node).classList.toggle("highlight-part",key===state.part);
  }

  function buildCurves(g) {
    const slice=(from,to,count=28)=>Array.from({length:count+1},(_,i)=>model.cycle(from+(to-from)*i/count,g));
    return [
      {points:slice(exhaustClose,360),color:model.phases[4].color,startState:1},
      {points:[model.cycle(360,g),model.cycle(0,g)],color:"#9e6212",startState:2},
      {points:slice(0,exhaustOpen),color:"#9e6212",startState:3},
      {points:slice(exhaustOpen,transferOpen),color:model.phases[1].color,startState:4},
      {points:[...slice(transferOpen,180),...slice(180,transferClose).slice(1),...slice(transferClose,exhaustClose).slice(1)],color:model.phases[2].color,startState:5}
    ];
  }

  function chart(sample) {
    if(!graphContext || !graph.clientWidth) return;
    const ctx=graphContext;
    const w=graph.clientWidth, h=graph.clientHeight;
    const density=Math.min(window.devicePixelRatio||1,2);
    const px=Math.round(w*density), py=Math.round(h*density);
    if(graph.width!==px || graph.height!==py) {
      graph.width=px;
      graph.height=py;
    }
    ctx.setTransform(px/w,0,0,py/h,0,0);
    ctx.clearRect(0,0,w,h);
    const left=51, right=w-19, top=31, bottom=h-45;
    const zoom=state.zoomGraph;
    const maximum=graphCurves[2].points[0].pressure;
    const wideTick=Math.ceil((maximum+4)/20)*5;
    const yTicks=zoom ? [.9,1,1.1,1.2,1.3] : [0,wideTick,wideTick*2,wideTick*3,wideTick*4];
    const vMin=zoom ? state.geometry.exhaustVolume*.94 : 0;
    const vMax=state.geometry.vmax*1.045;
    const pMin=yTicks[0], pMax=yTicks.at(-1);
    const x=v=>left+(v-vMin)/(vMax-vMin)*(right-left);
    const y=p=>bottom-(p-pMin)/(pMax-pMin)*(bottom-top);
    const point=({volume,pressure})=>[x(volume),y(pressure)];
    const path=(points)=>{
      ctx.beginPath();
      ctx.moveTo(...point(points[0]));
      for(const value of points.slice(1)) ctx.lineTo(...point(value));
    };

    ctx.font="12px system-ui, sans-serif";
    ctx.textBaseline="middle";
    ctx.lineWidth=1;
    ctx.textAlign="right";
    ctx.fillStyle="#536176";
    for(const p of yTicks) {
      const screen=y(p);
      ctx.strokeStyle="#dfe5ed";
      ctx.beginPath();ctx.moveTo(left,screen);ctx.lineTo(right,screen);ctx.stroke();
      ctx.fillText(fmt(p,zoom ? 1 : 0),left-8,screen);
    }
    const divisions=w>470 ? 4 : 3;
    const xTicks=Array.from({length:divisions+1},(_,i)=>vMin+(state.geometry.vmax-vMin)*i/divisions);
    ctx.textAlign="center";
    for(const v of xTicks) {
      const screen=x(v);
      ctx.beginPath();ctx.moveTo(screen,top);ctx.lineTo(screen,bottom);ctx.stroke();
      ctx.fillText(fmt(v,zoom ? 1 : 0),screen,bottom+13);
    }
    ctx.strokeStyle="#596b84";
    ctx.beginPath();ctx.moveTo(left,top);ctx.lineTo(left,bottom);ctx.lineTo(right,bottom);ctx.stroke();
    ctx.textAlign="left";
    ctx.font="650 13px system-ui, sans-serif";
    ctx.fillText("p (bar)",left-30,13);
    ctx.textAlign="right";
    ctx.fillText("V (cm³)",right,bottom+31);

    ctx.save();
    ctx.beginPath();ctx.rect(left,top,right-left,bottom-top);ctx.clip();
    if(!zoom) {
      path(graphCurves.flatMap(curve=>curve.points));
      ctx.closePath();
      ctx.fillStyle="#255ce31c";
      ctx.fill();
    }
    for(const item of graphCurves) {
      path(item.points);
      ctx.strokeStyle=item.color;
      ctx.lineWidth=item.startState===5 ? 3 : 2.2;
      ctx.lineJoin="round";ctx.stroke();
      const i=item.startState===2 ? 0 : Math.floor((item.points.length-2)*.53);
      const a=point(item.points[i]), b=point(item.points[i+1]);
      const ax=item.startState===2 ? a[0] : (a[0]+b[0])/2;
      const ay=(a[1]+b[1])/2;
      const dir=Math.atan2(b[1]-a[1],b[0]-a[0]);
      if(!(zoom && item.startState===5)) {
        ctx.beginPath();ctx.moveTo(ax,ay);
        ctx.lineTo(ax-10*Math.cos(dir-.48),ay-10*Math.sin(dir-.48));
        ctx.lineTo(ax-10*Math.cos(dir+.48),ay-10*Math.sin(dir+.48));
        ctx.closePath();ctx.fillStyle=item.color;ctx.fill();
      }
    }
    if(zoom) {
      const exchange=graphCurves[4].points;
      for(const [i,dir] of [[16,1],[42,-1],[69,-1]]) {
        const [px,py]=point(exchange[i]);
        ctx.beginPath();ctx.moveTo(px+5*dir,py);ctx.lineTo(px-4*dir,py-4);ctx.lineTo(px-4*dir,py+4);ctx.closePath();
        ctx.fillStyle=graphCurves[4].color;ctx.fill();
      }
    }
    ctx.restore();

    ctx.font="bold 13px system-ui, sans-serif";
    ctx.textAlign="center";
    const labels=zoom ? [
      ["5",model.cycle(transferOpen,state.geometry),8,-13],
      ["PMI",model.cycle(180,state.geometry),-3,-15],
      ["1",model.cycle(exhaustClose,state.geometry),2,14],
      ["Cierre de transferencia",model.cycle(transferClose,state.geometry),0,16]
    ] : [
      ["1",graphCurves[0].points[0],-23,-9],["2",graphCurves[1].points[0],-12,-9],["3",graphCurves[2].points[0],14,-3],
      ["4",graphCurves[3].points[0],-2,-13],["5",graphCurves[4].points[0],9,-14]
    ];
    for(const [label,sample,dx,dy] of labels) {
      const [cx,cy]=point(sample);
      ctx.beginPath();ctx.arc(cx,cy,2.7,0,2*Math.PI);ctx.fillStyle="#344565";ctx.fill();
      ctx.lineWidth=3;
      ctx.strokeStyle="#fff";
      ctx.strokeText(label,cx+dx,cy+dy);
      ctx.fillText(label,cx+dx,cy+dy);
    }
    const [cx,cy]=point(sample);
    const visible=cx>=left && cx<=right && cy>=top && cy<=bottom;
    if(visible) {
      ctx.beginPath();ctx.arc(cx,cy,6,0,2*Math.PI);
      ctx.fillStyle="#fff";ctx.fill();
      ctx.strokeStyle="#255ce3";ctx.lineWidth=2.7;ctx.stroke();
    }
    put("graph-note",zoom
      ? (visible ? "Detalle de 0,9 a 1,3 bar. El punto 1 indica el cierre del escape y el 5, la apertura de la transferencia." : "El punto actual queda fuera de la ampliación. Prueba el barrido a 180° o el cierre del escape a 250°.")
      : "Área sombreada: trabajo indicado del ciclo modelizado. El banco calcula la potencia útil a partir del par de ensayo.");
  }

  function render() {
    if(byId("sim").hidden) return;
    const sample=model.cycle(state.angle,state.geometry);
    seekAngle.value=state.angle;
    seekAngle.setAttribute("aria-valuetext",state.angle+"°, "+model.phases[sample.phase].name);
    put("angle-value",state.angle+"°");
    byId("timing-rows").style.setProperty("--angle",state.angle/3.6);
    updateInspector(sample);
    if(state.view==="2d") moveSchematic(sample);
    else engineView.draw(state.geometry,sample,state.view,state.part);
    chart(sample);
  }

  function setPlayback(value) {
    if(frame) cancelAnimationFrame(frame);
    frame=0;
    state.playing=value;
    put("play-label",value ? "Pausar" : "Reproducir");
    byId("play").classList.toggle("playing",value);
    if(value) {
      lastTime=0;
      frame=requestAnimationFrame(animate);
    }
  }

  function stepAngle(start,delta) {
    const next=start+delta;
    if(next>=0 && next<=360) return next;
    return (next+360)%360;
  }

  let displayedTime=0;
  let animationAngle=0;
  function animate(time) {
    if(!state.playing) return;
    if(!lastTime) {
      lastTime=time;
      displayedTime=time;
      animationAngle=state.angle%360;
    }
    const elapsed=Math.min(80,time-lastTime);
    lastTime=time;
    animationAngle=(animationAngle+elapsed*.074*Number(byId("speed").value))%360;
    if(time-displayedTime>=32) {
      displayedTime=time;
      const angle=Math.floor(animationAngle);
      if(angle!==state.angle) {
        state.angle=angle;
        render();
      }
    }
    frame=requestAnimationFrame(animate);
  }

  function seek(angle) {
    setPlayback(false);
    state.angle=angle;
    render();
  }

  function switchTab(active) {
    for(const tab of tabs) {
      const selected=active===tab;
      tab.setAttribute("aria-selected",String(selected));
      tab.tabIndex=selected ? 0 : -1;
      byId(tab.getAttribute("aria-controls")).hidden=!selected;
    }
    if(active!==tabs[0]) setPlayback(false);
    render();
  }

  tabs.forEach((tab,index)=>{
    tab.addEventListener("click",()=>switchTab(tab));
    tab.addEventListener("keydown",event=>{
      let next;
      if(event.key==="ArrowRight") next=tabs[(index+1)%tabs.length];
      else if(event.key==="ArrowLeft") next=tabs[(index-1+tabs.length)%tabs.length];
      else if(event.key==="Home") next=tabs[0];
      else if(event.key==="End") next=tabs.at(-1);
      if(next) {
        event.preventDefault();
        switchTab(next);
        next.focus();
      }
    });
  });

  byId("toggle-parts").addEventListener("click",()=>{
    const panel=byId("parts");
    panel.hidden=!panel.hidden;
    byId("toggle-parts").setAttribute("aria-expanded",String(!panel.hidden));
    if(panel.hidden) {
      state.part=null;
      partButtons.forEach(button=>pressed(button,false));
      render();
    }
    put("part-detail","Selecciona una pieza para localizarla y conocer su función.");
  });
  byId("play").addEventListener("click",()=>setPlayback(!state.playing));
  byId("prev").addEventListener("click",()=>seek(stepAngle(state.angle,-15)));
  byId("next").addEventListener("click",()=>seek(stepAngle(state.angle,15)));
  byId("reset").addEventListener("click",()=>seek(0));
  seekAngle.addEventListener("input",()=>seek(Number(seekAngle.value)));
  byId("graph-zoom").addEventListener("click",()=>{
    state.zoomGraph=!state.zoomGraph;
    pressed(byId("graph-zoom"),state.zoomGraph);
    put("graph-zoom",state.zoomGraph ? "Ver ciclo completo" : "Ampliar intercambio gaseoso");
    chart(model.cycle(state.angle,state.geometry));
  });
  viewButtons.forEach(button=>button.addEventListener("click",()=>selectView(button.dataset.view)));
  byId("zoom-out").addEventListener("click",()=>engineView.zoomBy(1/1.16));
  byId("zoom-in").addEventListener("click",()=>engineView.zoomBy(1.16));
  byId("camera-reset").addEventListener("click",()=>engineView.reset());
  if(document.fullscreenEnabled && document.documentElement.requestFullscreen) {
    const fullscreen=byId("fullscreen");
    fullscreen.hidden=false;
    fullscreen.addEventListener("click",async()=>{
      try {
        if(document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch {
        fullscreen.hidden=true;
      }
    });
    document.addEventListener("fullscreenchange",()=>{
      const text=document.fullscreenElement ? "Salir de pantalla completa" : "Pantalla completa";
      fullscreen.querySelector("span").textContent=text;
      fullscreen.setAttribute("aria-label",text);
    });
  }
  document.addEventListener("visibilitychange",()=>{ if(document.hidden && state.playing) setPlayback(false); });

  const geometryFields=[
    ["bore","Diámetro D","mm",35,85],
    ["stroke","Carrera L","mm",35,85],
    ["ratio","Relación de compresión geométrica r",": 1",4,16]
  ];
  const testFields=[
    ["rpm","Régimen de giro n","rpm",0,18000],
    ["torque","Par motor M","N·m",0,100],
    ["fuel","Consumo volumétrico q","L/h",0,50],
    ["density","Densidad del combustible ρ","kg/L",.5,1.2],
    ["pci","Poder calorífico inferior PCI","MJ/kg",20,55]
  ];

  function makeFields(id,definitions,defaults) {
    const target=byId(id);
    for(const [key,label,unit,min,max] of definitions) {
      const field=document.createElement("div");
      field.className="field";
      field.innerHTML='<label for="'+key+'">'+label+'</label><div class="input-addon"><input id="'+key+'" type="number" required min="'+min+'" max="'+max+'" step="any" value="'+defaults[key]+'"><span>'+unit+'</span></div>';
      target.append(field);
    }
  }

  function readFields(definitions,messageId) {
    const values={};
    const errors=[];
    for(const [key,label,unit,min,max] of definitions) {
      const input=byId(key);
      const value=input.valueAsNumber;
      const valid=input.validity.valid && Number.isFinite(value);
      input.setAttribute("aria-invalid",String(!valid));
      if(valid) values[key]=value;
      else errors.push(label+" ("+fmt(min,Number.isInteger(min)?0:1)+" a "+fmt(max,Number.isInteger(max)?0:1)+" "+unit+")");
    }
    const message=byId(messageId);
    message.hidden=!errors.length;
    message.textContent=errors.length ? "Revisa "+errors.join(", ")+"." : "";
    return errors.length ? null : values;
  }

  function metric(label,value,formula,unit,digits=2) {
    const result=value===null ? "—" : fmt(value,digits)+" "+unit;
    return '<div class="metric"><dt>'+label+'</dt><dd><output>'+result+'</output><p>'+formula+'</p></dd></div>';
  }

  function updateLab() {
    const geometry=readFields(geometryFields,"geometry-error");
    const test=readFields(testFields,"test-error");
    let geometryOutput='<h4>Geometría</h4>';
    if(geometry) {
      const g=model.geometry(geometry);
      state.geometry=g;
      byId("geometry-summary").innerHTML="<strong>"+fmt(g.swept)+" cm³ · D × L = "+fmt(g.bore,1)+" × "+fmt(g.stroke,1)+" mm</strong><span>Compresión geométrica "+fmt(g.ratio,1)+":1 · efectiva "+fmt(g.effective)+":1</span>";
      graphCurves=buildCurves(g);
      geometryOutput+='<dl>'+
        metric("Cilindrada total (1 cilindro)",g.swept,"Vₛ = π/4 × ("+fmt(g.bore/10,2)+")² × "+fmt(g.stroke/10,2),"cm³")+
        metric("Volumen de la cámara (PMS)",g.clearance,"V<sub>cc</sub> = "+fmt(g.swept)+" / ("+fmt(g.ratio,2)+" − 1)","cm³")+
        metric("Volumen máximo (PMI)",g.vmax,"V<sub>máx</sub> = "+fmt(g.clearance)+" + "+fmt(g.swept),"cm³")+
        metric("Relación de compresión efectiva",g.effective,"r<sub>e</sub> = V al cierre del escape / V<sub>cc</sub> = "+fmt(g.exhaustVolume)+" / "+fmt(g.clearance),": 1")+'</dl>';
    } else {
      geometryOutput+='<p class="note">Corrige la geometría para recalcular. La simulación conserva los últimos valores válidos.</p>';
    }
    byId("geometry-results").innerHTML=geometryOutput;

    let testOutput='<h4>Ensayo</h4>';
    if(test) {
      const result=model.measurements(test);
      const message=byId("test-error");
      const atRest=test.rpm===0 && test.fuel>0;
      const impossible=result.useful>0 && result.useful>=result.chemical;
      const warnings=[];
      if(impossible) warnings.push("La potencia útil iguala o supera la aportada. Revisa par, régimen o consumo.");
      if(atRest) warnings.push("Con el eje parado y consumo positivo, revisa si los datos pertenecen al mismo ensayo.");
      message.hidden=!warnings.length;
      message.textContent=warnings.join(" ");
      testOutput+='<dl>'+
        metric("Velocidad angular",result.omega,"ω = 2π × "+fmt(test.rpm,0)+" / 60","rad/s")+
        metric("Potencia útil",result.useful,"Pᵤ = "+fmt(test.torque)+" × "+fmt(result.omega)+" / 1000","kW")+
        metric("Consumo másico",result.mass,"ṁ = "+fmt(test.fuel)+" × "+fmt(test.density),"kg/h")+
        metric("Potencia química aportada",result.chemical,"Pₐ = "+fmt(result.mass)+" × "+fmt(test.pci)+" / 3,6","kW")+
        metric("Rendimiento del ensayo",impossible || atRest ? null : result.efficiency,result.efficiency===null ? "Se necesita potencia química positiva." : "η = 100 × Pᵤ / Pₐ","%")+
        metric("Consumo específico",impossible ? null : result.specific,result.specific===null ? "Se necesitan potencia útil y consumo positivos." : "cₑ = 1000 × ṁ / Pᵤ","g/(kW·h)")+
        metric("Trabajo útil por ciclo",impossible ? null : result.work,result.work===null ? "Se necesita un régimen de giro positivo." : "Wᵤ = 1000 × Pᵤ / f","J")+
        metric("Expansiones por segundo",result.frequency,"f = "+fmt(test.rpm,0)+" / 60 · Una expansión por vuelta","s⁻¹")+'</dl>';
    } else {
      testOutput+='<p class="note">Corrige los datos de ensayo para mostrar los resultados.</p>';
    }
    byId("test-results").innerHTML=testOutput;
    render();
  }

  function updateCalculator() {
    const target=byId("target").value;
    const values={};
    for(const name of ["unit","clearance","ratio"]) {
      const input=byId("calc-"+name);
      const field=input.closest("[data-calc]");
      field.hidden=target===name;
      input.disabled=target===name;
      if(target===name) continue;
      const value=input.valueAsNumber;
      const valid=Number.isFinite(value) && value>(name==="ratio" ? 1 : 0);
      input.setAttribute("aria-invalid",String(!valid));
      if(valid) values[name]=value;
    }
    const {unit,clearance,ratio}=values;
    const output=byId("calc-result");
    const formula=byId("calc-formula");
    if(Object.keys(values).length!==2) {
      output.textContent="Revisa los datos";
      formula.textContent="Introduce volúmenes positivos y una relación geométrica superior a 1.";
      return;
    }
    const result=target==="ratio" ? 1+unit/clearance : target==="clearance" ? unit/(ratio-1) : clearance*(ratio-1);
    if(!Number.isFinite(result) || result<=0) {
      output.textContent="Resultado fuera de rango";
      formula.textContent="Usa valores que puedan expresarse en la escala de un cilindro.";
      return;
    }
    output.textContent=fmt(result,3)+(target==="ratio" ? " : 1" : " cm³");
    if(target==="ratio") formula.textContent="r = 1 + "+fmt(unit,3)+" / "+fmt(clearance,3);
    else if(target==="clearance") formula.textContent="Vcc = "+fmt(unit,3)+" / ("+fmt(ratio,3)+" − 1)";
    else formula.textContent="Vₛ = "+fmt(clearance,3)+" × ("+fmt(ratio,3)+" − 1)";
  }

  makeFields("geometry-fields",geometryFields,model.geometryDefaults);
  makeFields("test-fields",testFields,model.testDefaults);
  byId("lab-form").addEventListener("submit",event=>event.preventDefault());
  byId("lab-form").addEventListener("input",updateLab);
  byId("reset-data").addEventListener("click",()=>{
    byId("lab-form").reset();
    updateLab();
  });
  byId("target").addEventListener("change",updateCalculator);
  for(const name of ["unit","clearance","ratio"]) byId("calc-"+name).addEventListener("input",updateCalculator);

  if(!engineView) {
    viewButtons.filter(button=>button.dataset.view!=="2d").forEach(button=>{button.hidden=true;});
    state.view="2d";
  }
  updateLab();
  updateCalculator();
  selectView(state.view);
  const redraw=new ResizeObserver(render);
  redraw.observe(engineCanvas);
  redraw.observe(graph);
})();
