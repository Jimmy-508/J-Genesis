import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = join(__dirname, '..', 'examples', 'arc07');
const read = (name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8')) as Record<string, unknown>;

describe('examples/arc07 exchange example', () => {
  it('all eight JSON files exist with matching characterId and format tags', () => {
    const character = read('character.json');
    const id = character.characterId;
    const files: Array<[string, string]> = [
      ['skeleton.json', 'jgenesis-skeleton'],
      ['regions.json', 'jgenesis-regions'],
      ['morphs.json', 'jgenesis-morphs'],
      ['materials.json', 'jgenesis-materials'],
      ['outfit.json', 'jgenesis-outfit'],
      ['landmarks.json', 'jgenesis-landmarks'],
      ['capabilities.json', 'jgenesis-capabilities'],
    ];
    expect(character.format).toBe('jgenesis-character');
    for (const [file, format] of files) {
      const doc = read(file);
      expect(doc.format, file).toBe(format);
      expect(doc.characterId, file).toBe(id);
      expect(doc.version, file).toBe(1);
    }
  });

  it('skeleton has 57 bones and regions only reference known structure', () => {
    const skeleton = read('skeleton.json') as unknown as {
      boneCount: number;
      bones: Array<{ name: string; parent: string | null }>;
    };
    expect(skeleton.boneCount).toBe(57);
    expect(skeleton.bones).toHaveLength(57);
    const names = new Set(skeleton.bones.map((b) => b.name));
    for (const b of skeleton.bones) {
      if (b.parent !== null) expect(names.has(b.parent), `${b.name} parent ${b.parent}`).toBe(true);
    }
    expect(skeleton.bones.find((b) => b.name === 'pelvis')?.parent).toBe('Root');
    expect(skeleton.bones.find((b) => b.name === 'Root')?.parent).toBeNull();
    const regions = read('regions.json') as unknown as {
      regions: Array<{ id: string; vertexCount: number }>;
    };
    const total = regions.regions.reduce((a, r) => a + r.vertexCount, 0);
    const character = read('character.json') as unknown as { binding: { vertexCount: number } };
    expect(total).toBe(character.binding.vertexCount);
    expect(regions.regions.length).toBeGreaterThanOrEqual(15);
  });

  it('capabilities use the four-value vocabulary', () => {
    const caps = read('capabilities.json') as unknown as {
      capabilities: Array<{ id: string; status: string }>;
    };
    for (const c of caps.capabilities) {
      expect(['full', 'partial', 'calibration', 'unsupported']).toContain(c.status);
    }
    expect(caps.capabilities.find((c) => c.id === 'proportions')?.status).toBe('full');
  });
});
