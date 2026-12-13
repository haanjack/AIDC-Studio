import {useEffect,useMemo,useRef,useState} from 'react';
import type {ThermalResult} from '@aidc/thermal';
import {useT} from '../i18n/index.ts';
import {sampleColormap} from '../viewer/colormap.ts';

type Image = {width:number;height:number;cells:(x:number,y:number)=>number};
const LUT_SIZE = 256;
const COLORMAP_LUT = (() => {
 const lut = new Uint8ClampedArray(LUT_SIZE * 3);
 const rgb: [number, number, number, number] = [0, 0, 0, 1];
 for (let i = 0; i < LUT_SIZE; i++) {
  sampleColormap(i / (LUT_SIZE - 1), rgb);
  lut[i * 3] = Math.round(rgb[0] * 255);
  lut[i * 3 + 1] = Math.round(rgb[1] * 255);
  lut[i * 3 + 2] = Math.round(rgb[2] * 255);
 }
 return lut;
})();

function SliceImage({image,values,solid,range,label,unit,line,maxHeight,onPick,raw}:{
 image:Image;values:Float32Array;solid?:Uint8Array;range:[number,number];label:string;unit:string;
 line?:{axis:'x'|'y';fraction:number};maxHeight:number;onPick?:(x:number,y:number)=>void;raw:boolean;
}){
 const ref=useRef<HTMLCanvasElement>(null);
 const scale=raw?1:Math.min(6,Math.max(1,Math.ceil(700/Math.max(image.width,image.height))));
 const width=image.width*scale,height=image.height*scale;
 useEffect(()=>{
  const ctx=ref.current?.getContext('2d');
  if(!ctx)return;
  const imgW=image.width,imgH=image.height;
  // Extract the 2D slice into flat arrays once so pixel resampling does zero closure or 3D index work.
  const sliceVals=new Float32Array(imgW*imgH);
  const sliceValid=new Uint8Array(imgW*imgH);
  for(let cy=0;cy<imgH;cy++){
   const rowOff=cy*imgW;
   for(let cx=0;cx<imgW;cx++){
    const idx=image.cells(cx,cy);
    const v=values[idx];
    if(!solid?.[idx]&&Number.isFinite(v)){
     sliceVals[rowOff+cx]=v;
     sliceValid[rowOff+cx]=1;
    }
   }
  }
  const frame=ctx.createImageData(width,height);
  const data=frame.data;
  const minV=range[0],invSpan=(LUT_SIZE-1)/Math.max(.01,range[1]-range[0]);
  const invScale=1/scale;
  for(let row=0;row<height;row++){
   const y=(height-row-.5)*invScale;
   const iy=Math.min(imgH-1,Math.max(0,Math.floor(y)));
   const iyRow=iy*imgW;
   const fy=y-.5;
   const y0=Math.floor(fy),y1=y0+1;
   const wy1=fy-y0,wy0=1-wy1;
   const y0Ok=y0>=0&&y0<imgH,y1Ok=y1>=0&&y1<imgH;
   const row0Off=y0*imgW,row1Off=y1*imgW;
   let offset=row*width*4;
   for(let col=0;col<width;col++,offset+=4){
    const x=(col+.5)*invScale;
    const ix=Math.min(imgW-1,Math.max(0,Math.floor(x)));
    const cellOff=iyRow+ix;
    if(!sliceValid[cellOff]){
     data[offset]=38;data[offset+1]=48;data[offset+2]=58;data[offset+3]=255;
     continue;
    }
    let value=sliceVals[cellOff];
    if(!raw){
     const fx=x-.5;
     const x0=Math.floor(fx),x1=x0+1;
     const wx1=fx-x0,wx0=1-wx1;
     const x0Ok=x0>=0&&x0<imgW,x1Ok=x1>=0&&x1<imgW;
     let sum=0,tw=0;
     if(y0Ok){
      if(x0Ok&&sliceValid[row0Off+x0]){const w=wx0*wy0;sum+=sliceVals[row0Off+x0]*w;tw+=w;}
      if(x1Ok&&sliceValid[row0Off+x1]){const w=wx1*wy0;sum+=sliceVals[row0Off+x1]*w;tw+=w;}
     }
     if(y1Ok){
      if(x0Ok&&sliceValid[row1Off+x0]){const w=wx0*wy1;sum+=sliceVals[row1Off+x0]*w;tw+=w;}
      if(x1Ok&&sliceValid[row1Off+x1]){const w=wx1*wy1;sum+=sliceVals[row1Off+x1]*w;tw+=w;}
     }
     if(tw>0)value=sum/tw;
    }
    let ci=Math.round((value-minV)*invSpan);
    if(ci<0)ci=0;else if(ci>=LUT_SIZE)ci=LUT_SIZE-1;
    const lutOff=ci*3;
    data[offset]=COLORMAP_LUT[lutOff];
    data[offset+1]=COLORMAP_LUT[lutOff+1];
    data[offset+2]=COLORMAP_LUT[lutOff+2];
    data[offset+3]=255;
   }
  }
  ctx.putImageData(frame,0,0);
 },[image,values,solid,range,width,height,scale,raw]);
 return <figure style={{margin:0,minWidth:0,maxWidth:maxHeight*image.width/image.height}}>
  <figcaption style={{fontWeight:600,marginBottom:6}}>{label}</figcaption>
  <div style={{position:'relative',lineHeight:0}}>
   <canvas ref={ref} width={width} height={height} role="img" aria-label={label}
    style={{display:'block',width:'100%',imageRendering:raw?'pixelated':'auto',cursor:onPick?'crosshair':undefined}}
    onPointerDown={onPick?event=>{
     const rect=event.currentTarget.getBoundingClientRect();
     onPick((event.clientX-rect.left)/rect.width,1-(event.clientY-rect.top)/rect.height);
    }:undefined}/>
   {line&&<div aria-hidden style={{position:'absolute',pointerEvents:'none',
    ...(line.axis==='x'?{left:`${100*line.fraction}%`,top:0,bottom:0,borderLeft:'2px dashed white'}:
     {top:`${100*(1-line.fraction)}%`,left:0,right:0,borderTop:'2px dashed white'}),
    filter:'drop-shadow(1px 1px 1px #000)'}}/>}
  </div>
  <Legend range={range} unit={unit}/>
 </figure>;
}

const gradient=`linear-gradient(90deg,${Array.from({length:12},(_,i)=>{
 const color=sampleColormap(i/11);return `rgb(${color.slice(0,3).map(c=>Math.round(c*255)).join(',')})`;
}).join(',')})`;

function Legend({range,unit}:{range:[number,number];unit:string}){
 return <div className="row" style={{gap:8,marginTop:6}}>
  <span>{range[0].toFixed(1)} {unit}</span>
  <div style={{height:8,background:gradient,flex:1,minWidth:24}}/>
  <span>{range[1].toFixed(1)} {unit}</span>
 </div>;
}

export function ThermalSections({result,range}:{result:ThermalResult;range:[number,number]}){
 const t=useT();
 const {nx,ny,nz,cellSize,origin}=result.grid;
 const [axis,setAxis]=useState<'x'|'y'>('x');
 const [cut,setCut]=useState<number|null>(null);
 const [height,setHeight]=useState(1.25);
 const [raw,setRaw]=useState(false);
 const count=axis==='x'?nx:ny;
 const index=Math.min(count-1,Math.max(0,cut??Math.floor(count/2)));
 const level=Math.min(nz-1,Math.max(0,Math.floor((height-origin.z)/cellSize)));
 const cutM=(origin[axis]+(index+.5)*cellSize).toFixed(2);
 const heightM=(origin.z+(level+.5)*cellSize).toFixed(2);
 const plan=useMemo<Image>(()=>({width:nx,height:ny,cells:(i,j)=>i+nx*(j+ny*level)}),[nx,ny,level]);
 const section=useMemo<Image>(()=>({width:axis==='x'?ny:nx,height:nz,cells:(i,k)=>
  axis==='x'?index+nx*(i+ny*k):i+nx*(index+ny*k)}),[nx,ny,nz,axis,index]);
 const speed=useMemo(()=>{
  const magnitude=new Float32Array(result.temperature.length);
  let max=0;
  for(let i=0;i<magnitude.length;i++){
   if(result.solid?.[i])continue;
   const value=Math.hypot(result.velocity[i*3],result.velocity[i*3+1],result.velocity[i*3+2]);
   magnitude[i]=value;
   if(Number.isFinite(value))max=Math.max(max,value);
  }
  return {magnitude,range:[0,Math.max(1,Math.ceil(max))] as [number,number]};
 },[result]);
 return <section className="card" data-cfd-sections style={{marginTop:12}}>
  <h3>{t('cooling.sections.title')}</h3>
  <div className="row wrap" data-ro-allow style={{gap:12,marginBottom:10}}>
   <label>{t('cooling.viz.axis')} <select value={axis} onChange={event=>{setAxis(event.target.value==='y'?'y':'x');setCut(null);}}>
    <option value="x">X</option><option value="y">Y</option>
   </select></label>
   <label>{t('cooling.sections.cut',{axis:axis.toUpperCase(),m:cutM})} <input type="range" min={0} max={count-1} value={index}
    onChange={event=>setCut(Number(event.target.value))}/></label>
   <label>{t('cooling.sections.height',{m:heightM})} <input type="range" min={origin.z+cellSize/2} max={origin.z+(nz-.5)*cellSize} step={cellSize}
    value={origin.z+(level+.5)*cellSize} onChange={event=>setHeight(Number(event.target.value))}/></label>
  </div>
  <label className="check" data-ro-allow><input type="checkbox" checked={raw} onChange={event=>setRaw(event.target.checked)}/>{t('cooling.sections.raw')}</label>
  <p className="hint">{t('cooling.sections.help',{cell:cellSize})} {!raw&&t('cooling.sections.smoothHelp')}</p>
  <div style={{display:'flex',flexWrap:'wrap',gap:16}}>
   <div style={{width:`min(100%, ${Math.min(780,520*plan.width/plan.height)}px)`}}>
    <SliceImage raw={raw} image={plan} values={result.temperature} solid={result.solid} range={range}
    label={t('cooling.sections.plan')} unit="°C" maxHeight={520}
    line={{axis,fraction:(index+.5)/count}} onPick={(x,y)=>setCut(Math.floor((axis==='x'?x:y)*count))}/>
   </div>
   <div style={{display:'grid',gap:12,alignContent:'start',flex:'1 1 min(100%, 355px)',minWidth:0}}>
    <SliceImage raw={raw} image={section} values={result.temperature} solid={result.solid} range={range}
     label={t('cooling.sections.temperature')} unit="°C" maxHeight={220}/>
    <SliceImage raw={raw} image={section} values={speed.magnitude} solid={result.solid} range={speed.range}
     label={t('cooling.sections.speed')} unit="m/s" maxHeight={220}/>
   </div>
  </div>
 </section>;
}
