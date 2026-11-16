import {EIA_RENDER_INTERFACE,type CatalogItem} from '@aidc/core';
/** Generic EIA service space, measured clear of the nominal 482.6 mm panel,
 * side shell and roof folds. This is not an OEM cabinet/cable rating. */
export function networkServiceBand(item:CatalogItem){
 if(item.category!=='network-rack'||item.formFactor?.rack!=='eia-310-19')return undefined;
 const nominal=EIA_RENDER_INTERFACE,outerMetal=Math.max(nominal.panelWidthM/2,nominal.openingM/2+nominal.railWidthM+Math.max(nominal.railReturnM,nominal.railTabOffsetM));
 const minX=outerMetal+.001,maxX=item.dims.w/2-.014-.001,widthM=maxX-minX,roofPlateWidthM=.470;
 if(![minX,maxX,item.dims.d,item.dims.h].every(Number.isFinite)||widthM<.012||item.dims.d<.4||item.dims.h<.2)return undefined;
 return {profile:'elliptic-source-grid/1' as const,minX,maxX,widthM,roofPlateWidthM,scope:'Generic internal side grid and open roof entries; no upstream harness or manufacturer bend/support certification.'};
}
