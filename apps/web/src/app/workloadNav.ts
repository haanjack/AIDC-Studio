import {create} from 'zustand';
export const useWorkloadNav=create<{
 projectId:string;selectedId:string;editConditions:boolean;
 choose:(projectId:string,selectedId:string)=>void;
 openEditor:(projectId:string,selectedId:string)=>void;
 clearEditorRequest:()=>void;
}>(set=>({
 projectId:'',selectedId:'',editConditions:false,
 choose:(projectId,selectedId)=>set({projectId,selectedId,editConditions:false}),
 openEditor:(projectId,selectedId)=>set({projectId,selectedId,editConditions:true}),
 clearEditorRequest:()=>set({editConditions:false}),
}));
