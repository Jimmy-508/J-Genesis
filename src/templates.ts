import type { TemplateRegistryEntry } from './types';

/**
 * Resolves a project-relative static asset path against Vite's configured BASE_URL
 * (e.g. '/J-Genesis/' on GitHub Pages and local preview). Never depends on localhost
 * or fragile relative paths when the URL lacks a trailing slash.
 */
export function resolveAssetUrl(relPath: string): string {
  const env = (import.meta as unknown as { env?: { BASE_URL?: string } }).env;
  const base = env?.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const clean = relPath.replace(/^\.?\//, '');
  return `${normalizedBase}${clean}`;
}

export const TEMPLATE_REGISTRY: readonly TemplateRegistryEntry[] = [
  {
    templateId: 'jg-adult-male',
    templateVersion: '0.1.0',
    label: '成年男性原型 174cm（預設）',
    manifestUrl: resolveAssetUrl('assets/jg-adult-male.template.json'),
    isDefault: true,
  },
  {
    templateId: 'jg-adult-female',
    templateVersion: '0.1.0',
    label: '成年女性原型 163cm（57 骨）',
    manifestUrl: resolveAssetUrl('assets/jg-adult-female.template.json'),
  },
  {
    templateId: 'jg-adult-demo',
    templateVersion: '0.2.0',
    label: '中性原型 166.6cm（Phase 0 保留版）',
    manifestUrl: resolveAssetUrl('assets/jg-adult-demo.template.json'),
  },
  {
    templateId: 'jg-custom-human',
    templateVersion: '0.1.0',
    label: '自訂人體原型（自由基底）',
    manifestUrl: resolveAssetUrl('assets/jg-custom-human.template.json'),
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
