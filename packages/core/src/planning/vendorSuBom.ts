export interface VendorSuMatch {kind:'equipment'|'server'|'switch'|'cable'|'optic';modelId:string;role?:string;fabricKey?:string;plane?:number}

export interface VendorSuBom {
  schema:'aidc.su-bom/1';
  title:string;
  referenceUrl:string;
  /** Quantity basis for every line. Shared quantities remain at the stated system size. */
  unitsInReference:number;
  items:{sku:string;name:string;quantity:number;scope:'per-su'|'shared'|'whole-reference';fabric?:string;match?:VendorSuMatch}[];
}

export function validateVendorSuBom(value:unknown):VendorSuBom {
  const bom=value as VendorSuBom;
  const nonEmpty=(s:unknown,max:number):s is string=>typeof s==='string'&&!!s.trim()&&s.length<=max;
  if(!bom||bom.schema!=='aidc.su-bom/1'||!nonEmpty(bom.title,160)||!nonEmpty(bom.referenceUrl,1000)||!/^https?:\/\/[^\s]+$/i.test(bom.referenceUrl)
    ||!Number.isInteger(bom.unitsInReference)||bom.unitsInReference<1||bom.unitsInReference>100000
    ||!Array.isArray(bom.items)||!bom.items.length||bom.items.length>2000)throw Error('su-vendor-bom');
  const items=bom.items.map(item=>{
    if(!item||!nonEmpty(item.sku,160)||!nonEmpty(item.name,240)||!Number.isInteger(item.quantity)||item.quantity<1||item.quantity>100000000
      ||!['per-su','shared','whole-reference'].includes(item.scope)||item.fabric!==undefined&&!nonEmpty(item.fabric,80))throw Error('su-vendor-bom');
    const {sku,name,quantity,scope,fabric,match}=item;
    if(match&&(!['equipment','server','switch','cable','optic'].includes(match.kind)||!nonEmpty(match.modelId,160)
      ||match.role!==undefined&&!nonEmpty(match.role,80)||match.fabricKey!==undefined&&!nonEmpty(match.fabricKey,80)
      ||match.plane!==undefined&&(!Number.isInteger(match.plane)||match.plane<1)))throw Error('su-vendor-bom');
    return {sku,name,quantity,scope,...(fabric?{fabric}:{}),...(match?{match:{kind:match.kind,modelId:match.modelId,role:match.role,fabricKey:match.fabricKey,plane:match.plane}}:{})};
  });
  return {schema:'aidc.su-bom/1',title:bom.title,referenceUrl:bom.referenceUrl,unitsInReference:bom.unitsInReference,items};
}

export const DGX_B300_PUBLIC_ONE_SU:VendorSuBom = {
  schema:'aidc.su-bom/1',
  title:'DGX B300 XDR/AC · Figure 2 and Table 3',
  referenceUrl:'https://docs.nvidia.com/dgx-superpod/reference-architecture/scalable-infrastructure-b300-xdr/latest/dgx-superpod-architecture.html',
  unitsInReference:1,
  items:[
    {sku:'DGXB300-AC',name:'DGX B300 compute server',quantity:72,scope:'per-su',match:{kind:'server',modelId:'nvidia-dgx-b300-node'}},
    {sku:'NVIDPD13',name:'19-inch AC compute rack or equivalent',quantity:18,scope:'per-su',match:{kind:'equipment',modelId:'nvidia-dgx-b300-4x'}},
    {sku:'PX3-5091R-P1Q2R1A5',name:'Compute rack PDU or equivalent',quantity:54,scope:'per-su'},
    {sku:'920-9B36F-00RX-8S0',name:'Q3400-RA leaf',quantity:8,scope:'per-su',fabric:'compute',match:{kind:'switch',modelId:'nvidia-q3400',role:'leaf',fabricKey:'scale-out'}},
    {sku:'920-9B36F-00RX-8S0',name:'Q3400-RA spine',quantity:4,scope:'shared',fabric:'compute'},
    {sku:'980-9I570-00N030',name:'Compute server to leaf link',quantity:576,scope:'per-su',fabric:'compute'},
    {sku:'980-9I570-00N030',name:'Compute leaf to spine link',quantity:576,scope:'whole-reference',fabric:'compute'},
  ],
};

export function usesEnterpriseLeafPairs(switchId: string, planes: number, lanes: number, local: boolean, oversubscription: number) {
  return switchId === 'nvidia-sn5600-128x400' && planes === 2 && lanes === 2 && !local && oversubscription === 1;
}

// NVIDIA XDR SuperPOD Table 3 specifies extra spines at larger scales.
export function referenceSpineCount(design: 'dgx-b300' | 'gb300-superpod' | undefined, endpoints: number, switchId: string): number {
  if (!design || switchId !== 'nvidia-q3400') return 0;
  const byUnits: Record<number, number> = { 1: 4, 2: 8, 4: 18, 8: 36 };
  if (design === 'gb300-superpod') byUnits[16] = 72;
  return byUnits[endpoints / 576] ?? 0;
}

export function b300ReferenceBom(units: number): VendorSuBom {
  const spines = referenceSpineCount('dgx-b300', units * 576, 'nvidia-q3400');
  if (!spines || units === 1) return DGX_B300_PUBLIC_ONE_SU;
  return {
    ...DGX_B300_PUBLIC_ONE_SU, unitsInReference: units,
    items: DGX_B300_PUBLIC_ONE_SU.items.map(item => {
      if (item.name === 'Q3400-RA spine') return {
        ...item, scope: 'whole-reference', quantity: spines,
        match: {kind: 'switch', modelId: 'nvidia-q3400', role: 'spine', fabricKey: 'scale-out'},
      };
      if (item.scope === 'whole-reference') return {...item, quantity: item.quantity * units};
      return item;
    }),
  };
}

/** The GB300 rack-scale guide has a distinct quantity table from DGX B300 AC. */
export function gb300ReferenceBom(units:number):VendorSuBom | undefined {
 const spines = units >= 2 && referenceSpineCount('gb300-superpod', units * 576, 'nvidia-q3400');
 if(!spines)return undefined;
 return {
  schema:'aidc.su-bom/1',title:'DGX GB300 SuperPOD · Table 3',referenceUrl:'https://docs.nvidia.com/pdf/dgx-spod-gb300-ra.pdf',unitsInReference:units,
  items:[
   {sku:'DGX GB300 NVL72',name:'Compute rack',quantity:8,scope:'per-su',match:{kind:'equipment',modelId:'nvidia-gb300-nvl72'}},
   {sku:'Q3400-RD',name:'Compute leaf',quantity:8,scope:'per-su',fabric:'compute',match:{kind:'switch',modelId:'nvidia-q3400',role:'leaf',fabricKey:'scale-out'}},
   {sku:'Q3400-RD',name:'Compute spine',quantity:spines,scope:'whole-reference',fabric:'compute',match:{kind:'switch',modelId:'nvidia-q3400',role:'spine',fabricKey:'scale-out'}},
  ],
 };
}
