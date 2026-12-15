# AIDC Studio

**AI 데이터센터를 설계하고 검증하는 오픈소스 도구입니다.** 컴퓨트·스토리지 랙을 배치하고 네트워크와 전력·냉각 설비를 연결합니다. 계획한 설비에서 워크로드를 돌릴 때 필요한 용량과 예상 성능을 비교할 수 있습니다. 웹 브라우저와 Electron 데스크톱 앱에서 실행합니다.

[English](README.md) · [다운로드](https://github.com/haanjack/AIDC-Studio/releases/latest) · [최신 변경점](#최신-변경점) · [사용 설명서](docs/guides/USER-MANUAL.ko.md)

## 랙 한 대에서 데이터센터까지

랙을 한 대씩 놓다가 확장 단위(SU)로 늘리고, 냉각 설비와 케이블 트레이를 설치해 GPU 6,912대 규모의 상면을 완성합니다. 37초 동안 랙 사이를 눈높이에서 둘러보고, 다른 예제에서 공기와 냉각수의 흐름과 CDU 정지 시 랙 유량의 변화를 확인합니다.

https://github.com/user-attachments/assets/a2ad06f9-e38c-467c-965c-15252574510e

[쇼케이스 MP4 다운로드](docs/media/aidc-studio-showcase.mp4?raw=true)

<details>
<summary>전체 사용법과 주제별 영상</summary>

**전체 사용법 (2분 11초).** 홈 화면부터 배치, 네트워크, 워크로드, 시뮬레이션, 비용 보고서까지 한 설계를 따라갑니다.

https://github.com/user-attachments/assets/f5ce322b-1185-4204-97d4-7598341cb106

**주제별 데모** — 앱의 한 부분씩 짧게 훑어 보는 영상입니다.

워크로드 시뮬레이션: 작업 설정, 학습 추정, 추론 목표 대비 성능, P/D 배치와 스토리지 시나리오.

https://github.com/user-attachments/assets/3817edb6-61ed-408b-b043-74df823080d6

기류 시뮬레이션: 홀 계산, 20,000 추적자, 콜드 통로, 수직·수평 단면, 입구 온도.

https://github.com/user-attachments/assets/c2c9cd9e-42d9-4504-8fce-c242ca7ee524

냉각수 경로와 CDU 정지: 온도·유량·압력으로 본 배관, 랙 클로즈업과 CDU 한 대 정지 리허설.

https://github.com/user-attachments/assets/75efb7e9-2187-411a-9ba4-a47a1f475b61

What-if: 목표 기간에 맞춘 클러스터 산정, 한 카메라로 비교하는 다섯 열 케이스, 두 설계 나란히 비교.

https://github.com/user-attachments/assets/4c4703fe-251e-4066-90f1-90d6c3ec2053

</details>

## 주요 기능

| 작업 | 확인할 수 있는 내용 |
| --- | --- |
| **클러스터와 부지 계획** | 컴퓨트·CPU·스토리지 랙, 네트워크 장비와 냉각 설비를 묶어 확장 단위(SU)를 구성합니다. 한 상면에 서로 다른 SU를 배치하고 장비실과 실외 설비를 연결합니다. |
| **랙 배치와 네트워크 검토** | 랙 열과 통로를 미리 보고 배치를 적용합니다. 2D 도면과 3D 화면에서 장비와 여유 공간을 살펴보고, 네트워크 레일·플레인, 케이블 경로와 도달 거리, IPv4/IPv6 주소 계획을 점검합니다. |
| **추론·학습과 스토리지 용량 산정** | 예상 추론 처리량과 지연을 목표와 비교하고 추천 Prefill·Decode 서버 대수를 검토합니다. 학습 시간도 추정할 수 있습니다. 체크포인트 전송과 KV 캐시 오프로딩을 시뮬레이션해 스토리지나 네트워크에서 병목이 생기는지 확인합니다. |
| **전력·냉각과 정비 리허설** | 워크로드 일정에 맞춰 시간별 전력과 열수지를 계산하고 공기 흐름과 냉각수 유량을 확인합니다. 냉각수 분배 장치(CDU)가 멈춘 상황을 가정해 가용 GPU와 작업 대기 시간이 복구까지 어떻게 바뀌는지 비교합니다. |
| **검색과 설계 산출물** | 카탈로그에서 장비와 케이블을 찾고, 문서·내보내기에서 필요한 파일을 검색합니다. 같은 설계에서 BOM, 랙 명세, 도면, 케이블 CSV와 3D 모델을 내보냅니다. |

시뮬레이션 결과로 설계안을 비교할 수 있습니다. 구매나 시공 전에는 프로젝트 조건에 맞춰 선택한 설계를 검토하세요. [스토리지망 시나리오](docs/guides/USER-MANUAL-FEATURES.ko.md#스토리지망-부하-시나리오) · [CDU 정비 리허설](docs/guides/USER-MANUAL.ko.md#cdu-정비-리허설-실행)

| 공기 온도 분포 (CFD-lite 0.2 m 격자) | 수랭 배관망 유량 |
| --- | --- |
| [![두 랙 열 사이의 온도가 높게 나타난 공기 온도 단면](docs/images/product-cfd.jpg)](docs/images/product-cfd.jpg) | [![계산한 냉각수 유량을 색으로 표시한 랙과 CDU 배관](docs/images/product-liquid-hydraulics.jpg)](docs/images/product-liquid-hydraulics.jpg) |

## 예시 프로젝트 열기

홈의 **튜토리얼**에서 GPU 랙 두 대로 구성한 클러스터를 실습할 수 있습니다. **예시 프로젝트**에는 AMD Instinct와 Helios, NVIDIA DGX와 NVL72, Rubin·Groq 혼합 상면, Tenstorrent Blackhole 등 여러 구성이 있습니다. 예제별로 참고한 제조사 사양과 설계 가정은 레퍼런스에 정리했습니다. [클러스터 레퍼런스](docs/guides/CLUSTER-REFERENCES.ko.md)

[![AIDC Studio 3D 뷰어에서 렌더링한 8,064 GPU AMD Helios MI455X 데이터센터 홀의 콜드 통로](docs/images/hero-helios.jpg)](docs/images/hero-helios.jpg)

여섯 종의 참고 랙을 한 홀에 나란히 세워 카메라가 지나갑니다: 수냉(랙당 서버 8대)·공랭 Instinct MI355X, Helios MI455X, DGX B300, GB300 NVL72, Vera Rubin NVL72.

https://github.com/user-attachments/assets/1a36b7ea-3bfd-4846-8cde-e5af8598a95a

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
