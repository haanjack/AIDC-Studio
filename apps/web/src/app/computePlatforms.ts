import { MI355X_DLC_DEFAULT_RACK, NPU_NODES, NPU_RACKS, findCatalogItem, findGpuReferenceForRack, type CatalogItem, type ScalableUnitPlan, isPlatformRegistered, LAYOUT_TEMPLATES, platformEligibility, type Project } from '@aidc/core';

export function computePlacementTemplates(platformId: string, project: Project) {
  return LAYOUT_TEMPLATES.filter(template => {
    if (template.referenceUnit && !template.referenceUnit.platformIds.includes(platformId)) return false;
    if (template.group === 'custom') return true;
    const eligibility = platformEligibility(template.id, 'primary', platformId, project.standards);
    return eligibility?.eligible ?? isPlatformRegistered(template.id, 'primary', platformId, { project });
  });
}

export function computePlacementTemplate(platformId: string, currentId: string, project: Project) {
  const candidates = computePlacementTemplates(platformId, project);
  const registered = candidates.filter(template => isPlatformRegistered(template.id, 'primary', platformId, { project }));
  const templates = registered.length ? registered : candidates;
  return templates.find(template => template.id === currentId)
    ?? templates.find(template => template.computeSlots[0]?.defaultPlatform === platformId)
    ?? templates.find(template => template.group === 'standard')
    ?? templates[0];
}

export const concept = 'concept';
const nonGpuRacks = new Set([...NPU_RACKS, 'nvidia-groq3-lpx']);
const nonGpuNodes = new Set(NPU_NODES.map(node => node.id));

export function gpuLabel(item: CatalogItem) {
  const model = item.compute?.gpuModel.trim() || item.name;
  const inst = model.match(/\bMI\d{3}[A-Z]?\b/i);
  if (inst) return `AMD Instinct ${inst[0].toUpperCase()}`;
  const nvidia = model.match(/\b(?:G?(B[23]00)|([AH]\d{3}))\b/i);
  if (nvidia) return `NVIDIA ${(nvidia[1] ?? nvidia[2]).toUpperCase()}`;
  return model === 'Rubin' ? 'NVIDIA Rubin' : model;
}

export function manufacturer(item: CatalogItem) {
  const vendor = item.vendor.trim();
  return !vendor || /\b(?:generic|oem)\b/i.test(vendor) ? concept : vendor;
}

export function preferred(items: CatalogItem[]) {
  return items.find(item => item.id === MI355X_DLC_DEFAULT_RACK)
    ?? items.find(item => item.id === 'nvidia-dgx-b300-4x')
    ?? items[0];
}

export function gpuRacks(items: CatalogItem[], value: string) {
  return items.filter(item => item.category === 'gpu-rack' && item.meta?.placeable !== false
    && (item.id === value || !(nonGpuRacks.has(item.id) || nonGpuNodes.has(String(item.meta?.node ?? '')))));
}

export function gpuChoice(racks: CatalogItem[], company: string, nextGpu: string) {
  const matching = racks.filter(item => gpuLabel(item) === nextGpu);
  const sameCompany = matching.filter(item => manufacturer(item) === company);
  const concepts = matching.filter(item => manufacturer(item) === concept);
  return preferred(sameCompany) ?? preferred(concepts) ?? preferred(matching);
}

export function selectSuPlatform(project: Project, plan: ScalableUnitPlan, id: string): ScalableUnitPlan {
  if (id === plan.platformId) return plan;
  const template=computePlacementTemplate(id,plan.templateId,project);
  const preferAmd=findCatalogItem(id)?.compute?.accelerator?.vendor==='AMD'&&findCatalogItem(plan.network.switchCatalogId)?.vendor==='NVIDIA';
  const reference=project.network.scaleOut.accessPlacement==='reference'||preferAmd?findGpuReferenceForRack(id):undefined;
  if (template) return {...plan,platformId:id,templateId:template.id,vendorBom:undefined,
   ...(reference?{network:{switchCatalogId:reference.scaleOutSwitchId,topology:'rail-optimized'}}:
     preferAmd?{network:{...plan.network,switchCatalogId:'generic-roce-400'}}:{})};
  return plan;
}
