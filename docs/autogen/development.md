# 개발 가이드

## 1. 환경

- Node.js: 현재 검증 환경 `v24.16.0`
- npm: 현재 검증 환경 `11.13.0`
- VS Code engine: `^1.96.0`
- 패키저: `@vscode/vsce` (`devDependencies`)

설치:

```bash
npm install
```

`package-lock.json`은 확장 프로젝트이므로 함께 관리한다.

## 2. 파일 구조

```text
iview/
├── package.json                 # 확장 manifest와 scripts
├── package-lock.json
├── src/
│   ├── extension.js             # Extension Host 진입점
│   └── selection.js             # 명시적 선택 필터링
├── media/
│   ├── viewer.js                # webview 상태와 UI 동작
│   ├── viewer.css               # 레이아웃/최근접 표시
│   ├── geometry.js              # 순수 좌표 수학
│   └── decoder.js               # Worker/Node 겸용 PNM/BMP 디코더
├── test/                        # node:test 회귀 테스트
├── packaging/internal/          # 사내 배포 템플릿
├── docs/autogen/                # 이 개발 문서
└── dist/                         # 생성된 사내 tar.gz (gitignore)
```

`sample/`은 실제 검증 자료이며 VSIX에서 제외된다. 샘플 파일을 수정하거나 배포물에 포함하지 않는다.

## 3. 기본 개발 루프

```bash
npm run check
npm test
npm run package
```

- `check`: Extension Host, selection, viewer, decoder, geometry JavaScript 구문 검사
- `test`: `node:test` 기반 단위/회귀 테스트
- `package`: runtime 파일만 포함한 VSIX 생성

현재 테스트 수는 24개다. 기능을 추가할 때 테스트 수 자체보다 기존 불변 조건이 계속 검증되는지를 우선한다.

## 4. 로컬 설치와 확인

WSL/리눅스:

```bash
code --install-extension ./iview-0.4.3.vsix --force
```

Windows PowerShell:

```powershell
code --install-extension .\iview-0.4.3.vsix --force
```

설치 후 `Developer: Reload Window`를 실행한다. 로컬 Windows Extension Host와 WSL Remote Extension Host는 별도이므로 필요한 환경마다 설치한다.

버전 확인:

```bash
code --list-extensions --show-versions | grep '^kim0woo\.iview@'
```

## 5. 기능별 변경 지점

### 지원 확장자 추가

1. [`src/selection.js`](../../src/selection.js)의 `IMAGE_EXTENSIONS`에 추가한다.
2. [`package.json`](../../package.json)의 `customEditors.selector`와 Explorer menu 정규식을 갱신한다.
3. 네이티브 형식이면 viewer의 custom set에는 추가하지 않는다.
4. 커스텀 디코딩이면 `CUSTOM_EXTENSIONS`, Worker `kind`, decoder를 함께 확장한다.
5. 대소문자, 중복, 단일 선택 테스트를 추가한다.

### 새 디코더 추가

- 디코더는 Node 테스트에서 `require()`할 수 있고 Worker에서도 실행할 수 있는 UMD 형태를 유지한다.
- 원본 해상도 전체 픽셀을 반환한다.
- 성공 결과 버퍼는 transferable로 반환한다.
- 잘못된 header, truncate, 지원하지 않는 compression을 명시적 오류로 처리한다.
- 작은 binary fixture를 코드에서 생성해 채널 순서와 row orientation을 검증한다.

### 확대/이동 변경

- 좌표 계산은 `viewer.js`에 직접 중복하지 말고 `geometry.js`의 순수 함수로 추가한다.
- “포인터 아래 원본 좌표가 확대 전후 동일” 테스트를 유지한다.
- 모든 panel이 동일 `centerX/Y/zoom`을 사용해야 한다.
- 임의 단계 스냅을 추가하지 않는다.

### 픽셀 그리드 변경

- CSS background나 이미지 내부 transform으로 되돌리지 않는다.
- panel 크기의 screen-space canvas를 유지한다.
- 새 webview의 `Grid: OFF` 기본값과 전체 배율 ON 상태를 모두 테스트한다.
- 100% 미만에서는 원본 픽셀 step을 정수로 유지하면서 화면 간격이 최소 1px이 되도록 한다.
- 900%와 최대 6400%에서 `visible`이 유지되는 회귀 테스트를 삭제하지 않는다.
- 패널 밖 또는 이미지 밖 선은 clip해야 한다.

### RGB 검사 변경

- source 좌표를 먼저 정수 픽셀로 변환한다.
- PNM/BMP는 표시 canvas에서 한 픽셀만 읽는다.
- 네이티브 이미지는 smoothing이 꺼진 1×1 canvas만 사용한다.
- pointermove마다 직접 읽지 말고 animation frame throttling을 유지한다.

## 6. 수동 QA 체크리스트

### 선택

- [ ] 같은 폴더에서 2~3장을 선택하면 한 행으로 표시된다.
- [ ] 4장 이상은 적응형 그리드로 모두 표시된다.
- [ ] 서로 다른 폴더의 파일을 파일 선택창으로 함께 열 수 있다.
- [ ] 선택하지 않은 파일은 표시되지 않는다.
- [ ] `Open With…`는 한 장만 연다.

### 이미지 무결성

- [ ] PPM/BMP 해상도가 header 값과 일치한다.
- [ ] 1:1에서 픽셀 블록이 정수 화면 픽셀에 맞는다.
- [ ] 확대 시 보간된 경계가 보이지 않는다.
- [ ] 원본 파일 mtime과 checksum이 열기 전후 동일하다.

### 동기화

- [ ] 한 패널에서 휠 확대 시 모든 패널의 같은 좌표가 확대된다.
- [ ] 드래그 시 모든 패널이 같은 source offset으로 이동한다.
- [ ] 크기가 다른 이미지에서 범위 밖 RGB가 `out of bounds`로 표시된다.

### 그리드

- [ ] 상단에 `Grid: ON/OFF` 상태가 명확히 보인다.
- [ ] 처음 연 새 webview에서는 기본값이 OFF다.
- [ ] OFF에서는 모든 배율에서 보이지 않는다.
- [ ] ON에서는 0.1%, 100%, 300%, 900%, 6400%에서 보인다.
- [ ] 100% 미만에서도 UI가 멈추지 않고 선이 원본 픽셀의 정수 배수 경계에 맞는다.
- [ ] 비정수 배율과 드래그 후에도 이미지 픽셀 경계와 일치한다.

### 성능

- [ ] 8MB 이상 이미지 여러 장이 UI freeze 없이 로드된다.
- [ ] 빠르게 세션을 다시 열 때 이전 Worker가 취소된다.
- [ ] RGB 검사 중 pointermove가 과도한 CPU 사용을 만들지 않는다.

### 수동 재로딩

- [ ] 표시 중인 파일 내용을 외부 도구로 변경한 뒤 `R`을 누르면 변경된 픽셀이 보인다.
- [ ] 상단 `Reload` 버튼도 `R`과 동일하게 동작한다.
- [ ] 재로딩 전후 확대 배율과 공통 중심 좌표가 변하지 않는다.
- [ ] 재로딩 중 다시 `R`을 누르면 이전 fetch/Worker가 취소되고 최신 요청이 완료된다.
- [ ] iView 외 편집기에서 `R`은 일반 문자 입력을 방해하지 않는다.
- [ ] 선택하지 않은 같은 디렉터리 파일은 로드되지 않는다.

## 7. 자주 발생할 수 있는 문제

| 증상 | 확인 지점 |
|---|---|
| 우클릭 명령이 없음 | 올바른 local/WSL Extension Host 설치 여부, 창 reload |
| 멀티 선택이 한 장만 표시됨 | Explorer가 전달한 `selectedUris`, `selection.js`, session Map |
| PPM/BMP decode 실패 | magic/header, max value, binary separator, row stride, compression |
| RGB가 다름 | source coordinate floor, canvas color path, 이미지 범위 |
| 그리드가 특정 배율에서 사라짐 | `gridAppearance`, canvas `.visible`, resize/backing store, 0.1%/900%/6400% 회귀 테스트 |
| `R` 후 이전 이미지가 보임 | resource revision query, `cache: 'no-store'`, 활성 iView 패널 여부 |
| 메모리 급증 | 선택 이미지 수와 픽셀 수; 축소로 해결하지 말고 사용자에게 선택 수를 줄이도록 안내 |
