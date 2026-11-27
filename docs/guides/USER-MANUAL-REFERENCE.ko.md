# 레퍼런스

## 전력 소비·외부 방열

**소비·열수지**는 [EnergyPlus 24.2 공식 칠러 모델](https://github.com/NatLabRockies/EnergyPlus/blob/v24.2.0/doc/engineering-reference/src/simulation-models-encyclopedic-reference/chillers.tex)의 냉각량·전력·응축기 열수지, [LBNL 2013 에너지 예측 실증](https://bies.lbl.gov/publications/demonstration-data-center-energy-use)의 보정 절차, [DOE/LBNL 2017 계측 가이드](https://datacenters.lbl.gov/resources/data-center-metering-and-resource-guide)의 전력 경계를 참고합니다. 엔진 연동이나 실측 보정을 완료했다는 뜻은 아닙니다. 적용한 식·추정한 계수·미구현 범위를 [통합 모델 안내](ENERGY-THERMAL-STUDY.ko.md)에 구분했습니다.

## 수랭 배관망 해석

유량·압력은 [EPANET 2.2 네트워크 모델](https://github.com/USEPA/EPANET2.2/blob/master/User_Manual/docs/3_network_model.rst), CDU 정상 열수지는 [LBNL Modelica Buildings 14.0.0 CDU](https://simulationresearch.lbl.gov/modelica/releases/v14.0.0/help/Buildings_Fluid_DataCenters_CDUs_BaseClasses.html), 난류 마찰은 [Haaland (1983)](https://doi.org/10.1115/1.3240948)을 참고했습니다. 독립 구현이며 원본 엔진 연동은 아닙니다. [수랭 배관망 모델·가정·검증](LIQUID-COOLING-MODEL.ko.md)에 적용 범위를 정리했습니다.

## 예시 프로젝트의 GPU 규모

예시 프로젝트에서 GPU 모델을 고르면 해당 제조사 자료에 맞는 수량이 표시됩니다. 선택한 GPU 수에 따라 서버와 컴퓨트 랙 수가 계산됩니다.

- **GB300 NVL72**에서는 72·144·288·576 GPU를 선택할 수 있습니다. 각각 1·2·4·8랙입니다. [NVIDIA NVL72 AI Factory](https://docs.nvidia.com/enterprise-reference-architectures/nvl72-ai-factory/latest/network-logical-architecture.html)
- **DGX B300**은 8 GPU 서버 한 대부터 시작할 수 있습니다. 32 GPU는 4서버를 넣은 랙 하나입니다. AC 전원·Quantum-X800 SuperPOD의 1 SU는 72서버·576 GPU이며 1,152 GPU와 2,304 GPU도 선택할 수 있습니다. [NVIDIA DGX B300 AC SuperPOD](https://docs.nvidia.com/dgx-superpod/reference-architecture/scalable-infrastructure-b300-xdr/latest/dgx-superpod-architecture.html)
- **MI355X**는 서버당 8 GPU입니다. 예시 프로젝트에서는 8·128·256·512·1,024·2,048 GPU를 선택할 수 있습니다. 수량은 MI3XX 네트워크 레퍼런스의 노드 및 클러스터 예시를 따릅니다. [AMD Instinct MI3XX Reference Design](https://instinct.docs.amd.com/projects/MI3XX-reference/latest/index.html#network-design-examples)

DGX B300 예시에는 10U 공랭 서버와 서버 안의 8-GPU NVLink 도메인이 반영됩니다. 홀의 통로·지원 설비·워크로드 요청량은 시뮬레이션 입력값입니다. 생성한 프로젝트의 설계 메모에도 선택한 규모와 출처가 저장됩니다.

## 입력과 결과의 적용 범위

- **프로젝트 공통** · 부지와 기후, 수전 조건, 전력·냉각 계통 설정, 장비 카탈로그와 산출물 언어입니다.
- **선택한 홀** · 치수, 배치, 전력·냉각 한도, 2D·3D 화면과 열 해석입니다. 화면 위 홀 탭에서 대상을 확인합니다.
- **분석 클러스터** · 워크로드의 하드웨어 기준입니다. 클러스터를 선택하면 포함된 홀과 배치된 플랫폼을 화면에서 확인할 수 있습니다.
- **이 브라우저** · 화면 언어, 테마, 메뉴 표시, 단축키입니다. **AI 연결** 설정은 연결한 서버에 적용됩니다.

## 자주 보는 지표

- **kW·MW** · 장비나 시설에 필요한 유효 전력입니다. **MVA**는 수전에서 비교하는 피상 전력입니다.
- **PUE** · 시설 전체 전력을 IT 전력으로 나눈 값입니다. 전력과 냉각 조건을 바꾸면 시설 부하와 함께 달라집니다.
- **랙 흡기 최대 온도** · 열 해석으로 계산한 랙 흡기 면의 최대 온도입니다. 선택한 홀과 해석 조건, 수렴 상태를 함께 확인합니다.
- **HBM 적합성** · 가중치, KV 캐시 등 GPU에 필요한 메모리 추정값과 사용 가능한 HBM을 비교합니다.
- **필요 GPU 수** · 학습 목표나 추론 요청량을 충족할 것으로 추정하는 수량입니다. 현재 배치에 놓인 GPU 수는 **클러스터 시뮬레이션 기준**에서 따로 확인합니다.
- 정비 리허설의 **가용 GPU**는 선택한 홀에서 모델상 가동할 수 있는 수랭 GPU를 뜻합니다. 환수 한계와 복구 조건을 함께 읽으세요. 가용량이 줄면 작업이 대기하거나 일시 정지할 수 있습니다. 대기열에서는 긴급 작업이 먼저입니다. 우선순위가 같으면 제출 순서대로 배정을 시도합니다.

## 워크로드 근거 읽기

- 모델 구조의 레이어, 파라미터, 어텐션 같은 항목은 **공식 config**로 채웁니다. 표시된 확인일은 원본 사양을 확인한 날입니다.
- **측정값·보정**에는 공개 벤치마크와 직접 입력한 측정값을 사용할 수 있습니다. 모델·가속기·정밀도·입출력 길이·지연 목표가 비슷한 행을 고릅니다. 측정 라운드와 원본 확인일은 별도 항목입니다.
- Prefill/Decode 분리 서빙에서 **총 GPU**는 두 풀의 GPU 수를 더한 값입니다. InferenceX의 해당 **GPU당 출력 처리량**은 디코드 풀의 GPU 수를 기준으로 표시됩니다.
- **미보정**은 계산 모델의 기본 가정을 사용한 결과입니다. **보정 미적용**이 표시되면 선택한 실행 조건과 저장된 보정 조건을 비교합니다.

## 파일 고르기

- **.aidc.json** · 수정 가능한 프로젝트 사본입니다. 홈의 **프로젝트 파일 열기**에서 불러옵니다.
- **Layout JSON·OpenUSD·GLB** · 장비 배치와 공간을 다른 도구에서 활용하기 위한 모델 파일입니다. GLB는 분석 창에서 선택한 홀을 저장합니다.
- **PNG·SVG** · PNG는 3D 보기 화면의 이미지입니다. 도면은 시트 내보내기에서 SVG로 받을 수 있습니다.
- **CSV·HTML** · 케이블 스케줄, BOM, 설계서 등 검토하거나 공유할 산출물에 사용됩니다. 서버에서 관리하는 버전과 시설 관측값은 해당 화면에서 따로 확인합니다.
- **케이블 CSV**에는 포트별 연결이 들어갑니다. 화면에 케이블 구간 CSV가 제공되면 배선 구간과 수량을 확인할 수 있습니다. 대형 설계의 포트와 라벨은 서버에 연결해 배포 ZIP으로 받습니다.
- **CDU 정비 리허설 JSON**에는 입력 조건, GPU·온도 시계열과 대기열 결과가 들어갑니다. 리허설 화면에서 **결과 JSON**을 눌러 받습니다.
- **인수시험 결과 JSON**에는 시험 실행 정보가 들어갑니다. 해당 프로젝트를 연 뒤 **문서·내보내기 → 인수시험 결과**에서 가져옵니다.

## 기본 조작

- **Ctrl/Cmd+S** 프로젝트 저장 · **Ctrl/Cmd+Z** 되돌리기 · **Ctrl/Cmd+,** 설정 열기
- **1–5** 뷰포트에 초점이 있을 때 3D, 평면, 단면, 입면, 분할 보기 전환
- **Esc** 선택 취소 또는 창 닫기 · 걷기에서 포인터가 잠겨 있으면 먼저 잠금 해제
- **Shift** 3D 이동의 속도나 높이 조절 · **Space** 2D·도면에서 누른 채 드래그해 임시 이동
- 변경한 키는 **설정 → 키보드 단축키**와 **이 페이지** 도움말에서 확인합니다.

## 결과가 비어 있을 때

- 워크로드에 배치된 가속기가 없으면 **장비 배치**에서 컴퓨트 랙을 놓고 분석 클러스터를 확인합니다.
- 열 분포가 없으면 대상 홀을 고르고 **냉각·열**에서 해석을 실행합니다. 3D를 열면 해당 홀의 결과를 볼 수 있습니다.
- 공개 측정값 갱신이 실패하면 서버 연결과 선택한 모델을 확인합니다. 저장한 보정값과 가져온 원본의 실행 조건을 비교합니다.
- 읽기 전용 표시가 있으면 편집 잠금 상태를 확인합니다. 오프라인으로 작업한 프로젝트는 브라우저에 저장되므로 **프로젝트 JSON 저장**으로 사본을 남길 수 있습니다.

설계 결과는 입력과 모델 가정에 따른 추정치입니다. 발주, 시공, 최종 냉각 및 전력 설계에는 해당 프로젝트의 엔지니어링 검증이 필요합니다.
