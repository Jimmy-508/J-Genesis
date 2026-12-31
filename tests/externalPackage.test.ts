import { describe, expect, it } from 'vitest';
import {
  buildJCharacterPackage,
  createZip,
  crc32,
  parseJCharacterPackage,
  readZip,
} from '../src/externalPackage';
import { createEmptyExternalEditState } from '../src/externalRig';
import type { JModelDocument } from '../src/types';

describe('zip helpers', () => {
  it('crc32 matches the standard check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('STORE zip round-trips entries byte-exactly', async () => {
    const a = new TextEncoder().encode('{"hello":"world"}');
    const b = new Uint8Array([0, 1, 2, 250, 251, 252, 0, 9]);
    const zip = createZip([
      { name: 'a.json', data: a },
      { name: 'model.glb', data: b },
    ]);
    const back = await readZip(zip);
    expect([...back.get('a.json')!]).toEqual([...a]);
    expect([...back.get('model.glb')!]).toEqual([...b]);
  });
});

describe('.jcharacter package', () => {
  function sampleCharacter(): JModelDocument {
    const edit = createEmptyExternalEditState();
    edit.proportions.values.height = 1.1;
    edit.localSculpt.muscle = 30;
    edit.materials['mat-0'] = { color: '#ff0000' };
    edit.calibration.regionStrength.chest = 1.5;
    return {
      formatVersion: 1,
      characterId: 'char-ext-test',
      characterName: '封裝測試',
      templateId: 'external-model',
      templateVersion: '1.0.0',
      rigId: 'jg-human-rig',
      rigVersion: '2.0.0',
      locked: false,
      shape: { version: 1, params: {} },
      appearance: {} as JModelDocument['appearance'],
      assetDependencies: { baseAssetPath: 'asset-x', license: 'user-provided' },
      createdAt: '2026-12-31T00:00:00.000Z',
      updatedAt: '2026-12-31T00:00:00.000Z',
      source: {
        kind: 'external',
        assetId: 'asset-x',
        fileName: 'hero.glb',
        format: 'GLB',
        byteLength: 4,
        grade: 'A',
        boneCount: 57,
        triangleCount: 100,
      },
      external: {
        pose: { joints: {}, mode: 'safe' } as unknown as JModelDocument['external'] extends { pose: infer P } ? P : never,
        viewMode: 'original',
        rootTransform: { position: [0, 0, 0], rotationDeg: [0, 0, 0], scale: 1 },
        edit,
      },
    } as JModelDocument;
  }

  it('round-trips model bytes and the full edit state', async () => {
    const model = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 1, 2, 3, 4]);
    const character = sampleCharacter();
    const pkg = await buildJCharacterPackage(model, 'GLB', 'hero.glb', character);
    const parsed = await parseJCharacterPackage(pkg);
    expect(parsed.manifest.format).toBe('jcharacter');
    expect(parsed.manifest.originalFileName).toBe('hero.glb');
    expect([...parsed.modelData]).toEqual([...model]);
    expect(parsed.character.characterName).toBe('封裝測試');
    expect(parsed.character.external?.edit?.proportions.values.height).toBe(1.1);
    expect(parsed.character.external?.edit?.localSculpt.muscle).toBe(30);
    expect(parsed.character.external?.edit?.materials['mat-0']?.color).toBe('#ff0000');
    expect(parsed.character.external?.edit?.calibration.regionStrength.chest).toBe(1.5);
  });

  it('rejects tampered packages (hash mismatch)', async () => {
    const model = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 9, 9, 9, 9]);
    const pkg = await buildJCharacterPackage(model, 'GLB', 'hero.glb', sampleCharacter());
    const tampered = new Uint8Array(pkg);
    // Flip a byte inside the model payload region (after the local header).
    const idx = tampered.findIndex((b, i) => i > 60 && b === 9);
    expect(idx).toBeGreaterThan(0);
    tampered[idx] = 8;
    await expect(parseJCharacterPackage(tampered)).rejects.toThrow();
  });
});
