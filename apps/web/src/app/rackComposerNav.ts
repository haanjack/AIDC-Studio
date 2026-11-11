import {create} from 'zustand';
export const useRackComposerRequest=create<{projectId:string;catalogId:string;equipmentId?:string;nonce:number;open(projectId:string,catalogId:string,equipmentId?:string):void}>(set=>({projectId:'',catalogId:'',nonce:0,open:(projectId,catalogId,equipmentId)=>set(s=>({projectId,catalogId,equipmentId,nonce:s.nonce+1}))}));
