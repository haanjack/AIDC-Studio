import { coolingClassOf, findNodeSpec, MI355X_DLC_DEFAULT_RACK, NPU_NODES, NPU_RACKS, scaleOutPlaneMismatch, type CatalogItem, type ScaleOutNetwork } from '@aidc/core';
import { useT } from '../i18n/index.ts';
import { SelectField } from './controls.tsx';

const concept = 'concept';
const nonGpuRacks = new Set([...NPU_RACKS, 'nvidia-groq3-lpx']);
const nonGpuNodes = new Set(NPU_NODES.map(node => node.id));

function gpuLabel(item: CatalogItem) {
  const model = item.compute?.gpuModel.trim() || item.name;
  const inst = model.match(/\bMI\d{3}[A-Z]?\b/i);
  if (inst) return `AMD Instinct ${inst[0].toUpperCase()}`;
  const nvidia = model.match(/\b(?:G?(B[23]00)|([AH]\d{3}))\b/i);
  if (nvidia) return `NVIDIA ${(nvidia[1] ?? nvidia[2]).toUpperCase()}`;
  return model === 'Rubin' ? 'NVIDIA Rubin' : model;
}

function manufacturer(item: CatalogItem) {
  const vendor = item.vendor.trim();
  return !vendor || /\b(?:generic|oem)\b/i.test(vendor) ? concept : vendor;
}

function preferred(items: CatalogItem[]) {
  return items.find(item => item.id === MI355X_DLC_DEFAULT_RACK)
    ?? items.find(item => item.id === 'nvidia-dgx-b300-4x')
    ?? items[0];
}

export function ComputePlatformPicker({ items, value, onChange, scaleOut }: { items: CatalogItem[]; value: string; onChange: (id: string) => void; scaleOut: ScaleOutNetwork }) {
  const t = useT();
  // Keep an installed legacy accelerator selectable while it is the current rack.
  const racks = items.filter(item => item.category === 'gpu-rack' && item.meta?.placeable !== false
    && (item.id === value || !(nonGpuRacks.has(item.id) || nonGpuNodes.has(String(item.meta?.node ?? '')))));
  const current = racks.find(item => item.id === value);
  const gpu = current ? gpuLabel(current) : '';
  const company = current ? manufacturer(current) : '';
  const models = racks.filter(item => gpuLabel(item) === gpu);
  const configurations = models.filter(item => manufacturer(item) === company);
  const companies = [...new Set(models.map(manufacturer))].sort((a, b) => a === concept ? -1 : b === concept ? 1 : a.localeCompare(b));
  const gpus = [...new Set(racks.map(gpuLabel))].sort();
  const mismatch = current?.compute && scaleOutPlaneMismatch(current.compute.scaleOutPortsPerGpu, scaleOut.planes, scaleOut.planesPerNic);
  const node = current && typeof current.meta?.node === 'string' ? findNodeSpec(current.meta.node) : undefined;

  function selectGpu(nextGpu: string) {
    const matching = racks.filter(item => gpuLabel(item) === nextGpu);
    const sameCompany = matching.filter(item => manufacturer(item) === company);
    const concepts = matching.filter(item => manufacturer(item) === concept);
    const next = preferred(sameCompany) ?? preferred(concepts) ?? preferred(matching);
    if (next) onChange(next.id);
  }

  function selectManufacturer(nextCompany: string) {
    const next = preferred(models.filter(item => manufacturer(item) === nextCompany));
    if (next) onChange(next.id);
  }

  return <div data-compute-platform-picker>
    <SelectField label={t('workflow.compute.gpu')} value={gpu} options={[
      ...(!current ? [{ value: '', label: t('workflow.compute.choose') }] : []),
      ...gpus.map(label => ({ value: label, label })),
    ]} onChange={selectGpu}/>
    {current && <>
      <SelectField label={t('workflow.compute.manufacturer')} value={company} options={companies.map(value => ({
        value, label: value === concept ? t('workflow.compute.concept') : value,
      }))} onChange={selectManufacturer}/>
      <SelectField label={t('workflow.compute.configuration')} value={current.id} options={configurations.map(item => ({ value: item.id, label: item.name }))} onChange={onChange}/>
      <p className="hint" data-compute-hardware={current.id}>{node?.model ?? current.model} · {t(`workflow.compute.cooling.${coolingClassOf(current)}`)}</p>
      <p className="hint" data-compute-platform-basis>{t(
        company === concept ? 'workflow.compute.conceptBasis' : node || current.meta?.oemPlanningRack === true ? 'workflow.compute.oemBasis' : 'workflow.compute.referenceBasis',
      )}</p>
      {mismatch && <p className="energy-alert" data-compute-network-planes>{t('workflow.compute.networkPlanes', mismatch)}</p>}
    </>}
  </div>;
}
