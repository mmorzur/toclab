"use strict";

function createDepthLayer() {
  const surface=document.createElement("canvas");
  const context=surface.getContext("2d");
  if (!context) throw new Error("No se pudo crear la capa 3D.");
  let image;
  let pixels;
  let depth;
  let width=0;
  let height=0;
  let scaleX=1;
  let scaleY=1;

  function begin(frameWidth,frameHeight,density) {
    const ratio=Math.min(Math.max(density,1.25),1.5,1200/frameWidth,560/frameHeight);
    const nextWidth=Math.max(1,Math.round(frameWidth*ratio));
    const nextHeight=Math.max(1,Math.round(frameHeight*ratio));
    if (width!==nextWidth || height!==nextHeight) {
      width=surface.width=nextWidth;
      height=surface.height=nextHeight;
      image=context.createImageData(width,height);
      pixels=image.data;
      depth=new Float32Array(width*height);
    } else {
      pixels.fill(0);
      depth.fill(0);
    }
    scaleX=width/frameWidth;
    scaleY=height/frameHeight;
  }

  function blend(offset,r,g,b,alpha) {
    const under=(1-alpha)*pixels[offset+3]/255;
    const combined=alpha+under;
    pixels[offset]=(r*alpha+pixels[offset]*under)/combined;
    pixels[offset+1]=(g*alpha+pixels[offset+1]*under)/combined;
    pixels[offset+2]=(b*alpha+pixels[offset+2]*under)/combined;
    pixels[offset+3]=combined*255;
  }

  function span(y,left,right,nearLeft,nearRight,[r,g,b],alpha) {
    const first=Math.max(0,Math.ceil(left-.5));
    const last=Math.min(width,Math.ceil(right-.5));
    if (first>=last) return;
    const step=(nearRight-nearLeft)/(right-left);
    let reciprocal=nearLeft+(first+.5-left)*step;
    let pixel=y*width+first;
    if (alpha===1) {
      for (let x=first;x<last;x++,pixel++,reciprocal+=step) {
        if (reciprocal<=depth[pixel]) continue;
        depth[pixel]=reciprocal;
        const offset=pixel*4;
        pixels[offset]=r;
        pixels[offset+1]=g;
        pixels[offset+2]=b;
        pixels[offset+3]=255;
      }
    } else {
      for (let x=first;x<last;x++,pixel++,reciprocal+=step) {
        if (reciprocal>depth[pixel]) blend(pixel*4,r,g,b,alpha);
      }
    }
  }

  function face({xy,reciprocalDepth},rgb,alpha=1) {
    // Each face is convex. Interpolate reciprocal camera depth across its pixels.
    let top=Infinity;
    let bottom=-Infinity;
    for (let i=1;i<xy.length;i+=2) {
      top=Math.min(top,xy[i]);
      bottom=Math.max(bottom,xy[i]);
    }
    const first=Math.max(0,Math.ceil(top*scaleY-.5));
    const last=Math.min(height,Math.ceil(bottom*scaleY-.5));
    for (let y=first;y<last;y++) {
      const centerY=(y+.5)/scaleY;
      let left=Infinity;
      let right=-Infinity;
      let nearLeft=0;
      let nearRight=0;
      let previous=xy.length-2;
      for (let i=0;i<xy.length;i+=2) {
        const y0=xy[previous+1];
        const y1=xy[i+1];
        if ((y0<=centerY)!==(y1<=centerY)) {
          const t=(centerY-y0)/(y1-y0);
          const x=xy[previous]+(xy[i]-xy[previous])*t;
          const d0=reciprocalDepth[previous/2];
          const d=d0+(reciprocalDepth[i/2]-d0)*t;
          if (x<left) {left=x;nearLeft=d;}
          if (x>right) {right=x;nearRight=d;}
        }
        previous=i;
      }
      if (left<right) span(y,left*scaleX,right*scaleX,nearLeft,nearRight,rgb,alpha);
    }
  }

  function sphere({xy,depth:distance,radius,worldRadius,rgb:[r,g,b],alpha}) {
    const x0=xy[0]*scaleX;
    const y0=xy[1]*scaleY;
    const rx=radius*scaleX;
    const ry=radius*scaleY;
    const firstRow=Math.max(0,Math.ceil(y0-ry-.5));
    const lastRow=Math.min(height,Math.ceil(y0+ry-.5));
    const firstColumn=Math.max(0,Math.ceil(x0-rx-.5));
    const lastColumn=Math.min(width,Math.ceil(x0+rx-.5));
    for (let y=firstRow;y<lastRow;y++) {
      const vertical=((y+.5-y0)/ry)**2;
      for (let x=firstColumn;x<lastColumn;x++) {
        const remaining=1-vertical-((x+.5-x0)/rx)**2;
        if (remaining<0) continue;
        const reciprocal=1/(distance-worldRadius*Math.sqrt(remaining));
        const pixel=y*width+x;
        if (reciprocal<=depth[pixel]) continue;
        const offset=pixel*4;
        if (alpha===1) {
          depth[pixel]=reciprocal;
          pixels[offset]=r;
          pixels[offset+1]=g;
          pixels[offset+2]=b;
          pixels[offset+3]=255;
        } else {
          blend(offset,r,g,b,alpha);
        }
      }
    }
  }

  function composite(destination,frameWidth,frameHeight) {
    context.putImageData(image,0,0);
    destination.drawImage(surface,0,0,frameWidth,frameHeight);
  }

  return {begin,face,sphere,composite};
}

function createEngineView(canvas) {
  const ctx=canvas.getContext("2d");
  if (!ctx) return null;

  const tau=Math.PI*2;
  const add=(a,b)=>a.map((value,i)=>value+b[i]);
  const sub=(a,b)=>a.map((value,i)=>value-b[i]);
  const mul=(a,s)=>a.map(value=>value*s);
  const dot=(a,b)=>a.reduce((sum,value,i)=>sum+value*b[i],0);
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const unit=a=>mul(a,1/Math.hypot(...a));
  const axes=[[1,0,0],[0,1,0],[0,0,1]];
  const eyeMatrix=new Float32Array(16);
  const projection=new Float32Array(16);
  const viewProjection=new Float32Array(16);
  const colorCache=new Map();
  const depthLayer=createDepthLayer();
  const translucentFaces=[];
  const keyLight=unit([-.45,.87,.51]);
  const fillLight=unit([.54,.39,-.79]);
  let frameWidth=0;
  let frameHeight=0;

  function mesh(points,faces,doubleSided=false) {
    return {points,faces,doubleSided,clip:new Float32Array(points.length*3)};
  }

  function boxMesh() {
    const points=[
      [-.5,-.5,-.5],[.5,-.5,-.5],[.5,.5,-.5],[-.5,.5,-.5],
      [-.5,-.5,.5],[.5,-.5,.5],[.5,.5,.5],[-.5,.5,.5]
    ];
    return mesh(points,[
      [[4,5,6,7],[0,0,1]],[[1,0,3,2],[0,0,-1]],
      [[0,4,7,3],[-1,0,0]],[[5,1,2,6],[1,0,0]],
      [[7,6,2,3],[0,1,0]],[[0,1,5,4],[0,-1,0]]
    ]);
  }

  function ringMesh(segments,{start=0,end=tau,inner=0,sidesOnly=false,doubleSided=sidesOnly}={}) {
    const points=[];
    const faces=[];
    const closed=end-start>tau-.001;
    const count=closed?segments:segments+1;
    const polar=(angle,radius,height)=>[Math.cos(angle)*radius,height,Math.sin(angle)*radius];
    for (let i=0;i<count;i++) {
      const angle=start+(end-start)*i/segments;
      points.push(polar(angle,1,-.5),polar(angle,1,.5));
      if (inner) points.push(polar(angle,inner,-.5),polar(angle,inner,.5));
    }
    const stride=inner?4:2;
    for (let i=0;i<segments;i++) {
      const a=i*stride, b=((i+1)%count)*stride;
      const angle=start+(end-start)*(i+.5)/segments;
      const normal=polar(angle,1,0);
      faces.push([[a,a+1,b+1,b],normal]);
      if (inner) {
        faces.push([[b+2,b+3,a+3,a+2],mul(normal,-1)]);
        faces.push([[a+3,b+3,b+1,a+1],axes[1]]);
        faces.push([[b+2,a+2,a,b],[0,-1,0]]);
      }
    }
    if (!sidesOnly && !inner) {
      faces.push([Array.from({length:count},(_,i)=>i*stride),[0,-1,0]]);
      faces.push([Array.from({length:count},(_,i)=>(count-i-1)*stride+1),axes[1]]);
    }
    if (!closed && inner) {
      const last=segments*stride;
      faces.push([[2,3,1,0],[Math.sin(start),0,-Math.cos(start)]]);
      faces.push([[last,last+1,last+3,last+2],[-Math.sin(end),0,Math.cos(end)]]);
    }
    return mesh(points,faces,doubleSided);
  }

  const cube=boxMesh();
  const disc=ringMesh(16);
  const sphere={billboard:true};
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
  const metal = {cast:"#68839e", dark:"#344b65", base:"#273d56", edge:"#8ba9c4", polished:"#afc5db", ivory:"#e0eef7"};
  const nearClip = .34;
  const fov = .66;
  const initialView = {azimuth:.42,elevation:.12,zoom:1};
  const view = {...initialView};
  const pointers = new Map();
  let eye = [0,0,0];
  let model;
  let geometryInputs;
  let lastArgs;
  function parseColor(color) {
    if (!colorCache.has(color)) {
      colorCache.set(color,[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)));
    }
    return colorCache.get(color);
  }

  function shade(rgb,normal,view,half,finish,glow) {
    const dotView=Math.max(dot(normal,view),0);
    const light=.58 + .50*Math.max(dot(normal,keyLight),0) + .17*Math.max(dot(normal,fillLight),0);
    const reflection=(Math.max(dot(normal,half),0)**24*.40 + (1-dotView)**3*.10)*finish*255;
    return rgb.map(c=>Math.min(255,Math.round((c*light+reflection)*(1-glow)+c*glow)));
  }

  function project(x,y,z) {
    const m=viewProjection;
    return [m[0]*x+m[4]*y+m[8]*z+m[12],m[1]*x+m[5]*y+m[9]*z+m[13],m[3]*x+m[7]*y+m[11]*z+m[15]];
  }

  function projectFace(indices,clip) {
    const xy=[];
    const reciprocalDepth=[];
    let depth=0;
    let last=indices.at(-1)*3;
    for (const index of indices) {
      const next=index*3;
      const w0=clip[last+2],w1=clip[next+2];
      if ((w0>=nearClip)!==(w1>=nearClip)) {
        const t=(nearClip-w0)/(w1-w0);
        const x=clip[last]+(clip[next]-clip[last])*t;
        const y=clip[last+1]+(clip[next+1]-clip[last+1])*t;
        xy.push((1+x/nearClip)*frameWidth/2,(1-y/nearClip)*frameHeight/2);
        reciprocalDepth.push(1/nearClip);
        depth+=nearClip;
      }
      if (w1>=nearClip) {
        xy.push((1+clip[next]/w1)*frameWidth/2,(1-clip[next+1]/w1)*frameHeight/2);
        reciprocalDepth.push(1/w1);
        depth+=w1;
      }
      last=next;
    }
    return {xy,reciprocalDepth,depth:depth/reciprocalDepth.length};
  }

  function paint(shape,center,scale,color,{basis=axes,finish=.55,glow=0,alpha=1}={}) {
    const rgb=parseColor(color);
    if (shape.billboard) {
      const [x,y,w]=project(...center);
      if (w<nearClip) return;
      const radius=scale[0]*projection[5]*frameHeight/(w*2);
      const entry={xy:[(1+x/w)*frameWidth/2,(1-y/w)*frameHeight/2],depth:w,worldRadius:scale[0],rgb,alpha,radius};
      if (alpha===1) depthLayer.sphere(entry);
      else translucentFaces.push(entry);
      return;
    }

    const clip=shape.clip;
    const [cx,cy,cz]=center;
    const [ax,ay,az]=basis;
    const [sx,sy,sz]=scale;
    const m=viewProjection;
    const p=project(cx,cy,cz);
    const a=[0,1,3].map(i=>(m[i]*ax[0]+m[i+4]*ax[1]+m[i+8]*ax[2])*sx);
    const b=[0,1,3].map(i=>(m[i]*ay[0]+m[i+4]*ay[1]+m[i+8]*ay[2])*sy);
    const c=[0,1,3].map(i=>(m[i]*az[0]+m[i+4]*az[1]+m[i+8]*az[2])*sz);
    for (let i=0;i<shape.points.length;i++) {
      const [x,y,z]=shape.points[i];
      const j=i*3;
      clip[j]=p[0]+a[0]*x+b[0]*y+c[0]*z;
      clip[j+1]=p[1]+a[1]*x+b[1]*y+c[1]*z;
      clip[j+2]=p[2]+a[2]*x+b[2]*y+c[2]*z;
    }
    const view=unit(sub(eye,center));
    const half=unit(add(view,keyLight));
    for (const [indices,n] of shape.faces) {
      const nx=n[0]/sx, ny=n[1]/sy, nz=n[2]/sz;
      let normal=[ax[0]*nx+ay[0]*ny+az[0]*nz,ax[1]*nx+ay[1]*ny+az[1]*nz,ax[2]*nx+ay[2]*ny+az[2]*nz];
      const face=projectFace(indices,clip);
      const xy=face.xy;
      if (xy.length<6) continue;
      let area=0;
      let previous=xy.length-2;
      for (let i=0;i<xy.length;i+=2) {
        area+=xy[previous]*xy[i+1]-xy[i]*xy[previous+1];
        previous=i;
      }
      if (Math.abs(area)<.025 || (!shape.doubleSided && area>0)) continue;
      normal=unit(area>0?mul(normal,-1):normal);
      const shaded=shade(rgb,normal,view,half,finish,glow);
      if (alpha===1) depthLayer.face(face,shaded);
      else translucentFaces.push({...face,rgb:shaded,alpha});
    }
  }

  function drawFloor() {
    const background=ctx.createLinearGradient(0,0,0,frameHeight);
    background.addColorStop(0,"#1c2940");
    background.addColorStop(.65,"#142239");
    background.addColorStop(1,"#101b30");
    ctx.fillStyle=background;
    ctx.fillRect(0,0,frameWidth,frameHeight);
    const toScreen=([x,y,w])=>[(1+x/w)*frameWidth/2,(1-y/w)*frameHeight/2];
    const floorLine=(a,b)=>{
      let p=project(...a), q=project(...b);
      if (p[2]<nearClip && q[2]<nearClip) return;
      if (p[2]<nearClip) p=add(p,mul(sub(q,p),(nearClip-p[2])/(q[2]-p[2])));
      if (q[2]<nearClip) q=add(q,mul(sub(p,q),(nearClip-q[2])/(p[2]-q[2])));
      ctx.moveTo(...toScreen(p));
      ctx.lineTo(...toScreen(q));
    };
    const groundY=-model.caseRadius-.13;
    ctx.beginPath();
    for (let i=-13;i<=13;i++) {
      floorLine([i,groundY,-12],[i,groundY,12]);
      floorLine([-12,groundY,i],[12,groundY,i]);
    }
    ctx.strokeStyle="#27425d75";
    ctx.lineWidth=.65;
    ctx.stroke();
    for (let layer=0;layer<3;layer++) {
      const indices=Array.from({length:30},(_,i)=>i);
      const clip=indices.flatMap(i=>{
        const a=tau*i/30;
        return project((2.28-layer*.14)*Math.cos(a),groundY+.004,(1.36-layer*.17)*Math.sin(a));
      });
      const {xy}=projectFace(indices,clip);
      if (xy.length<6) continue;
      ctx.beginPath();
      ctx.moveTo(xy[0],xy[1]);
      for (let i=2;i<xy.length;i+=2) ctx.lineTo(xy[i],xy[i+1]);
      ctx.closePath();
      ctx.fillStyle="#070f1b50";
      ctx.fill();
    }
  }

  function flush() {
    // Blend the gas and particles back to front against the solid surfaces.
    translucentFaces.sort((a,b)=>b.depth-a.depth);
    for (const entry of translucentFaces) {
      if (entry.radius) depthLayer.sphere(entry);
      else depthLayer.face(entry,entry.rgb,entry.alpha);
    }
    translucentFaces.length=0;
    depthLayer.composite(ctx,frameWidth,frameHeight);
  }

  const block=(center,scale,color,options)=>paint(cube,center,scale,color,options);
  const cylinder=(center,radius,height,color,options)=>paint(disc,center,[radius,height,radius],color,options);
  const bead=(center,radius,color,options)=>paint(sphere,center,[radius,radius,radius],color,options);

  function across(mesh,start,end,rx,rz,color,options={}) {
    const delta=sub(end,start);
    const length=Math.hypot(...delta);
    if (length<.0001) return;
    const y=mul(delta,1/length);
    const x=unit(cross(y,Math.abs(y[2])>.91?[1,0,0]:[0,0,1]));
    const z=cross(x,y);
    paint(mesh,mul(add(start,end),.5),[rx,length,rz],color,{...options,basis:[x,y,z]});
  }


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
    drawRod(pin,wrist,accent("rod",metal.edge));

    const gas=Motor2T.phases[sample.phase].gas;
    paint(gasRing,[0,(crown+deck)/2,0],[boreRadius*.97,deck-crown,boreRadius*.97],gas,{alpha:.20,glow:.81});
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

  function updateCamera(width,height) {
    const aspect=width/height;
    const top=model.deck+.68;
    const bottom=-model.caseRadius-.16;
    const target=[-.03,(top+bottom)/2+.08,0];
    const tanHalfAngle=Math.tan(fov/2);
    const widthFit=(Math.max(model.caseRadius+.65,1.65)*2+1.25)/(2*tanHalfAngle*Math.min(aspect,2.7));
    const heightFit=(top-bottom+1.05)/(2*tanHalfAngle);
    const distance=Math.max(widthFit,heightFit)/view.zoom;
    const cos=Math.cos(view.elevation);
    eye=add(target,[distance*cos*Math.sin(view.azimuth),distance*Math.sin(view.elevation),distance*cos*Math.cos(view.azimuth)]);
    const z=unit(sub(eye,target));
    const x=unit(cross(axes[1],z));
    const y=cross(z,x);
    eyeMatrix.set([x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-dot(x,eye),-dot(y,eye),-dot(z,eye),1]);
    const near=.25, far=100, focal=1/Math.tan(fov/2);
    projection.set([focal/aspect,0,0,0,0,focal,0,0,0,0,(far+near)/(near-far),-1,0,0,2*far*near/(near-far),0]);
    for (let i=0;i<4;i++) {
      for (let j=0;j<4;j++) {
        viewProjection[i*4+j]=projection[j]*eyeMatrix[i*4]+projection[4+j]*eyeMatrix[i*4+1]+projection[8+j]*eyeMatrix[i*4+2]+projection[12+j]*eyeMatrix[i*4+3];
      }
    }
  }

  function overlayPoint(point) {
    const [x,y,w] = project(...point);
    if(w < nearClip) return null;
    return [(1+x/w)*frameWidth/2,(1-y/w)*frameHeight/2];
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
    frameWidth=canvas.clientWidth;
    frameHeight=canvas.clientHeight;
    // The software depth buffer does not need device-pixel resolution to preserve occlusion.
    const density=Math.min(window.devicePixelRatio||1,1.35);
    const width=Math.round(frameWidth*density);
    const height=Math.round(frameHeight*density);
    if(canvas.width!==width || canvas.height!==height) {
      canvas.width=width;
      canvas.height=height;
    }
    ctx.setTransform(width/frameWidth,0,0,height/frameHeight,0,0);
    if(geometry!==geometryInputs) {
      model=engineGeometry(geometry);
      geometryInputs=geometry;
    }
    updateCamera(frameWidth,frameHeight);
    drawFloor();
    depthLayer.begin(frameWidth,frameHeight,density);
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
