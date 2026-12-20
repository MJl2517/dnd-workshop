import { deflateSync } from 'node:zlib';

const crc32 = bytes => {
  let value=-1;
  for(const byte of bytes) {
    value^=byte;
    for(let i=0;i<8;i++) value=(value>>>1)^((value&1)?0xedb88320:0);
  }
  return (value^-1)>>>0;
};
function chunk(kind,bytes) {
  const result=Buffer.alloc(bytes.length+12);
  result.writeUInt32BE(bytes.length);
  result.write(kind,4);
  bytes.copy(result,8);
  result.writeUInt32BE(crc32(result.subarray(4,-4)),result.length-4);
  return result;
}

export function briefPng(brief) {
  const scale=Math.min(1,1000/Math.max(brief.canvas.width,brief.canvas.height));
  const width=Math.max(1,Math.round(brief.canvas.width*scale)),height=Math.max(1,Math.round(brief.canvas.height*scale));
  const stride=1+3*width;
  const pixels=Buffer.alloc(stride*height,240);
  for(let y=0;y<height;y++) pixels[y*stride]=0;
  // Sample each edge at pixel spacing. Draw locations last so a boundary never covers a marker.
  for(const {points} of brief.regions ?? []) {
    let a=points.at(-1);
    for(const b of points) {
      const dx=(b.x-a.x)*scale,dy=(b.y-a.y)*scale;
      const steps=Math.max(1,Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))));
      for(let i=0;i<=steps;i++) {
        const x=Math.min(width-1,Math.round(a.x*scale+dx*i/steps));
        const y=Math.min(height-1,Math.round(a.y*scale+dy*i/steps));
        for(let row=Math.max(0,y-1);row<=Math.min(height-1,y+1);row++) {
          for(let col=Math.max(0,x-1);col<=Math.min(width-1,x+1);col++) {
            const offset=row*stride+1+col*3;
            pixels[offset]=60;pixels[offset+1]=111;pixels[offset+2]=168;
          }
        }
      }
      a=b;
    }
  }
  for(const {x,y} of brief.items) {
    const cx=Math.min(width-1,Math.round(x*scale));
    const cy=Math.min(height-1,Math.round(y*scale));
    for(let dy=-6;dy<=6;dy++) for(let dx=-6;dx<=6;dx++) {
      if(dx*dx+dy*dy>36||cx+dx<0||cx+dx>=width||cy+dy<0||cy+dy>=height) continue;
      const offset=(cy+dy)*stride+1+(cx+dx)*3;
      pixels[offset]=54;pixels[offset+1]=82;pixels[offset+2]=72;
    }
  }
  const header=Buffer.alloc(13);
  header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}
