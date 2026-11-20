# AIDC Studio 0.1.4

## GPU에서 서버와 랙까지

컴퓨트 구성과 장비 배치에서 GPU를 고르고 제조사와 랙 모델을 선택합니다. Dell, HPE, Supermicro, Lenovo, NVIDIA 장비를 반영한 랙과 범용 계획용 랙을 사용할 수 있습니다. 확장 세트(SU)의 입면도에서 GPU, CPU, 스토리지 랙을 전환해 내부 구성을 확인합니다.

## Rubin과 Groq를 한 홀에 배치

새 예제에는 Vera Rubin NVL72 4랙(288 GPU)과 Groq 3 LPX 2랙(512 LPU), CPU·올플래시 스토리지·관리 랙이 들어갑니다. 랙 비율은 배치 비교를 위한 가정입니다. 워크로드 수치는 Rubin GPU의 추론을 기준으로 계산합니다. 배치, 배선, 전력과 냉각에는 LPX도 포함합니다. [클러스터 레퍼런스](CLUSTER-REFERENCES.ko.md)

## 3D 외형과 CDU 접속부

GB300 랙과 Vertiv XDU2300 CDU에 가까이 가면 SimReady OpenUSD 기반 모델의 세부 형상을 볼 수 있습니다. 동시에 표시할 상세 모델 수는 3D 그래픽에서 조정합니다. Helios는 후면 UALoE 카트리지를 표시합니다. 액세스 스위치는 랙 상단 또는 전용 랙에 배치할 수 있습니다.

XDU2300 배관은 상단 플랜지에 연결됩니다. 냉각수 해석에는 Vertiv가 공개한 2펌프 운전점을 사용합니다. [에셋 출처](../../apps/web/public/assets/CREDITS.json) · [수랭 해석 모델](LIQUID-COOLING-MODEL.ko.md)

[English](RELEASE-0.1.4.md) · [패키지 설치와 실행](../../tools/release/README-RELEASE.md)
