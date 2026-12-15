"use strict";

function createEngineView(canvas) {
  const ctx=canvas.getContext("2d");
  if (!ctx) return null;
  const {tau,add,sub,mul,dot,cross,unit,axes,mesh,ringMesh,cube,disc,
    begin,paint,across,block,cylinder,bead,flush,overlayPoint}=createMotorRenderer(ctx);
  const halfRing = (inner,start=Math.PI,end=2*Math.PI) => ringMesh(18,{start,end,inner});
  const finCut=halfRing(.68);
  const finFull=ringMesh(30,{inner:.68});
  const pistonSkirt=halfRing(.87);
  const gasRing=ringMesh(18,{sidesOnly:true,doubleSided:false});
  const solid=ringMesh(24);
  const bearing=ringMesh(22,{inner:.65});
  const largeEye=ringMesh(22,{inner:.61});
  const smallEye=ringMesh(20,{inner:.57});
  const rodWeb=extrudedProfile([[-.086,0],[.086,0],[.058,1],[-.058,1]]);
  const cheekZ=.312, cheekWidth=.124, rodWidth=.168;
  const metal = {cast:"#68839e", dark:"#344b65", shade:"#58697c", base:"#273d56", edge:"#8ba9c4", polished:"#afc5db", ivory:"#e0eef7"};
  const fov = .66;
  const initialView = {azimuth:.42,elevation:.12,zoom:1};
  const view = {...initialView};
  const pointers = new Map();
  let model;
  let geometryInputs;
  let lastArgs;

  function orientedFace(points, faces, indices, outward) {
    const [a,b,c]=indices.map(index=>points[index]);
    let normal=cross(sub(b,a),sub(c,a));
    if (Math.hypot(...normal)<1e-8) return;
    if (dot(normal,outward)<0) {
      indices.reverse();
      normal=mul(normal,-1);
    }
    faces.push([indices,unit(normal)]);
  }

  function hollowSweep(rows, {cut, segments=24, openings=[], joinStart=false, joinEnd=false, sealStart=false}={}) {
    const points=[];
    const faces=[];
    const floorHeight=.072;
    const power=(value,exponent)=>Math.sign(value)*Math.abs(value)**exponent;
    for(const [i,row] of rows.entries()) {
      const tangent=sub(rows[Math.min(i+1,rows.length-1)].center,rows[Math.max(0,i-1)].center);
      const radial=unit([tangent[1],-tangent[0],0]);
      for(let j=0;j<segments;j++) {
        const angle=j*tau/segments;
        const x=power(Math.cos(angle),row.exponent ?? 1);
        const z=power(Math.sin(angle),row.exponent ?? 1);
        for(const [side,[rx,rz]] of [row.outer,row.inner].entries()) {
          const floorOffset=sealStart && i===0 && side===1 ? floorHeight : 0;
          points.push(add(row.center,add(mul(radial,x*rx),[0,floorOffset,z*rz])));
        }
      }
    }
    const vertex=(row,sector,inside=0)=>2*(row*segments+(sector+segments)%segments)+inside;
    const active=(i,j)=>{
      const sector=(j+segments)%segments;
      if(i<0 || i>=rows.length-1 || (cut && sector<segments/2)) return false;
      const y=(rows[i].center[1]+rows[i+1].center[1])/2;
      return !openings.some(({low,high,side})=>y>low && y<high &&
        (side<0 ? sector===segments/2-1 || sector===segments/2 : sector===0 || sector===segments-1));
    };
    for(let i=0;i<rows.length-1;i++) {
      const forward=sub(rows[i+1].center,rows[i].center);
      for(let j=0;j<segments;j++) {
        if(!active(i,j)) continue;
        const a=vertex(i,j), b=vertex(i,j+1), c=vertex(i+1,j+1), d=vertex(i+1,j);
        const radial=sub(mul(add(points[a],points[b]),.5),rows[i].center);
        orientedFace(points,faces,[a,b,c,d],radial);
        orientedFace(points,faces,[a+1,b+1,c+1,d+1],mul(radial,-1));
        if(!active(i-1,j) && !(i===0 && (joinStart || sealStart))) orientedFace(points,faces,[a,b,b+1,a+1],mul(forward,-1));
        if(!active(i+1,j) && !(joinEnd && i===rows.length-2)) orientedFace(points,faces,[d,c,c+1,d+1],forward);
        if(!active(i,j-1)) orientedFace(points,faces,[a,d,d+1,a+1],sub(points[a],points[b]));
        if(!active(i,j+1)) orientedFace(points,faces,[b,c,c+1,b+1],sub(points[b],points[a]));
      }
    }
    if(sealStart) {
      const bottom=points.length;
      const floor=bottom+1;
      points.push(rows[0].center,add(rows[0].center,[0,floorHeight,0]));
      for(let j=cut ? segments/2 : 0;j<segments;j++) {
        orientedFace(points,faces,[bottom,vertex(0,j),vertex(0,j+1)],[0,-1,0]);
        orientedFace(points,faces,[floor,vertex(0,j,1),vertex(0,j+1,1)],[0,1,0]);
      }
      if(cut) {
        for(const j of [0,segments/2]) {
          orientedFace(points,faces,[bottom,vertex(0,j),vertex(0,j,1),floor],[0,0,1]);
        }
      }
    }
    return mesh(points,faces);
  }

  function roundDuctBends(points) {
    const rounded=[points[0]];
    for(let i=1;i<points.length-1;i++) {
      const corner=points[i];
      const before=sub(points[i-1],corner), after=sub(points[i+1],corner);
      const radius=Math.min(.22,Math.hypot(...before)*.39,Math.hypot(...after)*.39);
      const start=add(corner,mul(unit(before),radius));
      const end=add(corner,mul(unit(after),radius));
      for(let j=0;j<=4;j++) {
        const t=j/4;
        rounded.push(add(add(mul(start,(1-t)**2),mul(corner,2*t*(1-t))),mul(end,t**2)));
      }
    }
    rounded.push(points.at(-1));
    return rounded;
  }

  function extrudedProfile(profile) {
    const points=[-.5,.5].flatMap(z=>profile.map(([x,y])=>[x,y,z]));
    const faces=[];
    const n=profile.length;
    for(let i=0;i<n;i++) {
      const next=(i+1)%n;
      const direction=sub(points[next],points[i]);
      orientedFace(points,faces,[i,next,next+n,i+n],[direction[1],-direction[0],0]);
    }
    orientedFace(points,faces,profile.map((_,i)=>i),[0,0,-1]);
    orientedFace(points,faces,profile.map((_,i)=>i+n),[0,0,1]);
    return mesh(points,faces);
  }

  function crankCheek(throwRadius) {
    const lobes=[[0,throwRadius,.158],[0,0,.185],[0,-throwRadius*.52,.165+Math.min(.12,throwRadius*.13)]];
    const profile=[];
    for(let i=0;i<32;i++) {
      const direction=[Math.cos(i*tau/32),Math.sin(i*tau/32)];
      let support=-Infinity;
      let boundary;
      for(const [x,y,radius] of lobes) {
        const distance=x*direction[0]+y*direction[1]+radius;
        if(distance>support) {
          support=distance;
          boundary=[x+radius*direction[0],y+radius*direction[1]];
        }
      }
      profile.push(boundary);
    }
    return extrudedProfile(profile);
  }

  function engineGeometry(g) {
    const boreRadius=.66;
    const stroke=2*boreRadius*g.stroke/g.bore;
    const crank=stroke/2;
    const pistonHeight=.36;
    const top=crank*(Motor2T.rodRatio+1)+pistonHeight*.65;
    const bottom=top-stroke;
    const deck=top+stroke/(g.ratio-1);
    const caseRadius=Math.max(.86,1.12*crank+.46);
    const caseDepth=.76;
    const linerBottom=bottom-pistonHeight*.44;
    const shellRadius=boreRadius/.83;
    const shoulder=Math.min(linerBottom-.07,caseRadius*.72);
    const intakeY=-.30;
    const transferY=Math.min(shoulder-.16,Math.max(.10,crank*.40));
    const windowHalf=.088;
    const caseWidth=y=>Math.sqrt(Math.max(.22**2,caseRadius**2-y**2));
    const exhaustTop=top-stroke*Motor2T.travel(Motor2T.timing.exhaustOpen);
    const transferTop=top-stroke*Motor2T.travel(Motor2T.timing.transferOpen);
    const exhaustHeight=Math.min(.27,(exhaustTop-transferTop)*1.45);
    const transferHeight=Math.min(.21,(transferTop-bottom)*.79);
    const exhaustMid=exhaustTop-exhaustHeight/2;
    const transferMid=transferTop-transferHeight/2;
    const transferX=caseWidth(transferY);
    const intakeX=caseWidth(intakeY);
    const sealRadius=.112;
    const caseWindows=[intakeY,transferY].map(y=>({low:y-windowHalf,high:y+windowHalf,side:-1}));
    const linerWindows=[
      {low:exhaustTop-exhaustHeight,high:exhaustTop,side:1},
      {low:transferTop-transferHeight,high:transferTop,side:-1}
    ];
    const caseLevels=new Set([linerBottom,shoulder,0,...caseWindows.flatMap(({low,high})=>[low,high])]);
    for(let i=0;i<=14;i++) {
      caseLevels.add(i===0 ? -caseRadius : (-.92+(shoulder/caseRadius+.92)*i/14)*caseRadius);
    }
    const caseRows=[...caseLevels].sort((a,b)=>a-b).map(y=>{
      const neck=Math.max(0,(y-shoulder)/(linerBottom-shoulder));
      const x=caseWidth(Math.min(y,shoulder))*(1-neck)+shellRadius*neck;
      const depth=caseDepth*(.71+.29*Math.min(1,(y+caseRadius)/.36));
      const z=depth*(1-neck)+shellRadius*neck;
      const wall=sealRadius*(1-neck)+(shellRadius-boreRadius)*neck;
      return {center:[0,y,0],outer:[x,z],inner:[x-wall,z-wall],exponent:.74+.26*neck};
    });
    const linerRows=[...new Set([linerBottom,deck,...linerWindows.flatMap(({low,high})=>[low,high])])]
      .sort((a,b)=>a-b).map(y=>({center:[0,y,0],outer:[shellRadius,shellRadius],inner:[boreRadius,boreRadius]}));

    const section=(x,y,rx,rz=rx)=>({center:[x,y,0],outer:[rx,rz],inner:[rx*.70,rz*.70]});
    const tip=boreRadius+.009;
    const exhaustRows=[
      section(tip,exhaustMid,exhaustHeight/2+.012,.128),
      section(shellRadius+.008,exhaustMid,exhaustHeight/2+.068,.206),
      section(shellRadius+.115,exhaustMid,.156,.177),
      section(1.43,exhaustMid,.152,.17),
      section(1.48,exhaustMid,.203,.212),
      section(1.61,exhaustMid,.203,.212)
    ];
    const intakeRows=[
      section(-intakeX-.62,intakeY,.208),
      section(-intakeX-.50,intakeY,.208),
      section(-intakeX-.445,intakeY,.155),
      section(-intakeX-.19,intakeY,.155),
      section(-intakeX-.08,intakeY,.216,.232),
      section(-intakeX+.02,intakeY,.208,.232),
      section(-intakeX+sealRadius+.015,intakeY,.137,.155)
    ];
    const turnX=-Math.max(transferX+.30,shellRadius+.40);
    const transferRun=roundDuctBends([
      [-transferX+sealRadius+.018,transferY,0], [turnX,transferY,0],
      [turnX,transferMid-.18,0], [turnX+.15,transferMid,0],
      [-tip,transferMid,0]
    ]);
    const transferStart=transferRun[0], transferEnd=transferRun.at(-1);
    const nearSeat=distance=>Math.max(0,1-Math.abs(distance-.14)/.18);
    const transferRows=transferRun.map(center=>{
      const foot=nearSeat(Math.hypot(...sub(center,transferStart)));
      const headDistance=Math.hypot(...sub(center,transferEnd));
      const head=nearSeat(headDistance);
      const atPort=Math.max(0,1-headDistance/.17);
      const rx=.139+.100*foot+.078*head;
      const rz=.145+.102*foot+.086*head;
      const outer=[rx*(1-atPort)+(transferHeight/2+.012)*atPort,rz*(1-atPort)+.13*atPort];
      return {center,outer,inner:outer.map(value=>value*.72)};
    });
    const routes={
      exhaust:exhaustRows.map(row=>row.center),
      intake:intakeRows.map(row=>row.center),
      transfer:transferRun
    };
    const meshes=[true,false].map(cut=>({
      housing:hollowSweep(caseRows,{cut,segments:48,openings:caseWindows,joinEnd:true,sealStart:true}),
      liner:hollowSweep(linerRows,{cut,segments:48,openings:linerWindows,joinStart:true}),
      exhaust:hollowSweep(exhaustRows,{cut}),
      transfer:hollowSweep(transferRows,{cut}),
      intake:hollowSweep(intakeRows,{cut})
    }));
    return {boreRadius,stroke,crank,pistonHeight,top,deck,caseRadius,caseDepth,exhaustTop,intakeX,intakeY,routes,meshes,cheek:crankCheek(crank)};
  }

  function drawCrankshaft(angle, pin, exterior, color) {
    const {caseDepth,caseRadius,cheek}=model;
    const shaftEnd=exterior ? caseDepth+.36 : .54;
    const crankBasis=[[Math.cos(angle),-Math.sin(angle),0],[Math.sin(angle),Math.cos(angle),0],axes[2]];

    // Each main journal ends at its cheek. Only the offset crankpin crosses the rod plane.
    across(solid,[0,0,-caseDepth-.24],[0,0,-cheekZ],.12,.12,color.shaft);
    across(solid,[0,0,cheekZ],[0,0,shaftEnd],.12,.12,color.shaft);
    for(const side of [-1,1]) {
      const z=side*cheekZ;
      paint(cheek,[0,0,z],[1,1,cheekWidth],color.cheek,{basis:crankBasis});
      across(solid,[0,0,z],[0,0,z+side*(cheekWidth/2+.035)],.143,.143,color.shaft);
    }
    across(solid,[pin[0],pin[1],-cheekZ],[pin[0],pin[1],cheekZ],.084,.084,color.shaft);

    for(const side of exterior ? [-1,1] : [-1]) {
      const z=side*caseDepth;
      across(bearing,[0,0,z-.071],[0,0,z+.071],.186,.186,metal.cast);
    }
    if(exterior) {
      const flyRadius=Math.min(.61,caseRadius*.61);
      across(solid,[0,0,shaftEnd-.145],[0,0,shaftEnd],flyRadius,flyRadius,color.cheek);
      across(solid,[0,0,shaftEnd-.023],[0,0,shaftEnd+.027],.182,.182,color.shaft);
      const marker=[Math.sin(angle)*flyRadius*.76,Math.cos(angle)*flyRadius*.76,shaftEnd+.013];
      bead(marker,.034,metal.ivory);
    }
  }

  function drawRod(pin,wrist,color) {
    const v=sub(wrist,pin);
    const length=Math.hypot(...v);
    const axis=mul(v,1/length);
    const start=add(pin,mul(axis,.103));
    const end=add(wrist,mul(axis,-.077));
    const right=[axis[1],-axis[0],0];
    paint(rodWeb,start,[1,length-.180,rodWidth],color,{basis:[right,axis,axes[2]]});
    across(cube,add(start,[0,0,rodWidth/2]),add(end,[0,0,rodWidth/2]),.072,.009,metal.shade);
    across(largeEye,[pin[0],pin[1],-rodWidth/2],[pin[0],pin[1],rodWidth/2],.139,.139,color);
    across(smallEye,[0,wrist[1],-rodWidth/2],[0,wrist[1],rodWidth/2],.106,.106,color);
  }

  function drawAssembly(sample, exterior, activePart) {
    const {boreRadius,stroke,crank,pistonHeight,top,deck,caseRadius,exhaustTop,intakeX,intakeY,routes,meshes}=model;
    const accent=(part,value)=>part===activePart ? "#edae38" : value;
    const solidMeshes=meshes[Number(exterior)];
    const surface=(shape,color)=>paint(shape,[0,0,0],[1,1,1],color);
    const a=Motor2T.rad(sample.angle);
    const pin=[crank*Math.sin(a),crank*Math.cos(a),0];
    const crown=top-stroke*sample.fraction;
    const wrist=[0,crown-pistonHeight*.65,0];

    surface(solidMeshes.housing,accent("case",metal.cast));
    surface(solidMeshes.liner,metal.cast);
    const finStart=exhaustTop+.12;
    for(let i=0;i<6;i++) {
      const y=finStart+(deck+.1-finStart)*i/5;
      const radius=i===5 ? 1.03 : 1.02;
      paint(exterior ? finFull : finCut,[0,y,0],[radius,.054,radius],i===5 ? metal.edge : metal.cast);
    }
    cylinder([0,deck+.089,0],.85,.18,metal.cast);
    cylinder([0,deck+.218,0],.61,.09,metal.dark);
    for(const [x,z] of [[-.57,-.37],[.57,-.37],[-.57,.36],[.57,.36]]) {
      cylinder([x,deck+.21,z],.063,.12,metal.polished);
    }

    surface(solidMeshes.transfer,accent("transfer",metal.edge));
    surface(solidMeshes.exhaust,accent("exhaust",metal.edge));
    surface(solidMeshes.intake,accent("intake",metal.edge));
    const footX=Math.sqrt(caseRadius**2-(caseRadius-.13)**2)*.77;
    for(const x of [-footX,footX]) {
      block([x,-caseRadius-.035,0],[.27,.17,1.31],metal.dark);
    }

    drawCrankshaft(a,pin,exterior,{shaft:accent("crank",metal.polished),cheek:accent("crank",metal.dark)});
    const plugColor=accent("spark",metal.ivory);
    cylinder([0,deck+.30,0],.125,.11,metal.polished);
    cylinder([0,deck+.45,0],.075,.29,plugColor);
    for(const dy of [.4,.46,.52]) cylinder([0,deck+dy,0],.092,.028,plugColor);
    cylinder([0,deck+.62,0],.05,.083,metal.polished);
    if(exterior) return routes;

    const pistonColor=accent("piston",metal.polished);
    cylinder([0,crown-.064,0],boreRadius*.985,.128,pistonColor);
    paint(pistonSkirt,[0,crown-(pistonHeight+.126)/2,0],[boreRadius*.983,pistonHeight-.126,boreRadius*.983],pistonColor);
    for(const offset of [.046,.092]) {
      cylinder([0,crown-offset,0],boreRadius*.993,.024,metal.dark);
    }
    for(const z of [-.25,.25]) {
      block([0,crown-.185,z],[.19,.14,.115],pistonColor);
    }
    across(solid,[0,wrist[1],-.309],[0,wrist[1],.309],.060,.060,accent("piston",metal.ivory));
    drawRod(pin,wrist,accent("rod",metal.polished));

    const gas=Motor2T.phases[sample.phase].gas;
    paint(gasRing,[0,(crown+deck)/2,0],[boreRadius*.97,deck-crown,boreRadius*.97],gas,{alpha:.32,glow:.81});
    for(let i=0;i<12;i++) {
      const turn=i*2.41+sample.angle*.014;
      const radius=i%2 ? .43 : .26;
      const height=crown+.026+(deck-crown-.047)*((i*.371+sample.angle*.015)%1);
      const color=sample.phase===2 && i<5 ? "#ec8a53" : gas;
      bead([radius*Math.cos(turn),height,radius*Math.sin(turn)],.042,color,{alpha:.75});
    }
    for(let i=0;i<8;i++) {
      const turn=i*2.34+sample.angle*.016;
      const x=caseRadius*.65*Math.cos(turn);
      const y=caseRadius*.58*Math.sin(turn);
      bead([x,y,.40],.024,"#58d1ed",{alpha:.58});
    }
    if(sample.spark) {
      for(let i=0;i<9;i++) {
        const theta=i*tau/9;
        const origin=[0,deck-.035,.065];
        const endpoint=[Math.cos(theta)*.18,deck-.09+Math.sin(theta)*.16,.11];
        across(disc,origin,endpoint,.009,.009,"#ffcf68",{glow:.8});
      }
      bead([0,deck-.047,.08],.074,"#fff2a1",{alpha:.95});
    }
    const reedX=-intakeX+.049;
    const reedEnd=[reedX+(sample.intake ? .10 : 0),intakeY+.093,-.024];
    across(disc,[reedX,intakeY-.095,-.024],reedEnd,.014,.083,accent("intake",metal.ivory));
    return routes;
  }

  function drawFlow(points,color) {
    const screen = points.map(overlayPoint);
    if(screen.some(point=>!point)) return;
    ctx.save();
    ctx.lineJoin="round";
    ctx.lineCap="round";
    ctx.strokeStyle=color;
    ctx.fillStyle=color;
    ctx.lineWidth=2.25;
    ctx.shadowColor=color;
    ctx.shadowBlur=5;
    ctx.beginPath();
    ctx.moveTo(...screen[0]);
    for(const point of screen.slice(1)) ctx.lineTo(...point);
    ctx.stroke();
    const from=screen.at(-2);
    const tip=screen.at(-1);
    const angle=Math.atan2(tip[1]-from[1],tip[0]-from[0]);
    ctx.beginPath();
    ctx.moveTo(...tip);
    ctx.lineTo(tip[0]-10*Math.cos(angle-.49),tip[1]-10*Math.sin(angle-.49));
    ctx.lineTo(tip[0]-10*Math.cos(angle+.49),tip[1]-10*Math.sin(angle+.49));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function draw(geometry,sample,viewMode,part) {
    if(!canvas.clientWidth || !canvas.clientHeight) return;
    lastArgs=[geometry,sample,viewMode,part];
    if(geometry!==geometryInputs) {
      model=engineGeometry(geometry);
      geometryInputs=geometry;
    }
    const top=model.deck+.68, bottom=-model.caseRadius-.16;
    begin(view,fov,[-.03,(top+bottom)/2+.08,0],Math.max(model.caseRadius+.65,1.65)*2+1.25,
      top-bottom+1.05,[-model.caseRadius-.13,2.28,1.36]);
    const exterior=viewMode==="outside";
    const {exhaust,transfer,intake}=drawAssembly(sample,exterior,part);
    flush();
    if(!exterior && Math.abs(view.azimuth)<1.32) {
      const lift=points=>points.map(([x,y])=>[x,y,.18]);
      if (sample.exhaust) drawFlow(lift([...exhaust,[1.86,exhaust.at(-1)[1],0]]),"#ffab75");
      if (sample.transfer) drawFlow(lift([...transfer,[-.26,transfer.at(-1)[1]+.37,0]]),"#6be5f5");
      if (sample.intake) drawFlow(lift([[intake[0][0]-.20,intake[0][1],0],...intake]),"#6be5f5");
    }
  }

  const repaint=()=>{if(lastArgs) draw(...lastArgs);};
  function zoomBy(factor) {
    view.zoom=Math.min(1.85,Math.max(.64,view.zoom*factor));
    repaint();
  }
  function reset() {
    Object.assign(view,initialView);
    repaint();
  }
  function orbit(dx,dy) {
    view.azimuth=Math.atan2(Math.sin(view.azimuth+dx),Math.cos(view.azimuth+dx));
    view.elevation=Math.min(1.04,Math.max(-.34,view.elevation+dy));
    repaint();
  }

  canvas.addEventListener("pointerdown",event=>{
    if(event.pointerType==="mouse" && event.button!==0) return;
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId,[event.clientX,event.clientY]);
    canvas.classList.add("dragging");
  });
  canvas.addEventListener("pointermove",event=>{
    const previous=pointers.get(event.pointerId);
    if(!previous) return;
    const current=[event.clientX,event.clientY];
    pointers.set(event.pointerId,current);
    if(pointers.size===1) {
      orbit((previous[0]-current[0])*.009,(current[1]-previous[1])*.008);
    } else if(pointers.size===2) {
      const other=[...pointers].find(([id])=>id!==event.pointerId)[1];
      const distance=Math.hypot(...sub(previous,other));
      if(distance>1) zoomBy(Math.hypot(...sub(current,other))/distance);
    }
  });
  for(const type of ["pointerup","pointercancel","lostpointercapture"]) {
    canvas.addEventListener(type,event=>{
      pointers.delete(event.pointerId);
      if(!pointers.size) canvas.classList.remove("dragging");
    });
  }
  canvas.addEventListener("wheel",event=>{
    if(event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const step=event.deltaMode===1?.046:event.deltaMode===2?.22:.0012;
    zoomBy(Math.exp(-event.deltaY*step));
  },{passive:false});
  canvas.addEventListener("keydown",event=>{
    const steps={ArrowLeft:[-.13,0],ArrowRight:[.13,0],ArrowUp:[0,.11],ArrowDown:[0,-.11]};
    if(Object.hasOwn(steps,event.key)) {
      event.preventDefault();
      orbit(...steps[event.key]);
    } else if(["Home","+","-","="].includes(event.key)) {
      event.preventDefault();
      if(event.key==="Home") reset();
      else zoomBy(event.key==="-"?1/1.16:1.16);
    }
  });

  return {draw,zoomBy,reset};
}
