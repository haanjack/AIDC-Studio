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
| AMD Helios MI455X | 5·20 MW 팟과 AMD–Arista의 2·8플레인 네트워크 규모 | [AMD–Arista 자료 해설](AMD-GPU-SAMPLES.ko.md) |
| Tenstorrent Blackhole Galaxy Rev C | 서버 4대, 가속기 128개, 랙 2개. 8×16 토러스의 직결 포트 48쌍. 컴퓨트 스위치 0대, 관리·스토리지 망은 별도 | [4대 공식 배선표](https://github.com/tenstorrent/tt-CableGen/blob/main/defined_topologies/CablingGuides/cabling_guide_BH_REV_C_8x16_torus-2d.csv), [TT-Fabric 구조](https://github.com/tenstorrent/tt-metal/blob/main/tech_reports/TT-Fabric/TT-Fabric-Architecture.md) |

**GPU 사양 기반 배치**에는 HGX H100·H200·B200·B300과 AMD MI300X·MI325X·MI350X가 있습니다. MI325X와 MI350X는 현재 3서버/랙을 적용하며 최대 프리셋은 6,144 GPU입니다. 대체 가속기 목록은 배선 근거를 확보한 클러스터만 제공합니다. [HGX AI Factory](https://docs.nvidia.com/enterprise-reference-architectures/hgx-ai-factory-h100-h200-b200/latest/network-logical-architecture.html) · [AMD MI3XX](https://instinct.docs.amd.com/projects/MI3XX-reference/latest/index.html)

## 검증 범위

- 23개 구성의 104개 규모를 생성하고 저장 형식으로 왕복했습니다. 계산한 랙 수와 가속기 수를 대조했고, 배치 오류와 미연결 링크는 0개였습니다. 대표 23개에서 나온 상세 케이블 27,954개는 양쪽 포트를 확인했습니다. 작은 단독 1랙이나 한 열의 네트워크 연구에는 맞은편 열이 필요하다는 통로 경고가 나올 수 있습니다.
- AMD ESE·FSE의 선택된 규모는 표 6·12의 compute leaf·spine 또는 NCP·NCF 수와 일치합니다. 다른 패브릭은 앱의 포트 모델이 물량을 산정하므로 공개 표와 차이가 날 수 있습니다. 예를 들어 GB300 XDR 4 SU의 18스파인 예시는 앱에서 16스파인으로 계산됩니다. OEM 구매 명세에는 문서에 지정된 관리 포트, 광모듈, 스토리지와 예비 장비를 포함해야 합니다.
- 104개 규모에서 워크로드에 연동한 기본 1시간 전력·열수지를 실행했습니다. 모두 미배출 열이 1 kW 이하였습니다. 57개 수랭 위주 조건은 저유량 랙과 배관 유속 경고 없이 수렴했습니다. 대형 홀은 자동 관경으로 나눈 병렬 주관과 공랭 여유를 사용합니다. [열수지의 계산 범위](ENERGY-THERMAL-STUDY.ko.md)
- 공기 CFD는 각 구성의 대표 규모에서 0.6 m 격자와 70% 부하로 실행했고 대표 23개가 600스텝 이내에 수렴했습니다. 추론 워크로드의 처리량과 지연은 앱 모델의 추정값입니다. TT-Fabric에서는 외부 Galaxy 포트의 물리 경로와 케이블 단선 후 경로를 시험할 수 있습니다.

방열, SU·스토리지, 배치 편집의 재현 조건과 완료 기준은 [남은 이슈](REMAINING-ISSUES.ko.md)에 정리했습니다.
