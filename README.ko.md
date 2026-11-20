# AIDC Studio

**AI 데이터센터를 설계하고 검토하는 오픈소스 시뮬레이터입니다.** GPU 랙을 배치하고 전력·냉각·네트워크를 구성한 뒤 배치한 장비에서 워크로드를 실행한다고 가정해 용량과 성능을 비교할 수 있습니다. 웹 브라우저와 Electron 데스크톱 앱에서 실행할 수 있습니다.

[English](README.md) · [0.1.4 다운로드](https://github.com/haanjack/AIDC-Studio/releases/tag/v0.1.4) · [0.1.4 변경 사항](docs/guides/RELEASE-0.1.4.ko.md) · [사용 설명서](docs/guides/USER-MANUAL.ko.md)

[![MI355X 상면의 2D 도면과 3D 화면에 같은 랙이 선택된 모습](docs/images/product-3d-workspace.png)](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.3/aidc-studio-0.1.3-deepseek-workflow-captioned.mp4)

[DeepSeek 설계 과정 영상 보기 (영문 캡션, MP4)](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.3/aidc-studio-0.1.3-deepseek-workflow-captioned.mp4) · DGX B300, GB300 NVL72, MI355X, Helios 랙의 전면을 비교합니다. MI355X 512 GPU 상면을 배치한 뒤 DeepSeek-R1 추론 성능을 추정하고, 워크로드에 따른 전력·열수지와 0.2 m 격자의 공기 온도 분포를 살펴봅니다. [짧은 냉각 해석 영상](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.3/aidc-studio-0.1.3-english-demo.mp4)

| 공기 온도 분포 (CFD-lite 0.2 m 격자) | 수랭 배관망 유량 |
| --- | --- |
| [![MI355X 상면에서 두 랙 열 사이의 온도가 높게 표시된 공기 온도 단면](docs/images/product-cfd.jpg)](docs/images/product-cfd.jpg) | [![계산된 냉각수 유량에 따라 색을 입힌 MI355X 랙과 CDU 배관](docs/images/product-liquid-hydraulics.jpg)](docs/images/product-liquid-hydraulics.jpg) |

## 주요 기능

| 작업 | 할 수 있는 일 |
| --- | --- |
| **클러스터와 부지 계획** | 컴퓨트·CPU·스토리지 랙, 네트워크 장비와 CDU를 묶어 확장 단위(SU)를 정의합니다. 한 상면에 여러 SU를 섞어 배치하고 장비실과 실외 설비를 전력·냉각 계통에 연결할 수 있습니다. |
| **랙 배치와 3D 보기** | 핫 아일과 콜드 아일을 고려해 랙 열을 생성합니다. 전체 창을 쓰는 3D 보기 옆에 2D 도면을 열고 같은 랙을 확인할 수 있습니다. 장비를 옮길 때는 상면 경계를 벗어나거나 금지 구역이나 다른 장비와 겹치는지 검사합니다. |
| **워크로드·전력·냉각** | 배치한 클러스터에서 학습과 추론 성능을 추정합니다. 워크로드 일정에 따라 시간대별 전력 소비와 열수지를 계산합니다. 수랭 유량·CDU 한계·공기 흐름은 각 시뮬레이션에서 살펴봅니다. |
| **네트워크와 설계 산출물** | 레일과 플레인 배정, 케이블 경로와 도달 거리, IPv4/IPv6 주소를 검토합니다. 같은 모델에서 BOM, 랙 명세, 도면, 케이블 CSV와 3D 모델을 내보낼 수 있습니다. |

시뮬레이션 결과와 카탈로그의 추정치는 타당성 검토와 설계 비교에 쓰입니다. 시공이나 구매를 결정하기 전에는 프로젝트 조건에 맞춘 엔지니어링 검토가 필요합니다.

## 예시 프로젝트 열기

| 제품군 | 살펴볼 수 있는 구성 |
| --- | --- |
| NVIDIA | DGX SuperPOD와 NVL72 랙스케일 구성 |
| AMD Instinct MI355X | 8~8,192 GPU. 기본 수랭 랙 한 대에는 8-GPU 서버 8대가 들어갑니다. |
| AMD Helios MI455X | 5 MW는 컴퓨트 랙 12개, 20 MW는 48개 기준입니다. AMD·Arista 공개 네트워크 자료를 참고한 6,912·31,104·129,024 GPU 예제도 살펴볼 수 있습니다. |
| Tenstorrent | Blackhole Galaxy Rev C의 8×16 토러스 구성 |

홈에서 **예시 프로젝트**를 선택합니다. Helios 예제의 5 MW와 20 MW는 시설에서 공급할 수 있는 전력의 계획값입니다. 장비 수량과 공개 사양의 적용 범위는 [클러스터 레퍼런스](docs/guides/CLUSTER-REFERENCES.ko.md)와 [AMD GPU 샘플 가이드](docs/guides/AMD-GPU-SAMPLES.ko.md)를 참고하세요.

## 0.1.4에서 달라진 점

- **GPU와 서버 선택.** GPU부터 고른 다음 제조사와 랙 모델을 정합니다. 확장 세트(SU)에서 GPU·CPU·스토리지 랙의 내부 구성을 볼 수 있습니다.
- **Rubin·Groq 혼합 예제.** Rubin 288 GPU와 Groq 512 LPU를 CPU·스토리지 랙과 함께 배치합니다. 워크로드 수치는 Rubin GPU의 추론을 기준으로 계산합니다.
- **3D 장비 외형.** GB300과 XDU2300의 SimReady 외형을 가까이에서 살펴볼 수 있습니다. Helios에는 후면 UALoE 카트리지와 랙 상단 액세스 스위치 옵션을 반영했습니다.
- **CDU 배관 접속.** XDU2300 배관은 상단 플랜지에 연결됩니다. 냉각수 해석에는 제조사가 공개한 펌프 운전점을 사용합니다.

## 설치와 실행

### Linux x86-64

| 배포판 | 실행 방법 |
| --- | --- |
| [데스크톱판 tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.4/aidc-studio-0.1.4-desktop-linux64.tar.gz) | 압축을 풀고 `aidc-studio-desktop/aidc-studio`를 실행합니다. Electron과 Node.js가 포함되어 있습니다. |
| [서버판 tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.4/aidc-studio-0.1.4-linux64.tar.gz) | Node.js 24가 설치된 환경에서 압축을 풉니다. `aidc-studio` 폴더에서 `sh start.sh`를 실행한 뒤 `http://localhost:8787`에 접속합니다. |

[릴리스 페이지](https://github.com/haanjack/AIDC-Studio/releases/tag/v0.1.4)에서 체크섬과 배포 파일을 확인할 수 있습니다.

### 소스에서 실행

Node.js 24를 사용합니다.

```sh
npm ci
npm run build
npm run server
```

기본 접속 주소는 `http://localhost:8787`입니다. 같은 네트워크의 다른 컴퓨터에서도 접속하려면 `npm run server:remote -- --port 9000`으로 서버를 띄웁니다. 다른 컴퓨터에서 `http://<서버-IP>:9000`을 엽니다. 인터넷 공개와 HTTPS는 별도 설정이 필요합니다. [서버 실행과 원격 접속](docs/guides/SERVER.ko.md)

## 문서

- **사용하기** · [사용 설명서](docs/guides/USER-MANUAL.ko.md) · [기능 가이드](docs/guides/USER-MANUAL-FEATURES.ko.md) · [설계 흐름](docs/guides/DESIGN-WORKFLOW.ko.md)
- **계산 근거 읽기** · [수랭 배관망](docs/guides/LIQUID-COOLING-MODEL.ko.md) · [전력·열수지](docs/guides/ENERGY-THERMAL-STUDY.ko.md) · [추론 벤치마크 연결](docs/INFERENCE-BENCHMARKS.md)
- **배포 및 연동** · [배포판 안내](tools/release/README-RELEASE.md) · [내보내기 스키마](packages/core/src/export/SCHEMA.md)

[Apache License 2.0](LICENSE) · [제3자 라이선스](THIRD_PARTY_NOTICES.md) · [상표 안내](TRADEMARKS.md)
