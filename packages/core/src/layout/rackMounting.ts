import type {CatalogItem} from '../model/types.ts';
export const EIA_RENDER_INTERFACE={openingM:.450,panelWidthM:.4826,holeSpacingM:.4651,railWidthM:.022,sheetM:.002,railReturnM:.0015,railTabOffsetM:.002} as const;

/** Nominal original 19-inch rendering interface, informed by RackSolutions
 * Model 119 and Dell's repeating-U drawing. Not an OEM rail/load certificate. */
export function rackMountingProfile(item:CatalogItem,frame:{pitchM:number;baseM:number;heightM:number;fitsHeight:boolean},units:number){
 if(item.formFactor?.rack!=='eia-310-19')return undefined;
 const {openingM,panelWidthM,holeSpacingM,railWidthM,sheetM}=EIA_RENDER_INTERFACE;
 const railCenterX=openingM/2+railWidthM/2,deckTopM=Math.max(.003,Math.min(.041,frame.baseM-.002));
 const reasons:string[]=[];
 if(Math.abs(frame.pitchM-.04445)>1e-8)reasons.push('unit-pitch');
 if(!frame.fitsHeight)reasons.push('rack-height');
 if(railCenterX+railWidthM/2+.004>item.dims.w/2-.014)reasons.push('cabinet-width');
 if(frame.baseM<.010||item.dims.h-.0095<frame.baseM+frame.heightM)reasons.push('vertical-margin');
 const frontM=item.dims.d/2-.19,rearM=-item.dims.d/2+.11;
 if(frontM-rearM<.15)reasons.push('mounting-depth');
 return {schema:'aidc.rack-mounting/1' as const,kind:'eia-310-19' as const,basis:'nominal-render-interface' as const,openingM,panelWidthM,holeSpacingM,railWidthM,railCenterX,sheetM,squareHoleM:.0095,frontM,rearM,deckTopM,railMinM:deckTopM,railMaxM:item.dims.h-.0095,unitBaseM:frame.baseM,pitchM:frame.pitchM,units,holeOffsetsM:[.00635,.022225,.0381],fits:reasons.length===0,reasons,
  scope:'Original estimated mounting/slide geometry. Nominal dimensions; no OEM compatibility, load rating, equipment inventory or CFD boundary.'};
}
export type RackMountingProfile=NonNullable<ReturnType<typeof rackMountingProfile>>;

/** Keep the declared planning/port envelope intact. Only generic render bodies
 * distinguish their narrower shell from the front panel; known components are
 * retained and explicitly fail if the declared width cannot fit this interface. */
export function rackDeviceMounting(profile:RackMountingProfile,device:{widthM:number;depthBasis:'generic'|'catalog'|'helios-interface-estimate';frontM:number;heightM:number;genericBodyEstimate:boolean}){
 const generic=device.depthBasis==='generic'&&device.genericBodyEstimate,bodyWidthM=generic?Math.min(device.widthM,.445):device.widthM;
 const frontPanelWidthM=generic?Math.min(device.widthM,profile.panelWidthM):device.widthM;
 const reasons=[...profile.reasons];
 if(bodyWidthM>profile.openingM-.002)reasons.push('body-width');
 if(frontPanelWidthM>profile.panelWidthM+1e-8)reasons.push('panel-width');
 if(Math.abs(device.frontM-profile.frontM)>.003)reasons.push('front-datum');
 const fits=reasons.length===0;
 const boltYs=device.heightM>profile.pitchM*1.5?[-(device.heightM-profile.pitchM)/2,(device.heightM-profile.pitchM)/2]:[0];
 return {kind:profile.kind,basis:'nominal-render-interface' as const,bodyWidthM:fits?bodyWidthM:device.widthM,faceWidthM:fits?bodyWidthM:device.widthM,frontPanelWidthM:fits?profile.panelWidthM:device.widthM,bodyWidthBasis:!fits?'declared-envelope-on-failure' as const:generic?'generic-shell-estimate' as const:'catalog-envelope-retained' as const,panelSpanM:profile.panelWidthM,holeX:profile.holeSpacingM/2,earInnerX:Math.min(bodyWidthM/2-.004,profile.holeSpacingM/2-.008),boltYs,pitchM:profile.pitchM,frontM:profile.frontM,rearM:profile.rearM,fits,reasons};
}
