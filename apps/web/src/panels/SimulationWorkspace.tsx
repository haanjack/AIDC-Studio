import {useState} from 'react';
import {PowerSimulationPanel} from './PowerPanel.tsx';
import {useSimulationNav} from '../app/simulationNav.ts';
import {useI18n} from '../i18n/index.ts';
import {PanelTabs} from '../ui/PanelTabs.tsx';
import {WorkloadPanel} from './WorkloadPanel.tsx';
import {NetworkPanel} from './NetworkPanel.tsx';
import {CoolingPanel} from './CoolingPanel.tsx';
import {HydraulicsPanel} from './HydraulicsPanel.tsx';
import {EnergyWorkspace} from './EnergyWorkspace.tsx';
import {OperationsWorkspace} from './OperationsWorkspace.tsx';
import {MaintenanceRehearsal} from './MaintenanceRehearsal.tsx';
export function SimulationWorkspace(){const {kind,setKind}=useSimulationNav(),{t}=useI18n();return <div data-simulation-workspace data-simulation-kind={kind}>{kind!=='workload'&&<p className="task-help">{t('workflow.sim.intro')}</p>}<PanelTabs headerClassName="workspace-sticky-header simulation-workspace-nav" label={t('workflow.sim.title')} value={kind} options={(['workload','energy','network','hydraulics','cfd','operations'] as const).map(value=>({value,label:t(`workflow.sim.${value}`)}))} onChange={v=>setKind(v as typeof kind)}><div key={kind}>{kind==='workload'?<WorkloadPanel mode="simulation"/>:kind==='network'?<NetworkPanel mode="simulation"/>:kind==='cfd'?<CoolingPanel mode="cfd"/>:kind==='hydraulics'?<HydraulicsPanel/>:kind==='energy'?<EnergyWorkspace/>:<PowerOperationStudies/>}</div></PanelTabs></div>;}

function PowerOperationStudies() {
  const [tab, setTab] = useState('circuit');
  const { t } = useI18n();
  const tabs = [
    { value: 'circuit', label: t('workflow.sim.circuit') },
    { value: 'time', label: t('workflow.sim.time') },
    { value: 'maintenance', label: t('maintenance.title') },
  ];
  return <PanelTabs label={t('workflow.sim.operations')} value={tab} options={tabs} onChange={setTab}>
    {tab === 'circuit' ? <PowerSimulationPanel /> : tab === 'time' ? <OperationsWorkspace /> : <MaintenanceRehearsal />}
  </PanelTabs>;
}
