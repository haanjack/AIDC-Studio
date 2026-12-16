import {useEffect,useRef} from 'react';
import type {LiveTraffic} from './NetworkReplay.tsx';

type Load=LiveTraffic['frame']['leaf'];

// Keep the path and dash phase alive across idle samples. Changing the CSS
// animation duration directly would cause a jump partway through each cycle.
export function TrafficStroke({d,load,live,wire=false}:{d:string;load:Load;live:LiveTraffic;wire?:boolean}) {
  const ref=useRef<SVGPathElement>(null);
  const active=!live.stalled&&load.demand>0;
  const intensity=Math.sqrt(Math.min(1,Math.max(0,load.projected??load.utilization)));
  const speed=.45+.75*intensity;
  useEffect(()=>{
    const motion=ref.current?.getAnimations?.().find(a=>'animationName' in a&&a.animationName==='net-activity');
    motion?.updatePlaybackRate(speed);
  },[speed]);
  return <path ref={ref} d={d} fill="none" strokeLinecap="round"
    className={wire?'net-flow wire-flow':'net-flow'}
    style={{opacity:active ? .45+.5*intensity : 0,animationPlayState:live.playing?'running':'paused'}}/>;
}
