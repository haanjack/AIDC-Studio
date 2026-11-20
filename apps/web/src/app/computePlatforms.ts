import { isPlatformRegistered, LAYOUT_TEMPLATES, platformEligibility, type Project } from '@aidc/core';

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
