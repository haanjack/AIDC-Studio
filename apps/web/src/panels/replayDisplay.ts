import type {NetworkTrafficTimePoint} from '@aidc/core';

// Only the displayed samples are averaged. The replay clock, faults and capacity use
// the current second. Never average across a rewind or borrow future samples.
export function displayWindow(time:number,speed:number,playing:boolean) {
  if(!playing||speed<5)return {start:time,end:time};
  const stride=Math.floor(speed/2);
  const end=time-time%stride;
  return {start:Math.max(0,end-speed+1),end};
}

export function displayTraffic(trace:NetworkTrafficTimePoint[],start:number,end:number) {
  if(start===end)return trace[end];
  const point:NetworkTrafficTimePoint={t:end,scaleUpGBps:0,leafGBps:0,spineGBps:0,coreGBps:0,
    scaleUpUtilization:0,leafUtilization:0,spineUtilization:0,coreUtilization:0};
  const count=end-start+1;
  for(let i=start;i<=end;i++) {
    const sample=trace[i];
    for(const tier of ['scaleUp','leaf','spine','core'] as const) {
      point[`${tier}GBps`]+=sample[`${tier}GBps`]/count;
      point[`${tier}Utilization`]+=sample[`${tier}Utilization`]/count;
    }
  }
  return point;
}
