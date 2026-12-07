# DUOTONE 궤도 리듬 스튜디오

Chrome에서 두 행성의 궤도를 따라 연주하는 정적 웹 리듬게임입니다. 소스와 내장 그래픽, 오리지널 곡 First Light, Switchback, Afterimage를 독립적으로 제작했습니다.

## 게임 실행

배포된 DUOTONE.html 또는 빌드한 dist/index.html을 Chrome으로 열고 **플레이 시작**을 누릅니다. 기본 설정에서 문자·숫자·기호·방향키·숫자패드·Shift 등 여러 물리 키로 같은 박자를 연주할 수 있습니다. 설정의 키 제한에서 개별 키를 제외하거나 허용 목록을 구성합니다. 터치스크린은 무대를 탭합니다. Esc로 일시 정지하며, R은 연주 중에는 박자 입력, 실패·정지·완료 화면에서는 재시작에 사용합니다. 브라우저·운영체제 예약 단축키는 사용할 수 없습니다. 설정에서 키, 판정 난이도, 입력·시각 오프셋, 효과음과 렌더링 품질을 조절할 수 있습니다. 기본 모드는 실패하면 멈추고 연습 모드는 다음 타일로 진행합니다.

기본 곡과 ZIP 채보, 에디터의 경로는 같은 평면 타일 기하를 사용합니다. 직선은 직사각형 타일로 이어지고, 회전 행성은 고정 행성을 중심으로 원을 그립니다.

재생하면 무대가 창 전체로 넓어집니다. 착지한 타일은 밝아지고 판정은 그 타일 위에 잠시 남습니다. 행성이 교대할 때 빨강과 파랑 잔상은 각각 지나온 궤적을 따릅니다. 이 연출은 [공식 출시 트레일러](https://store.steampowered.com/app/977950/A_Dance_of_Fire_and_Ice/)의 9초대 계단과 45초대 직선 플레이를 참고했습니다.

원작의 단일 박자 입력과 키 제한 동작은 [원작자 조작 안내](https://fizzd.itch.io/a-dance-of-fire-and-ice)와 [7th Beat Games 업데이트 공지](https://store.steampowered.com/oldnews/?appids=977950&feed=steam_community_announcements)를 참고했습니다.

## ZIP 맵

**커스텀 채보 가져오기**에서 ZIP을 선택하거나 게임 창에 놓습니다. 채보, 음원, 장식은 브라우저 내부에서 처리합니다. ZIP 안에서 채보의 위치를 기준으로 음원·이미지의 상대 경로를 해석합니다. 맵이 여러 개면 재생할 채보를 고릅니다. 보고서에서 연결된 음원과 첫 입력 시각을 확인한 뒤 **바로 플레이**를 누릅니다. ZIP과 함께 개별 파일, 폴더, 드래그 앤 드롭도 지원합니다. 음원 누락 시 가이드 비트를 사용합니다. 테스트용 First-Light.zip에는 직접 만든 채보와 해당 곡의 OGG가 들어 있습니다.

가져온 레벨, 음원, 설정과 기록은 해당 브라우저의 IndexedDB에 저장됩니다. 채보 에디터로 타일 방향을 추가하거나 JSON을 조정하고, 저장·시험 플레이·.adofai 내보내기를 할 수 있습니다.

## 타이밍과 호환 범위

AudioContext의 출력 시각과 키·터치 이벤트의 타임스탬프를 비교합니다. 각 타일의 입력 시각, 회전 방향과 변속 위치는 재생 전에 계산합니다. 판정 범위는 BPM, 각도, 난이도, ScaleMargin에 따라 달라지며 Perfect, Early/Late Perfect, Early/Late의 기본 경계는 각각 30°, 45°, 60°입니다. 빠른 BPM에서는 등급별 최소 허용 시간이 적용됩니다. 이른 입력 한 번은 회복할 수 있고 연타가 누적되면 Overload가 발생합니다. [판정 계산](https://7thbeat.notion.site/Timing-Window-Calculations-a80645e4f14f487b9696a244e1727c57) · [Overload 설명](https://7thbeat.notion.site/Overload-Mechanic-6e344f3987e441308228377a68822b5b)

설정과 가져오기 보고서의 **이벤트 호환성 표**에 지원 범위를 표시합니다. 복합 충돌 장식, 조건부 타이밍 이벤트, 일부 분할 회전은 차단합니다. 일부 셰이더, 특수 트랙 스타일, 시각적 조건 분기는 경고 후 간소화합니다. 기본 효과음은 독립적으로 합성합니다.

독립 타이밍 라이브러리 SharpFAI 1.1.6의 GetNoteTimesNew와 비교했습니다. 창작마당 채보 세 개와 별도로 만든 21가지 조합에서 카운트인을 음원 기준으로 환산한 2,659개 목표 시각의 최대 차이는 0.00005ms 미만이었습니다. 이는 파일의 계산 결과 비교입니다. 기기별 스피커 및 키보드 지연이나 원작의 모든 판정·시각 효과까지 측정한 값은 아닙니다.

| 창작마당 검증 맵 | 입력 타일 | 첫 입력 | 마지막 입력 |
| --- | ---: | ---: | ---: |
| R | 726 | 1.360초 | 140.027초 |
| Triple Sec | 571 | 2.190초 | 123.271초 |
| Crossing Notes | 1,235 | 1.506초 | 168.756초 |

검증에 사용한 타사 맵과 음원은 배포물에서 제외했습니다. 원작과의 하드웨어 체감 판정 비교 및 실물 Chromebook 검증은 남아 있습니다.

## 개발과 테스트

Node.js 22 이상과 pnpm으로 소스 디렉터리에서 실행합니다.

```sh
pnpm install
pnpm dev
pnpm test
pnpm test:e2e
pnpm build
```

Playwright 테스트는 설치된 Google Chrome의 chrome 채널을 사용합니다. 빌드한 dist/index.html 한 파일에 워커, 오리지널 음원, 글꼴, 자바스크립트와 스타일이 들어 있습니다. GitHub Pages의 정적 배포 루트에 이 파일을 올리면 실행됩니다.

src/chart.ts는 파서와 타임라인, src/play.ts는 입력·판정·체크포인트, src/audio.ts와 src/sound.ts는 오디오 출력과 효과음을 담당합니다. src/render.ts와 src/compositor.ts는 WebGL/Canvas 렌더링을, src/import.worker.ts는 ZIP과 레벨 자산 처리를 담당합니다. src/music.ts에 내장곡의 합성 악보가 있습니다.

참고 자료는 [SharpFAI](https://github.com/adofaiex/SharpFAI), [ADOFAI-JS](https://github.com/adofaiex/ADOFAI-JS)와 [레벨 파일 형식](https://learn.modrift.org/libs/level-format)입니다. 서드파티 소프트웨어와 글꼴 고지는 THIRD-PARTY-NOTICES.txt에 있습니다.
