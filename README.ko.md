# AIDC Studio

**AI 데이터센터를 설계하고 검증하는 오픈소스 도구입니다.** 컴퓨트·스토리지 랙을 배치하고 네트워크와 전력·냉각 설비를 연결합니다. 계획한 설비에서 워크로드를 돌릴 때 필요한 용량과 예상 성능을 비교할 수 있습니다. 웹 브라우저와 Electron 데스크톱 앱에서 실행합니다.

[English](README.md) · [다운로드](https://github.com/haanjack/AIDC-Studio/releases/latest) · [최신 변경점](#최신-변경점) · [사용 설명서](docs/guides/USER-MANUAL.ko.md)

https://github.com/user-attachments/assets/184e4c14-863f-4956-9ba7-ff6df1844ae7

영상에서는 여러 랙 모델을 비교하고, 한 상면의 3D 배치부터 추론 워크로드와 전력·냉각 해석까지 보여 줍니다.

**주제별 데모:** [전체 작업 흐름](https://github.com/haanjack/AIDC-Studio/blob/main/docs/media/demo-workflow-en.mp4) · [워크로드 시뮬레이션](https://github.com/haanjack/AIDC-Studio/blob/main/docs/media/demo-workload-en.mp4) · [기류 시뮬레이션](https://github.com/haanjack/AIDC-Studio/blob/main/docs/media/demo-airflow-en.mp4) · [수랭 냉각과 CDU 고장](https://github.com/haanjack/AIDC-Studio/blob/main/docs/media/demo-liquid-cooling-en.mp4) · [What-if](https://github.com/haanjack/AIDC-Studio/blob/main/docs/media/demo-what-if-en.mp4)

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

## 최신 변경점

**v0.1.13** Helios 공용 헤더 예제는 랙의 발열량과 요구 유량으로 냉각 구역과 CDU 대수를 산정합니다. 상면 배치, 유량·차압 분석, CDU 장애 리허설은 같은 냉각 구역과 예비기 배정을 사용합니다. 3D 보기에서는 공용 헤더의 냉각수 흐름과 Helios 랙 내부 흰색 조명을 볼 수 있습니다. [릴리스 노트](https://github.com/haanjack/AIDC-Studio/releases/tag/v0.1.13) · [전체 릴리스 기록](https://github.com/haanjack/AIDC-Studio/releases)

## 설치와 실행

### Linux와 Windows x86-64

| 배포판 | 실행 방법 |
| --- | --- |
| [Linux 데스크톱판 tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.13/aidc-studio-0.1.13-desktop-linux64.tar.gz) | 압축을 풀고 `aidc-studio-desktop/aidc-studio`를 실행합니다. Electron과 Node.js가 들어 있습니다. |
| [Linux 서버판 tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.13/aidc-studio-0.1.13-server-linux64.tar.gz) | Node.js 24가 설치된 환경에서 압축을 풉니다. `aidc-studio` 폴더에서 `sh start.sh`를 실행한 뒤 `http://localhost:8787`에 접속합니다. |
| [Windows 데스크톱 설치 파일](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.13/aidc-studio-0.1.13-desktop-win64-setup.exe) | 설치 후 시작 메뉴에서 **AIDC Studio Desktop**을 엽니다. |
| [Windows 서버 설치 파일](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.13/aidc-studio-0.1.13-server-win64-setup.exe) | Node.js 24가 필요합니다. 시작 메뉴에서 **AIDC Studio Server**를 실행하면 브라우저에서 앱이 열립니다. |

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
