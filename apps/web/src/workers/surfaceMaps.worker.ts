import {surfaceMapsData,type SurfaceKind} from '../viewer/assets/surfaceMaps.ts';
// The 3D view's surface maps, made before the view opens: the same pixels the view would make itself, off the main thread.
self.onmessage=(event:MessageEvent<{kind:SurfaceKind;resolution:512|1024}>)=>{
 const {kind,resolution}=event.data;
 try {
  const {normal,roughness}=surfaceMapsData(kind,resolution);
  self.postMessage({kind,resolution,normal,roughness},[normal.buffer,roughness.buffer]);
 } catch(error) {self.postMessage({kind,resolution,error:String(error)});}
};
