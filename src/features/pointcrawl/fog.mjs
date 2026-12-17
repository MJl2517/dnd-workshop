import {nativeImage} from 'electron';

// Burn opaque fog into a fresh bitmap before IPC. No original pixels or polygon IDs
// are sent to the player, even if they inspect the image outside the SVG.
export function fogRaster(map,source,regions) {
  const image=source&&nativeImage.createFromDataURL(source);
  const scale=Math.min(1,1600/Math.max(map.width,map.height));
  const size=image?image.getSize():{width:Math.round(map.width*scale),height:Math.round(map.height*scale)};
  const {width,height}=size;
  if(!width||!height) return null;
  const pixels=image?image.toBitmap():Buffer.alloc(width*height*4,Buffer.from([32,34,27,255]));
  const mask=Buffer.alloc(pixels.length);
  const mist=new Uint32Array(pixels.buffer,pixels.byteOffset,width*height);
  for(const region of regions) {
    const rows=Array.from({length:height},()=>[]);
    const points=region.points.map(p=>({x:p.x*width/map.width,y:p.y*height/map.height}));
    for(let i=0;i<points.length;i++) {
      const a=points[i],b=points[(i+1)%points.length];
      for(let y=Math.ceil(Math.min(a.y,b.y)-.5);y<Math.max(a.y,b.y)-.5;y++) {
        rows[y].push(a.x+(y+.5-a.y)*(b.x-a.x)/(b.y-a.y));
      }
    }
    rows.forEach((xs,y)=>{
      xs.sort((a,b)=>a-b);
      for(let i=0;i+1<xs.length;i+=2) {
        const end=Math.min(width,Math.ceil(xs[i+1]));
        mask.fill(255,4*(y*width+Math.max(0,Math.floor(xs[i]))),4*(y*width+end));
        const shift=12*Math.sin(y/36)+6*Math.sin(y/14);
        for(let x=Math.max(0,Math.floor(xs[i]));x<end;x++) {
          const shade=Math.round(8+4*Math.sin((x+shift+y)/43)+3*Math.cos((y+shift-x)/21));
          mist[y*width+x]=0xff090e16+shade*0x010101;
        }
      }
    });
  }
  return {url:nativeImage.createFromBitmap(pixels,size).toDataURL(),clouds:nativeImage.createFromBitmap(mask,size).toDataURL()};
}
