"use strict";

// Renderizado por software compartido por los dos motores.
function createMotorRenderer(ctx) {
  const canvas=ctx.canvas;
  const nearClip=.34;
  let eye;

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
  function parseColor(color) {
    if (!colorCache.has(color)) {
      colorCache.set(color,[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)));
    }
    return colorCache.get(color);
  }

  function shade(rgb,normal,view,half,finish,glow) {
    const dotView=Math.max(dot(normal,view),0);
    const light=.38 + .68*Math.max(dot(normal,keyLight),0) + .23*Math.max(dot(normal,fillLight),0);
    // Reflejo de una franja de luz sobre las superficies mecanizadas.
    const strip=Math.max(0,1-Math.abs(2*dotView*normal[1]-view[1]-.46)*2.8);
    const reflection=(Math.max(dot(normal,half),0)**20*.6 + (1-dotView)**3*.28 + strip*strip*.38)*finish*255;
    return rgb.map(c=>Math.min(255,Math.round((c*light+reflection)*(1-glow)+c*glow)));
  }

  function project(x,y,z) {
    const m=viewProjection;
    return [m[0]*x+m[4]*y+m[8]*z+m[12],m[1]*x+m[5]*y+m[9]*z+m[13],m[3]*x+m[7]*y+m[11]*z+m[15]];
  }

  function overlayPoint(point) {
    const [x,y,w]=project(...point);
    return w>=nearClip ? [(1+x/w)*frameWidth/2,(1-y/w)*frameHeight/2] : null;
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

  function drawFloor(groundY,rx,rz) {
    const background=ctx.createRadialGradient(frameWidth*.5,frameHeight*.33,0,frameWidth*.5,frameHeight*.33,Math.max(frameHeight,frameWidth*.7));
    background.addColorStop(0,"#344964");
    background.addColorStop(.65,"#16283e");
    background.addColorStop(1,"#0a1322");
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
        return project((rx-layer*.16)*Math.cos(a),groundY+.004,(rz-layer*.20)*Math.sin(a));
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

  function begin(view,fov,target,spanX,spanY,floor,densityLimit=1.35) {
    const density=Math.min(window.devicePixelRatio||1,densityLimit);
    frameWidth=canvas.clientWidth;
    frameHeight=canvas.clientHeight;
    const width=Math.round(frameWidth*density);
    const height=Math.round(frameHeight*density);
    if (canvas.width!==width || canvas.height!==height) {
      canvas.width=width;
      canvas.height=height;
    }
    ctx.setTransform(width/frameWidth,0,0,height/frameHeight,0,0);
    const aspect=frameWidth/frameHeight;
    const distance=Math.max(spanX/Math.min(aspect,2.7),spanY)/(2*Math.tan(fov/2)*view.zoom);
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
    drawFloor(...floor);
    depthLayer.begin(frameWidth,frameHeight,density);
  }

  return {tau,add,sub,mul,dot,cross,unit,axes,mesh,ringMesh,cube,disc,
    begin,paint,across,block,cylinder,bead,flush,project,overlayPoint};
}
