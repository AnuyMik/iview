# iView 0.4.3 사내 설치

이 배포물은 사용자가 명시적으로 선택한 대형 이미지를 동기 비교하는 VS Code 확장입니다.

## Windows 로컬 설치

PowerShell에서 압축을 푼 디렉터리로 이동한 뒤 실행합니다.

```powershell
powershell -ExecutionPolicy Bypass -File .\install-windows.ps1
```

## WSL Remote 설치

WSL 터미널에서 압축을 푼 디렉터리로 이동한 뒤 실행합니다.

```bash
bash ./install-wsl.sh
```

Windows 로컬과 WSL Remote에서 모두 사용하려면 두 환경에 각각 설치해야 합니다.

## 수동 설치

```bash
code --install-extension ./iview-0.4.3.vsix --force
```

## 무결성 확인

Linux/WSL:

```bash
sha256sum -c SHA256SUMS
```

PowerShell:

```powershell
(Get-FileHash .\iview-0.4.3.vsix -Algorithm SHA256).Hash.ToLower()
```

출력값이 `SHA256SUMS`의 값과 같아야 합니다.
