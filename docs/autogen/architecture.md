# 아키텍처

전체 블록 흐름은 [architecture.d2](architecture.d2)에 있다.

## 1. 구성 요소

| 영역 | 파일 | 책임 |
|---|---|---|
| Extension Host | [`src/extension.js`](../../src/extension.js) | custom editor 등록, 선택 세션, webview 보안/메시지, 명령 처리 |
| 선택 정규화 | [`src/selection.js`](../../src/selection.js) | 지원 확장자 필터, 중복 제거, 선택 순서 보존 |
| Webview UI | [`media/viewer.js`](../../media/viewer.js) | 패널 생성, 병렬 로딩, 동기 확대/이동, RGB, 그리드, 단축키 |
| 스타일 | [`media/viewer.css`](../../media/viewer.css) | 적응형 그리드, pixelated 표시, 상태 바와 토글 상태 |
| 좌표 수학 | [`media/geometry.js`](../../media/geometry.js) | 확대 불변점, 표면 위치, 정수 픽셀, 그리드 위치 |
| 커스텀 디코더 | [`media/decoder.js`](../../media/decoder.js) | PNM/BMP 전체 해상도 RGBA 디코딩, Worker 진입점 |

## 2. 선택과 custom editor 세션

`iview.open` 명령은 Explorer가 전달한 `(uri, selectedUris)` 또는 멀티 파일 선택창 결과를 `selectedImageUris()`로 정규화한다.

1. 선택 중 하나를 anchor URI로 정한다.
2. `ImagePreviewProvider.selections`에 `anchor → selected URIs`를 저장한다.
3. `vscode.openWith(anchor, "iview.imagePreview")`를 실행한다.
4. provider는 선택 파일들의 부모 디렉터리만 `localResourceRoots`에 등록한다.
5. webview가 `ready`를 보내면 provider가 `initialize` 메시지로 선택 목록을 전달한다.

동일 anchor의 panel이 이미 열려 있으면 `sessions`에 저장된 refresh callback으로 목록을 갱신한다. 마지막 panel이 닫히면 selection/session Map을 정리한다.

## 3. Extension Host ↔ Webview 메시지

| 방향 | `type` | 데이터/동작 |
|---|---|---|
| Webview → Host | `ready` | 초기 선택 목록 요청 |
| Host → Webview | `initialize` | `currentUri`, `entries[]` 전달 |
| Host → Webview | `fatalError` | 초기화 실패 메시지 전달 |
| Host → Webview | `reload` | 활성 iView 패널의 현재 선택 파일 재로딩 요청 |
| Webview → Host | `reveal` | 해당 URI를 Explorer에서 표시 |
| Webview → Host | `openExternal` | 해당 URI를 단독 iView custom editor로 열기 |

각 entry 계약:

```js
{
  name,         // 표시 파일명
  extension,    // 소문자 확장자
  uri,          // VS Code URI 문자열
  resourceUri,  // webview에서 fetch/img로 접근할 URI
  current       // anchor 여부
}
```

## 4. 로딩과 디코딩 경로

모든 선택 패널은 `Promise.allSettled`로 동시에 로딩한다. 일부 파일이 실패해도 다른 패널은 계속 표시한다.

### PNM/BMP

1. webview가 `resourceUri`를 `fetch`해 `ArrayBuffer`로 읽는다.
2. `decoder.js` 소스로 Blob Worker를 만든다.
3. 파일 버퍼를 transferable로 Worker에 넘긴다.
4. Worker가 `Uint8ClampedArray RGBA`를 생성한다.
5. 픽셀 버퍼를 다시 transferable로 webview에 반환한다.
6. `putImageData()`로 전체 해상도 canvas에 복사한다.

탭 재초기화 또는 수동 reload 시 `AbortController`와 `worker.terminate()`로 이전 작업을 취소한다. 수동 reload는 매번 다른 `iviewReload` query를 붙이고 `cache: 'no-store'`로 fetch한다.

### 네이티브 형식

`<img src="resourceUri">`에 맡긴다. 수동 reload에서는 고유 `iviewReload` query를 붙여 이전 이미지 캐시를 우회한다. RGB 샘플링용으로 별도의 1×1 canvas만 만든다.

### Reload 상태 보존

상단 `Reload` 또는 `R` 입력은 새 선택 목록을 만들지 않고 기존 `entries[]`를 다시 로드한다. 기존 작업을 취소하고 패널 DOM을 다시 만들되, 공유 `zoom`, `centerX`, `centerY`와 마지막 포인터 원본 좌표는 유지한다. 초기 `initialize`만 Fit을 계산한다.

## 5. 좌표계

공유 view 상태:

```text
view = { centerX, centerY, zoom }
```

패널 좌표 `(px, py)`에서 원본 좌표는 다음과 같다.

```text
imageX = centerX + (px - viewportWidth / 2) / zoom
imageY = centerY + (py - viewportHeight / 2) / zoom
```

포인터 중심 확대는 확대 전 원본 좌표를 먼저 구하고, 새 배율에서도 같은 패널 위치에 남도록 `centerX/Y`를 역산한다. 이 계산은 [`geometry.test.js`](../../test/geometry.test.js)의 핵심 회귀 테스트다.

이미지 표면의 화면 좌상단:

```text
left = viewportWidth / 2 - centerX * zoom
top  = viewportHeight / 2 - centerY * zoom
```

1:1에서는 `left/top`을 정수 화면 픽셀로 반올림한다.

## 6. RGB 샘플링

- 공통 포인터 좌표를 각 패널의 정수 원본 픽셀로 변환한다.
- PNM/BMP canvas는 `getImageData(x, y, 1, 1)`로 읽는다.
- 네이티브 `<img>`는 smoothing이 꺼진 1×1 canvas에 해당 source rect만 그려 읽는다.
- pointermove 폭주를 막기 위해 마지막 좌표만 보관하고 다음 animation frame에서 한 번 읽는다.

## 7. 픽셀 그리드

초기 CSS 반복 배경 방식은 900% 부근에서 사라지거나 비정수 배율에서 불규칙해지는 문제가 있었다. 현재 구현은 각 패널 전체 크기의 별도 canvas를 사용한다.

1. 이미지 표면의 화면 좌상단을 구한다.
2. 보이는 이미지 사각형으로 canvas context를 clip한다.
3. `gridAppearance()`가 배율에 맞는 안전한 원본 픽셀 step과 화면 간격을 계산한다.
4. `gridLinePositions(origin, spacing, visibleMin, visibleMax)`로 보이는 선만 계산한다.
5. `devicePixelRatio`에 맞춰 선 중심을 정렬한다.
6. 물리 화면 1픽셀 굵기로 수직/수평선을 그린다.

그리드 ON/OFF는 확대 배율과 독립적이다. 100% 이상에서는 모든 원본 픽셀 경계를 표시한다. 그보다 낮은 배율에서는 한 화면 픽셀보다 촘촘한 선 생성을 피하기 위해 `ceil(1 / zoom)` 원본 픽셀 단위로 건너뛰지만, 표시하는 선은 원본 픽셀 경계에 계속 정렬된다. 따라서 0.1%에서도 선 개수가 화면 크기에 비례하며 UI를 막지 않는다.

## 8. 보안 경계

- CSP 기본값은 `default-src 'none'`이다.
- script는 nonce가 있는 확장 리소스만 허용한다.
- 이미지/fetch는 webview resource source만 허용한다.
- Worker는 fetch한 신뢰 가능한 `decoder.js`를 Blob으로 생성한다.
- `localResourceRoots`는 선택 파일 부모 디렉터리와 `media/`로 제한한다.
- 사용자 파일명은 `textContent`로 넣고 HTML 문자열로 삽입하지 않는다.

## 9. 메모리 모델

PNM/BMP 한 장에는 대략 다음 메모리가 필요하다.

```text
파일 ArrayBuffer(일시적) + RGBA Worker 결과 + canvas backing store
```

transferable을 사용하므로 Worker 경계에서 파일/RGBA 버퍼를 복제하지 않는다. 다만 `putImageData` 후 canvas backing store가 별도로 존재한다. 의도적으로 축소·캐시·타일링을 하지 않으므로 대량 선택 시 메모리 사용량이 높다.
