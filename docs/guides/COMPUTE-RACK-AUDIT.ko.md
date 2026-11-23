# 컴퓨트 랙 구성 전수 검사

내장 카탈로그에서 가속기 랙 54종과 CPU·스토리지·관리·네트워크 랙 4종을 검사했다. 실제 브라우저에서 GPU→서버 제조사→구성으로 선택 가능한 42종을 하나씩 선택했다. 화면의 제품·냉각 표기와 미리보기 식별자를 대조했다. 카탈로그 랙 58종은 각각 한 대를 배치한 프로젝트로 열어 3D 렌더링을 확인했다. 각 모델의 랙 유닛, 장비 수, 가속기 수, 슬롯 좌표, 포트 이름도 검사했다. 샘플 프로젝트 27종은 선택 가능한 최소 규모를 생성해 관리 스위치 위치와 미배치 스위치를 확인했다.

## 제조사 자료와 맞춘 부분

- AMD Helios는 공개 정면의 중앙 관리 베이와 좌우 블랭킹 패널을 반영했다. 레퍼런스 모드에서 상단 관리 스위치 1대를 배치한다. 랙 상단에 스케일아웃 리프까지 싣는 구성은 별도 설계 예제다. 공개 사진과 기술 자료는 18개 컴퓨트 트레이, 6개 UALoE 스위치 트레이 및 후면 카트리지 4개를 보여 준다. 관리 베이의 스위치 모델과 측면 커버 치수는 계획 값이다. [AMD Helios](https://www.amd.com/en/products/rackscale-solutions/helios.html) · [AMD ROCm 아키텍처](https://rocm.blogs.amd.com/ecosystems-and-partners/cdna5-helios/README.html) · [AMD–Arista 클러스터 가이드](https://docs.amd.com/api/khub/documents/5svVJKgHvyQcE2iFkT0AfA/content)
- NVIDIA DGX B300은 10U 공랭 서버다. 전면 금빛 베젤과 전면 I/O를 반영했다. AC 4대 랙은 레퍼런스 도면의 2U PDU 3대 분량을 쓰고, DC 4대 랙은 1U 33kW 전원 선반 4개를 배치한다. DC 고밀도 레퍼런스의 후면 열교환기는 시설 수랭 옵션이며 이 랙의 서버 열 모델은 공랭으로 계산한다. PDU 위치와 다른 전력·운전 가정은 카탈로그에 표시한다. [하드웨어 가이드](https://docs.nvidia.com/dgx/dgxb300-user-guide/introduction-to-dgxb300.html) · [AC SuperPOD](https://docs.nvidia.com/dgx-superpod/reference-architecture/scalable-infrastructure-b300-xdr/latest/dgx-superpod-architecture.html) · [데이터센터 설계 가이드](https://docs.nvidia.com/dgx-pdf/data-center-best-practices-with-dgx-b300-v1.pdf)
- GB200, GB300, Vera Rubin NVL72는 상단 관리 스위치 2대와 직접 수랭 트레이를 사용한다. GB200·GB300·Vera Rubin의 3D 모델에 금빛 전면을 반영했고 Vera Rubin의 컴퓨트 트레이를 공식 정면도에 따라 위 10개와 아래 8개로 배치했다. SN2201 두 대를 설치한 GB300은 NVIDIA SimReady OpenUSD에서 추출한 외형을 표시한다. 스위치 구성을 바꾸면 설치된 장비를 랙 슬롯에 맞춰 그린다. [GB200·GB300 하드웨어](https://docs.nvidia.com/dgx/dgxgb200-user-guide/hardware.html) · [Vera Rubin 하드웨어](https://docs.nvidia.com/dgx/dgxvr-user-guide/hardware.html) · [Lenovo Vera Rubin 제품 가이드](https://lenovopress.lenovo.com/lp2527-lenovo-nvidia-vera-rubin-nvl72)
- 범용 HGX B200 공랭 랙의 설명에 있던 10U 서버가 미리보기와 3D에서 8U로 표시됐다. 네 서버를 각각 10U로 맞췄다. 다른 범용 HGX 랙도 서버 규격과 랙 조합의 근거를 구분했다. [Supermicro HGX B200 공랭 섀시 예시](https://www.supermicro.com/datasheet/datasheet_SuperCluster_B200_10U_Air_Cooled.pdf) · [NVIDIA HGX 노드 구성](https://docs.nvidia.com/enterprise-reference-architectures/hgx-ai-factory-h100-h200-b200/latest/appendix-node-configurations.html)
- Dell XE9785L, HPE XD685, Supermicro AS-4126GS-NMR-LCC의 서버 형식과 지원 가속기를 제품 자료에서 대조했다. 표의 랙당 대수는 프로그램에서 시험한 구성이다. [Dell XE9785L](https://www.dell.com/support/manuals/en-pk/poweredge-xe9785l/pexe9785l_ism_pub/system-weight?guid=d9185761-d5b3-4e2e-9c75-8cca024fa9a9&lang=en-us) · [HPE XD685](https://www.hpe.com/us/en/collaterals/collateral.a00073553enw.html) · [Supermicro AS-4126GS-NMR-LCC](https://www.supermicro.com/en/products/system/gpu/4u/as-4126gs-nmr-lcc)

**스위치 배치**에서 **레퍼런스 아키텍처**는 새 상면과 현재 GPU 예제의 기본값이다. 랙 자료에 정의된 관리 장착 위치를 사용하고 스케일아웃 패브릭은 선택한 구성의 리프와 스파인을 사용한다. **전용 스위치 랙**은 액세스·관리 스위치를 컴퓨트 랙 밖으로 옮기는 선택지다. 사용자가 레퍼런스와 다른 스위치를 선택하거나 기존 프로젝트에 저장된 배치를 불러오는 경우에도 해당 설정으로 계산할 수 있다.

Helios의 864, 3,456, 6,912, 31,104, 129,024 GPU 예제도 각각 계산했다. 모델이 생성한 컴퓨트 랙 수는 12, 48, 96, 432, 1,792대였고 상단 관리 스위치 수가 각 랙 수와 일치했다. 다섯 예제 모두 배치되지 않은 스위치가 0대였다.

## 검사한 카탈로그 랙

노드 수와 장착 높이, 냉각은 프로그램에서 로드한 값이다. 3D 검사는 모델이 열리고 표시되는지 확인한 것이다. 공급사 치수·열성능·부품 번호와의 대조 범위는 위에 연결한 공개 자료까지다. 범용, 호환 카탈로그 및 사용자 조합에 적용한 가정은 그대로 카탈로그에 표시한다.

| 카탈로그 ID | 서버 또는 시스템 | 노드 × 가속기 | 랙 | 냉각 | 컴퓨트 선택 |
| --- | --- | ---: | ---: | --- | --- |
| `amd-helios-mi455x` | Helios (72× MI455X, ORW) | 18 × 4 (1OU) | 44OU | 직접 수랭 | 선택 가능 |
| `amd-helios-mi455x-2nic` | Helios (72× MI455X, 2 NIC/GPU) | 18 × 4 (1OU) | 44OU | 직접 수랭 | 선택 가능 |
| `amd-helios-mi455x-rack-top` | Helios 72× MI455X, rack-top access study | 18 × 4 (1OU) | 44OU | 직접 수랭 | 선택 가능 |
| `amd-mi300x-air-4x` | MI300X 8-OAM (UBB 2.0 / UBB8) | 4 × 8 (8U) | 48U | 공랭 | 선택 가능 |
| `amd-mi325x-air-3x` | MI325X 8-OAM (UBB 2.0 / UBB8) | 3 × 8 (8U) | 48U | 공랭 | 선택 가능 |
| `amd-mi350x-air-3x` | MI350X 8-OAM (UBB 2.0 / UBB8) | 3 × 8 (10U) | 48U | 공랭 | 선택 가능 |
| `amd-mi355x-air-2x` | MI355X 8-OAM air (UBB 2.0 / UBB8) | 2 × 8 (10U) | 48U | 공랭 | 선택 가능 |
| `amd-mi355x-air-4x` | MI355X 8-OAM air (UBB 2.0 / UBB8) | 4 × 8 (10U) | 48U | 공랭 | 선택 가능 |
| `amd-mi355x-dlc-1x` | MI355X 8-OAM DLC (UBB 2.0 / UBB8) | 1 × 8 (4U) | 48U | 직접 수랭 | 선택 가능 |
| `amd-mi355x-dlc-4x` | MI355X 8-OAM DLC (UBB 2.0 / UBB8) | 4 × 8 (4U) | 48U | 직접 수랭 | 선택 가능 |
| `amd-mi355x-dlc-8x` | MI355X 8-OAM DLC (UBB 2.0 / UBB8) | 8 × 8 (4U) | 48U | 직접 수랭 | 선택 가능 |
| `hgx-b200-air-4x` | HGX B200 8-GPU ×4 | 4 × 8 (10U) | 48U | 공랭 | 선택 가능 |
| `hgx-b200-dlc-8x` | HGX B200 8-GPU | 8 × 8 (4U) | 48U | 직접 수랭 | 선택 가능 |
| `hgx-b300-air-4x` | HGX B300 8-GPU | 4 × 8 (10U) | 48U | 공랭 | 선택 가능 |
| `hgx-b300-dlc-8x` | HGX B300 8-GPU | 8 × 8 (4U) | 48U | 직접 수랭 | 선택 가능 |
| `hgx-h100-air-4x` | HGX H100 8-GPU | 4 × 8 (8U) | 48U | 공랭 | 선택 가능 |
| `hgx-h200-air-4x` | HGX H200 8-GPU | 4 × 8 (8U) | 48U | 공랭 | 선택 가능 |
| `nvidia-dgx-b200-2x` | DGX B200 | 2 × 8 (10U) | 48U | 공랭 | 선택 가능 |
| `nvidia-dgx-b300-1x` | DGX B300 | 1 × 8 (10U) | 48U | 공랭 | 선택 가능 |
| `nvidia-dgx-b300-4x` | DGX B300 | 4 × 8 (10U) | 48U | 공랭 | 선택 가능 |
| `nvidia-dgx-b300-dc-4x` | DGX B300 DC | 4 × 8 (10U) | 48U | 공랭 | 선택 가능 |
| `nvidia-dgx-h100-4x` | DGX H100 | 4 × 8 (8U) | 48U | 공랭 | 선택 가능 |
| `nvidia-dgx-h200-4x` | DGX H200 | 4 × 8 (8U) | 48U | 공랭 | 선택 가능 |
| `nvidia-gb200-nvl72` | GB200 NVL72 | 18 × 4 (1U) | 48U | 직접 수랭 | 선택 가능 |
| `nvidia-gb300-nvl72` | GB300 NVL72 | 18 × 4 (1U) | 48U | 직접 수랭 | 선택 가능 |
| `nvidia-groq3-lpx` | Groq 3 LPX | 16 × 16 (2U) | 48U | 직접 수랭 | 카탈로그에서 검증 |
| `nvidia-rubin-nvl8-8x` | DGX Rubin NVL8 PS | 8 × 8 (5U) | 48U | 직접 수랭 | 선택 가능 |
| `nvidia-vr-nvl72` | Vera Rubin NVL72 | 18 × 4 (1U) | 48U | 직접 수랭 | 선택 가능 |
| `nvidia-vr-nvl72-dual-800` | Vera Rubin NVL72 | 18 × 4 (1U) | 48U | 직접 수랭 | 선택 가능 |
| `cerebras-cs3-2x` | CS-3 | 2 × 1 (15U) | 42U | 직접 수랭 | 카탈로그에서 검증 |
| `cpu-rack-2s-20` | 2S x86 ×20 | 20 (2U) | 48U | 공랭 | 지원 장비 |
| `dell-xe9785l-b300-8x` | PowerEdge XE9785L | 8 × 8 (3OU) | 44OU | 직접 수랭 | 선택 가능 |
| `dell-xe9785l-mi355x-8x` | PowerEdge XE9785L | 8 × 8 (3OU) | 44OU | 직접 수랭 | 선택 가능 |
| `furiosa-rngd-10x` | NXT RNGD Server | 10 × 8 (4U) | 42U | 공랭 | 카탈로그에서 검증 |
| `groq-groqrack` | GroqRack | 8 × 8 (4U) | 42U | 공랭 | 카탈로그에서 검증 |
| `hpe-xd685-b200-8x` | ProLiant Compute XD685 | 8 × 8 (5U) | 48U | 직접 수랭 | 선택 가능 |
| `hpe-xd685-b300-8x` | ProLiant Compute XD685 | 8 × 8 (5U) | 48U | 직접 수랭 | 선택 가능 |
| `hpe-xd685-mi355x-8x` | ProLiant Compute XD685 | 8 × 8 (5U) | 48U | 직접 수랭 | 선택 가능 |
| `hyperaccel-bertha500-8x` | Bertha 500 ×8 | 8 × 8 (4U) | 42U | 공랭 | 카탈로그에서 검증 |
| `hyperaccel-orion-8x` | Orion (8 × LPU) | 8 × 8 (2U) | 42U | 공랭 | 카탈로그에서 검증 |
| `intel-gaudi3-air-4x` | Gaudi 3 HLB-325 8-OAM | 4 × 8 (8U) | 42U | 공랭 | 카탈로그에서 검증 |
| `lenovo-vr-nvl72` | NVIDIA Vera Rubin NVL72 | 18 × 4 (1U) | 48U | 직접 수랭 | 선택 가능 |
| `mgmt-rack-42u` | 42U Management Rack | 12 (1U) | 42U | 공랭 | 지원 장비 |
| `network-rack-48u` | 48U Network Rack | — | 42U | 공랭 | 지원 장비 |
| `pcie-cem-8x-eia42-8x` | 8 × PCIe CEM accelerator server | 8 × 8 (4U) | 42U | 공랭 | 선택 가능 |
| `rackscale-liquid-72` | 72-accelerator rack-scale domain | 18 × 4 (1OU) | 44OU | 직접 수랭 | 선택 가능 |
| `rackscale-liquid-72-wide` | 72-accelerator rack-scale domain | 18 × 4 (1OU) | 44OU | 직접 수랭 | 선택 가능 |
| `rebellions-atom-max-8x` | ATOM-Max Server | 8 × 8 (4U) | 42U | 공랭 | 카탈로그에서 검증 |
| `rebellions-rebel-quad-4x` | REBEL-Quad 8-card | 4 × 8 (8U) | 42U | 공랭 | 카탈로그에서 검증 |
| `sambanova-sn40l-16` | SambaRack SN40L-16 | 8 × 2 (2U) | 48U | 공랭 | 카탈로그에서 검증 |
| `storage-rack-afa` | All-flash ×8 nodes | 8 (2U) | 48U | 공랭 | 지원 장비 |
| `supermicro-as4126gs-mi355x-8x` | AS-4126GS-NMR-LCC | 8 × 8 (4U) | 48U | 직접 수랭 | 선택 가능 |
| `tenstorrent-galaxy-2x` | Galaxy Blackhole | 2 × 32 (6U) | 42U | 공랭 | 카탈로그에서 검증 |
| `tenstorrent-galaxy-4x` | Galaxy Blackhole | 4 × 32 (6U) | 42U | 공랭 | 카탈로그에서 검증 |
| `ubb8-oam-air-eia48-4x` | 8 × OAM on UBB, air | 4 × 8 (8U) | 48U | 공랭 | 선택 가능 |
| `ubb8-oam-air-orv3-4x` | 8 × OAM on UBB, air | 4 × 8 (8OU) | 44OU | 공랭 | 선택 가능 |
| `ubb8-oam-dlc-hpr-5x` | 8 × OAM on UBB, direct liquid cooling | 5 × 8 (6OU) | 44OU | 직접 수랭 | 선택 가능 |
| `ubb8-oam-dlc-uqd-eia48-5x` | 8 × OAM on UBB, DLC, 19-inch | 5 × 8 (6U) | 48U | 직접 수랭 | 선택 가능 |
