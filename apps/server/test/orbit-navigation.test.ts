import {it,expect} from 'vitest';
import {orbitYawPosition} from '../../web/src/viewer/orbitNavigation.ts';
it('turns in opposite directions around an arbitrary target while preserving height and radius',()=>{
 const target={x:12,y:2,z:-8},position={x:22,y:10,z:-8};
 const q=orbitYawPosition(position,target,Math.PI/2),e=orbitYawPosition(position,target,-Math.PI/2);
 expect(q.x).toBeCloseTo(12);expect(q.z).toBeCloseTo(-18);expect(e.z).toBeCloseTo(2);expect(q.y).toBe(10);
 const back=orbitYawPosition(q,target,-Math.PI/2);expect(back.x).toBeCloseTo(position.x);expect(back.z).toBeCloseTo(position.z);
});
