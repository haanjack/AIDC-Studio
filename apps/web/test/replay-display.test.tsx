import {expect,it} from 'vitest';
import {displayWindow,displayTraffic} from '../src/panels/replayDisplay.ts';

it('averages every simulated second, including bursts skipped by 30× playback',()=>{
  const trace=Array.from({length:36},(_,t)=>({
    t,scaleUpGBps:0,leafGBps:t===19?120:0,spineGBps:t===31?60:0,coreGBps:0,
    scaleUpUtilization:0,leafUtilization:t===19?1.5:0,spineUtilization:0,coreUtilization:0,
  }));
  const window=displayWindow(34,30,true);
  expect(window).toEqual({start:1,end:30});
  expect(displayWindow(44,30,true)).toEqual(window);
  expect(displayTraffic(trace,window.start,window.end)).toMatchObject({
    leafGBps:4,leafUtilization:.05,spineGBps:0,
  });
  expect(trace[19].leafGBps).toBe(120);
  expect(displayWindow(34,30,false)).toEqual({start:34,end:34});
  expect(displayWindow(3,1,true)).toEqual({start:3,end:3});
  expect(displayWindow(0,30,true)).toEqual({start:0,end:0});
  expect(displayTraffic(trace,19,19)).toBe(trace[19]);
});
