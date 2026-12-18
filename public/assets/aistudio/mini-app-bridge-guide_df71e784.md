# P-IDAS Next — 외부 미니앱 브리지 & 동기화 규약서 (`pidas-bridge/v1` · `1-A` / `1-B` / `1-C`)

> **용도:** Gemini Chat · Google AI Studio · 독립 정적 HTML(`micro-apps` / GitHub Pages) 미니앱 제작 시 프롬프트에 그대로 복붙해 사용하는 1장 규약서.
> **기준:** `ADR-015` · `packages/schema/src/bridge.ts` · P-IDAS 수신 엔트리 `/import` (및 `/?import=...`, Android PWA `share_target`)

---

## 1. `1-A` / `1-B` / `1-C` 트랙 선택 기준

| 코드 | 성격 | 언제 선택하나? | P-IDAS 연동 방식 |
|---|---|---|---|
| **`1-A`** | **원장 기록 반입형** | 미니앱의 완료 결과·요약·회고를 P-IDAS 원장(`module_records` 또는 `inbox_items`)에 보관하고 싶을 때 | `pidas-bridge/v1` JSON을 **URL `?import=`** · **클립보드 복사** · **`.json` 파일** · **OS 공유(`share_target`)**로 `/import`에 전달 |
| **`1-B`** | **독립 멀티기기 동기화형** | 외부 미니앱 자체 상태(진행 중 타이머·체크리스트·세부 로그)를 PC↔폰에서 직접 동기화하고, 완료 시점만 `1-A`로 P-IDAS에 남길 때 | 미니앱 내 **`gh-sync.js`**(단일 Private GitHub 저장소 + Fine-grained PAT)로 자체 동기화 + 필요 시 `1-A` 반입 |
| **`1-C`** | **무상태 1회성 유틸** | 계산기·변환기·단발성 실험 도구처럼 저장/동기화가 필요 없을 때 | 동기화 구현 금지. 결과 텍스트만 필요 시 복사 또는 `1-A` `inbox_item`으로 반입 |

### `1-A` URL 실용 상한 & 자동 폴백 규칙
- **URL `?import=` 실용 상한: `~4,000`자 (~4 KB)** (모바일 브라우저·PWA 런처·Cloudflare Access 리다이렉트 쿼리 안전 한계).
- 인코딩된 URL 파라미터(`base64url` 또는 `encodeURIComponent`)가 **4 KB를 초과**하면 URL 이동 대신 아래 폴백 중 하나를 자동 실행한다:
  1. **클립보드에 `pidas-bridge/v1` JSON 복사** + `https://<pidas-origin>/import` 새 탭 열기 안내
  2. **`.json` 파일 다운로드** 후 `/import` 파일 선택·드래그&드롭 업로드

---

## 2. `pidas-bridge/v1` 스키마 규약 (절대 준수)

### 공통 필수·선택 필드

| 필드 | 타입 / 제약 | 필수 여부 | 설명 |
|---|---|---|---|
| `version` | `'pidas-bridge/v1'` | **필수** | 고정 문자열 |
| `target` | `'module_record' \| 'inbox_item'` | **필수** | 적재 대상 테이블 |
| `module_id` | `/^[a-z][a-z0-9-]{1,39}$/` | **필수** | 소문자 kebab-case 슬러그 (예: `extended-fasting`) |
| `module_title` | 비공백 문자열 ≤ 80자 | 선택 | 미등록 모듈 최초 자동 등록 시 표시 이름 |
| `module_icon` | 비공백 문자열 ≤ 40자 | 선택 | 아이콘 힌트 문자열 (기본 `'box'`, 예: `'flame'`) |
| `local_date` | `YYYY-MM-DD` (유효 달력일) | **`module_record` 필수** / `inbox_item` 선택 | 반드시 `Asia/Seoul` 기준 계산 |
| `schema_ver` | 정수 `>= 1` (기본 `1`) | 선택 | 모듈 페이로드 버전 |
| `idempotency_key` | 비공백 문자열 ≤ 120자 | **강력 권장** | `<type>:<natural_key>` 포맷. 동일 키 재전송 시 중복 없이 **Upsert(덮어쓰기) / 삭제 후 복원** |
| `payload` | 대상별 JSON 객체 | **필수** | 아래 상세 참조 |

### `target: "module_record"` 규칙
- `payload`는 **순수 JSON 객체**(`Record<string, unknown>`, 배열·원시값 불가).
- 레코드 하위 유형 키는 반드시 **`payload.type`**으로 통일한다(`kind` 대신 `type` 사용).
- 직렬화된 `JSON.stringify(payload)` 크기는 **UTF-8 기준 최대 64 KiB (`65,536` 바이트)** 이하(한글 1자는 3바이트이므로 한글 약 2만 자 미만 유지). 원시 입력 전체는 **256 KiB** 상한.
- `idempotency_key`를 지정하면 P-IDAS가 `"pidas-bridge/v1:" + target + ":" + module_id + ":" + idempotency_key`의 SHA-256으로 결정적 UUIDv7 ID를 생성한다. **같은 키로 다시 보내면 새 행을 만들지 않고 최신 내용으로 업데이트**하며, 사용자가 삭제한 뒤 다시 보내도 자동 복원된다.

### `target: "inbox_item"` 규칙 (`capture` vs `module_export`)
- `payload`:
  - `body_md` (필수, 비공백 ≤ 100,000자): 순수 Markdown 본문. **YAML frontmatter에 `id:` 키 절대 포함 금지!**
  - `tags` (선택): 문자열 배열 (`string[]`, 각 ≤ 120자, 최대 100개)
  - `kind` (선택, 기본 `'capture'`):
    - **`'capture'` (기본값):** P-IDAS 웹 수집함(`/inbox`)에 보관해 사용자가 나중에 할 일·일정·메모로 트리아지.
    - **`'module_export'`:** PC `vault-agent materialize`가 로컬 볼트 `Inbox/YYYY-MM/`에 새 `.md` 파일로 자동 생성(기존 파일 수정·삭제 없음).
- `source`는 P-IDAS가 자동으로 `bridge:<module_id>` (최대 60자)로 기록한다.

### 날짜 계산 절대 규칙 (`Asia/Seoul`)
- **`.toISOString().slice(0, 10)` 전역 금지** (한국 새벽 00:00~08:59에 전날 날짜로 어긋남).
- 항상 아래 순수 함수를 사용한다:
```js
function toKstDate(epochMs = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(epochMs));
}
```

---

## 3. 실전 예시 (`extended-fasting` 2단계 Upsert & `inbox_item`)

### 예시 A — 1차 전송: 장기 단식 종료 시점 (`module_record` 신규 생성)
```json
{
  "version": "pidas-bridge/v1",
  "target": "module_record",
  "module_id": "extended-fasting",
  "module_title": "장기 단식 트래커",
  "module_icon": "flame",
  "local_date": "2026-12-18",
  "schema_ver": 1,
  "idempotency_key": "fast_session:2026-12-15T20:00+09:00",
  "payload": {
    "type": "fast_session",
    "started_at": 1797332400000,
    "ended_at": 1797591600000,
    "target_hours": 72,
    "actual_hours": 72.0,
    "status": "fast_ended",
    "refeed_completed": false,
    "electrolytes_count": 6,
    "note": "72시간 완주, 컨디션 안정적"
  }
}
```

### 예시 B — 2차 재전송: 보식 완료 후 보완 (`idempotency_key` 동일 → Upsert 업데이트)
```json
{
  "version": "pidas-bridge/v1",
  "target": "module_record",
  "module_id": "extended-fasting",
  "module_title": "장기 단식 트래커",
  "module_icon": "flame",
  "local_date": "2026-12-18",
  "schema_ver": 1,
  "idempotency_key": "fast_session:2026-12-15T20:00+09:00",
  "payload": {
    "type": "fast_session",
    "started_at": 1797332400000,
    "ended_at": 1797591600000,
    "target_hours": 72,
    "actual_hours": 72.0,
    "status": "completed",
    "refeed_completed": true,
    "refeed_meals": ["사골국 250ml", "반숙 계란 2개"],
    "electrolytes_count": 6,
    "note": "72시간 단식 + 1차 보식까지 이상 없음"
  }
}
```

### 예시 C — 회고 문서를 볼트 `Inbox/`로 보내기 (`inbox_item`, YAML `id:` 금지)
```json
{
  "version": "pidas-bridge/v1",
  "target": "inbox_item",
  "module_id": "extended-fasting",
  "local_date": "2026-12-18",
  "idempotency_key": "fast_review:2026-12-15T20:00+09:00",
  "payload": {
    "kind": "module_export",
    "tags": ["fasting", "health", "review"],
    "body_md": "## 72시간 단식 & 보식 완료 기록\n\n- 기간: 2026-12-15 20:00 ~ 2026-12-18 20:00\n- 보식: 사골국 250ml, 반숙 계란 2개\n- 소감: 48시간 구간 집중력이 가장 높았음"
  }
}
```

### `1-A` URL 전송 + 4KB 초과 자동 폴백 스니펫 (외부 미니앱용)
```js
const PIDAS_ORIGIN = 'https://pidas-app.anjaeyn.workers.dev';
const MAX_URL_PARAM_CHARS = 4000;

function toBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sendToPidas(bridgeObj) {
  const json = JSON.stringify(bridgeObj);
  if (new TextEncoder().encode(json).byteLength > 65536) {
    throw new Error('페이로드가 64 KiB를 초과합니다.');
  }
  const encoded = toBase64Url(json);
  if (encoded.length <= MAX_URL_PARAM_CHARS) {
    window.open(`${PIDAS_ORIGIN}/import?import=${encoded}`, '_blank', 'noopener');
    return { mode: 'url' };
  }
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(json);
    window.open(`${PIDAS_ORIGIN}/import`, '_blank', 'noopener');
    return { mode: 'clipboard' };
  }
  const blob = new Blob([json], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${bridgeObj.module_id}-${bridgeObj.local_date || toKstDate()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  return { mode: 'file' };
}
```

---

## 4. `1-B` 외부 미니앱 자체 동기화 규약 (`gh-sync.js`)

외부 정적 미니앱이 P-IDAS 서버를 거치지 않고 PC↔모바일 간 자체 상태를 동기화할 때는 아래 `gh-sync.js` 보안·충돌·용량 규약을 **반드시** 따른다.

### 1) 최소 권한 토큰 정책 (Fine-grained PAT)
- GitHub **Fine-grained Personal Access Token**만 사용한다(Classic PAT 금지).
- Repository access는 **단일 전용 Private 저장소 1개**(`Only select repositories`)로 제한한다(**`All repositories` 절대 금지**).
- 권한은 **`Contents: Read and write`** 1종만 부여한다.

### 2) 시크릿 격리 & 유출 차단
- 소스 코드, Git 커밋, URL 쿼리/해시, 내보내기 JSON 백업 파일에 PAT를 **절대 포함하지 않는다**.
- 브라우저 저장소 키는 미니앱 슬러그별로 격리한다:
  - `localStorage.getItem('pidas_spoke_<slug>_gh_pat')`
- 설정 UI에 **토큰 입력 / 연결 테스트 / 토큰 교체 / 토큰 즉시 삭제(초기화)** 버튼과 401/403 만료 안내 배너를 반드시 제공한다.

### 3) `409 Conflict` LWW 병합 및 최대 2회 재시도
- GitHub Contents API `PUT /repos/{owner}/{repo}/contents/{path}` 시 `sha` 불일치로 `409 Conflict`(또는 `422`)가 반환되면:
  1. 원격 파일을 `GET`으로 다시 조회해 최신 `sha`와 원격 JSON 배열/맵을 가져온다.
  2. 각 항목의 고유 `id`와 `updated_at`(정수 UTC epoch ms)을 비교해 **더 최신 `updated_at`을 채택하는 LWW 병합**을 수행한다(삭제는 `deleted_at` 소프트 삭제로 병합).
  3. 병합된 JSON과 최신 `sha`로 `PUT`을 재시도한다(**최대 2회 재시도**).
  4. 2회 재시도 후에도 실패하면 **로컬 데이터를 100% 보존**하고 사용자에게 충돌 배너(수동 재시도 / 로컬 백업 JSON 다운로드)를 표시한다.

### 4) 1MB Contents API 제한 회피
- GitHub Contents API `GET`은 1MB 초과 시 `content` 본문을 생략한다.
- 반드시 **월별 분할 경로(`data/YYYY-MM.json`, `Asia/Seoul` 기준)**를 사용하거나, 단일 파일 방식일 경우 **512 KB 미만**을 유지하도록 아카이브/롤오버 가드를 둔다.
