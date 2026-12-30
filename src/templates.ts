import type { TemplateRegistryEntry } from './types';

export const TEMPLATE_REGISTRY: readonly TemplateRegistryEntry[] = [
  {
    templateId: 'jg-adult-male',
    templateVersion: '0.1.0',
    label: '成年男性原型 174cm（預設）',
    manifestUrl: './assets/jg-adult-male.template.json',
    isDefault: true,
  },
  {
    templateId: 'jg-adult-demo',
    templateVersion: '0.2.0',
    label: '中性原型 Phase 0（保留版）',
    manifestUrl: './assets/jg-adult-demo.template.json',
  },
];

export const DEFAULT_TEMPLATE = TEMPLATE_REGISTRY[0];

export function findTemplateByIdAndVersion(
  templateId: string,
  templateVersion: string
): TemplateRegistryEntry | undefined {
  return TEMPLATE_REGISTRY.find(
    (t) => t.templateId === templateId && t.templateVersion === templateVersion
  );
}

export function findTemplateById(templateId: string): TemplateRegistryEntry | undefined {
  return TEMPLATE_REGISTRY.find((t) => t.templateId === templateId);
}
