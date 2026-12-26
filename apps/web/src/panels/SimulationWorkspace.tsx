import { useEffect, useState } from 'react';
import {PowerSimulationPanel} from './PowerPanel.tsx';
import {SIMULATION_KINDS,useSimulationNav,type PowerStudy} from '../app/simulationNav.ts';
import {useI18n} from '../i18n/index.ts';
import {PanelTabs} from '../ui/PanelTabs.tsx';
import {WorkloadPanel} from './WorkloadPanel.tsx';
import {NetworkPanel} from './NetworkPanel.tsx';
import {CoolingPanel} from './CoolingPanel.tsx';
import {HydraulicsPanel} from './HydraulicsPanel.tsx';
import {EnergyWorkspace} from './EnergyWorkspace.tsx';
import {OperationsWorkspace} from './OperationsWorkspace.tsx';
import {MaintenanceRehearsal} from './MaintenanceRehearsal.tsx';
export function SimulationWorkspace(){const {kind,setKind}=useSimulationNav(),{t}=useI18n();return <div data-simulation-workspace data-simulation-kind={kind}>{!['workload','energy','hydraulics'].includes(kind)&&<p className="task-help">{t('workflow.sim.intro')}</p>}<PanelTabs headerClassName="workspace-sticky-header simulation-workspace-nav" label={t('workflow.sim.title')} value={kind} options={SIMULATION_KINDS.map(value=>({value,label:t(`workflow.sim.${value}`)}))} onChange={v=>setKind(v as typeof kind)}><div key={kind}>{kind==='workload'?<WorkloadPanel mode="simulation"/>:kind==='network'?<NetworkPanel mode="simulation"/>:kind==='cfd'?<CoolingPanel mode="cfd"/>:kind==='hydraulics'?<HydraulicsPanel/>:kind==='energy'?<EnergyWorkspace/>:<PowerOperationStudies/>}</div></PanelTabs></div>;}

function PowerOperationStudies() {
  const request = useSimulationNav(s => s.powerStudyRequest);
  const [study, setStudy] = useState<PowerStudy>(request ?? 'circuit');
  useEffect(() => {
    if (!request) return;
    setStudy(request);
    useSimulationNav.setState({ powerStudyRequest: null });
  }, [request]);
  const { t } = useI18n();
  const tabs: { value: PowerStudy; label: string }[] = [
    { value: 'circuit', label: t('workflow.sim.circuit') },
    { value: 'time', label: t('workflow.sim.time') },
    { value: 'maintenance', label: t('maintenance.title') },
  ];
  return <PanelTabs label={t('workflow.sim.operations')} value={study} options={tabs} onChange={value => setStudy(value as PowerStudy)}>
    {study === 'circuit' ? <PowerSimulationPanel /> : study === 'time' ? <OperationsWorkspace /> : <MaintenanceRehearsal />}
  </PanelTabs>;
}
