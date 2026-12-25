// Run each hall in a fresh process so its meshes and BVHs are released
// before allocating the next hall. Keep going after a failed inspection.
import {spawnSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {parseArgs} from 'node:util';
import {overheadCases} from './overhead-cases.ts';

const {values}=parseArgs({options:{out:{type:'string'},'require-supported':{type:'boolean'}}});
if(values.out)mkdirSync(values.out,{recursive:true});
const review=fileURLToPath(new URL('./cable-guide-review.mjs',import.meta.url));
const spans=[];
for(const [gpu,count] of overheadCases){
 const id=gpu+'-'+count;
 const result=spawnSync(process.execPath,['--import','tsx',review,'--gpu',gpu,'--count',String(count),'--require-clear',
  ...(values['require-supported']?['--require-supported']:[])],{encoding:'utf8',maxBuffer:64*1024*1024});
 if(result.status!==0)process.exitCode=1;
 if(result.error||!result.stdout){
  console.error(id,'inspection failed',result.error??result.signal??result.stderr);
  continue;
 }
 const report=JSON.parse(result.stdout);
 if(values.out)writeFileSync(join(values.out,id+'.json'),result.stdout);
 const pending=report.automaticSupport?.remaining.length??'unchecked';
 const stacked=report.supportReview.filter(s=>s.status==='stacked').length;
 const status=result.status!==0?'FAIL':report.supportWarnings.length||pending?'REVIEW':'PASS';
 console.log(id,status,`ends ${report.matched}/${report.expected}, pipe issues ${report.plumbing.issues.length}, roof issues ${report.covers.issues.length},`,
  `jacket pairs ${report.branchPairs+report.trayPairs}, frame hits ${report.frameHits.length}, hardware hits ${report.hardware.length}, stacked ${stacked}, runtime gaps ${pending}, mesh gaps ${report.supportWarnings.length}`);
 for(const warning of report.supportWarnings)spans.push({gpu,count,hall:report.hall,...warning});
 const longest=report.supportWarnings.sort((a,b)=>b.mm-a.mm)[0];
 if(longest)console.log('  Longest span to inspect',longest.part,longest.mm+' mm',longest.at);
 if(result.status!==0&&!values.out)console.error('  Inspect with npm run quality:cable-guides -- --gpu',gpu,'--count',count,'--require-clear');
}

if(values.out){
 const rows=spans.sort((a,b)=>b.mm-a.mm).map(({gpu,count,hall,part,mm,at})=>
  [gpu,count,hall,part,mm,at.x.toFixed(4),at.y.toFixed(4),at.z.toFixed(4)].join(','));
 writeFileSync(join(values.out,'support-review.csv'),
  ['gpu,count,hall,run,span_mm,start_x_m,start_y_m,start_height_m',...rows].join('\n')+'\n');
}
