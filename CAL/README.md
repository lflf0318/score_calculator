# 게임 목표 점수 계산기 (PWA)

Windows 11 기본 계산기 다크 모드 감성의 **경량 오프라인 PWA(Progressive Web App)**입니다. 외부 CDN·폰트·프레임워크 없이 순수 HTML/CSS/JS로 동작하며, `BigInt` 기반 유리수 연산으로 부동소수점 오차 없이 목표 점수 달성에 필요한 최소 인게임 점수를 역산합니다.

## 파일 구조

```text
.
├── index.html          # 시맨틱 HTML, PWA 메타 태그, 상대 경로 참조
├── styles.css          # Windows 11 Fluent 다크 모드 스타일 및 반응형 레이아웃
├── app.js              # 설정 상수, BigInt 계산 엔진, 조건부 렌더링, 키패드/저장소
├── manifest.json       # PWA 설치 매니페스트 (standalone, portrait, ./ 상대 경로)
├── sw.js               # 오프라인 앱 셸 프리캐시 서비스 워커
├── icons/
│   ├── icon.svg
│   ├── icon-192.png
│   ├── icon-512.png
│   └── icon-maskable-512.png
└── README.md
```

## 핵심 계산 규칙

- **부스트 OFF:** `필요 인게임 점수 = ceil(목표 점수 ÷ (1 + 레벨 보너스 / 100))`
  - 최종 검증: `ceil(필요 인게임 점수 × (1 + 레벨 보너스 / 100))`
  - 부스트 관련 점수·1차 정산·안내 문구는 DOM에서 완전히 제거됩니다.
- **부스트 ON:** `필요 인게임 점수 = ceil(목표 점수 ÷ ((1 + 부스트 / 100) × (1 + 레벨 보너스 / 100)))`
  - 1차 정산: `ceil(필요 인게임 점수 × (1 + 부스트 / 100))`
  - 최종 정산: `ceil(1차 정산 × (1 + 레벨 보너스 / 100))`
- **표시 단위:** 일의 자리 정수(천 단위 콤마), 소수점 미표시.

## 조작 방법

- **터치/마우스:** 4×5 키패드(`0~9`, `00`, `000`, `만`, `백만`, `억`, `⌫`, `C`, `복사`), 빠른 목표 점수 버튼, 부스트 토글, 레벨 보너스 슬라이더 및 숫자 직접 입력.
- **PC 키보드:**
  - `0~9`: 숫자 입력
  - `Backspace`: 한 자리 지우기
  - `Escape` / `Delete` / `C`: 목표 점수 초기화(`0`)
  - `Enter`: 필요 인게임 점수 클립보드 복사 (입력창 포커스 제외)
  - `Ctrl+V` / 붙여넣기: 숫자만 추출해 목표 점수에 적용
- 마지막 목표 점수·레벨 보너스·부스트 상태는 `localStorage`에 자동 저장 및 복원됩니다.

## 로컬 테스트 방법

서비스 워커(`sw.js`)와 PWA 설치 기능은 `file://`가 아닌 `http://localhost` 또는 `https://` 환경에서 동작합니다.

- **Node.js가 있는 경우:**
  ```powershell
  npx serve .
  ```
- **Python이 있는 경우:**
  ```powershell
  python -m http.server 8080
  ```
- **VS Code:** *Live Server* 확장으로 `index.html` 열기

브라우저에서 `http://localhost:8080` 접속 후 DevTools → **Application** 탭에서:
1. **Manifest**가 오류 없이 로드되는지 확인
2. **Service Workers**가 `activated and is running` 상태인지 확인
3. **Network** → `Offline` 체크 후 새로고침해도 정상 실행되는지 확인

## 배포 안내 (무료 HTTPS 정적 호스팅)

모든 경로가 `./` 상대 경로로 작성되어 있어 루트 도메인과 서브경로 모두에서 그대로 동작합니다.

1. **GitHub Pages (권장)**
   - 새 저장소에 앱 파일(`index.html`, `styles.css`, `app.js`, `manifest.json`, `sw.js`, `icons/`, `README.md`)만 업로드합니다.
   - 저장소 **Settings → Pages → Source: Deploy from a branch** → `main` / `/ (root)` 저장.
   - 잠시 후 `https://<아이디>.github.io/<저장소명>/` 주소로 자동 HTTPS 배포됩니다.
2. **Cloudflare Pages**
   - Cloudflare 대시보드 → **Workers & Pages → Create → Pages**에서 GitHub 저장소 연결 또는 파일 직접 업로드(Direct Upload).
   - 프레임워크 프리셋 `None`, 빌드 명령 없음, 출력 디렉터리 `/`.
3. **Netlify Drop**
   - `https://app.netlify.com/drop`에 앱 파일들이 담긴 폴더를 드래그 앤 드롭하면 즉시 HTTPS URL이 발급됩니다.

> 주의: 기존 `cap` 폴더에 다른 리소스 폴더(`01 Pop` 등)가 함께 있다면, 호스팅에는 위 PWA 파일들과 `icons/` 폴더만 별도로 묶어서 업로드하세요.

## 앱으로 설치하는 방법

### PC (Windows 11)
- **Microsoft Edge:** 배포 URL 접속 → 주소창 오른쪽의 **앱 설치** 아이콘 클릭 → `설치` (또는 `⋯ → 앱 → 이 사이트를 앱으로 설치`).
- **Google Chrome / Brave:** 배포 URL 접속 → 주소창 오른쪽의 **설치** 아이콘(모니터+화살표) 클릭 → `설치`.

### 안드로이드 스마트폰
- **Chrome:** 배포 URL 접속 → 우상단 `⋮` 메뉴 → **홈 화면에 추가 / 앱 설치** → `설치`.
- **삼성 인터넷:** 배포 URL 접속 → 우하단 `≡` 메뉴 → **현재 페이지 추가 → 앱스 화면** 또는 주소창의 `+` 설치 버튼 클릭.

## 추후 설정 상수 변경 및 캐시 버전 갱신 방법

1. [app.js](./app.js) 상단의 `CONFIG` 값을 수정합니다.
   - `DEFAULT_TARGET_SCORE`: 기본 목표 점수 (`80000000`)
   - `DEFAULT_LEVEL_BONUS`: 기본 레벨 보너스 (`55.0`)
   - `MAX_LEVEL_BONUS`: 레벨 보너스 상한 (`56.0`)
   - `LEVEL_BONUS_STEP`: 레벨 보너스 증감 단위 (`0.1`)
   - `BOOST_RATE`: 추가점수 부스트 비율 (`15`)
   - `QUICK_TARGETS`: 빠른 목표 점수 프리셋 목록
2. [sw.js](./sw.js) 상단의 `CACHE_VERSION` 값을 반드시 올립니다.
   ```js
   const CACHE_VERSION = "score-calc-v1.0.1"; // 예: 1.0.0 -> 1.0.1
   ```
3. 변경된 `app.js`, `sw.js` 등을 다시 배포합니다.
4. 사용자가 앱을 열면 서비스 워커가 새 캐시를 받아 구버전 캐시를 자동 삭제하고 `새 버전 적용됨` 상태로 전환합니다. (즉시 확인하려면 앱을 닫았다 다시 열거나 강력 새로고침)
