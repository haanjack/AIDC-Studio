import type {Project} from '@aidc/core';
import type {PhysicalRackJacket} from './physicalRackJackets.ts';
import {packRackServiceFans} from './rackServiceFans.ts';
/** Preserve the CPU/storage routing policy independently from denser switch racks. */
export function packRackComputeFans(project:Project,jackets:Iterable<PhysicalRackJacket>){return packRackServiceFans(project,jackets,['cpu-rack','storage-rack','mgmt-rack']);}
