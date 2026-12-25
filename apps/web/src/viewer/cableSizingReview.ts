import {buildHallPrims,resolveCatalog,withCatalog,type Project,type ProjectAnalysis} from '@aidc/core';
import {trayCableRoutePaths} from './trayCableRouting.ts';

/** Reuse the renderer's registered routing evidence, including segment fractions. */
export function cableSizingRoutes(project:Project,analysis:ProjectAnalysis,hallId:string) {
  const hall=project.halls.find(h=>h.id===hallId);
  if(!hall)return [];
  return withCatalog(resolveCatalog(project),()=>{
    const scene=buildHallPrims(project,analysis,{hallId,detail:'pod'});
    return trayCableRoutePaths(hall,project.equipment,
      analysis.network.cableRuns.filter(run=>run.fromId!==run.toId),project.trays,
      {allEquipment:project.equipment,trunkSleeves:analysis.network.penetrations,containments:project.containments},scene.pipes,scene.prims,undefined,project.cablePlanning?.diameterMmByType).paths;
  });
}
