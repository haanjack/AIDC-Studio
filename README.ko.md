# AIDC Studio

**AI 데이터센터 설계를 검토하는 오픈소스 시뮬레이터입니다.** GPU 랙을 놓고 전력·냉각·네트워크를 연결합니다. 이 설계에서 워크로드를 실행한다고 가정해 필요한 용량과 예상 성능을 비교할 수 있습니다. 웹 브라우저와 Electron 데스크톱 앱에서 실행합니다.

[English](README.md) · [0.1.10 다운로드](https://github.com/haanjack/AIDC-Studio/releases/tag/v0.1.10) · [0.1.10에서 달라진 점](#0110에서-달라진-점) · [사용 설명서](docs/guides/USER-MANUAL.ko.md)

[![CDU 정비 리허설에서 가용 GPU, 랙 환수온도, 작업 대기 시간을 확인한 v0.1.8 화면](docs/images/v0.1.8-rehearsal-ko.png)](docs/media/v0.1.8-walkthrough-ko.mp4)

GB300 랙 검색부터 케이블 CSV 다운로드, CDU 정비와 작업 대기열 비교까지 순서대로 볼 수 있습니다. [v0.1.8 설명 영상](docs/media/v0.1.8-walkthrough-ko.mp4)

3D 데모에서는 AMD Instinct MI355X, AMD Helios, NVIDIA DGX B300, GB300 NVL72, Vera Rubin NVL72 랙을 같은 구도로 비교합니다. AMD Instinct MI355X 512 GPU 상면에서 DeepSeek-R1 추론을 시뮬레이션한 뒤 전력·열수지와 수랭 배관의 유량을 확인합니다. 공기 온도 단면과 기류 입자는 0.2 m CFD-lite 격자로 계산했습니다. [3D 배치와 냉각 해석 영상](https://github.com/user-attachments/assets/184e4c14-863f-4956-9ba7-ff6df1844ae7)

| 공기 온도 분포 (CFD-lite 0.2 m 격자) | 수랭 배관망 유량 |
| --- | --- |
| [![MI355X 상면에서 두 랙 열 사이의 온도가 높게 표시된 공기 온도 단면](docs/images/product-cfd.jpg)](docs/images/product-cfd.jpg) | [![계산된 냉각수 유량에 따라 색을 입힌 MI355X 랙과 CDU 배관](docs/images/product-liquid-hydraulics.jpg)](docs/images/product-liquid-hydraulics.jpg) |

## 주요 기능

| 작업 | 할 수 있는 일 |
| --- | --- |
| **클러스터와 부지 계획** | 컴퓨트·CPU·스토리지 랙, 네트워크 장비와 CDU를 묶어 확장 단위(SU)를 정의합니다. 한 상면에 여러 SU를 섞어 배치하고 장비실과 실외 설비를 전력·냉각 계통에 연결할 수 있습니다. |
| **랙 배치와 3D 보기** | 핫 아일과 콜드 아일을 고려해 랙 열을 만들고 변경 내용을 검토한 뒤 적용합니다. 2D 도면과 3D 화면에서 같은 랙을 확인합니다. 장비를 옮길 때는 상면 경계를 벗어나는지, 금지 구역 또는 다른 장비와 겹치는지 검사합니다. |
| **워크로드·전력·냉각** | 배치한 장비의 추론 처리량과 지연을 목표와 비교하고 학습에 걸리는 시간을 추정합니다. 벤치마크를 검토하거나 직접 측정값을 입력할 수 있습니다. 워크로드 일정에 맞춰 시간별 전력 소비와 열수지를 계산합니다. 공기 흐름과 냉각수 유량은 3D로 살펴봅니다. |
| **네트워크와 설계 산출물** | 레일과 플레인 배정, 케이블 경로와 도달 거리, IPv4/IPv6 주소를 검토합니다. 같은 모델에서 BOM, 랙 명세, 도면, 케이블 CSV와 3D 모델을 내보낼 수 있습니다. |

타당성을 검토하고 설계를 비교할 때 시뮬레이션 결과와 카탈로그의 추정치를 참고합니다. 시공이나 구매를 결정하기 전에는 프로젝트 조건에 맞춘 엔지니어링 검토가 필요합니다.

## 예시 프로젝트 열기

| 제품군 | 살펴볼 수 있는 구성 |
| --- | --- |
| AMD Instinct MI355X | 8~8,192 GPU. 기본 수랭 랙 한 대에는 8-GPU 서버 8대가 들어갑니다. |
| AMD Helios MI455X | 단독 랙부터 최대 129,024 GPU까지 AMD·Arista 네트워크 예제를 제공합니다. |
| NVIDIA | DGX SuperPOD 레퍼런스와 GB200, GB300, Vera Rubin을 포함한 NVL72 랙스케일 예제 |
| NVIDIA Vera Rubin NVL72 + Groq 3 LPX | Rubin GPU 288개와 Groq LPU 512개를 CPU·스토리지 랙과 함께 배치합니다. 워크로드 추정은 Rubin GPU의 추론을 다룹니다. |
| Tenstorrent | Blackhole Galaxy Rev C의 8×16 토러스 구성 |

처음에는 홈의 **튜토리얼**에서 MI355X 실습을 따라 해 보세요. 다른 설계나 규모는 **예시 프로젝트**에서 고를 수 있습니다. 장비 수량과 공개 사양의 적용 범위는 [클러스터 레퍼런스](docs/guides/CLUSTER-REFERENCES.ko.md)와 [AMD GPU 샘플 가이드](docs/guides/AMD-GPU-SAMPLES.ko.md)를 참고하세요.

## 0.1.10에서 달라진 점

- **답변에서 화면으로 이동.** 어시스턴트 답변에 있는 **화면에서 보기**를 누르면 관련 페이지나 설정 탭이 열리고 해당 영역이 강조됩니다. 내장 도움말에서도 쓸 수 있습니다.
- **모델 연결 설정.** 연결을 저장하기 전에 실제 답변 생성을 시험할 수 있습니다. API 키는 해당 주소에 연결되며, 다른 컴퓨터의 모델에 프로젝트 정보를 보내려면 대상 주소와 프로젝트를 확인해야 합니다.

### 0.1.9에서 달라진 점

- **Prefill·Decode 대수 추천.** 워크로드 결과에서 최소 예상 구성과 노드 한 대를 더 쓸 때의 효과를 비교하고, 선택한 복제본 수를 적용합니다.
- **프로젝트 개요.** GPU, 랙, 전력과 스토리지 규모를 봅니다. 설계 검증 결과에서 해당 장비나 워크로드를 바로 엽니다.

### 0.1.8에서 달라진 점

- **정비 리허설.** 정지할 CDU와 정지 시간을 고릅니다. 복구까지 랙 환수온도와 가용 GPU가 어떻게 바뀌는지 확인합니다. 작업별 대기 시간도 비교합니다. [예시 따라 하기](docs/guides/USER-MANUAL.ko.md#cdu-정비-리허설-실행)
- **검색.** 장비 카탈로그에 `GB-300 NVIDIA`, 케이블 탭에 `400G DAC`를 입력해 보세요. **문서·내보내기**에서 `케이블 CSV`를 검색하면 다운로드 버튼이 표시됩니다. 비용 BOM에서도 품목명으로 검색할 수 있습니다.
- **워크로드·인수시험 검증.** 추론 배치와 측정 이력을 살펴보고 학습 대역폭과 저장장치 요구량을 추정합니다. 인수시험 결과를 프로젝트에 가져올 수 있습니다.
- **업데이트 확인.** **설정 → 앱 정보**에서 설치 버전을 보고 현재 배포판에 맞는 다운로드를 확인합니다.

## 설치와 실행

### Linux와 Windows x86-64

| 배포판 | 실행 방법 |
| --- | --- |
| [Linux 데스크톱판 tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.10/aidc-studio-0.1.10-desktop-linux64.tar.gz) | 압축을 풀고 `aidc-studio-desktop/aidc-studio`를 실행합니다. Electron과 Node.js가 들어 있습니다. |
| [Linux 서버판 tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.10/aidc-studio-0.1.10-server-linux64.tar.gz) | Node.js 24가 설치된 환경에서 압축을 풉니다. `aidc-studio` 폴더에서 `sh start.sh`를 실행한 뒤 `http://localhost:8787`에 접속합니다. |
| [Windows 데스크톱 설치 파일](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.10/aidc-studio-0.1.10-desktop-win64-setup.exe) | 설치 후 시작 메뉴에서 **AIDC Studio Desktop**을 엽니다. |
| [Windows 서버 설치 파일](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.10/aidc-studio-0.1.10-server-win64-setup.exe) | Node.js 24가 필요합니다. 시작 메뉴에서 **AIDC Studio Server**를 실행하면 브라우저에서 앱이 열립니다. |

포터블 ZIP과 체크섬도 릴리스에서 받을 수 있습니다. [배포 파일 다운로드](https://github.com/haanjack/AIDC-Studio/releases/tag/v0.1.10) · [패키지 안내](tools/release/README-RELEASE.md)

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

[Apache License 2.0](LICENSE) · [제3자 라이선스](THIRD_PARTY_NOTICES.md) · [상표 안내](TRADEMARKS.md)
