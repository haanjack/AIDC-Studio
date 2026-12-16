# AIDC Studio

**AI 데이터센터를 설계하고 워크로드를 돌려 예상 성능을 확인하는 오픈소스 도구입니다.** 랙을 배치하고 전력·냉각 설비와 네트워크를 연결해 용량과 병목을 점검합니다. 웹 브라우저와 데스크톱 앱에서 사용할 수 있습니다.

[English](README.md) · [다운로드](https://github.com/haanjack/AIDC-Studio/releases/latest) · [최신 변경점](#최신-변경점) · [사용 설명서](docs/guides/USER-MANUAL.ko.md)

[![AMD Helios 컴퓨트 랙 14대와 공용 냉각수 배관을 배치한 1,008 GPU 데이터 홀](docs/images/aidc-studio-hall.jpg)](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@91ec19e2d91728174cd7fa14e02ffe5327dddb43/docs/media/studio-tour.mp4)

**[▶ 전체 영상 보기 · 2분 40초](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@91ec19e2d91728174cd7fa14e02ffe5327dddb43/docs/media/studio-tour.mp4)** · [MP4 다운로드](https://raw.githubusercontent.com/haanjack/AIDC-Studio/main/docs/media/studio-tour.mp4)

AMD Helios 랙 한 대에서 시작해 확장 단위(SU)를 구성합니다. 평면도에서 랙 열과 통로를 확인한 뒤, 같은 배치를 3D로 보며 상부 트레이에서 랙 전면의 케이블 다발까지 따라갑니다. 별도의 AMD Instinct MI355X 설계에서는 워크로드에 따른 냉각·전력·네트워크 수요를 살펴보고 GPU 512개와 1,024개 구성을 비교한 뒤 CDU 정지와 복구를 모의합니다.

[0:16 SU 구성](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@91ec19e2d91728174cd7fa14e02ffe5327dddb43/docs/media/studio-tour.mp4#t=16) · [0:31 데이터 홀 배치](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@91ec19e2d91728174cd7fa14e02ffe5327dddb43/docs/media/studio-tour.mp4#t=31) · [1:04 랙 내부 배선](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@91ec19e2d91728174cd7fa14e02ffe5327dddb43/docs/media/studio-tour.mp4#t=64) · [1:12 MI355X 워크로드](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@91ec19e2d91728174cd7fa14e02ffe5327dddb43/docs/media/studio-tour.mp4#t=72) · [1:57 스위치](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@91ec19e2d91728174cd7fa14e02ffe5327dddb43/docs/media/studio-tour.mp4#t=117) · [2:13 설계 비교](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@91ec19e2d91728174cd7fa14e02ffe5327dddb43/docs/media/studio-tour.mp4#t=133)

## 기능별 데모

미리보기를 누르면 해당 영상이 열립니다. 영상은 무음이며 장면이 바뀔 때 짧은 영문 제목이 표시됩니다.

| 설계할 때 확인할 내용 | 데모 |
| --- | --- |
| **SU를 데이터 홀에 어떻게 배치할까?**<br><br>GPU·CPU·스토리지 랙과 스위치, 냉각 장비를 하나의 SU로 구성합니다. 배치안을 계산해 적용하고, 평면도에서 두 줄의 랙을 확대한 뒤 3D에서 통로와 상부 케이블 트레이를 확인합니다. | [![Helios 랙 구성과 데이터 홀 평면도, 3D 통로](docs/media/planning.webp)](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@91ec19e2d91728174cd7fa14e02ffe5327dddb43/docs/media/planning.mp4)<br>[▶ SU 구성과 데이터 홀 배치 · 1분 29초](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@91ec19e2d91728174cd7fa14e02ffe5327dddb43/docs/media/planning.mp4) |
| **이 포트는 어디로 연결될까?**<br><br>400Gb/s 광케이블의 길이와 연결된 스위치 포트를 확인합니다. 서버 관리 포트에서 상부 트레이를 거쳐 스위치까지 배선을 따라간 뒤 워크로드에 필요한 대역폭을 점검합니다. | [![랙 전면 케이블 다발과 서버에서 스위치까지의 배선 경로](docs/media/network.webp)](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@91ec19e2d91728174cd7fa14e02ffe5327dddb43/docs/media/network.mp4)<br>[▶ 포트·케이블·네트워크 · 1분 2초](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@91ec19e2d91728174cd7fa14e02ffe5327dddb43/docs/media/network.mp4) |
| **워크로드에는 전력이 얼마나 필요할까?**<br><br>요청 처리량을 충족해도 첫 토큰과 후속 토큰이 늦어지는 사례를 보고 IT 전력 변화를 재생합니다. 별도의 시간대별 전력 분석에서 냉각 설비를 포함한 전체 소비 전력도 확인합니다. | [![워크로드 전력 변화와 시간대별 소비 전력](docs/media/workload-power.webp)](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@91ec19e2d91728174cd7fa14e02ffe5327dddb43/docs/media/workload-power.mp4)<br>[▶ 워크로드와 전력 · 53초](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@91ec19e2d91728174cd7fa14e02ffe5327dddb43/docs/media/workload-power.mp4) |
| **모든 랙에 냉각수가 충분히 공급될까?**<br><br>Helios 공용 배관을 살펴본 뒤 MI355X 설계에서 냉각수 분배 장치(CDU)의 포트를 선택합니다. 공급·환수 방향, 연결 배관과 계산 유량을 확인하고 랙별 온도와 홀 내부 기류를 살펴봅니다. [배관 배치 검증](docs/guides/TCS-ROUTING.md) | [![공용 배관과 계산 유량, 공기 온도 분포](docs/media/cooling.webp)](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@91ec19e2d91728174cd7fa14e02ffe5327dddb43/docs/media/cooling.mp4)<br>[▶ 수랭과 공기 흐름 · 1분 8초](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@91ec19e2d91728174cd7fa14e02ffe5327dddb43/docs/media/cooling.mp4) |
| **GPU를 두 배로 늘리거나 CDU 한 대가 멈춘다면?**<br><br>같은 조건에서 두 MI355X 설계의 결과를 비교합니다. CDU 정지와 복구에 따라 가용 GPU 수, 랙 환수 온도, 작업 대기열이 어떻게 바뀌는지도 확인합니다. | [![설계 비교와 CDU 정지 시뮬레이션](docs/media/what-if.webp)](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@91ec19e2d91728174cd7fa14e02ffe5327dddb43/docs/media/what-if.mp4)<br>[▶ 설계 비교와 장애 대응 · 53초](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@91ec19e2d91728174cd7fa14e02ffe5327dddb43/docs/media/what-if.mp4) |

시뮬레이션 수치는 계획 단계의 추정값입니다. 구매·시공 전에는 현장 조건과 장비별 요구사항을 확인하세요. [영상 파일 모음](docs/media/) · [스토리지 시나리오](docs/guides/USER-MANUAL-FEATURES.ko.md) · [CDU 정지 실습](docs/guides/USER-MANUAL.ko.md)

## 예시 프로젝트 열기

홈의 **튜토리얼**에서 GPU 랙 두 대로 구성한 클러스터를 실습할 수 있습니다. **예시 프로젝트**에는 AMD Instinct와 Helios, NVIDIA DGX와 NVL72, Rubin·Groq 혼합 상면, Tenstorrent Blackhole 등 여러 구성이 있습니다. 예제별 제조사 사양과 계획 가정은 [클러스터 레퍼런스](docs/guides/CLUSTER-REFERENCES.ko.md)에 정리했습니다.

**문서**에서 같은 설계의 자재 명세서, 케이블 목록, 도면과 3D 모델을 내보낼 수 있습니다.

## 최신 변경점

**v0.1.17** 냉각 조건을 충족하지 못해 PUE를 산정할 수 없으면 원인을 표시하고 수정할 필드로 바로 이동할 수 있습니다. 데스크톱 앱을 종료할 때 변경 사항을 저장하고 편집 잠금을 해제해, 다시 열면 바로 편집할 수 있습니다. [릴리스 노트](https://github.com/haanjack/AIDC-Studio/releases/tag/v0.1.17) · [전체 릴리스 기록](https://github.com/haanjack/AIDC-Studio/releases)

## 설치와 실행

### Linux, Windows, macOS 다운로드

| 배포판 | 실행 방법 |
| --- | --- |
| [Linux 데스크톱판 tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.17/aidc-studio-0.1.17-desktop-linux64.tar.gz) | 압축을 풀고 `aidc-studio-desktop/aidc-studio`를 실행합니다. Electron과 Node.js가 들어 있습니다. |
| [Linux 서버판 tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.17/aidc-studio-0.1.17-server-linux64.tar.gz) | Node.js 24가 설치된 환경에서 압축을 풉니다. `aidc-studio` 폴더에서 `sh start.sh`를 실행한 뒤 `http://localhost:8787`에 접속합니다. |
| [Windows 데스크톱 설치 파일](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.17/aidc-studio-0.1.17-desktop-win64-setup.exe) | 설치 후 시작 메뉴에서 **AIDC Studio Desktop**을 엽니다. |
| [Windows 서버 설치 파일](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.17/aidc-studio-0.1.17-server-win64-setup.exe) | Node.js 24가 필요합니다. 시작 메뉴에서 **AIDC Studio Server**를 실행하면 브라우저에서 앱이 열립니다. |
| macOS 데스크톱 ZIP: [Apple Silicon](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.17/aidc-studio-0.1.17-desktop-macos-arm64.zip) · [Intel](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.17/aidc-studio-0.1.17-desktop-macos-x64.zip) | macOS 13 이상에서 압축을 풀고 **AIDC Studio.app**을 응용 프로그램 폴더로 옮깁니다. 처음 실행이 차단되면 [Apple 안내](https://support.apple.com/ko-kr/102445)를 참고하세요. |
| [macOS 서버판 tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.17/aidc-studio-0.1.17-server-macos.tar.gz) | Node.js 24가 설치된 환경에서 압축을 풀고 `aidc-studio` 폴더에서 `sh start.sh`를 실행합니다. |

릴리스에는 Windows 포터블 ZIP과 체크섬도 있습니다. 사용 중인 버전과 업데이트는 **설정 → 앱 정보**에서 확인합니다. [최신 릴리스](https://github.com/haanjack/AIDC-Studio/releases/latest) · [패키지 안내](tools/release/README-RELEASE.md)

### 소스에서 실행

Node.js 24를 사용합니다.

```sh
npm ci
npm run build
npm run server
```

기본 접속 주소는 `http://localhost:8787`입니다. 같은 네트워크의 다른 컴퓨터에서도 접속하려면 `npm run server:remote -- --port 9000`으로 서버를 띄웁니다. 다른 컴퓨터에서 `http://<서버-IP>:9000`을 엽니다. 인터넷 공개와 HTTPS는 별도 설정이 필요합니다. [서버 실행과 원격 접속](docs/guides/SERVER.ko.md)

## 문서

- **사용하기** · [사용 설명서](docs/guides/USER-MANUAL.ko.md) · [기능별 안내](docs/guides/USER-MANUAL-FEATURES.ko.md) · [레퍼런스](docs/guides/USER-MANUAL-REFERENCE.ko.md) · [설계 흐름](docs/guides/DESIGN-WORKFLOW.ko.md)
- **계산 근거 읽기** · [수랭 배관망](docs/guides/LIQUID-COOLING-MODEL.ko.md) · [전력·열수지](docs/guides/ENERGY-THERMAL-STUDY.ko.md) · [추론 벤치마크 연결](docs/INFERENCE-BENCHMARKS.md)
- **배포 및 연동** · [배포판 안내](tools/release/README-RELEASE.md) · [내보내기 스키마](packages/core/src/export/SCHEMA.md)

## 라이선스와 출처

카탈로그는 공개 사양, 발표 자료에 나온 수치, 설계 검토용 추정치를 구분합니다. 모델과 텍스처의 출처 및 라이선스는 자산 목록에서 확인할 수 있습니다. [자산 출처](apps/web/public/assets/CREDITS.json) · [벤치마크 출처](docs/INFERENCE-BENCHMARKS.md)

[Apache License 2.0](LICENSE) · [NOTICE](NOTICE) · [제3자 라이선스](THIRD_PARTY_NOTICES.md) · [상표 안내](TRADEMARKS.md)
