import {ScalableUnitReports} from './ScalableUnitReports.tsx';
import {useState} from 'react';
import {PanelTabs} from '../ui/PanelTabs.tsx';
import {CostPanel} from './CostPanel.tsx';
import {CableWorkspace} from './CableWorkspace.tsx';
import {useT} from '../i18n/index.ts';
export function ReportsWorkspace(){const [tab,setTab]=useState('cost'),t=useT();return <PanelTabs label={t('workflow.reports.title')} value={tab} options={[{value:'cost',label:t('shell.nav.cost')},{value:'cables',label:t('workflow.reports.cables')},{value:'su',label:t('workflow.integration.su.reports')}]} onChange={setTab}>{tab==='cost'?<CostPanel/>:tab==='cables'?<CableWorkspace/>:<ScalableUnitReports/>}</PanelTabs>;}
