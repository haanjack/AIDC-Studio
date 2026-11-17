import {expect,it} from 'vitest';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import JSZip from 'jszip';
// @ts-expect-error Release tooling is plain JavaScript.
import {makeZip} from '../../../tools/release/archive.mjs';

it('round trips empty and binary files through an independent ZIP reader with CRC verification',async()=>{
  const temporary=await mkdtemp(join(tmpdir(),'aidc-archive-'));
  try {
    const source=join(temporary,'source'),archive=join(temporary,'release.zip');
    await mkdir(source);
    const files={'empty.txt':Buffer.alloc(0),'케이블.bin':Buffer.from([0,255,128,10,13,0])};
    for(const [name,bytes] of Object.entries(files))await writeFile(join(source,name),bytes);
    makeZip(source,archive,'AIDC Studio');
    const zip=await JSZip.loadAsync(await readFile(archive),{checkCRC32:true});
    for(const [name,bytes] of Object.entries(files))expect(await zip.file('AIDC Studio/'+name)!.async('nodebuffer')).toEqual(bytes);
  } finally {await rm(temporary,{recursive:true,force:true});}
});
