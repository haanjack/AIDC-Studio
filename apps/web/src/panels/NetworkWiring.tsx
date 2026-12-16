import {TrafficStroke} from './TrafficStroke.tsx';
import {useMemo, useState} from 'react';
import type {ExperimentGraph, ExperimentGroup, ExperimentLink, ExperimentNode} from '@aidc/core';
import {fmtInt,fmtNum} from '../app/format.ts';
import {useT} from '../i18n/index.ts';
import type {LiveTraffic} from './NetworkReplay.tsx';
import {address,localPort,peerId,servedAreas,switchPorts,tierOrder,wiringLayout,type Wiring} from './wiringLayout.ts';
import './networkWiring.css';

interface Props {
  wiring:Wiring;
  visible:Set<string>;
  full:ExperimentGraph;
  membership:Map<string,ExperimentGroup>;
  areaName:(g:ExperimentGroup)=>string;
  racks:Map<string,string>;
  width:number;
  title:string;
  device:ExperimentNode;
  portCount?:number;
  failed:string;
  offline:Set<string>;
  live?:LiveTraffic;
  route?:string[];
  choose:(id:string)=>void;
  back:()=>void;
}

// Separate subpaths share a stroke, not a centreline. This avoids thousands
// of SVG elements (and animations) for a large shared backbone.
function CableLayer({layout,offline,live,route,focus,pins}:{
  layout:ReturnType<typeof wiringLayout>;offline:Set<string>;live?:LiveTraffic;route?:string[];
  focus:string;pins?:ExperimentLink[];
}) {
  const routes=useMemo(()=>new Set(route),[route]);
  const base=useMemo(()=>{
    const normal=new Map<string,string[]>(),lost:string[]=[],path:string[]=[];
    // A dense spine-to-core fabric must not dim the much sparser host cables.
    for(const {link,d,tier} of layout.wires){
      if(offline.has(link.id))lost.push(d);
      else if(routes.has(link.id))path.push(d);
      else{
        if(!normal.has(tier))normal.set(tier,[]);
        normal.get(tier)!.push(d);
      }
    }
    const opacity=(count:number)=>Math.min(.48,4.2/Math.sqrt(count||1),170/(count||1));
    const layers=[...normal].map(([tier,lines])=>({tier,d:lines.join(''),opacity:opacity(lines.length)}));
    return {layers,lost:lost.join(''),path:path.join(''),loss:opacity(lost.length)};
  },[layout,offline,routes]);
  const active=[],lost=[];
  const traffic=new Map<keyof LiveTraffic['frame'],string[]>();
  for(const {link,d} of layout.wires){
    if(pins?!pins.includes(link):link.from!==focus&&link.to!==focus)continue;
    if(offline.has(link.id)){lost.push(d);continue;}
    active.push(d);
    const tier=live?.scope.links.get(link.id);
    if(tier&&tier!=='endpoint'){
      if(!traffic.has(tier))traffic.set(tier,[]);
      traffic.get(tier)!.push(d);
    }
  }
  return <svg className="wire-cables" width={layout.width} height={layout.height} aria-hidden="true">
    {base.layers.map(({tier,d,opacity})=><path key={tier} data-wire-tier={tier} d={d} opacity={opacity}/>)}
    <path d={base.lost} opacity={Math.max(.12,base.loss)} className="wire-lost"/>
    <path d={active.join('')} className="wire-trace" opacity={pins?1:Math.min(1,4/Math.sqrt(active.length||1))}/>
    <path d={lost.join('')} className="wire-lost" strokeWidth="1.6"/>
    <path d={base.path} className="wire-route"/>
    {live&&[...traffic].map(([tier,lines])=>
      <TrafficStroke key={tier} wire d={lines.join('')} live={live} load={live.frame[tier]}/>)}
  </svg>;
}

export function NetworkWiring({wiring,visible,full,racks,width,title,device,portCount,failed,offline,live,route,choose,back,membership,areaName}:Props) {
  const t=useT();
  const [hover,setHover]=useState('');
  const [pin,setPin]=useState<{device:string;port:string}>();
  const [preview,setPreview]=useState('');
  const layout=useMemo(()=>wiringLayout(wiring,width,racks,!!route),[wiring,width,racks,!!route]);
  const nodes=useMemo(()=>new Map(full.nodes.map(n=>[n.id,n])),[full]);
  const served=useMemo(()=>servedAreas(full,membership),[full,membership]);
  const ports=useMemo(()=>device.unit?switchPorts(device.id,device.unit,portCount??device.unit.ports,
    full.links.filter(l=>l.from===device.id||l.to===device.id)):[],[device,portCount,full]);
  const name=preview||(pin?.device===device.id?pin.port:'');
  const pins=hover?undefined:ports.find(([key])=>key===name)?.[1];
  const focus=hover||device.id;
  const peers=new Set<string>();
  for(const l of pins??wiring.links){
    if((l.from===focus||l.to===focus)&&visible.has(l.id))peers.add(peerId(l,focus));
  }
  const label=(l:ExperimentLink)=>{
    const peer=peerId(l,device.id);
    return localPort(l,device.id)+' ↔ '+nodes.get(peer)?.label+' · '+localPort(l,peer)+
      (l.gbps?' · '+fmtNum(l.gbps)+' Gb/s':'')+(offline.has(l.id)?' · '+t('network.map.down'):'')+
      (visible.has(l.id)?'':' · '+t('network.map.outside'));
  };
  const numberDown=wiring.links.reduce((n,l)=>n+Number(offline.has(l.id)),0);
  const states=['downstream','upstream','unused','outside','down'] as const;
  return <div className="wire-view" data-net-wiring>
    <div className="net-bar wire-heading">
      <button type="button" className="btn sm" data-net-overview onClick={back}>
        <svg width="15" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M7 2L1 8l6 6M1 8h14" stroke="currentColor" strokeWidth="1.5" fill="none"/></svg>
        {t('network.map.overview')}
      </button>
      <h3>{title}</h3>
      <span className="net-summary">{t('network.study.graphCount',{nodes:fmtInt(wiring.nodes.length),links:fmtInt(wiring.links.length)})}
        {numberDown>0&&<em> · {t('network.map.lost',{n:fmtInt(numberDown)})}</em>}
      </span>
    </div>
    <div className="net-scroll">
      <div className="wire-chart" style={{width:layout.width,height:layout.height}} role="group" aria-label={title}>
        <CableLayer layout={layout} offline={offline} live={live} route={route} focus={focus} pins={pins}/>
        {layout.rows.map(row=><div className="wire-row" style={{top:row.top,height:row.height}} key={row.role}>
          <span>{t(`network.map.${row.role}`)}<b>{row.count}</b></span>
          {row.banks.map(bank=>{
            const groups=new Set(bank.members.flatMap(n=>[...(served.get(n.id)??[])]));
            const shared=groups.size>1&&bank.members.some(n=>(served.get(n.id)?.size??0)>1);
            const scope=shared?[...groups].map(areaName).sort().join(' / '):'';
            const title=shared?[bank.label,t('network.map.shared'),scope].join(' · '):bank.label;
            return <div key={bank.key} className="wire-bank" style={{left:bank.x,width:bank.width}}>
            <b title={title}>{bank.label}{shared&&bank.width>180&&' · '+t('network.map.shared')}{shared&&bank.width>470&&groups.size<=2&&' · '+scope}</b>
            <div style={{gridTemplateColumns:'repeat('+bank.cols+',minmax(0,1fr))'}}>
              {bank.members.map(n=>{
                const down=n.id===failed;
                const desc=[n.label,n.unit?.plane!==undefined&&t('network.map.plane',{n:n.unit.plane}),
                  n.unit?.rail!==undefined&&t('network.map.rail',{n:n.unit.rail}),down&&t('network.map.down')].filter(Boolean).join(' · ');
                return <button type="button" key={n.id} data-wire-device={row.role} title={desc} aria-label={desc}
                  aria-pressed={device.id===n.id} data-peer={peers.has(n.id)} data-down={down}
                  onMouseEnter={()=>setHover(n.id)} onMouseLeave={()=>setHover('')}
                  onFocus={()=>setHover(n.id)} onBlur={()=>setHover('')}
                  onClick={()=>{setPin(undefined);choose(n.id)}}>
                  {address(n)}
                </button>;
              })}
            </div>
          </div>})}
        </div>)}
      </div>
    </div>
    {device.unit&&<section className="wire-ports" aria-label={t('network.map.portMap')}>
      <div className="net-bar">
        <b>{device.label}</b>
        <span>{t('network.map.assigned',{n:ports.filter(([,links])=>links.length).length,total:ports.length})}</span>
        <div className="wire-key">{states.map(k=><span key={k} data-state={k}>{t(`network.map.${k}`)}</span>)}</div>
      </div>
      <div className="wire-grid" key={device.id}>
        {ports.map(([port,links])=>{
          const inScope=links.filter(l=>visible.has(l.id));
          const peer=inScope.length?nodes.get(peerId(inScope[0],device.id)):undefined;
          const state=!links.length?'unused':!peer?'outside':inScope.some(l=>offline.has(l.id))?'down':
            tierOrder.indexOf(peer.role)<tierOrder.indexOf(device.role)?'upstream':'downstream';
          const desc=links.length?links.map(label).join('\n'):port+' · '+t('network.map.unused');
          return <button type="button" key={port} data-wire-port={port} data-state={state} disabled={!links.length}
            aria-label={desc} title={desc} aria-pressed={pin?.device===device.id&&pin.port===port}
            onMouseEnter={()=>setPreview(port)} onMouseLeave={()=>setPreview('')}
            onClick={()=>setPin(pin?.device===device.id&&pin.port===port?undefined:{device:device.id,port})}>
            {port.replace(/^P/,'')}
          </button>;
        })}
      </div>
      <div className="wire-links">
        {pins?.length?pins.map(l=><button type="button" key={l.id} disabled={!visible.has(l.id)}
          onClick={()=>{setPin(undefined);choose(peerId(l,device.id))}}>{label(l)}</button>):t('network.map.pinHint')}
      </div>
    </section>}
  </div>;
}
