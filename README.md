# DUOTONE · Orbit Sessions

[브라우저에서 플레이](https://haepul.github.io/duotone-orbit-sessions/) · [First Light 플레이 영상](https://haepul.github.io/duotone-orbit-sessions/first-light-play.mp4) · [이미지와 음원이 들어 있는 예제 ZIP](https://haepul.github.io/duotone-orbit-sessions/First-Light.zip)

크롬북이나 PC에서 위 링크를 열고 곡을 고릅니다. 커스텀 레벨은 **ZIP 맵 가져오기 → 파일 선택**에서 압축 파일을 그대로 열면 됩니다. 호환성 보고서에서 음원·이미지와 이벤트 지원 여부를 확인한 뒤 재생하세요. 브라우저가 선택한 파일을 기기 안에서 처리합니다.

웹 버전 소스는 `web/`에 있습니다. 해당 폴더에서 `pnpm install --frozen-lockfile` 후 `pnpm run build:pages`를 실행하면 `dist-pages/`에 배포 파일을 생성합니다. GitHub Pages는 `main`의 `docs/`를 제공합니다.

## Windows 다운로드

Windows x64용 Godot 4.5.1 리듬 게임입니다. 배포본은 DUOTONE.exe를 직접 실행하면 됩니다. 세 곡의 오리지널 음원과 게임 데이터는 실행 파일 안에 포함되어 있습니다.

[Windows 실행 파일 다운로드](https://github.com/haepul/duotone-orbit-sessions/releases/latest/download/DUOTONE.exe) · [예제 맵 ZIP](https://github.com/haepul/duotone-orbit-sessions/releases/latest/download/First-Light.zip)

## 연주

곡을 고르고 **연주 시작**을 누르세요. 회전하는 행성이 다음 타일의 중심에 닿는 순간 키를 누릅니다. 여러 키를 번갈아 쓸 수 있고, 설정에서 허용할 키나 제외할 키를 직접 지정할 수 있습니다. 입력 오프셋은 5ms 단위로 조정합니다. 일찍 누르는 습관을 보정하려면 음수, 늦게 누르는 습관을 보정하려면 양수로 조정하세요.

- **Esc**로 잠시 멈추거나 재개합니다. **F11**로 전체 화면을 전환합니다.
- 플레이 도중 **R**은 리듬 키입니다. 일시 정지·결과 화면에서는 처음부터 다시 시작합니다.
- 연습 모드에서는 놓친 타일 다음으로 계속 진행합니다. 모드별 최고 진행률과 설정은 해당 Windows 사용자 계정에 저장됩니다.
- 홀드는 시작 타일에서 누른 키를 끝 타일에 맞춰 놓습니다. 멀티탭은 서로 다른 키를 함께 눌러 연주합니다.

## 커스텀 채보

곡 선택 화면에 ZIP을 끌어 놓거나 **ZIP · 채보 가져오기**를 선택하세요. ZIP 안에 맵이 여러 개면 각각 트랙 목록에 추가됩니다. 개별 .adofai 파일도 열 수 있습니다. OGG Vorbis, MP3, WAV 음원은 채보에서 지정한 상대 경로로 찾습니다. 음원이 없으면 타일 시각에 가이드음이 재생됩니다. 가져온 파일 경로를 기억하므로 파일을 옮기면 새 위치에서 다시 가져오세요.

각도·레거시 경로, 변속, 회전 반전, 중간 회전, 정지, 홀드, 멀티탭, 다중 행성, 체크포인트를 처리합니다. MoveTrack과 RecolorTrack은 타일 범위와 박자에 따라 보간합니다. 필터, 반복 장식과 일부 커스텀 연출에는 차이가 있습니다. 곡 선택 화면의 호환성 정보에서 확인할 수 있습니다. FreeRoam, 조건부 판정 이벤트, 필수 모드와 충돌 장식은 재생할 때 차단합니다.

## 소스 열기

Godot 4.5.1에서 project.godot을 가져온 뒤 F6 또는 F5로 실행합니다. 공식 Windows 내보내기 템플릿을 설치한 뒤 **프로젝트 → 내보내기 → Windows Desktop**에서 저장 위치를 선택하면 단일 실행 파일로 빌드할 수 있습니다. 게임 로직은 GDScript로 작성했습니다. 엔진 및 서드파티 저작권 고지는 LICENSE-Godot.txt와 LICENSE-Godot-third-party.txt에 들어 있습니다.
