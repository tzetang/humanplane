import {
  STORAGE_KEYS,
  type TududiCache,
  type TududiConfig,
  tududiCacheSchema,
  tududiConfigSchema,
} from '@cuewise/shared';
import { getValidatedFromStorage, type StorageResult, setInStorage } from './chrome-storage';

// Pinned to 'local' rather than getStorageArea(): the config holds an API key.
export async function getTududiConfig(): Promise<TududiConfig | null> {
  return getValidatedFromStorage<TududiConfig>(
    STORAGE_KEYS.TUDUDI_CONFIG,
    tududiConfigSchema,
    'local'
  );
}

export async function setTududiConfig(config: TududiConfig | null): Promise<StorageResult> {
  return setInStorage(STORAGE_KEYS.TUDUDI_CONFIG, config, 'local');
}

export async function getTududiCache(): Promise<TududiCache | null> {
  return getValidatedFromStorage<TududiCache>(
    STORAGE_KEYS.TUDUDI_CACHE,
    tududiCacheSchema,
    'local'
  );
}

export async function setTududiCache(cache: TududiCache | null): Promise<StorageResult> {
  return setInStorage(STORAGE_KEYS.TUDUDI_CACHE, cache, 'local');
}
