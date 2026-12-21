import type {Project} from '@aidc/core';
import type {PhysicalRackJacket} from './physicalRackJackets.ts';
import {packRackDensePassages} from './rackDensePassages.ts';
/** Preserve the CPU/storage routing policy independently from denser switch racks. */
export function packRackComputePassages(project:Project,jackets:Iterable<PhysicalRackJacket>){return packRackDensePassages(project,jackets,['cpu-rack','storage-rack','mgmt-rack']);}
