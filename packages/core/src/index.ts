export * from './model/types.ts';
export * from './model/projectFile.ts';
export * from './releaseInfo.ts';
export * from './planning/designComparison.ts';
export * from './model/geometry.ts';

export * from './model/equipmentTags.ts';
export * from './catalog/catalog.ts';
export * from './catalog/registry.ts';
// stream A (P1): standards registry / profile, id + enum aliases, stored-project upgrade
export * from './standards/index.ts';
export * from './catalog/aliases.ts';
export * from './model/upgrade.ts';
export * from './catalog/seeds/index.ts';
export * from './catalog/dataChanges.ts'; // stream B (P2): intentional catalog value changes with a one-time notice
export * from './standards/data/facility-types.ts'; // stream B (P2): facility assessment thresholds as data
export * from './catalog/compose.ts';
export * from './catalog/rackConfiguration.ts';
export * from './layout/estimates.ts';
export * from './layout/generate.ts';
export * from './layout/reference.ts';
export * from './layout/rows.ts';
export * from './layout/geometry3d.ts'; // finish v2 2차 (D1): partitions, cable-run paths
export * from './layout/trayRouting.ts';
export * from './engines/powerGeometry.ts'; // finish v2 2차 (D1): feeder routing + sleeves
export * from './layout/trunkSleeves.ts'; // finish v2 2차 (D5): inter-hall trunk sleeve positions
export * from './layout/wallAudit.ts'; // finish v2 2차 (D1): wall-piercing / clash audit
export * from './engines/interHall.ts'; // finish v2 2차 (D5): trunk pathways + network-side sleeves
export * from './layout/fit.ts';
export * from './layout/templates/index.ts';
export * from './layout/templates/eligibility.ts'; // stream D (P4): slot eligibility by declared standards, draft visibility, sidecar sizing
export * from './layout/samples/index.ts'; // stream D (P4): vendor sample projects ("NVIDIA reference")
export * from './layout/samples/gpuExamples.ts';
export * from './layout/samples/heliosPerimeter.ts';
export { MI355X_DLC_DEFAULT_RACK } from './layout/samples/platforms.ts';
export * from './engines/index.ts';
export * from './engines/trainingBandwidth.ts';
export * from './engines/storage.ts';
export * from './engines/storageScenario.ts';
// Power-budget solver: exported HERE and never from engines/index.ts — it imports layout/autosize.ts,
// and layout already imports engines, so re-exporting it there would close an engines → layout → engines cycle.
export * from './engines/powerBudget.ts';
export * from './engines/networkExperiment.ts';
export * from './engines/networkFaults.ts';
export {replayTrainingStep} from './engines/traffic.ts';
export * from './export/index.ts';
export * from './docs/index.ts';
// v2 contract modules (stubs until the streams land)
export * from './drawings/index.ts';
export * from './glossary/index.ts';
export * from './deploy/index.ts';
export * from './deploy/computeInventory.ts';
export * from './deploy/acceptance.ts';
// v2 2차 contract modules (typed stubs until streams T1–T8 land; see docs/research/contract-v2-2.md)
export * from './layout/zones.ts';
export * from './layout/coolingPlacement.ts';
export * from './layout/grid.ts';
// D2: shared rack U-map resolver (drawings · rack plan · cable schedule · rack elevations)
export * from './layout/rackContents.ts';
export * from './layout/rackDevices.ts';
export * from './layout/rackMounting.ts';
export * from './layout/rackPorts.ts';
export * from './layout/rackPortPanel.ts';
export * from './layout/serverChassis.ts';
export * from './layout/compactServerChassis.ts';
export * from './layout/rackCoolantExterior.ts';
export * from './layout/rackCoolantConnections.ts';
export * from './layout/cduPorts.ts';
export {clearanceZones} from './engines/space.ts';
// halls lifecycle (add / rename / duplicate / remove) + IP allocation map
export * from './layout/halls.ts';
export * from './engines/ipmap.ts';
// autosize v2 2차: auto-sized hall generation (engine-verified counts, budgets) + one-click issue remedies
export * from './layout/autosize.ts';
export * from './layout/remedies.ts';
export * from './workload/presets.ts';
export * from './workload/defaults.ts';
export * from './workload/calibration.ts';
export * from './workload/shares.ts';
export * from './workload/rehearsal.ts';
export * from './workload/inference.ts';
export * from './workload/pdProduction.ts';
export * from './workload/apply.ts'; // analysis → configuration write-back (apply-back)
export * from './workload/training.ts'; // training memory model (per-GPU HBM by TP/CP/PP/EP/ZeRO/recompute)
export * from './workload/inferencex.ts';
export * from './workload/inferencexRegression.ts';
export * from './catalog/images.ts';
export * from './catalog/assetManifest.ts';
export * from './catalog/flops.ts';
export * from './catalog/checks.ts'; // stream T4: coolant limit, announced badge, GPU/accelerator counts, registration records
export * from './docs/html.ts';
export * from './deploy/csv.ts';
export * from './deploy/html.ts';
export * from './deploy/nos/index.ts';
export * from './deploy/tests/index.ts';
// v2 2차 T8: collaboration (version diff) + assistant grounding (help corpus, BM25 retrieval, citations)
export * from './collab/index.ts';
// r4 contract: one geometry source (prims → projections → DrawList2D) + derived pipes (docs/research/contract-r4.md)
export * from './scene/index.ts';
export * from './layout/pipes.ts';

export * from './engines/cabling.ts';

export * from './facility/geometry.ts';
export * from './facility/spaces.ts';
export * from './facility/placements.ts';
export * from './operations/simulation.ts';
export * from './operations/cduRehearsal.ts';
export * from './operations/trayThermal.ts';
export * from './operations/gpuQueue.ts';
export * from './operations/assets.ts';
export * from './operations/monitoring.ts';
export * from './layout/samples/showcase.ts';
export * from './export/topology.ts';

export * from './facility/equipment.ts';
export * from './facility/connections.ts';
export * from './facility/sketch.ts';
export * from './facility/view.ts';
export * from './facility/siteEditing.ts';
export * from './layout/electricalRooms.ts';
export * from './planning/types.ts';
export * from './planning/facility.ts';
export * from './planning/schedule.ts';
export * from './planning/readiness.ts';
export * from './planning/candidates.ts';
export * from './engines/cableView.ts';
export * from './engines/rackCableView.ts';
export * from './model/cableColors.ts';
export * from './model/cablePlanning.ts';
export * from './model/cablePhysicalMap.ts';
export * from './layout/cableSizing.ts';
export * from './layout/cablePortReview.ts';

export * from './export/sceneReview.ts';
export * from './export/nativeView.ts';
export { hallHeightProfile } from './scene/heightProfile.ts';
export * from './export/nativeField.ts';
export * from './export/nativeReflections.ts';
export * from './hydraulics/index.ts';
export * from './energy/index.ts';
export * from './layout/aisles.ts';
export * from './planning/scalableUnits.ts';
export * from './planning/suHarness.ts';
export * from './planning/mixedScalableUnits.ts';
export * from './planning/scalableUnitBom.ts';
export * from './planning/vendorSuBom.ts';
export * from './planning/designHarness.ts';
