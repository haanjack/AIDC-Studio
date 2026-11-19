import {create} from 'zustand';
export const useWorkloadNav=create<{projectId:string;selectedId:string;choose:(projectId:string,selectedId:string)=>void}>(set=>({projectId:'',selectedId:'',choose:(projectId,selectedId)=>set({projectId,selectedId})}));
