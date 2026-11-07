import {compareCapacityCandidates,type Project} from '@aidc/core';
self.onmessage=(event:MessageEvent<{project:Project}>)=>{
  try {
    const candidates=compareCapacityCandidates(event.data.project,progress=>self.postMessage({progress}));
    self.postMessage({candidates});
  } catch(error){self.postMessage({error:error instanceof Error?error.message:'planning-candidates'});}
};
