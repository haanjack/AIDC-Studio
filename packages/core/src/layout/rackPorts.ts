/** Generic front-panel port bank shared by the 3D chassis and cable terminations.
 * Numbered switch ports keep their physical position even when unused ports have no cable.
 * This is a planning layout, not a manufacturer panel drawing.
 */
export function rackPortLayout(widthM:number,heightM:number,names:string[],port:string,declaredPorts?:number,maxColumns=24){
 const sorted=[...new Set(names)].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
 const numbered=/(?:^|:)P(\d+)$/.exec(port),number=numbered?Number(numbered[1]):0;
 const useBank=!!declaredPorts&&number>0&&number<=declaredPorts;
 const count=Math.max(1,useBank?declaredPorts!:sorted.length),index=useBank?number-1:Math.max(0,sorted.indexOf(port));
 const columns=Math.min(maxColumns,count),rows=Math.ceil(count/columns),pitchY=Math.min(.018,heightM*.55/Math.max(1,rows-1));
 return {index,count,columns,rows,x:((index%columns)/Math.max(1,columns-1)-.5)*widthM*.84,z:(Math.floor(index/columns)-(rows-1)/2)*pitchY};
}
