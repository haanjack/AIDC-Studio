import * as THREE from 'three';
import {hybridGpuRegions,hybridNicBracket,hybridGpuCoolantPorts,type RackDevice,type rackDevicePortPanel} from '@aidc/core';
import {bevelBox} from './assets/industrialGeometry.ts';
import {rackFrontPanelGeometry} from './rackFrontPanelGeometry.ts';

export interface ChassisPiece {kind:string;color:string;metalness:number;geometry:THREE.BufferGeometry;face?:'front'|'rear'}

/** Original unbranded hybrid. All sockets come from the shared physical port contract. */
export function hybridGpuRelief(device:RackDevice,panel:ReturnType<typeof rackDevicePortPanel>,cooling:'air'|'liquid',detailed:boolean):ChassisPiece[]{
  const result:ChassisPiece[]=[],w=device.widthM,h=device.heightM,regions=hybridGpuRegions(device,cooling);
  const add=(kind:string,color:string,geometry:THREE.BufferGeometry,metalness=.55,face:'front'|'rear'='front')=>result.push({kind,color,metalness,geometry,face});
  const place=(g:THREE.BufferGeometry,x:number,y:number,out:number,face:'front'|'rear')=>{
    g.translate(face==='rear'?-x:x,y,-out);if(face==='rear')g.rotateY(Math.PI);return g;
  };
  const box=(kind:string,color:string,width:number,height:number,depth:number,x:number,y:number,out:number,metalness=.55,face:'front'|'rear'='front')=>
    add(kind,color,place(detailed?bevelBox(width,height,depth,Math.min(.0007,width/5,height/5,depth/5)):new THREE.BoxGeometry(width,height,depth),x,y,out,face),metalness,face);
  const screw=(x:number,y:number,out:number,face:'front'|'rear'='front')=>{
    const g=new THREE.CylinderGeometry(.0018,.0018,.0015,8);g.rotateX(Math.PI/2);add('captive-screw','#b6bcc0',place(g,x,y,out,face),.75,face);
    box('screw-slot','#343c42',.0024,.0005,.0004,x,y,out+.001,.2,face);
  };
  // Formed tray seams, two-stage pull handles, release tabs and rack ears.
  for(const y of [-h*.478,h*.478])box('tray-flange','#879198',w-.005,.004,.018,0,y,.007,.7);
  // Upper GPU tray, middle RoCE/IB adapters, bottom approximately 1U CPU/host tray.
  const gpu=regions.gpuTray;
  const gpuCover=rackFrontPanelGeometry(gpu.widthM,gpu.heightM,regions.gpuVents.map(v=>({...v,x:v.x-gpu.x,z:v.z-gpu.z})));
  gpuCover.translate(gpu.x,gpu.z,-.010);add('gpu-tray-cover','#394750',gpuCover,.45);
  if(cooling==='liquid')for(const x of [-.30,-.10,.10,.30].map(f=>f*w)){
    const width=w*.165,height=gpu.heightM*.64;
    box('dlc-service-cover','#6e7d86',width,height,.006,x,gpu.z,.014,.65);
    for(const dx of [-width*.39,width*.39])for(const dy of [-height*.35,height*.35])screw(x+dx,gpu.z+dy,.019);
    box('dlc-release-tab','#527b94',width*.20,.005,.006,x,gpu.z-height*.38,.021,.2);
  }
  for(const dy of [-gpu.heightM/2,gpu.heightM/2])box('gpu-tray-flange','#798892',gpu.widthM,.003,.018,0,gpu.z+dy,.006,.65);
  for(const x of [-w*.405,w*.405]){
    for(const dy of [-h*.055,h*.055])box('gpu-tray-handle','#a2afb7',.011,.008,.030,x,gpu.z+dy,.022,.7);
    box('gpu-tray-grip','#26343d',.010,h*.11,.012,x,gpu.z,.037,.15);
    box('gpu-tray-release','#597e96',.009,.010,.006,x,gpu.z-h*.08,.016,.2);
  }
  for(const y of [gpu.z-gpu.heightM/2-.005,regions.hostTray.z+regions.hostTray.heightM/2+.003])box('tier-divider','#303e48',w*.88,.004,.032,0,y,.009,.55);
  for(const y of [-regions.hostTray.heightM/2,regions.hostTray.heightM/2])box('host-tray-flange','#798791',regions.hostTray.widthM,.002,.016,0,regions.hostTray.z+y,.006,.6);
  for(const side of [-1,1]){
    const x=side*w*.465;
    box('rack-ear','#737d84',.025,h-.012,.009,x,0,.004,.7);
    for(const y of [-h*.40,h*.40])screw(x,y,.011);
    for(const y of [-h*.13,h*.13])box('pull-mount','#b4bcc1',.018,.013,.038,x,y,.021,.75);
    box('pull-grip','#1b2228',.015,h*.26,.017,x,0,.042,.1);
    box('release-tab','#557184',.012,.019,.006,x,-h*.19,.013,.2);
  }
  // Boot/service carriers belong to the bottom approximately 1U host tray.
  // Visual service carriers do not add storage capacity to the planning catalog.
  for(const [i,bay] of regions.drives.entries()){
    const {x,z:y,widthM:bw,heightM:bh}=bay;
    box('drive-pocket','#0b1115',bw,bh,.003,x,y,-.006,.05);
    box('drive-carrier','#252d33',bw-.002,bh-.002,.012,x,y,.004,.35);
    for(const dy of [-bh*.45,bh*.45])box('carrier-guide','#929a9f',bw-.002,.0012,.014,x,y+dy,.006,.65);
    box('carrier-latch','#677279',bw*.14,bh*.78,.006,x-bw*.39,y,.013,.65);
    box('latch-inset','#192228',bw*.065,bh*.46,.002,x-bw*.39,y,.0165,.1);
    const ring=new THREE.TorusGeometry(Math.min(.003,bh*.19),.0006,4,12);add('latch-ring','#bc8650',place(ring,x-bw*.39,y,.017,'front'),.6);
    for(let slit=0;slit<(detailed?12:7);slit++)box('carrier-vent','#0c1419',bw*.028,bh*.55,.001,x-bw*.23+slit*bw*.052,y,.0108,.05);
    box('carrier-status','#63ac7f',.0015,bh*.38,.0015,x+bw*.405,y,.012,.1);
    box('carrier-label','#8e989e',bw*.14,bh*.28,.001,x+bw*.28,y-bh*.22,.012,.15);
    if(i%2===0)box('carrier-label-rule','#30383d',bw*.08,.0005,.0004,x+bw*.28,y-bh*.22,.013,.1);
  }
  // Separate vertical PCIe adapter brackets. Four pairs have a larger gap between riser groups.
  const groups=new Map<string,typeof panel.ports>();
  for(const p of panel.ports.filter(p=>p.face!=='rear')){const key=p.bracket??p.name,list=groups.get(key)??[];list.push(p);groups.set(key,list);}
  for(const [key,ports] of groups){
    const rdma=key.startsWith('rdma-'),region=hybridNicBracket(device,ports,cooling),x=region.x,bw=region.widthM,bh=region.heightM,y=region.z;
    const holes=ports.map(p=>({...p,x:p.x-x,z:p.z-y}));
    const vents=[];
    if(rdma)for(let row=0;row<(detailed?12:7);row++)for(let col=0;col<2;col++)vents.push({x:(col-.5)*.008,z:bh*.35-row*(detailed?.0052:.009),widthM:.0048,heightM:.0032});
    const clearVents=vents.filter(v=>Math.abs(v.z)+v.heightM/2<bh/2-.002&&!holes.some(p=>Math.abs(v.x-p.x)<(v.widthM+p.widthM)/2+.002&&Math.abs(v.z-p.z)<(v.heightM+p.heightM)/2+.002));
    const face=rackFrontPanelGeometry(bw,bh,[...holes,...clearVents]);face.translate(x,y,-.010);add('pcie-bracket','#9fa8ae',face,.72);
    for(const dx of [-bw/2+.0007,bw/2-.0007])box('pcie-fold','#666f76',.0014,bh,.012,x+dx,y,.004,.72);
    for(const p of ports){
      box('cage-lower-lip','#c0c7cb',p.widthM+.003,.0015,.008,p.x,p.z-p.heightM/2-.0005,.010,.8);
      for(const dx of [-.004,.004])box('nic-link-led','#68ad7d',.0015,.0012,.0015,p.x+dx,p.z+p.heightM/2+.003,.012,.1);
    }
    screw(x,y+bh/2-.004,.013);
    box('bracket-retainer','#4c575f',bw+.004,.005,.007,x,y+bh/2+.001,.007,.65);
    box('bracket-release','#52758a',bw*.54,.003,.004,x,y-bh/2-.001,.012,.2);
  }
  // Front service controls, distinct USB-A mouth/inset tongue and a recessed micro service connector.
  const controlX=w*.436,hostY=regions.hostTray.z;
  const button=new THREE.CylinderGeometry(.0035,.0035,.003,16);button.rotateX(Math.PI/2);add('power-button','#9ba7ad',place(button,controlX,hostY+.010,.013,'front'),.65);
  box('power-indicator','#76bb8c',.0012,.003,.001,controlX,hostY+.010,.015,.1);
  box('usb-shell','#acb6bc',.0145,.0065,.012,controlX,hostY-.004,.005,.75);
  box('usb-mouth','#0a1117',.012,.0048,.001,controlX,hostY-.004,.012,.05);
  box('usb-tongue','#385d75',.010,.0015,.003,controlX,hostY-.005,.013,.1);
  box('service-usb','#10181e',.0075,.0035,.006,controlX,hostY-.014,.010,.05);
  for(let i=0;i<4;i++)box('health-window',i===0?'#5eab8c':'#465b67',.002,.003,.002,-controlX,hostY+.010-i*.006,.011,.05);
  // Pull-out asset tag, original neutral markings.
  box('asset-tag','#89949c',.030,.005,.020,w*.30,-h/2+.004,.013,.4);
  box('asset-tag-inset','#26313a',.022,.002,.001,w*.30,-h/2+.004,.024,.1);
  for(const port of hybridGpuCoolantPorts(device,cooling)){
    const {x,z:y,outM}=port,body=new THREE.CylinderGeometry(.0064,.0064,.032,12,1,true);body.rotateX(Math.PI/2);add('coolant-qd','#b3bdc2',place(body,x,y,outM-.017,'front'),.75);
    for(const out of [outM-.016,outM]){const ring=new THREE.TorusGeometry(.008,.0014,5,16);add('coolant-collar','#8a959e',place(ring,x,y,out,'front'),.7);}
    const ring=new THREE.TorusGeometry(.0073,.0013,5,16);add('coolant-band',port.circuit==='supply'?'#467899':'#965652',place(ring,x,y,outM-.006,'front'),.2);
    const valve=new THREE.CylinderGeometry(.0045,.0045,.002,12);valve.rotateX(Math.PI/2);add('coolant-valve','#25343e',place(valve,x,y,outM-.003,'front'),.25);
  }
  if(cooling==='liquid'){
    box('rear-liquid-cover','#687984',w*.76,gpu.heightM*.82,.004,0,gpu.z,.003,.65,'rear');
    for(const x of [-w*.34,w*.34])for(const y of [gpu.z-gpu.heightM*.32,gpu.z+gpu.heightM*.32])screw(x,y,.007,'rear');
  }
  // Supermicro-like removable fan trays at the rear, with impeller behind a real perforated grille.
  for(const fan of regions.rearFans){
    const {x,z:y,widthM:fw,heightM:fh}=fan,r=Math.min(fw,fh)*.40;
    for(const dx of [-fw/2,fw/2])box('fan-tray-edge','#8d989f',.002,fh,.025,x+dx,y,.008,.65,'rear');
    for(const dy of [-fh/2,fh/2])box('fan-tray-edge','#8d989f',fw,.002,.025,x,y+dy,.008,.65,'rear');
    const hub=new THREE.CylinderGeometry(r*.19,r*.19,.008,12);hub.rotateX(Math.PI/2);add('fan-hub','#66727b',place(hub,x,y,-.008,'rear'),.5,'rear');
    for(let blade=0;blade<7;blade++){
      const angle=blade*Math.PI*2/7,g=new THREE.BoxGeometry(r*.75,r*.23,.002);g.rotateZ(angle+.32);
      add('fan-impeller','#253139',place(g,x+Math.cos(angle)*r*.5,y+Math.sin(angle)*r*.5,-.010,'rear'),.2,'rear');
    }
    box('fan-release','#92765f',fw*.22,.005,.006,x,y+fh*.41,.021,.2,'rear');
    for(const dx of [-fw*.42,fw*.42])screw(x+dx,y-fh*.39,.022,'rear');
  }
  // Dedicated rear service I/O cluster. BMC opening is cut by rackDetailModel, not painted here.
  const mgmt=regions.management;
  for(const dy of [-mgmt.heightM/2,mgmt.heightM/2])box('io-border','#66737c',mgmt.widthM,.002,.006,mgmt.x,mgmt.z+dy,.004,.6,'rear');
  for(const x of [w*.17,w*.12]){
    box('rear-usb-shell','#aeb9bf',.014,.012,.008,x,mgmt.z,.004,.7,'rear');
    for(const dy of [-.003,.003]){box('rear-usb-mouth','#0b151d',.012,.0045,.001,x,mgmt.z+dy,.0085,.05,'rear');box('rear-usb-tongue','#3c617c',.009,.001,.002,x,mgmt.z+dy,.009,.1,'rear');}
  }
  box('vga-shell','#aab4bd',.032,.012,.010,w*.02,mgmt.z,.005,.8,'rear');
  box('vga-insert','#365681',.024,.008,.002,w*.02,mgmt.z,.011,.1,'rear');
  for(let row=0;row<3;row++)for(let col=0;col<5;col++){
    const pin=new THREE.CylinderGeometry(.0006,.0006,.0005,5);pin.rotateX(Math.PI/2);add('vga-pin','#151e27',place(pin,w*.02+(col-2)*.0035+(row%2)*.001,mgmt.z+(row-1)*.002,.0125,'rear'),.2,'rear');
  }
  for(const dx of [-.019,.019])screw(w*.02+dx,mgmt.z,.011,'rear');
  return result;
}
