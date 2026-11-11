import {create} from 'zustand';
/** Presentation-only device identity. Floor editing continues to operate exclusively on equipment/racks. */
export const useRackDeviceFocus=create<{projectId:string;rackId:string;key:string;choose(projectId:string,rackId:string,key?:string):void}>(set=>({
 projectId:'',rackId:'',key:'',choose:(projectId,rackId,key='')=>set({projectId,rackId,key}),
}));
