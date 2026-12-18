import { getUtf8ByteLength, MODULE_ID, toKstYearMonth } from './pidasBridge';
import type { FastSession, GhSyncConfig, GhSyncResult } from './types';

// Isolated per-spoke PAT storage key per pidas-bridge/v1 Section 4
export const PAT_STORAGE_KEY = `pidas_spoke_${MODULE_ID}_gh_pat`;
export const GH_CONFIG_STORAGE_KEY = `pidas_spoke_${MODULE_ID}_gh_config`;
export const MAX_MONTHLY_FILE_BYTES = 512 * 1024; // 512 KB guard (< 1MB GitHub Contents API limit)
export const MAX_CONFLICT_RETRIES = 2;

export function getMonthlyDataPath(yearMonth: string): string {
  return `data/${yearMonth}.json`;
}

export function getSessionYearMonth(session: FastSession): string {
  return toKstYearMonth(session.started_at);
}

/**
 * LWW merge by record id comparing UTC epoch ms `updated_at`.
 * Preserves soft deletes (`deleted_at`) cleanly.
 */
export function mergeRecordsLww(localItems: FastSession[], remoteItems: FastSession[]): FastSession[] {
  const map = new Map<string, FastSession>();

  for (const item of remoteItems) {
    map.set(item.id, item);
  }

  for (const local of localItems) {
    const existing = map.get(local.id);
    if (!existing) {
      map.set(local.id, local);
    } else if (local.updated_at >= existing.updated_at) {
      map.set(local.id, local);
    }
  }

  return Array.from(map.values()).sort((a, b) => b.started_at - a.started_at);
}

/**
 * Guarantees PAT or any credential key is NEVER serialized into backups or remote files.
 */
export function sanitizeBackupForExport(sessions: FastSession[]): {
  schema: string;
  exported_at: number;
  module_id: string;
  sessions: FastSession[];
} {
  const safeSessions = sessions.map((session) => {
    const clone = JSON.parse(JSON.stringify(session)) as Record<string, unknown>;
    delete clone.pat;
    delete clone.token;
    delete clone.gh_pat;
    delete clone.access_token;
    return clone as unknown as FastSession;
  });

  return {
    schema: 'extended-fasting-backup/v1',
    exported_at: Date.now(),
    module_id: MODULE_ID,
    sessions: safeSessions,
  };
}

export function encodeUtf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) {
    bin += String.fromCharCode(b);
  }
  return btoa(bin);
}

export function decodeBase64ToUtf8(base64: string): string {
  const clean = base64.replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function buildHeaders(pat: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${pat.trim()}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
  };
}

export function isLikelyClassicPat(pat: string): boolean {
  return pat.trim().startsWith('ghp_');
}

export async function testGitHubConnection(
  config: Pick<GhSyncConfig, 'owner' | 'repo' | 'branch'>,
  pat: string,
  fetchImpl: typeof fetch = fetch,
): Promise<GhSyncResult> {
  const owner = config.owner.trim();
  const repo = config.repo.trim();
  const cleanPat = pat.trim();

  if (!owner || !repo || !cleanPat) {
    return {
      status: 'network_error',
      message: '저장소 소유자(owner), 저장소 이름(repo), Fine-grained PAT를 모두 입력해 주세요.',
    };
  }
  if (isLikelyClassicPat(cleanPat)) {
    return {
      status: 'auth_error',
      message:
        'Classic PAT(ghp_...)는 보안 규약상 금지됩니다. 단일 Private 저장소 전용 Fine-grained PAT(github_pat_...)를 사용해 주세요.',
    };
  }

  try {
    const res = await fetchImpl(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      {
        method: 'GET',
        headers: buildHeaders(cleanPat),
      },
    );

    if (res.status === 401 || res.status === 403) {
      return {
        status: 'auth_error',
        httpStatus: res.status,
        message: '토큰이 만료되었거나 권한(Contents: Read and write)이 부족합니다. 토큰을 교체해 주세요.',
      };
    }
    if (!res.ok) {
      return {
        status: 'network_error',
        httpStatus: res.status,
        message: `저장소 확인 실패 (HTTP ${res.status}). 저장소 이름과 접근 범위를 확인하세요.`,
      };
    }

    const repoData = (await res.json()) as { private?: boolean; full_name?: string };
    const privacyNote = repoData.private === false ? ' (주의: Public 저장소입니다. Private 저장소 전환을 권장합니다.)' : '';

    return {
      status: 'ok',
      httpStatus: res.status,
      message: `${repoData.full_name ?? `${owner}/${repo}`} 연결 확인 완료.${privacyNote}`,
    };
  } catch (err) {
    return {
      status: 'network_error',
      message: `네트워크 오류: ${err instanceof Error ? err.message : '알 수 없는 오류'}`,
    };
  }
}

interface RemoteFileFetchResult {
  status: 'found' | 'not_found' | 'auth_error' | 'error';
  httpStatus?: number;
  sha?: string;
  sessions?: FastSession[];
  message?: string;
}

async function fetchRemoteMonthFile(
  owner: string,
  repo: string,
  branch: string,
  path: string,
  pat: string,
  fetchImpl: typeof fetch,
): Promise<RemoteFileFetchResult> {
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path}?ref=${encodeURIComponent(branch)}`;
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: buildHeaders(pat),
  });

  if (res.status === 404) {
    return { status: 'not_found', httpStatus: 404, sessions: [] };
  }
  if (res.status === 401 || res.status === 403) {
    return {
      status: 'auth_error',
      httpStatus: res.status,
      message: '토큰이 만료되었거나 접근 권한이 거부되었습니다 (401/403).',
    };
  }
  if (!res.ok) {
    return {
      status: 'error',
      httpStatus: res.status,
      message: `원격 파일 조회 실패 (HTTP ${res.status}).`,
    };
  }

  const data = (await res.json()) as { sha?: string; content?: string; size?: number };
  if (!data.content) {
    return {
      status: 'error',
      message: '원격 파일이 1MB 제한을 초과해 content가 생략되었습니다. 월별 분할 상태를 확인하세요.',
    };
  }

  try {
    const decoded = decodeBase64ToUtf8(data.content);
    const parsed = JSON.parse(decoded) as { sessions?: FastSession[] } | FastSession[];
    const sessions = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed.sessions)
        ? parsed.sessions
        : [];
    return { status: 'found', httpStatus: 200, sha: data.sha, sessions };
  } catch {
    return {
      status: 'error',
      message: '원격 월별 JSON 파싱에 실패했습니다.',
    };
  }
}

/**
 * Syncs a single KST month (`data/YYYY-MM.json`) with GitHub Contents API.
 * Enforces:
 * - Fine-grained PAT only
 * - 512 KB size guard
 * - Up to 2 retries on 409 Conflict / 422 with fresh GET + LWW merge
 * - Preserves 100% of local data if conflict remains after 2 retries
 */
export async function syncMonthWithGitHub(
  config: Pick<GhSyncConfig, 'owner' | 'repo' | 'branch'>,
  pat: string,
  yearMonth: string,
  localMonthSessions: FastSession[],
  fetchImpl: typeof fetch = fetch,
): Promise<GhSyncResult> {
  const owner = config.owner.trim();
  const repo = config.repo.trim();
  const branch = config.branch.trim() || 'main';
  const cleanPat = pat.trim();

  if (!owner || !repo || !cleanPat) {
    return {
      status: 'network_error',
      message: '동기화를 실행하려면 owner, repo, Fine-grained PAT가 필요합니다.',
    };
  }
  if (isLikelyClassicPat(cleanPat)) {
    return {
      status: 'auth_error',
      message: 'Classic PAT(ghp_...)는 사용할 수 없습니다. Fine-grained PAT로 교체해 주세요.',
    };
  }

  const path = getMonthlyDataPath(yearMonth);
  let attempt = 0;

  while (attempt <= MAX_CONFLICT_RETRIES) {
    try {
      const remote = await fetchRemoteMonthFile(owner, repo, branch, path, cleanPat, fetchImpl);
      if (remote.status === 'auth_error') {
        return {
          status: 'auth_error',
          httpStatus: remote.httpStatus,
          monthPath: path,
          retriesUsed: attempt,
          message: remote.message ?? '토큰 만료/권한 오류(401/403). 토큰을 재발급해 주세요.',
        };
      }
      if (remote.status === 'error') {
        return {
          status: 'network_error',
          httpStatus: remote.httpStatus,
          monthPath: path,
          retriesUsed: attempt,
          message: remote.message ?? '원격 저장소 조회 중 오류가 발생했습니다.',
        };
      }

      const merged = mergeRecordsLww(localMonthSessions, remote.sessions ?? []);
      const payloadObj = sanitizeBackupForExport(merged);
      const serialized = JSON.stringify(payloadObj, null, 2);
      const byteLength = getUtf8ByteLength(serialized);

      if (byteLength >= MAX_MONTHLY_FILE_BYTES) {
        return {
          status: 'size_limit_exceeded',
          monthPath: path,
          retriesUsed: attempt,
          message: `${path} 크기가 512 KB 가드를 초과했습니다 (${Math.round(byteLength / 1024)} KB). 오래된 세션을 아카이브 백업해 주세요.`,
        };
      }

      const putBody: Record<string, unknown> = {
        message: `sync(${MODULE_ID}): update ${path}`,
        content: encodeUtf8ToBase64(serialized),
        branch,
      };
      if (remote.sha) {
        putBody.sha = remote.sha;
      }

      const putUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path}`;
      const putRes = await fetchImpl(putUrl, {
        method: 'PUT',
        headers: buildHeaders(cleanPat),
        body: JSON.stringify(putBody),
      });

      if (putRes.ok) {
        return {
          status: 'ok',
          httpStatus: putRes.status,
          monthPath: path,
          mergedSessions: merged,
          retriesUsed: attempt,
          syncedAt: Date.now(),
          message: `${path} LWW 동기화 완료 (${merged.filter((s) => !s.deleted_at).length}건).`,
        };
      }

      if (putRes.status === 401 || putRes.status === 403) {
        return {
          status: 'auth_error',
          httpStatus: putRes.status,
          monthPath: path,
          retriesUsed: attempt,
          message: '동기화 쓰기 권한이 거부되었습니다(401/403). Fine-grained PAT 만료 또는 Contents: Read and write 권한을 확인하세요.',
        };
      }

      if (putRes.status === 409 || putRes.status === 422) {
        if (attempt < MAX_CONFLICT_RETRIES) {
          attempt += 1;
          continue;
        }
        return {
          status: 'conflict',
          httpStatus: putRes.status,
          monthPath: path,
          retriesUsed: attempt,
          message:
            '409 충돌로 2회 재시도 후 동기화에 실패했습니다. 로컬 데이터는 100% 안전하게 보존되었습니다. 수동 재시도 또는 로컬 백업 JSON 다운로드를 이용해 주세요.',
        };
      }

      return {
        status: 'network_error',
        httpStatus: putRes.status,
        monthPath: path,
        retriesUsed: attempt,
        message: `동기화 업로드 실패 (HTTP ${putRes.status}). 로컬 데이터는 그대로 보존됩니다.`,
      };
    } catch (err) {
      return {
        status: 'network_error',
        monthPath: path,
        retriesUsed: attempt,
        message: `네트워크 오류: ${err instanceof Error ? err.message : '알 수 없는 오류'}. 로컬 데이터는 보존됩니다.`,
      };
    }
  }

  return {
    status: 'conflict',
    monthPath: path,
    retriesUsed: MAX_CONFLICT_RETRIES,
    message: '충돌 재시도 상한(2회)을 초과했습니다. 로컬 데이터는 100% 보존되었습니다.',
  };
}
