# 고품질 3D 뷰와 열 해석 비교

프로젝트를 열고 **3D 분석 → 3D 그래픽** 또는 **설정 → 3D 그래픽**에서 품질을 선택합니다.
설정은 현재 브라우저에 저장되며 설계 치수나 CFD 격자를 변경하지 않습니다.

| 프리셋 | 주요 설정 | 용도 |
| --- | --- | --- |
| 성능 | 해상도 75%, 단순 자산, 자동 해상도 조절 | 큰 홀 탐색, 가벼운 장치 |
| 균형 | 해상도 100%, 기본 자산, AO, 자동 조절 | 일반 작업 |
| 프레젠테이션 | 해상도 150%, 상세 자산, AO, 4096 그림자 | 근접 검토와 이미지 저장 |

해상도 배율, 자동 조절, 상세 자산, AO, 그림자를 개별 변경할 수 있습니다. 화면에 표시되는
실제 해상도와 GPU/FPS를 보고 장치에 맞게 조절하세요. 해상도를 높여도 없는 형상이 생기지는
않습니다. 3D 창의 **PNG**는 현재 카메라의 영상을, **GLB**는 현재 표시된 설비 형상과 PBR 재질을
저장합니다. 열 해석 입자나 온도장은 GLB 설비 형상과 별도이며, 해석 다운로드에 포함됩니다.

**설정 → 색상 코드**에서는 RoCE, Ethernet, OOB, Storage, InfiniBand, 기타 케이블의 색상과
표시 의미를 바꿀 수 있습니다. 프로젝트 기본값 또는 상면을 선택하고 색상 선택기/HEX와
표시 의미를 입력한 뒤 **적용**을 누르세요. 상면의 **프로젝트 기본값 사용**은 해당 종류의
개별 설정을 없애고 상속을 복원합니다. 변경은 프로젝트에 저장되며 되돌리기를 지원합니다.
케이블 재킷·연결부·장비 구분선·범례·GLB 및 엔진 전달 데이터가 같은 규약을 사용합니다.
조명이 적용된 재질의 화면색은 밝기에 따라 달라지며 범례는 지정한 sRGB 색상입니다.
케이블 선정·경로·수량이나 CFD 온도 눈금에는 영향을 주지 않습니다.

프로젝트의 **3D 분석 → GLB**에는 현재 카메라·출력 크기·상면·버전·색상 코드가 포함됩니다.
Godot 4.7.2로 다음과 같이 열 수 있습니다. `project.glb`는 저장한 파일의 절대 경로로 바꾸세요.

```sh
godot --path engines/godot --scene res://fidelity.tscn -- --handoff=/absolute/path/project.glb --quality=high
```

일반 모드는 `--quality=normal`을 사용합니다. 고급 효과를 지원하지 않는 환경은 OpenGL
호환 경로를 사용할 수 있으며 적용된 기능과 폴백 상태를 화면에 표시합니다. 이 전달은 현재
설비 장면에 대한 것이며 Godot의 CFD 재생·실시간 갱신·충돌을 고려한 보행 모드는 후속
마일스톤에서 연결합니다. 상세 검증 명령과 출력 메타데이터는 `engines/godot/README.md`에 있습니다.

**3D 그래픽 설정의 자산 검토 장면** 링크(`/asset-lab.html`)에서 랙 네 대와 통로를 확인할 수
있습니다. 서버, 트레이, 냉각·전력 설비, 와이어 바스켓의 카메라 프리셋을 바꿔 근접 검토하고
PNG/GLB로 저장하세요. 랙/U/포트 치수에 맞춘 섀시, 관통 환기구, 모서리, 손잡이, 개방형
트레이, 지지대와 케이블 재킷을 제공합니다. 제조사 CAD나 설치 케이블 전수 모델은 아닙니다.

Blender는 자산 제작과 Cycles 정지 영상에, Three.js는 현재 앱의 편집·분석에 사용합니다.
GLB를 공통 전달 형식으로 쓰며, Blender가 Three.js 내부에서 실행되는 구조는 아닙니다.
저장한 GLB를 다음과 같이 렌더링할 수 있습니다. Blender 실행 파일이 PATH에 있어야 합니다.

```sh
blender --background --factory-startup --python-exit-code 1 --python engines/blender/render_asset.py -- --input reference-aisle.glb --output review/aisle.png --blend review/aisle.blend --samples 128 --device auto
```

검토 장면의 GLB에는 실제 카메라와 출력 크기가 들어갑니다. 렌더 스크립트는 입력을 SHA256
파일명으로 보존하고 사용 장치·해상도·샘플·시간을 기록합니다. 일반 프로젝트 GLB에는 검토
카메라가 없으므로 스크립트의 기본 카메라를 사용하거나 Blender에서 구도를 조절해야 합니다.

Unreal은 실시간 고품질 뷰를 별도 런타임으로 추가할 때의 선택지입니다. 브라우저와 연결하려면
데이터 동기화나 Pixel Streaming 구성이 필요합니다. macOS용 Unreal Editor와 Apple Silicon의
Blender Metal 렌더링은 지원되지만, Unreal의 Lumen·Nanite 지원 조건은 칩과 버전에 따라
다릅니다. 이번 환경에서 검증한 경로는 Windows Chrome과 Blender CPU Cycles입니다.
Mac/Metal, Unreal 실행과 스트리밍 연동은 검증하지 않았습니다.
공식 설명: [Unreal macOS](https://dev.epicgames.com/documentation/en-us/unreal-engine/macos-development-requirements-for-unreal-engine),
[Pixel Streaming](https://dev.epicgames.com/documentation/en-us/unreal-engine/overview-of-pixel-streaming-in-unreal-engine),
[Blender GPU 렌더링](https://docs.blender.org/manual/en/5.1/render/cycles/gpu_rendering.html).

**냉각 → CFD-lite**에서 격자와 조건을 정하고 실행합니다. 완료 후 **3D 분석**을 열고 **기류**를
켜면 실제 해석 속도장을 따라 추적 입자가 움직입니다. 우측 하단에서 일시 정지·배속·입자 수를
조절합니다. 색상은 공기 온도이며, 입자는 고체 셀과 containment 면 경계를 통과하지 않습니다.
**설계 기류 경로(설명용)**는 별도의 화살표 옵션입니다. 추적 입자는 기류 표식이며 먼지의
관성·중력·침착·오염 농도 해석을 대신하지 않습니다.

**냉각 → What-if · 열 해석 실험 → 기준안 + 변경 조건 실행**은 기준안, 랙 부하 +20%, 급기
온도 +2°C, containment 제거, 실내 냉각기 한 대 정지를 각각 계산합니다. 부하는 랙별 설정과
발열 재정의를 반영하고, 정지 설비는 캐비닛 형상을 유지한 채 급기·냉각 기능을 끕니다.
해당 설비나 containment가 없는 경우 적용 대상 없음으로 표시합니다.

비교 표에서 수렴 여부, 최대 흡기 온도 차이, 공기 발열, 열 수지 오차와 가동 냉각기 수를
확인합니다. **3D 보기**를 열고 상단 조건 선택기를 바꾸면 같은 카메라로 해석장을 비교할 수
있습니다. 저장 설계는 변경하지 않습니다. 설계·카탈로그·CFD 조건을 바꾸면 이전 결과의 3D
선택이 잠기므로 다시 실행하세요. 실험은 각각의 정상 상태 계산이며 고장 직후 과도 해석이
아닙니다. 수렴은 수치 종료 조건 충족을 뜻하며 실제 시설과의 보정이나 격자 독립성을 보증하지
않습니다.

결과는 현재 세션에 보관됩니다. **입력 + 결과 내려받기**로 원본 설계, 유효 카탈로그, 조건,
해석기 버전, 입력 SHA256, 지표와 전체 수치장을 보존할 수 있습니다. 저장한 기준안은
`npm run thermal:replay -- --input experiments.json --case baseline --output replay.json`으로
재계산할 수 있습니다. 명령은 입력 해시와 해석기 버전을 먼저 확인하고 저장된 온도·속도장과
고체·면 경계를 수치 배열 전체로 비교합니다.

구현·검증 내역과 로컬 커밋은 [마일스톤 기록](../designs/high-fidelity-milestones.md), 자산 상세와
검증 범위는 [자산 품질 기록](../designs/asset-fidelity.md)에 있습니다.
