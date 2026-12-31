import type {
  ExternalCharacterData,
  JModelDocument,
  JPoseDocument,
  StudioProjectDocument,
  UiPreferences,
} from './types';

const DB_NAME = 'j-genesis-studio-db';
const DB_VERSION = 4;
const STORE_PROJECTS = 'projects';
const STORE_AUTOSAVE = 'autosave';
const STORE_POSES = 'poses';
const STORE_CHARACTERS = 'characters';
const STORE_MODEL_ASSETS = 'modelAssets';
const AUTOSAVE_KEY = 'current-draft';
const EXTERNAL_SESSION_KEY = 'external-session';
const PREFS_KEY = 'j-genesis-studio-ui-prefs-v1';

/** Binary payload of an imported external model, stored apart from its character settings. */
export interface StoredModelAsset {
  assetId: string;
  fileName: string;
  format: 'GLB' | 'GLTF';
  byteLength: number;
  data: ArrayBuffer;
  createdAt: string;
}

/** Last active external-model session, restored on boot when present. */
export interface ExternalSessionRecord {
  assetId: string;
  characterId: string;
  characterName: string;
  data: ExternalCharacterData;
  savedAt: string;
}

export interface StoredProjectMeta {
  projectId: string;
  projectName: string;
  templateId: string;
  templateVersion: string;
  createdAt: string;
  updatedAt: string;
}

export interface AutosaveDraft {
  savedAt: string;
  document: StudioProjectDocument;
}

export const DEFAULT_UI_PREFERENCES: UiPreferences = {
  fontScale: 100,
  leftCollapsed: true,
  rightCollapsed: false,
  leftWidthPx: 248,
  rightWidthPx: 332,
  mobileSnap: 'min',
  showTechHud: false,
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable in this environment'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'projectId' });
      }
      if (!db.objectStoreNames.contains(STORE_AUTOSAVE)) {
        db.createObjectStore(STORE_AUTOSAVE);
      }
      if (!db.objectStoreNames.contains(STORE_POSES)) {
        db.createObjectStore(STORE_POSES, { keyPath: 'poseId' });
      }
      if (!db.objectStoreNames.contains(STORE_CHARACTERS)) {
        db.createObjectStore(STORE_CHARACTERS, { keyPath: 'characterId' });
      }
      if (!db.objectStoreNames.contains(STORE_MODEL_ASSETS)) {
        db.createObjectStore(STORE_MODEL_ASSETS, { keyPath: 'assetId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export class LocalProjectStorage {
  async saveProject(doc: StudioProjectDocument): Promise<StudioProjectDocument> {
    const db = await openDb();
    const record: StudioProjectDocument = {
      ...JSON.parse(JSON.stringify(doc)),
      updatedAt: new Date().toISOString(),
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      tx.objectStore(STORE_PROJECTS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return record;
  }

  async listProjects(): Promise<StudioProjectDocument[]> {
    try {
      const db = await openDb();
      const rows = await new Promise<StudioProjectDocument[]>((resolve, reject) => {
        const tx = db.transaction(STORE_PROJECTS, 'readonly');
        const req = tx.objectStore(STORE_PROJECTS).getAll();
        req.onsuccess = () => resolve((req.result as StudioProjectDocument[]) ?? []);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } catch {
      return [];
    }
  }

  async loadProject(projectId: string): Promise<StudioProjectDocument | null> {
    const db = await openDb();
    const res = await new Promise<StudioProjectDocument | null>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).get(projectId);
      req.onsuccess = () => resolve((req.result as StudioProjectDocument) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  }

  async deleteProject(projectId: string): Promise<void> {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      tx.objectStore(STORE_PROJECTS).delete(projectId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }

  /**
   * Autosaves working draft in a dedicated store (`autosave`) so it NEVER
   * overwrites explicitly saved versions in `projects`.
   */
  async writeAutosave(doc: StudioProjectDocument): Promise<void> {
    try {
      const db = await openDb();
      const draft: AutosaveDraft = {
        savedAt: new Date().toISOString(),
        document: JSON.parse(JSON.stringify(doc)),
      };
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_AUTOSAVE, 'readwrite');
        tx.objectStore(STORE_AUTOSAVE).put(draft, AUTOSAVE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {
      // Silently ignore when storage is unavailable
    }
  }

  async readAutosave(): Promise<AutosaveDraft | null> {
    try {
      const db = await openDb();
      const draft = await new Promise<AutosaveDraft | null>((resolve, reject) => {
        const tx = db.transaction(STORE_AUTOSAVE, 'readonly');
        const req = tx.objectStore(STORE_AUTOSAVE).get(AUTOSAVE_KEY);
        req.onsuccess = () => resolve((req.result as AutosaveDraft) ?? null);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return draft;
    } catch {
      return null;
    }
  }

  async clearAutosave(): Promise<void> {
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_AUTOSAVE, 'readwrite');
        tx.objectStore(STORE_AUTOSAVE).delete(AUTOSAVE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {
      // Ignore
    }
  }

  // ==================== PHASE 2.1 CUSTOM POSE LIBRARY (IndexedDB `poses` store) ====================
  async saveCustomPose(pose: JPoseDocument): Promise<JPoseDocument> {
    const db = await openDb();
    const record: JPoseDocument = {
      ...JSON.parse(JSON.stringify(pose)),
      metadata: {
        ...pose.metadata,
        updatedAt: new Date().toISOString(),
      },
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_POSES, 'readwrite');
      tx.objectStore(STORE_POSES).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return record;
  }

  async listCustomPoses(): Promise<JPoseDocument[]> {
    try {
      const db = await openDb();
      const rows = await new Promise<JPoseDocument[]>((resolve, reject) => {
        const tx = db.transaction(STORE_POSES, 'readonly');
        const req = tx.objectStore(STORE_POSES).getAll();
        req.onsuccess = () => resolve((req.result as JPoseDocument[]) ?? []);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return rows.sort((a, b) => {
        const favDiff = Number(Boolean(b.metadata.favorite)) - Number(Boolean(a.metadata.favorite));
        if (favDiff !== 0) return favDiff;
        return (b.metadata.updatedAt || '').localeCompare(a.metadata.updatedAt || '');
      });
    } catch {
      return [];
    }
  }

  async deleteCustomPose(poseId: string): Promise<void> {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_POSES, 'readwrite');
      tx.objectStore(STORE_POSES).delete(poseId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }

  // ==================== PHASE 3.3 PERMANENT CHARACTER LIBRARY (IndexedDB `characters` store) ====================
  async saveCharacter(doc: JModelDocument): Promise<JModelDocument> {
    const db = await openDb();
    const record: JModelDocument = {
      ...JSON.parse(JSON.stringify(doc)),
      updatedAt: new Date().toISOString(),
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CHARACTERS, 'readwrite');
      tx.objectStore(STORE_CHARACTERS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return record;
  }

  async listCharacters(): Promise<JModelDocument[]> {
    try {
      const db = await openDb();
      const rows = await new Promise<JModelDocument[]>((resolve, reject) => {
        const tx = db.transaction(STORE_CHARACTERS, 'readonly');
        const req = tx.objectStore(STORE_CHARACTERS).getAll();
        req.onsuccess = () => resolve((req.result as JModelDocument[]) ?? []);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return rows.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    } catch {
      return [];
    }
  }

  async deleteCharacter(characterId: string): Promise<void> {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CHARACTERS, 'readwrite');
      tx.objectStore(STORE_CHARACTERS).delete(characterId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }

  // ==================== EXTERNAL MODEL ASSETS (IndexedDB `modelAssets` store) ====================
  // Model binaries live here, apart from character settings records, so saving
  // a pose never rewrites a multi-megabyte model payload.
  async saveModelAsset(asset: StoredModelAsset): Promise<void> {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_MODEL_ASSETS, 'readwrite');
      tx.objectStore(STORE_MODEL_ASSETS).put(asset);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }

  async loadModelAsset(assetId: string): Promise<StoredModelAsset | null> {
    try {
      const db = await openDb();
      const res = await new Promise<StoredModelAsset | null>((resolve, reject) => {
        const tx = db.transaction(STORE_MODEL_ASSETS, 'readonly');
        const req = tx.objectStore(STORE_MODEL_ASSETS).get(assetId);
        req.onsuccess = () => resolve((req.result as StoredModelAsset) ?? null);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return res;
    } catch {
      return null;
    }
  }

  async deleteModelAsset(assetId: string): Promise<void> {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_MODEL_ASSETS, 'readwrite');
      tx.objectStore(STORE_MODEL_ASSETS).delete(assetId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }

  /** Persists the active external-model session (subject + pose + view state). */
  async writeExternalSession(record: ExternalSessionRecord): Promise<void> {
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_AUTOSAVE, 'readwrite');
        tx.objectStore(STORE_AUTOSAVE).put(JSON.parse(JSON.stringify(record)), EXTERNAL_SESSION_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {
      // Silently ignore when storage is unavailable
    }
  }

  async readExternalSession(): Promise<ExternalSessionRecord | null> {
    try {
      const db = await openDb();
      const res = await new Promise<ExternalSessionRecord | null>((resolve, reject) => {
        const tx = db.transaction(STORE_AUTOSAVE, 'readonly');
        const req = tx.objectStore(STORE_AUTOSAVE).get(EXTERNAL_SESSION_KEY);
        req.onsuccess = () => resolve((req.result as ExternalSessionRecord) ?? null);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return res;
    } catch {
      return null;
    }
  }

  async clearExternalSession(): Promise<void> {
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_AUTOSAVE, 'readwrite');
        tx.objectStore(STORE_AUTOSAVE).delete(EXTERNAL_SESSION_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {
      // Ignore
    }
  }
}

export function loadUiPreferences(): UiPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_UI_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<UiPreferences>;
    const validScales = [100, 120, 140, 150, 170, 200];
    return {
      fontScale: validScales.includes(parsed.fontScale as number)
        ? (parsed.fontScale as UiPreferences['fontScale'])
        : DEFAULT_UI_PREFERENCES.fontScale,
      leftCollapsed: Boolean(parsed.leftCollapsed),
      rightCollapsed: Boolean(parsed.rightCollapsed),
      leftWidthPx:
        typeof parsed.leftWidthPx === 'number'
          ? Math.max(190, Math.min(380, parsed.leftWidthPx))
          : DEFAULT_UI_PREFERENCES.leftWidthPx,
      rightWidthPx:
        typeof parsed.rightWidthPx === 'number'
          ? Math.max(250, Math.min(460, parsed.rightWidthPx))
          : DEFAULT_UI_PREFERENCES.rightWidthPx,
      mobileSnap:
        parsed.mobileSnap === 'min' || parsed.mobileSnap === 'mid' || parsed.mobileSnap === 'full'
          ? parsed.mobileSnap
          : DEFAULT_UI_PREFERENCES.mobileSnap,
      showTechHud: Boolean(parsed.showTechHud),
    };
  } catch {
    return { ...DEFAULT_UI_PREFERENCES };
  }
}

export function saveUiPreferences(prefs: UiPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}
