# 클러스터 레퍼런스와 배치 검증

홈의 **예시 프로젝트**에서 클러스터와 규모를 고릅니다. 생성된 프로젝트는 장비 배치, 패브릭과 케이블, 전력·냉각 모델, 추론 워크로드를 포함합니다. **컴퓨트·SU**, **장비 배치**, **비용·케이블 산출물**, **시뮬레이션**에서 구성과 결과를 검토할 수 있습니다.

## 공개 클러스터 설계

| 구성 | 프리셋 기준 | 출처 |
|---|---|---|
| DGX H100, H200, B200 | SU당 32서버, 256 GPU, Quantum-2 NDR 400G. H100/H200은 랙당 4서버, B200은 2서버. UFM 예약 자리를 차감하기 전의 설계 용량 | [H100](https://docs.nvidia.com/dgx-superpod/reference-architecture-scalable-infrastructure-h100/latest/dgx-superpod-components.html), [H200](https://docs.nvidia.com/dgx-superpod/reference-architecture-scalable-infrastructure-h200/latest/dgx-superpod-components.html), [B200](https://docs.nvidia.com/dgx-superpod/reference-architecture-scalable-infrastructure-b200/latest/dgx-superpod-components.html) |
| DGX B300 XDR/AC | SU당 72서버, 18랙, 576 GPU. Q3400 800G. 공개 단일 SU BOM 첨부 | [벤더 SU와 구성 수량](https://docs.nvidia.com/dgx-superpod/reference-architecture/scalable-infrastructure-b300-xdr/latest/dgx-superpod-architecture.html) |
| DGX B300 Spectrum-X/DC | SU당 64서버, 16랙, 512 GPU. GPU당 2 × 400GbE를 두 플레인에 배정. DC 랙의 공랭·전력 운전값은 AC 시스템 기반 계획 입력 | [Spectrum-X/DC 패브릭](https://docs.nvidia.com/dgx-superpod/reference-architecture/scalable-infrastructure-b300/latest/network-fabrics.html) |
| DGX GB200·GB300 SuperPOD | SU당 8랙, 576 GPU. GB200은 QM9700 NDR, GB300은 Q3400 XDR. 각각 9,216 GPU까지 선택 가능 | [GB200 패브릭](https://docs.nvidia.com/dgx-superpod/reference-architecture-scalable-infrastructure-gb200/latest/network-fabrics.html), [GB300 레퍼런스](https://docs.nvidia.com/pdf/dgx-spod-gb300-ra.pdf) |
| GB300 NVL72 Spectrum-X AI Factory 예제 | NVIDIA Enterprise 자료의 1·2·4·8랙 규모. DGX GB300 XDR SuperPOD와 별도 프리셋 | [Enterprise 레퍼런스](https://docs.nvidia.com/enterprise-reference-architectures/nvl72-ai-factory/latest/network-logical-architecture.html) |
| Vera Rubin NVL72 XDR | SU당 8랙, 576 GPU, Q3400. GPU당 2 × 800G와 두 플레인. 18 SU까지 선택 가능 | [IB 레퍼런스 표 3](https://docs.nvidia.com/dgx-superpod-reference-architecture-with-dgx-vera-rubin-nvl72.pdf) |
| Vera Rubin NVL72 Spectrum-X | 네트워크 예제의 SU당 3랙, 216 GPU, SN6600급 스위치. GPU당 2 × 800G와 두 플레인. 6,912 GPU까지 선택 가능 | [Spectrum-X Fig. 5, 표 3](https://docs.nvidia.com/dgx-superpod-spectrum-x-reference-architecture-with-dgx-vera-rubin-nvl72.pdf) |
| DGX Rubin NVL8 PS | SU당 72서버, 9랙, 576 GPU, Q3400 XDR. 3랙 또는 9랙인 SU도 두 열과 핫 아일을 유지합니다. 랙 정격은 문서의 약 225 kW 규모를 사용 | [NVL8 PS 배치](https://docs.nvidia.com/dgx-superpod/reference-architecture/scalable-infrastructure-rubinx86/latest/dgx-superpod-architecture.html), [네트워크](https://docs.nvidia.com/dgx-superpod/reference-architecture/scalable-infrastructure-rubinx86/latest/network-fabrics.html) |
| AMD MI355X ESE·FSE | 기준 MI355X는 8서버/랙. DriveNets 연구는 4서버/랙을 사용합니다. ESE는 512 GPU 단위와 2500S, FSE는 5300R NCP와 9300F NCF. 두 패브릭 모두 8,192 GPU까지 선택 가능 | [RF-72513 표 6·12](https://docs.amd.com/v/u/en-US/AMD_Instinct_AMD-DriveNets_System_Reference_Architecture_RF-72513), [AMD MI3XX](https://instinct.docs.amd.com/projects/MI3XX-reference/latest/index.html) |
| AMD Helios MI455X | 단독 랙과 AMD–Arista의 2·8플레인 네트워크 규모 | [AMD–Arista 자료 해설](AMD-GPU-SAMPLES.ko.md) |
| Tenstorrent Blackhole Galaxy Rev C | 서버 4대, 가속기 128개, 랙 2개. 8×16 토러스의 직결 포트 48쌍. 컴퓨트 스위치 0대, 관리·스토리지 망은 별도 | [4대 공식 배선표](https://github.com/tenstorrent/tt-CableGen/blob/main/defined_topologies/CablingGuides/cabling_guide_BH_REV_C_8x16_torus-2d.csv), [TT-Fabric 구조](https://github.com/tenstorrent/tt-metal/blob/main/tech_reports/TT-Fabric/TT-Fabric-Architecture.md) |

**GPU 사양 기반 배치**에는 HGX H100·H200·B200·B300과 AMD MI300X·MI325X·MI350X가 있습니다. MI325X와 MI350X는 현재 3서버/랙을 적용하며 최대 프리셋은 6,144 GPU입니다. 대체 가속기 목록은 배선 근거를 확보한 클러스터만 제공합니다. [HGX AI Factory](https://docs.nvidia.com/enterprise-reference-architectures/hgx-ai-factory-h100-h200-b200/latest/network-logical-architecture.html) · [AMD MI3XX](https://instinct.docs.amd.com/projects/MI3XX-reference/latest/index.html)

## Rubin과 Groq를 함께 배치한 예제

새 프로젝트에서 **NVIDIA Vera Rubin NVL72 + Groq 3 LPX**를 고르면 Rubin 4랙(288 GPU), LPX 2랙(512 LPU), 범용 CPU·올플래시 스토리지·관리 랙 각 1대를 배치합니다. 4:2는 상면을 비교하기 위한 계획값입니다. [NVIDIA Vera Rubin POD](https://developer.nvidia.com/blog/nvidia-vera-rubin-pod-seven-chips-five-rack-scale-systems-one-ai-supercomputer/) · [Nebius 도입 발표](https://nebius.com/blog/posts/nvidia-groq-3-lpx-nebius-token-factory)

LPX에는 2U 트레이가 16개 들어가며 트레이당 LP30은 16개입니다. NVIDIA가 공개한 이 수치를 랙 구성에 반영했습니다. LPX의 외부 포트, 전력, 냉각 유량은 계획값입니다. 워크로드 수치는 Rubin GPU의 추론을 기준으로 계산합니다. GPU와 LPX 간 활성값 전송, LPX 디코딩 성능, STX·CMX는 워크로드 해석 범위 밖입니다. [NVIDIA LPX 트레이와 추론 구조](https://developer.nvidia.com/blog/inside-nvidia-groq-3-lpx-the-low-latency-inference-accelerator-for-the-nvidia-vera-rubin-platform/)

## 랙 상단과 전용 스위치 랙 비교

**장비 배치 → 구성 편집 → 네트워크**에서 액세스 스위치를 어디에 둘지 고릅니다. 랙 상단에 스케일아웃과 관리를 함께 배치하거나, 관리만 상단에 두거나, 전용 스위치 랙에 모을 수 있습니다. 스파인과 코어는 전용 랙에 둡니다. 선택은 프로젝트 전체에 적용되므로 여러 홀이 있는 프로젝트에서는 각 홀의 배치와 케이블을 다시 확인하세요. **배치 미리보기 준비**를 실행하면 랙 상단 스위치 수, 장비 사이 케이블 수, 최장 경로를 확인할 수 있습니다. 랙 상단의 공간이나 전력이 모자라면 해당 랙을 표시합니다.

- **Helios MI455X**는 44 OU 레퍼런스 랙과 전용 스케일아웃 스위치 랙을 사용합니다. 스토리지·CPU·관리 랙은 상면에서 공유할 수 있고, CDU는 배관 루프별로 산정합니다. AMD–Arista 자료의 3랙·14랙 팟은 네트워크 연결 단위를 가리킵니다. [AMD 백서 그림 9](https://www.amd.com/content/dam/amd/en/documents/products/technologies/cdna/amd-cdna5-whitepaper.pdf#page=16) · [AMD–Arista 네트워크 문서 그림 10–12](https://docs.amd.com/api/khub/documents/5svVJKgHvyQcE2iFkT0AfA/content#page=8)
- **DGX GB200·GB300·Vera Rubin NVL72** 예제는 단독 랙부터 SuperPOD 규모까지 컴퓨트 랙마다 관리 스위치 2대를 상단에 둡니다. 컴퓨트 트레이 18개와 NVLink 스위치 트레이 9개를 사용하며, Vera Rubin 랙에는 3U 전원 선반 4개를 반영했습니다. 기본 스위치 구성의 GB300은 NVIDIA SimReady OpenUSD를 바탕으로 만든 외형을 표시합니다. GB200, Vera Rubin과 스위치 구성을 바꾼 GB300은 랙 슬롯에 설치된 장비를 그립니다. [DGX GB 하드웨어 가이드](https://docs.nvidia.com/dgx/dgxgb200-user-guide/hardware.html) · [DGX Vera Rubin 하드웨어 가이드](https://docs.nvidia.com/dgx/dgxvr-user-guide/hardware.html) · [NVIDIA SimReady GB300 원본](https://huggingface.co/datasets/nvidia/simready-dsx/tree/0a9e9ddd94d1bb6936588d2a4f7ee49b92ada794/GB300)

- **Vertiv XDU2300 CDU**는 상단에 랙측(TCS)과 시설측(FWS) 공급·환수 접속점이 각각 두 개씩 있습니다. 3D 상면 배관은 랙측 접속점까지 이어지고, 시설측 접속점 좌표는 외부 냉각 회로의 등가 배관 해석에 사용합니다. 펌프 모델은 설치 가이드 표 4.1에 나온 2펌프 운전점(3,400 L/min, 외부 차압 320 kPa)을 기준으로 계산합니다. [Vertiv SimReady 원본](https://huggingface.co/datasets/Vertiv/simready-assets/blob/main/XDU2300AA0S000F/simready_usd/XDU2300AA0S000F_main.usd) · [Vertiv 설치 가이드](https://www.vertiv.com/49eab6/globalassets/shared/vertiv-coolchip-cdu2300_installation-commissioning-and-maintenance_gl-english_sl-80095_rev0625.pdf)

- **Open Rack Wide · 빈 Meta 프레임**은 장비 배치에서 독립적으로 추가할 수 있습니다. OCP가 공개한 1,200 × 1,219 × 2,390 mm 외형과 44 OU 장착 규격을 바탕으로 레일과 지게차용 받침을 모델링했습니다. 장비를 채워 구성하려면 랙 구성에서 **Wide OU rack**을 선택합니다. [OCP ORW Meta 설계 규격 1.0.1](https://www.opencompute.org/documents/open-rack-wide-orw-meta-design-specification-v1-0-1-final-pdf) · [OCP 설계 자료](https://www.opencompute.org/projects/rack-and-power/)
- **AMD Helios 상세 외형**은 전면의 컴퓨트 트레이 18개, 중앙의 스케일업 스위치 트레이 6개와 후면의 UALoE 카트리지 4개를 구분합니다. 상·하단 전원부에는 OCP 전시 랙 사진을 참고해 가운데 전원 모듈과 양옆 금속 패널을 표현했습니다. 셸프 위치와 높이는 프로젝트 장착표를 따르며, 모듈 배열과 외형 치수는 시각화용 근삿값입니다. [AMD Helios 하드웨어](https://www.amd.com/en/products/rackscale-solutions/helios.html) · [OCP 전시 사진](https://www.servethehome.com/amd-helios-mi450-rack-at-ocp-summit-with-a-different-version-from-meta/)
- **Helios 후면 깊이**는 모델에 쓰인 Meta ORW 프레임의 공칭 1,219 mm를 기준으로 합니다. AMD 백서는 Helios 캐비닛 깊이를 1.3 m로 표기합니다. 앱은 전시 사진을 참고해 전원부 접속면을 후면 기준 75 mm 안쪽에 두고, 컴퓨트와 스케일업 트레이를 카트리지에 맞닿게 그립니다. 이 거리는 두 접속면의 시각화 추정값입니다. 카탈로그에 장비 깊이가 있으면 해당 치수를 보존하고, 캐비닛을 넘어가는 장비는 설치 오류로 표시합니다. [OCP ORW 프레임 규격 §4.2](https://www.opencompute.org/documents/open-rack-wide-orw-meta-design-specification-v1-0-1-final-pdf) · [AMD 백서 15–16쪽](https://www.amd.com/content/dam/amd/en/documents/products/technologies/cdna/amd-cdna5-whitepaper.pdf#page=15) · [OCP 전시 랙 후면 사진](https://www.servethehome.com/wp-content/uploads/2025/10/AMD-Helios-Reference-Rack-at-OCP-2025-10.jpg)
- **GB200·GB300 및 Vera Rubin NVL72**의 자체 생성 모델은 각 셸프의 PSU 배치를 구분합니다. GB200·GB300은 셸프당 6개를 한 줄로 배치하고, Vera Rubin은 3 RU 셸프 안에 2열 3단으로 배치합니다. MI355X DLC 예제는 4U 서버의 외형을 따릅니다. [GB200·GB300 하드웨어 가이드](https://docs.nvidia.com/dgx/dgxgb200-user-guide/hardware.html) · [Vera Rubin 하드웨어 가이드](https://docs.nvidia.com/dgx/dgxvr-user-guide/hardware.html#power-shelves) · [MI355X 4U 서버 예시](https://www.supermicro.com/en/products/system/datasheet/as-4126gs-nmr-lcc)

지원 장비에 가까이 가면 3D 화면이 상세 외형으로 바뀝니다. XDU2300의 OpenUSD 모델과 ORW·Helios의 자체 제작 모델은 같은 표시 한도를 사용합니다. **3D 그래픽 → 근접 상세 표시 수**에서 직접 조정하거나 끌 수 있습니다. 기본값은 성능 우선 1개, 균형 4개, 프레젠테이션 8개입니다.

## 검증 범위

- 지원하는 예제의 생성과 저장 형식 왕복을 테스트합니다. 랙과 가속기 수를 대조했으며 배치 오류와 미연결 링크는 모두 0개였습니다. 단독 1랙이나 한 열로 구성된 예제에는 맞은편 열이 필요하다는 통로 경고가 표시될 수 있습니다.
- AMD ESE·FSE의 선택된 규모는 표 6·12의 compute leaf·spine 또는 NCP·NCF 수와 일치합니다. 다른 패브릭은 앱의 포트 모델이 물량을 산정하므로 공개 표와 차이가 날 수 있습니다. 예를 들어 GB300 XDR 4 SU의 18스파인 예시는 앱에서 16스파인으로 계산됩니다. OEM 구매 명세에는 문서에 지정된 관리 포트, 광모듈, 스토리지와 예비 장비를 포함해야 합니다.
- 104개 규모에서 워크로드에 연동한 기본 1시간 전력·열수지를 실행했습니다. 모두 미배출 열이 1 kW 이하였습니다. 57개 수랭 위주 조건은 저유량 랙과 배관 유속 경고 없이 수렴했습니다. 대형 홀은 자동 관경으로 나눈 병렬 주관과 공랭 여유를 사용합니다. [열수지의 계산 범위](ENERGY-THERMAL-STUDY.ko.md)
- 공기 CFD는 각 구성의 대표 규모에서 0.6 m 격자와 70% 부하로 실행했고 대표 23개가 600스텝 이내에 수렴했습니다. 추론 워크로드의 처리량과 지연은 앱 모델의 추정값입니다. TT-Fabric에서는 외부 Galaxy 포트의 물리 경로와 케이블 단선 후 경로를 시험할 수 있습니다.

방열, SU·스토리지, 배치 편집의 재현 조건과 완료 기준은 [남은 이슈](REMAINING-ISSUES.ko.md)에 정리했습니다.
