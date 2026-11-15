import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright';

const {values}=parseArgs({options:{input:{type:'string'},channel:{type:'string',default:'chrome'},output:{type:'string'}}});
assert.ok(values.input,'Pass --input <motion-review.json> after encoding');
const input=resolve(values.input),directory=dirname(input),output=values.output?resolve(values.output):resolve(directory,'decoded');
const source=JSON.parse(await readFile(input,'utf8')),encoded=JSON.parse(await readFile(resolve(directory,'motion.encode.json'),'utf8'));
assert.equal(source.passed,true);assert.equal(encoded.passed,true);assert.equal(source.source_sha256,encoded.source_sha256);
assert.deepEqual(source.frames[source.middle_frame].camera,source.settled_camera,'Moving/settled native poses differ');
const bytes=await readFile(encoded.output),hash=b=>createHash('sha256').update(b).digest('hex');
const mime=encoded.mime_type??'video/mp4';assert.ok(['video/mp4','video/webm'].includes(mime));
// WebM timestamps use the Segment Info scale, commonly 1 ms. Match the exact
// container PTS rather than assuming its time base can represent 1/30 s exactly.
function webmQuantum(data){
 const vint=(offset,id=false)=>{
  assert.ok(offset<data.length&&data[offset]);let size=1;
  while(!(data[offset]&(0x80>>(size-1))))size++;
  assert.ok(size<=(id?4:8)&&offset+size<=data.length);
  let value=BigInt(id?data[offset]:data[offset]&(0xff>>size));
  for(let i=1;i<size;i++)value=value*256n+BigInt(data[offset+i]);
  return {size,value,unknown:!id&&value===(1n<<BigInt(7*size))-1n};
 };
 function* elements(start,end){
  for(let at=start;at<end;){
   const id=vint(at,true),size=vint(at+id.size),content=at+id.size+size.size;
   assert.ok(size.unknown||size.value<=BigInt(Number.MAX_SAFE_INTEGER));
   const stop=size.unknown?end:content+Number(size.value);assert.ok(stop<=end&&stop>=content);
   yield {id:Number(id.value),start:content,end:stop};at=stop;
  }
 }
 for(const segment of elements(0,data.length))if(segment.id===0x18538067){
  for(const info of elements(segment.start,segment.end))if(info.id===0x1549a966){
   for(const item of elements(info.start,info.end))if(item.id===0x2ad7b1){const size=item.end-item.start;assert.ok(size>0&&size<=6);return data.readUIntBE(item.start,size)/1e9;}
   return .001; // Matroska's specified default when TimestampScale is omitted.
  }
 }
 throw new Error('WebM Segment Info was not found');
}
const timestampQuantum=mime==='video/webm'?webmQuantum(bytes):0;
assert.ok(timestampQuantum>=0&&timestampQuantum<1/source.fps/4);
assert.equal(hash(bytes),encoded.output_sha256);await mkdir(output,{recursive:true});
const server=createServer(async(req,res)=>{
 try{
  if(req.url==='/clip'){
   const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range??'');
   if(range){const start=Number(range[1]),end=Math.min(bytes.length-1,range[2]?Number(range[2]):bytes.length-1);
    if(start>end||start>=bytes.length){res.writeHead(416);res.end();return;}
    res.writeHead(206,{'content-type':mime,'accept-ranges':'bytes','content-range':`bytes ${start}-${end}/${bytes.length}`,'content-length':end-start+1});res.end(bytes.subarray(start,end+1));
   }else{res.writeHead(200,{'content-type':mime,'accept-ranges':'bytes','content-length':bytes.length});res.end(bytes);}
  }else if(/^\/frame\/\d+\.png$/.test(req.url??'')){
   const index=Number(req.url.match(/\d+/)[0]),frame=source.frames[index];assert.ok(frame&&frame.frame===index);
   const reference=source.png_references?.find(f=>f.frame===index)??frame;
   const png=await readFile(resolve(directory,reference.file));assert.equal(hash(png),reference.sha256);
   res.writeHead(200,{'content-type':'image/png','content-length':png.length});res.end(png);
  }else if(/^\/settled\/[012]\.png$/.test(req.url??'')){
   const png=await readFile(resolve(directory,`settled-${req.url.match(/\d/)[0]}.png`));res.writeHead(200,{'content-type':'image/png','content-length':png.length});res.end(png);
  }else{
   res.writeHead(200,{'content-type':'text/html'});res.end('<!doctype html><meta charset="utf-8"><title>Native motion decode review</title><style>body{margin:0;background:#111;color:white}video{width:100vw;max-height:100vh;display:block}</style><video muted playsinline preload="auto" src="/clip"></video>');
  }
 }catch(error){res.writeHead(500);res.end(String(error));}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
let browser;
try{
 browser=await chromium.launch({headless:true,channel:values.channel});
 const page=await browser.newPage({viewport:{width:1280,height:700}});await page.goto(`http://127.0.0.1:${server.address().port}`);
 await page.waitForFunction(()=>document.querySelector('video').readyState>=2);
 const metadata=await page.$eval('video',v=>({width:v.videoWidth,height:v.videoHeight,duration:v.duration}));
 assert.deepEqual([metadata.width,metadata.height],source.output_pixels);assert.ok(Math.abs(metadata.duration-encoded.duration_seconds)<1/source.fps/2);
 // Force a different initial presented frame, so seeking to frame zero produces a callback too.
 await page.$eval('video',v=>new Promise(done=>{v.addEventListener('seeked',done,{once:true});v.currentTime=Math.max(0,v.duration-.1);}));
 const frames=[];
 for(const witness of source.witnesses){
  const sample=await page.evaluate(async({frame,fps,middle,quantum})=>{
   const video=document.querySelector('video');video.pause();
   const original=new Image();original.src=`/frame/${frame}.png`;await original.decode();
   const canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;const context=canvas.getContext('2d',{willReadFrequently:true});
   const nominalTime=frame/fps,expectedTime=quantum?Math.round(nominalTime/quantum)*quantum:nominalTime;
   const info=await new Promise((done,reject)=>{
    let seeked=false,decoded;const timer=setTimeout(()=>reject(new Error(`No exact decoded frame ${frame}`)),15000);
    const finish=()=>{if(seeked&&decoded){clearTimeout(timer);done(decoded);}};
    video.addEventListener('seeked',()=>{seeked=true;finish();},{once:true});
    const take=(_now,meta)=>{if(Math.abs(meta.mediaTime-expectedTime)<.0002){decoded={mediaTime:meta.mediaTime,nominalTime,expectedTime,presentedFrames:meta.presentedFrames};finish();}else video.requestVideoFrameCallback(take);};
    video.requestVideoFrameCallback(take);video.currentTime=(frame+.25)/fps;
   });
   context.drawImage(video,0,0);const actual=context.getImageData(0,0,canvas.width,canvas.height).data,png=canvas.toDataURL('image/png').split(',')[1];
   const metrics=(image,reference=actual)=>{
    context.clearRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0);const expected=context.getImageData(0,0,canvas.width,canvas.height).data;let rgb2=0,luma2=0,absolute=0,max=0;
    for(let i=0;i<reference.length;i+=4){const r=reference[i]-expected[i],g=reference[i+1]-expected[i+1],b=reference[i+2]-expected[i+2],y=.2126*r+.7152*g+.0722*b;rgb2+=r*r+g*g+b*b;luma2+=y*y;absolute+=Math.abs(r)+Math.abs(g)+Math.abs(b);max=Math.max(max,Math.abs(r),Math.abs(g),Math.abs(b));}
    const pixels=canvas.width*canvas.height;return {rgbRmsCodes:Math.sqrt(rgb2/(pixels*3)),lumaRmsCodes:Math.sqrt(luma2/pixels),rgbMeanAbsoluteCodes:absolute/(pixels*3),maxChannelCodeError:max};
   };
   const correct=metrics(original),originalData=context.getImageData(0,0,canvas.width,canvas.height).data;
   const adjacentFrame=frame===0?1:frame-1,adjacent=new Image();adjacent.src=`/frame/${adjacentFrame}.png`;await adjacent.decode();const negative=metrics(adjacent);
   let nativeTemporal;
   if(frame===middle){
    const settled=new Image();settled.src='/settled/0.png';await settled.decode();const movingVsSettled=metrics(settled,originalData),settledData=context.getImageData(0,0,canvas.width,canvas.height).data;
    const repeat=new Image();repeat.src='/settled/2.png';await repeat.decode();
    nativeTemporal={movingVsSettled,settledRepeat:metrics(repeat,settledData),acceptance:'Same-pose raw native PNG differences; includes temporal lighting/AA/reflection history, and moving CFD if enabled. No automatic visual-quality pass.'};
   }
   return {frame,...info,correct,adjacentFrame,adjacent:negative,nativeTemporal,png};
  },{frame:witness.frame,fps:source.fps,middle:source.middle_frame,quantum:timestampQuantum});
  const png=Buffer.from(sample.png,'base64');delete sample.png;sample.file=`frame-${String(witness.frame).padStart(4,'0')}.png`;sample.sha256=hash(png);
  await writeFile(resolve(output,sample.file),png);
  // These are codec/display-transform gates, not native temporal quality or photorealism scores.
  assert.ok(sample.correct.lumaRmsCodes<4&&sample.correct.rgbRmsCodes<6,`Video encoding changed frame ${sample.frame}: ${JSON.stringify(sample.correct)}`);
  assert.ok(sample.correct.rgbRmsCodes<sample.adjacent.rgbRmsCodes,`Adjacent-frame negative control did not distinguish frame ${sample.frame}`);
  frames.push(sample);console.log(`[decode] ${source.quality} frame ${sample.frame}: luma RMS ${sample.correct.lumaRmsCodes.toFixed(3)} codes`);
 }
 // Observe uninterrupted playback separately. No PNG encoding/readback runs in this interval.
 const playback=await page.evaluate(async()=>{
  const v=document.querySelector('video');v.pause();await new Promise(done=>{v.addEventListener('seeked',done,{once:true});v.currentTime=0;});
  const samples=[],start=performance.now();let done=false;
  const take=(now,info)=>{samples.push({wallMs:now-start,mediaTime:info.mediaTime,presentedFrames:info.presentedFrames});if(!done)v.requestVideoFrameCallback(take);};
  v.requestVideoFrameCallback(take);const initial=v.getVideoPlaybackQuality();
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Video did not finish playback')),20000);v.addEventListener('ended',()=>{done=true;clearTimeout(timer);resolve();},{once:true});v.addEventListener('error',()=>reject(new Error('Video decoder error')),{once:true});v.play().catch(reject);});
  const quality=v.getVideoPlaybackQuality();return {ended:v.ended,wallSeconds:(performance.now()-start)/1000,currentTime:v.currentTime,initialQuality:{total:initial.totalVideoFrames,dropped:initial.droppedVideoFrames},finalQuality:{total:quality.totalVideoFrames,dropped:quality.droppedVideoFrames},samples};
 });
 assert.equal(playback.ended,true);assert.ok(playback.samples.length>source.frames.length*.8);assert.ok(playback.samples.at(-1).mediaTime>=metadata.duration-2/source.fps);
 const report={passed:true,schema:'aidc.motion-playback/1',output,source_sha256:source.source_sha256,video_sha256:encoded.output_sha256,mime_type:mime,timestamp_quantum_seconds:timestampQuantum,metadata,frames,playback,acceptance:'Exact seeked container-frame times, source PNG/codec differences, adjacent-frame negative controls and observed video playback; not native real-time FPS or Omniverse parity.'};
 await writeFile(resolve(output,'playback.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:true,output,frames:frames.length,playbackSamples:playback.samples.length}));
}finally{await browser?.close();server.closeAllConnections();await new Promise(done=>server.close(done));}
