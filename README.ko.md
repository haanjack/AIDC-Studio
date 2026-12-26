# AIDC Studio

**AI 데이터센터를 설계하고 워크로드를 돌려 예상 성능을 확인하는 오픈소스 도구입니다.** 랙을 배치하고 전력·냉각 설비와 네트워크를 연결해 용량과 병목을 점검합니다. 웹 브라우저와 데스크톱 앱에서 사용할 수 있습니다.

[English](README.md) · [다운로드](https://github.com/haanjack/AIDC-Studio/releases/latest) · [최신 변경점](#최신-변경점) · [사용 설명서](docs/guides/USER-MANUAL.ko.md)

[![AMD Helios 컴퓨트 랙 14대와 공용 냉각수 배관을 배치한 1,008 GPU 데이터 홀](docs/images/aidc-studio-hall-ko.jpg)](https://haanjack.github.io/AIDC-Studio-Media/videos/studio-tour-ko.mp4?v=pd-power-slo)

**[전체 영상 · 3분 47초](https://haanjack.github.io/AIDC-Studio-Media/videos/studio-tour-ko.mp4?v=pd-power-slo)**

AMD Helios의 3랙·14랙 팟을 살펴봅니다. MI355X에서 DeepSeek-R1의 처리량과 전력을 비교하고, 32노드 단위로 2 SU에서 32 SU까지 확장합니다. 1,024 GPU·4 SU의 Rail 0에서 장비 장애와 복구를 확인합니다.

[MI355X·Helios 규모별 토폴로지 · 35초](https://haanjack.github.io/AIDC-Studio-Media/videos/scale-ko.mp4?v=mi3xx-su32) · [예제 프로젝트 파일](examples/architecture/)

## 기능별 데모

전체 영상과 기능별 데모 7편 모두 한국어 자막이 있습니다. 미리보기를 누르면 무음 영상이 재생됩니다.

| 설계할 때 확인할 내용 | 데모 |
| --- | --- |
| **SU를 데이터 홀에 어떻게 배치할까?**<br><br>GPU·CPU·스토리지 랙과 스위치, 냉각 장비를 하나의 SU로 구성합니다. 배치안을 계산해 적용하고, 평면도에서 랙 두 열을 확대한 뒤 3D에서 통로를 살펴봅니다. 상부 트레이에서 Helios 랙 전면 포트까지 배선을 따라간 뒤 관리 전용 랙도 살펴봅니다. | [![Helios 랙 상부의 트레이와 케이블 인입부](docs/media/planning.webp)](https://haanjack.github.io/AIDC-Studio-Media/videos/planning-ko.mp4?v=mi3xx-su32)<br>[SU 구성과 데이터 홀 배치 · 1분 40초](https://haanjack.github.io/AIDC-Studio-Media/videos/planning-ko.mp4?v=mi3xx-su32) |
| **이 포트는 어디로 연결될까?**<br><br>MI355X 랙의 N8 서버에서 be3 포트를 선택하고, Rail 3에서 같은 400 Gb/s 광케이블이 리프 U19의 P4로 이어지는지 확인합니다. 서버 관리 포트에서 상부 트레이를 거쳐 스위치까지 배선을 따라간 뒤 워크로드에 필요한 대역폭을 점검합니다. | [![MI355X 랙의 서버 포트와 네트워크 연결](docs/media/network.webp)](https://haanjack.github.io/AIDC-Studio-Media/videos/network-ko.mp4?v=mi3xx-su32)<br>[포트·케이블·네트워크 · 1분 9초](https://haanjack.github.io/AIDC-Studio-Media/videos/network-ko.mp4?v=mi3xx-su32) |
| **SU마다 서버가 어떻게 연결될까?**<br><br>MI355X 4 SU가 공용 스파인 10대를 사용합니다. Rail 0에서 SU 내부 배선과 포트를 확인하고 리프 한 대를 정지·복구합니다. | [![미리보기](docs/media/rail-topology.webp)](https://haanjack.github.io/AIDC-Studio-Media/videos/rail-topology-ko.mp4?v=mi3xx-su32)<br>[네트워크 토폴로지 · 36초](https://haanjack.github.io/AIDC-Studio-Media/videos/rail-topology-ko.mp4?v=mi3xx-su32) |
| **케이블이나 NIC 장애가 학습에 어떤 영향을 줄까?**<br><br>MI355X 1,024 GPU·4 SU에서 30배속으로 학습을 재생하며 케이블과 NIC를 정지하고 복구합니다. | [![미리보기](docs/media/network-fault-replay-ko.webp)](https://haanjack.github.io/AIDC-Studio-Media/videos/network-fault-replay-ko.mp4?v=mi3xx-su32)<br>[케이블·NIC 장애 · 21초](https://haanjack.github.io/AIDC-Studio-Media/videos/network-fault-replay-ko.mp4?v=mi3xx-su32) |
| **Prefill·Decode 구성에 따라 처리량과 전력이 어떻게 달라질까?**<br><br>먼저 MI355X GPU 96대에서 DeepSeek-R1의 사용자별 생성 속도와 전체 출력 처리량을 비교하는 곡선을 봅니다. 이어서 P/D 비율별 출력 처리량, 평균 IT 전력, 100만 토큰당 에너지를 비교합니다. 지연 목표를 고정한 시뮬레이션에서 P/D 복제본 구성을 조정하면 같은 출력에서 평균 IT 전력이 15.5% 줄고, 같은 140 kW IT 피크 상한에서 최대 출력이 34.4% 늘어납니다. 마지막에는 시간대별 설비 전력 분석을 살펴봅니다. | [![시간대별 IT 장비와 냉각 설비의 전력 수요](docs/media/workload-power.webp)](https://haanjack.github.io/AIDC-Studio-Media/videos/workload-power-ko.mp4?v=pd-power-slo)<br>[워크로드와 전력 · 1분 2초](https://haanjack.github.io/AIDC-Studio-Media/videos/workload-power-ko.mp4?v=pd-power-slo) |
| **모든 랙에 냉각수가 충분히 공급될까?**<br><br>Helios 공용 배관을 살펴본 뒤 MI355X 설계에서 냉각수 분배 장치(CDU)의 포트를 선택합니다. 공급·환수 방향, 연결 배관과 계산 유량을 확인하고 랙별 온도와 홀 내부 기류를 살펴봅니다. [배관 배치 검증](docs/guides/TCS-ROUTING.md) | [![공용 배관과 계산 유량, 공기 온도 분포](docs/media/cooling.webp)](https://haanjack.github.io/AIDC-Studio-Media/videos/cooling-ko.mp4)<br>[수랭과 공기 흐름 · 1분 8초](https://haanjack.github.io/AIDC-Studio-Media/videos/cooling-ko.mp4) |
| **512 GPU에서 1,024 GPU로 확장하면?**<br><br>2 SU와 4 SU의 배관을 비교합니다. 리프 한 대가 멈추면 Rail 0 업링크 용량이 60.8에서 45.6 Tb/s로 줄어듭니다. | [![미리보기](docs/media/what-if.webp)](https://haanjack.github.io/AIDC-Studio-Media/videos/what-if-ko.mp4?v=mi3xx-su32)<br>[설계 비교와 장애 대응 · 1분 13초](https://haanjack.github.io/AIDC-Studio-Media/videos/what-if-ko.mp4?v=mi3xx-su32) |

시뮬레이션 수치는 계획 단계의 추정값입니다. 구매·시공 전에는 현장 조건과 장비별 요구사항을 확인하세요. [영상 파일 모음](https://github.com/haanjack/AIDC-Studio-Media) · [스토리지 시나리오](docs/guides/USER-MANUAL-FEATURES.ko.md) · [CDU 정지 실습](docs/guides/USER-MANUAL.ko.md)

## 예시 프로젝트 열기

홈의 **튜토리얼**에서 GPU 랙 두 대로 구성한 클러스터를 실습할 수 있습니다. **예시 프로젝트**에는 AMD Instinct와 Helios, NVIDIA DGX와 NVL72, Rubin·Groq 혼합 상면, Tenstorrent Blackhole 등 여러 구성이 있습니다. 예제별 제조사 사양과 계획 가정은 [클러스터 레퍼런스](docs/guides/CLUSTER-REFERENCES.ko.md)에 정리했습니다.

**문서**에서 같은 설계의 자재 명세서, 케이블 목록, 도면과 3D 모델을 내보낼 수 있습니다.

## 최신 변경점

**v0.1.20** 복도 폭을 설정하고 트레이에서 랙으로 들어가는 배선과 관리 포트를 3D로 확인할 수 있습니다. DeepSeek-R1 추론에서는 Prefill·Decode 구성별 출력 처리량, IT 전력, 출력 100만 토큰당 에너지를 비교할 수 있습니다. 워크로드를 재생하면 단계별 대기열과 누적 출력 토큰 수가 함께 표시됩니다. [릴리스 노트](https://github.com/haanjack/AIDC-Studio/releases/tag/v0.1.20) · [전체 릴리스 기록](https://github.com/haanjack/AIDC-Studio/releases)

## 설치와 실행

### Linux, Windows, macOS 다운로드

| 배포판 | 실행 방법 |
| --- | --- |
| [Linux 데스크톱판 tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.20/aidc-studio-0.1.20-desktop-linux64.tar.gz) | 압축을 풀고 `aidc-studio-desktop/aidc-studio`를 실행합니다. Electron과 Node.js가 들어 있습니다. |
| [Linux 서버판 tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.20/aidc-studio-0.1.20-server-linux64.tar.gz) | Node.js 24가 설치된 환경에서 압축을 풉니다. `aidc-studio` 폴더에서 `sh start.sh`를 실행한 뒤 `http://localhost:8787`에 접속합니다. |
| [Windows 데스크톱 설치 파일](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.20/aidc-studio-0.1.20-desktop-win64-setup.exe) | 설치 후 시작 메뉴에서 **AIDC Studio Desktop**을 엽니다. |
| [Windows 서버 설치 파일](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.20/aidc-studio-0.1.20-server-win64-setup.exe) | Node.js 24가 필요합니다. 시작 메뉴에서 **AIDC Studio Server**를 실행하면 브라우저에서 앱이 열립니다. |
| macOS 데스크톱 ZIP: [Apple Silicon](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.20/aidc-studio-0.1.20-desktop-macos-arm64.zip) · [Intel](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.20/aidc-studio-0.1.20-desktop-macos-x64.zip) | macOS 13 이상에서 압축을 풀고 **AIDC Studio.app**을 응용 프로그램 폴더로 옮깁니다. 처음 실행이 차단되면 [Apple 안내](https://support.apple.com/ko-kr/102445)를 참고하세요. |
| [macOS 서버판 tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.20/aidc-studio-0.1.20-server-macos.tar.gz) | Node.js 24가 설치된 환경에서 압축을 풀고 `aidc-studio` 폴더에서 `sh start.sh`를 실행합니다. |

Windows 포터블 ZIP도 제공합니다. 각 패키지의 SHA-256 값은 GitHub 릴리스에서 확인할 수 있습니다. 사용 중인 버전과 업데이트는 **설정 → 앱 정보**에서 확인합니다. [최신 릴리스](https://github.com/haanjack/AIDC-Studio/releases/latest) · [패키지 안내](tools/release/README-RELEASE.md)

### 소스에서 실행

Node.js 24를 사용합니다.

```sh
npm ci
npm run build
npm run server
```

기본 접속 주소는 `http://localhost:8787`입니다. 같은 네트워크의 다른 컴퓨터에서도 접속하려면 `npm run server:remote -- --port 9000`으로 서버를 띄웁니다. 다른 컴퓨터에서 `http://<서버-IP>:9000`을 엽니다. 인터넷 공개와 HTTPS는 별도 설정이 필요합니다. [서버 실행과 원격 접속](docs/guides/SERVER.ko.md)

소스에서 실행할 때는 **환경설정 → ChatGPT · Claude**에서 데스크톱 AI에 설계와 해석 결과를 읽기 전용으로 공유할 수 있습니다. 앱 안에서 로컬 모델을 쓰려면 **환경설정 → AI 연결 → Ollama 모델 찾기**를 선택하세요. [로컬 AI와 MCP 연결 방법](docs/guides/USER-MANUAL-FEATURES.ko.md#로컬-mcp)

## 문서

- **사용하기** · [사용 설명서](docs/guides/USER-MANUAL.ko.md) · [기능별 안내](docs/guides/USER-MANUAL-FEATURES.ko.md) · [레퍼런스](docs/guides/USER-MANUAL-REFERENCE.ko.md) · [설계 흐름](docs/guides/DESIGN-WORKFLOW.ko.md)
- **계산 근거 읽기** · [수랭 배관망](docs/guides/LIQUID-COOLING-MODEL.ko.md) · [전력·열수지](docs/guides/ENERGY-THERMAL-STUDY.ko.md) · [추론 벤치마크 연결](docs/INFERENCE-BENCHMARKS.md)
- **배포 및 연동** · [배포판 안내](tools/release/README-RELEASE.md) · [내보내기 스키마](packages/core/src/export/SCHEMA.md)

## 라이선스와 출처

카탈로그는 공개 사양, 발표 자료에 나온 수치, 설계 검토용 추정치를 구분합니다. 모델과 텍스처의 출처 및 라이선스는 자산 목록에서 확인할 수 있습니다. [자산 출처](apps/web/public/assets/CREDITS.json) · [벤치마크 출처](docs/INFERENCE-BENCHMARKS.md)

[Apache License 2.0](LICENSE) · [NOTICE](NOTICE) · [제3자 라이선스](THIRD_PARTY_NOTICES.md) · [상표 안내](TRADEMARKS.md)
