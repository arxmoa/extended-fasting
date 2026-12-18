export type FastingMode = 'water_only' | 'flexible_zero' | 'bone_broth';

export type SessionStatus = 'active' | 'fast_ended' | 'completed';

export type ElectrolyteKind = 'sodium' | 'potassium' | 'magnesium' | 'water' | 'snake_juice';

export interface ElectrolyteEntry {
  id: string;
  at: number; // UTC epoch ms
  kind: ElectrolyteKind;
  label: string;
  sodium_g: number;
  potassium_g: number;
  magnesium_mg: number;
  water_ml: number;
}

export type SymptomCode =
  | 'headache'
  | 'dizziness'
  | 'hunger_wave'
  | 'keto_breath'
  | 'tingling'
  | 'mental_clarity'
  | 'insomnia'
  | 'chest_pain'
  | 'near_syncope'
  | 'persistent_vomiting';

export interface CheckInEntry {
  id: string;
  at: number; // UTC epoch ms
  weight_kg?: number;
  ketone_mmol?: number;
  symptoms: SymptomCode[];
  note?: string;
}

export interface RefeedMealEntry {
  id: string;
  at: number; // UTC epoch ms
  stage: 1 | 2 | 3;
  name: string;
  portion?: string;
  tolerance: 'good' | 'bloated' | 'discomfort';
}

export interface FastSession {
  id: string;
  started_at: number; // UTC epoch ms
  ended_at: number | null; // UTC epoch ms
  target_hours: number;
  mode: FastingMode;
  status: SessionStatus;
  start_weight_kg?: number;
  end_weight_kg?: number;
  electrolytes: ElectrolyteEntry[];
  check_ins: CheckInEntry[];
  refeed_completed: boolean;
  refeed_completed_at: number | null;
  refeed_meals: RefeedMealEntry[];
  note: string;
  reflection_md?: string;
  pidas_last_sent_stage?: 'fast_ended' | 'completed';
  pidas_last_sent_at?: number;
  updated_at: number; // UTC epoch ms (for LWW sync)
  deleted_at: number | null; // Soft delete timestamp (for LWW sync)
}

export interface PidasModuleRecordBridge {
  version: 'pidas-bridge/v1';
  target: 'module_record';
  module_id: string;
  module_title?: string;
  module_icon?: string;
  local_date: string;
  schema_ver: number;
  idempotency_key: string;
  payload: Record<string, unknown>;
}

export interface PidasInboxItemBridge {
  version: 'pidas-bridge/v1';
  target: 'inbox_item';
  module_id: string;
  module_title?: string;
  module_icon?: string;
  local_date: string;
  schema_ver?: number;
  idempotency_key: string;
  payload: {
    kind: 'capture' | 'module_export';
    tags: string[];
    body_md: string;
  };
}

export type PidasBridgeEnvelope = PidasModuleRecordBridge | PidasInboxItemBridge;

export interface GhSyncConfig {
  owner: string;
  repo: string;
  branch: string;
  pidasOrigin: string;
}

export type GhSyncStatus =
  | 'idle'
  | 'ok'
  | 'auth_error'
  | 'conflict'
  | 'size_limit_exceeded'
  | 'network_error';

export interface GhSyncResult {
  status: GhSyncStatus;
  message: string;
  mergedSessions?: FastSession[];
  monthPath?: string;
  retriesUsed?: number;
  httpStatus?: number;
  syncedAt?: number;
}
