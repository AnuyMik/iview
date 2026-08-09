# 릴리스와 배포

## 1. 배포 형태

iView는 공개 VS Code Marketplace 배포를 기본으로 한다.

- Marketplace 확장 ID: `kim0woo.iview`
- 설치 단위: `.vsix`
- 기본 업데이트: Marketplace 자동 업데이트
- 보조 배포: 오프라인 설치와 롤백용 직접 VSIX/tar.gz

VS Code Settings Sync는 로컬 데스크톱에 설치된 Marketplace 확장 목록과 활성화 상태를 여러 머신에 동기화한다. Remote SSH, WSL, Dev Container의 Remote Extension Host에는 필요에 따라 별도로 설치한다.

## 2. 버전 정책

SemVer를 사용한다.

- `0.x.x`: preview 단계
- patch: 버그 수정 (`0.4.3 → 0.4.4`)
- minor: 하위 호환 기능 추가 (`0.4.3 → 0.5.0`)
- `1.0.0`: 안정성 약속

Conventional Commit prefix를 사용한다: `feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`.

## 3. 버전 변경

버전을 변경할 때 다음 위치를 함께 확인한다.

1. [`package.json`](../../package.json)의 `version`
2. [`package-lock.json`](../../package-lock.json)의 root version
3. [`CHANGELOG.md`](../../CHANGELOG.md)의 새 릴리스 항목
4. 루트 [`README.md`](../../README.md)의 VSIX 파일명
5. 직접 배포를 유지한다면 `packaging/internal/`의 버전, 릴리스 노트와 체크섬

## 4. Marketplace 릴리스 절차

### A. 검증

```bash
npm ci
npm run check
npm test
```

수동 QA는 [개발 가이드](development.md#6-수동-qa-체크리스트)를 따른다.

### B. VSIX 생성과 검사

```bash
npm run package
npx vsce ls
```

`.vscodeignore`는 테스트, 샘플, 내부 배포물과 `node_modules`를 설치 패키지에서 제외한다. README가 연결하는 `docs/autogen/` 문서는 함께 제공한다.

### C. 수동 게시

첫 게시와 수동 릴리스는 Visual Studio Marketplace의 Publisher 관리 페이지에서 진행한다.

1. `kim0woo` Publisher를 선택한다.
2. **New extension → Visual Studio Code**를 선택한다.
3. 생성된 `iview-<version>.vsix`를 업로드한다.
4. Marketplace 검사 결과와 공개 페이지를 확인한다.
5. 별도 머신에서 `kim0woo.iview`를 설치해 최종 확인한다.

계정 비밀, PAT 또는 인증 코드는 저장소나 패키지에 넣지 않는다. 자동 게시를 도입할 때는 장기 PAT보다 Microsoft Entra ID 기반 인증을 우선한다.

## 5. 직접 VSIX 설치와 롤백

Marketplace를 사용할 수 없는 환경에서는 VSIX를 직접 설치한다.

```bash
code --install-extension ./iview-0.4.3.vsix --force
```

Windows PowerShell:

```powershell
code --install-extension .\iview-0.4.3.vsix --force
```

설치 확인:

```bash
code --list-extensions --show-versions | grep '^kim0woo\.iview@0\.4\.3$'
```

롤백은 보관한 이전 버전의 VSIX를 `--force`로 다시 설치한다. 직접 설치한 VSIX는 자동 업데이트가 기본적으로 꺼지므로 Marketplace 설치와 혼동하지 않는다.

## 6. 배포 전 보안 체크

- 샘플 이미지, 내부 경로, 테스트 데이터가 VSIX에 포함되지 않았는지 확인한다.
- README와 CHANGELOG의 외부 이미지 URL은 HTTPS만 사용한다.
- SVG 아이콘이나 신뢰되지 않은 SVG 배지를 포함하지 않는다.
- `.env`, PAT, API 키와 계정 자격 증명을 포함하지 않는다.
- 직접 배포물을 제공할 때는 SHA-256 체크섬을 함께 보존한다.
