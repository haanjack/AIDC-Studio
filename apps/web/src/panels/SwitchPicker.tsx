import {useState, type ReactNode} from 'react';
import {
  catalogItems, FABRIC_SPINE_SWITCH, FABRIC_SWITCH, findCatalogItem,
  type CatalogItem, type FabricTech, type Project, type ScaleOutNetwork,
} from '@aidc/core';
import {SCALE_OUT_FABRICS} from '../app/derived.ts';
import {useT} from '../i18n/index.ts';
import {SelectField,Toggle} from '../ui/controls.tsx';

export function amdHall(project:Project,hallId:string) {
  const vendors=new Set(project.equipment.filter(e=>e.hallId===hallId)
    .map(e=>findCatalogItem(e.catalogId)?.compute?.accelerator?.vendor).filter(Boolean));
  return vendors.size===1&&vendors.has('AMD');
}

/** The port count is the radix in the selected mode. A 64-cage switch
 * configured for 128 x 400G must not be offered as 128 x 800G. */
function profile(item:CatalogItem) {
  const sw=item.switch!;
  // A scheduled NCP's internal links are not additional host capacity.
  const ports=sw.netPorts&&sw.fabricPorts?'('+sw.netPorts+' + '+sw.fabricPorts+')':sw.ports;
  return ports+' × '+sw.portGbps+' Gb/s'+(sw.netPorts?'':' · '+(sw.ports*sw.portGbps/1000)+' Tb/s');
}

export function scaleOutModels(role:'leaf'|'spine',fabric?:FabricTech,rate?:number) {
  return catalogItems().filter(c=>{
    const sw=c.switch;
    if(c.category!=='switch'||!sw||(sw.role!=='any'&&sw.role!==role))return false;
    if(rate!==undefined&&sw.portGbps!==rate)return false;
    // A dedicated fabric port bank requires a scheduled fabric sizing model.
    if(sw.fabricPorts&&sw.fabric!=='drivenets-fse')return false;
    if(!fabric)return SCALE_OUT_FABRICS.includes(sw.fabric);
    return sw.fabric===fabric||sw.alternateFabrics?.includes(fabric)||c.id===FABRIC_SWITCH[fabric];
  });
}

export function selectLeaf(current:ScaleOutNetwork,switchCatalogId:string):Partial<ScaleOutNetwork> {
  const speed=findCatalogItem(switchCatalogId)?.switch?.portGbps;
  const spine=current.spineSwitchCatalogId;
  return {switchCatalogId,spineSwitchCatalogId:spine&&scaleOutModels('spine',current.fabric,speed).some(s=>s.id===spine)?spine:undefined};
}

interface Props {
  label:string;
  value:string;
  onChange:(id:string)=>void;
  models:CatalogItem[];
  amd?:boolean;
  automatic?:string;
  automaticId?:string;
  fabric?:FabricTech;
  original?:string;
  hint?:ReactNode;
}

// Filtering is local to the picker. Keep the installed choice visible
// and don't change a design or a replacement until a model is chosen.
export function SwitchPicker({label,value,onChange,models,amd,automatic,automaticId,original,fabric,hint}:Props) {
  const t=useT();
  const [portMode,setPortMode]=useState('');
  const [includeNvidia,setIncludeNvidia]=useState(false);
  const vendorChoice=amd&&models.some(c=>c.vendor==='NVIDIA')&&models.some(c=>c.vendor!=='NVIDIA');
  const choices=models.filter(c=>!vendorChoice||includeNvidia||c.vendor!=='NVIDIA')
    .sort((a,b)=>a.switch!.ports-b.switch!.ports||a.switch!.portGbps-b.switch!.portGbps);
  const modes=[...new Set(choices.map(profile))];
  const mode=modes.includes(portMode)?portMode:'';
  const filtered=mode?choices.filter(c=>profile(c)===mode):choices;
  const current=findCatalogItem(value||automaticId||'');
  const sw=current?.switch;
  const fabricOf=(c:CatalogItem)=>fabric&&(c.switch!.alternateFabrics?.includes(fabric)||c.id===FABRIC_SWITCH[fabric])?fabric:c.switch!.fabric;
  const options=filtered.map(c=>({
    value:c.id,label:c.id===original?t('network.map.identical'):c.name,
    group:profile(c)+' · '+t(`network.fabricName.${fabricOf(c)}`),
  }));
  if(value&&!options.some(o=>o.value===value)){
    options.unshift({value,label:current?.name??value,group:t('network.common.current')});
  }
  if(automatic)options.unshift({value:'',label:automatic,group:t('network.cl.auto')});
  return <div data-switch-picker>
    {modes.length>1&&<SelectField label={t('network.picker.ports',{name:label})} value={mode}
      options={[{value:'',label:t('network.picker.all')},...modes.map(m=>({value:m,label:m}))]} onChange={setPortMode}/>}
    <SelectField label={label} value={value} options={options} onChange={onChange} hint={<>
      {current&&sw&&<span data-switch-profile>{sw.asic&&sw.asic+' · '}{profile(current)} · {sw.rackUnits}U
        {sw.portsPerCage&&sw.portsPerCage>1&&' · '+t('network.picker.cages',{count:sw.ports/sw.portsPerCage,lanes:sw.portsPerCage})}
        {sw.netPorts&&sw.fabricPorts&&' · '+t('network.picker.split',{net:sw.netPorts,fabric:sw.fabricPorts})}
      </span>}{hint&&<span>{hint}</span>}
    </>}/>
    {vendorChoice&&<Toggle label={t('network.picker.nvidia')} checked={includeNvidia} onChange={setIncludeNvidia}/>}
  </div>;
}

export function SpinePicker({network,onChange}:{network:ScaleOutNetwork;onChange:(v?:string)=>void}) {
  const t=useT();
  const leaf=findCatalogItem(network.switchCatalogId)?.switch;
  const defaultId=FABRIC_SPINE_SWITCH[network.fabric];
  return <SwitchPicker label={t('network.fabric.spineSwitch')} value={network.spineSwitchCatalogId??''}
    models={scaleOutModels('spine',network.fabric,leaf?.portGbps).filter(m=>m.id!==defaultId)}
    fabric={network.fabric} automaticId={defaultId??network.switchCatalogId}
    automatic={defaultId?findCatalogItem(defaultId)?.name??defaultId:t('network.fabric.sameAsLeaf')}
    onChange={v=>onChange(v||undefined)}/>;
}
