import {findCatalogItem,scalableUnitMembership,type EquipmentInstance} from '@aidc/core';
import {useApp} from '../store/appStore.ts';
import {useI18n} from '../i18n/index.ts';
export function LayoutEquipmentTree(){
 const {project,hallId,selection,select,setPanelWide,setEditMode,view2d}=useApp(),{t}=useI18n(),groups=new Map<string,EquipmentInstance[]>(),hall=project.halls.find(h=>h.id===hallId);
 const names=new Map(project.scalableUnits?.map(plan=>[plan.id,plan.name]));
 for(const e of project.equipment.filter(e=>e.hallId===hallId)){
  const unit=scalableUnitMembership(e);
  const key=unit?`${names.get(unit.definition)??unit.definition} · ${unit.instance}`:e.rowId??t('workflow.layout.unassigned');
  groups.set(key,[...(groups.get(key)??[]),e]);
 }
 return <section data-equipment-tree><h3>{t('workflow.layout.structure')} · {hall?.name}</h3><p className="hint">{t('workflow.layout.manualHint')}</p>{[...groups].map(([group,items])=><details key={group} className="layout-equipment-group"><summary>{group} · {items.length}</summary><ul>{items.map(e=><li key={e.id}><button className={`btn ghost sm ${selection.includes(e.id)?'active':''}`} data-ro-allow onClick={()=>{select(e.id);setPanelWide(false);view2d.open({mode:'plan',hallId});}}>{e.tag} · {findCatalogItem(e.catalogId)?.name??e.catalogId}</button><span className="hint">{e.position.x.toFixed(1)}, {e.position.y.toFixed(1)} m</span></li>)}</ul></details>)}<button className="btn" disabled={!selection.length} onClick={()=>{setPanelWide(false);view2d.open({mode:'plan',hallId});setEditMode(true);}}>{t('workflow.layout.manual')}</button></section>;
}
