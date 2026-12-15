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
