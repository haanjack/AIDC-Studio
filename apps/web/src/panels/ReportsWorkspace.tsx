import {ScalableUnitReports} from './ScalableUnitReports.tsx';
import {useEffect,useState} from 'react';
import {PanelTabs} from '../ui/PanelTabs.tsx';
import {CostPanel} from './CostPanel.tsx';
import {CableWorkspace} from './CableWorkspace.tsx';
import {useT} from '../i18n/index.ts';
import {useReportsNav,type ReportsTab} from '../app/reportsNav.ts';
export function ReportsWorkspace(){
 // the tab is local (user choice persists while the page stays open) but follows external deep links such as "Inspect / edit connection"
 const requested=useReportsNav(s=>s.tab),request=useReportsNav(s=>s.request),[tab,setTabState]=useState<ReportsTab>(requested),t=useT();
 useEffect(()=>{setTabState(requested);},[request,requested]);
 const setTab=(value:string)=>{const next=value as ReportsTab;setTabState(next);useReportsNav.getState().setTab(next);};
 return <PanelTabs label={t('workflow.reports.title')} value={tab} options={[{value:'cost',label:t('shell.nav.cost')},{value:'cables',label:t('workflow.reports.cables')},{value:'su',label:t('workflow.integration.su.reports')}]} onChange={setTab}>{tab==='cost'?<CostPanel/>:tab==='cables'?<CableWorkspace/>:<ScalableUnitReports/>}</PanelTabs>;
}
