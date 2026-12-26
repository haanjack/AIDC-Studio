# AIDC Studio의 설정과 결과 화면

설계자가 펌프 속도를 고칠 때 확인하려는 것은 속도 입력란 옆의 유량과 소비전력이다. 다만 워크로드와 냉각 해석을 번갈아 볼 때는 긴 표와 그래프에 화면 폭을 온전히 쓰는 편이 유리하다. 그래서 해석 종류는 탭으로 고르고, 같은 해석의 입력과 출력은 한 화면에 둔다.

## 어떤 구성을 언제 쓰나

| 작업 | 화면 구성 | 근거와 적용 범위 |
| --- | --- | --- |
| 서로 다른 해석으로 이동 | 기존 여섯 개 탭 유지 | [WAI-ARIA 탭 패턴](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/)과 [Radix Tabs](https://www.radix-ui.com/primitives/docs/components/tabs)를 참고했다. 탭 안에서는 방향키와 Home, End로 이동한다. |
| 조건을 바꿔 가며 결과 검토 | 왼쪽에 입력, 오른쪽에 조건 미리보기와 실행 결과 | [Revit 속성 팔레트](https://help.autodesk.com/cloudhelp/2024/ENU/Revit-GetStarted/files/GUID-A764EA7A-FE26-469B-857C-F3A70812FC34.htm)의 선택 범위 표시와 [Grafana 패널 편집기](https://grafana.com/docs/grafana/latest/visualizations/panels-visualizations/panel-editor-overview/)의 옵션·미리보기 구성을 참고했다. 수랭·배관망과 소비전력·열수지에 먼저 적용했다. |
| 긴 표 검토, 2D 평면도 병행 | 위아래로 전환 | 화면에서 실제로 설정 패널에 남은 폭이 1,080 CSS px 미만이면 자동 전환한다. 넓혀도 사용자가 직접 고른 배치를 기억한다. |
| 어디에 있는지 모르는 설정 찾기 | 상단 빠른 찾기 | [VS Code 설정 검색](https://code.visualstudio.com/docs/configure/settings)처럼 검색 결과에 범위를 함께 쓴다. 페이지와 해석 이름은 한·영 모두 검색한다. 입력란은 현재 화면에 있는 라벨과 소속 그룹을 사용한다. |
| 문제가 있는 랙 추리기 | 표 옆에서 랙 이름·ID 검색과 상태 필터를 조합 | [Carbon 표 도구 모음](https://www.carbondesignsystem.com/building-blocks/core/components/data-table/guidelines)과 [MUI X 빠른 필터](https://mui.com/x/react-data-grid/filtering/quick-filter/)를 참고했다. 전체 결과에서 먼저 찾고 40개씩 나눈다. |

이 선택은 [기존 화면 검토](workspace-control-review.md)와 실제 예제 프로젝트에서 발견한 문제를 기준으로 했다. 사용자를 대상으로 작업 시간을 비교한 결과는 아직 없다. 워크로드나 네트워크에 확대하기 전에 전체 폭이 필요한 그래프와 포트 배열에서 가독성을 다시 확인한다.

## 실제 조작

- 왼쪽 아래 **환경설정**에서 화면 언어, 테마, 3D 그래픽과 단축키를 바꾼다. AI 연결도 여기서 관리하며, 연결 설정은 같은 서버를 쓰는 사용자에게도 적용된다.
- 오른쪽 위 **프로젝트 설정**에서 산출물 언어와 도면 단위, 케이블 색상을 고른다. 그 아래 **홀 관리**에서 선택한 홀의 이름을 바꾸거나 홀을 복제·삭제한다.
- **빠른 찾기**는 프로젝트를 연 뒤 상단 버튼이나 Ctrl+K, Mac에서는 ⌘+K로 연다. 입력 중에는 버튼을 쓴다. 펌프 설정이 펼쳐져 있지 않아도 해당 입력란을 선택하면 그 위치로 이동한다. 같은 이름이 여러 번 나오는 조건은 `외기온 13`처럼 시간으로 좁힌다. 다른 탭에 아직 생성되지 않은 입력란은 그 탭을 연 뒤에 찾는다.
- **나란히**에서 가운데 선을 끌거나 키보드로 초점을 옮겨 좌우 방향키로 폭을 조정한다. Home과 End는 각각 최소·최대 폭, 더블클릭은 기본 폭이다. 배치와 폭은 로컬 환경에만 저장한다. 보기 변경으로 설계를 수정하거나 해석을 다시 돌리지 않는다.
- **수랭·배관망**은 선택한 홀의 CDU와 부하부터 확인한다. 유속 초과 경고에서 해당 배관 목록으로 이동해 m/s 기준으로 정렬한다. 랙의 유량 부족과 관내 유속 초과는 따로 판정한다. 해석 대상은 현재 홀이고 냉각수 물성이나 펌프 속도 같은 공통 설정은 프로젝트에 저장된다.
- **소비전력·열수지**에서 실행 전 그래프는 입력 조건이다. 각 행의 값은 다음 시작 시각까지 유지된다. 워크로드 모드에서 이 부하 곡선의 적용 대상은 보조 장비다. 실행 후 오른쪽에 계산된 소비전력과 냉각 상태가 나온다. 조건을 수정하면 종전 결과를 숨기고 재실행을 안내한다.

## 공개 구성 요소 검토

아래 열 개의 원본은 MIT 라이선스다. 실제로 앱에 추가한 직접 의존성은 cmdk와 Floating UI DOM 두 개다. 나머지는 해당 작업이 생길 때 검토할 후보로 남긴다.

| 원본 | React 앱에서 확인할 패키지 | 적용 판단 |
| --- | --- | --- |
| [Sonner](https://github.com/emilkowalski/sonner) | `sonner` | 내보내기 완료처럼 잠깐 보여도 되는 안내에 적합하다. 저장 충돌과 설계 오류는 화면에 남겨야 한다. |
| [cmdk](https://github.com/dip/cmdk) | `cmdk` | **적용**. 검색창을 열 때 가져온다. 키보드 이동은 cmdk에 맡기고 한글 조합, 전각 문자, 설비 ID의 구분자는 앱 검색 규칙으로 처리한다. |
| [Input OTP](https://github.com/guilhermerodz/input-otp) | `input-otp` | 현재 인증번호를 입력하는 단계가 없다. IP 주소, 관경, 랙 번호에는 쓰지 않는다. |
| [NumberFlow](https://github.com/barvian/number-flow) | `@number-flow/react` | 고정된 설계안 사이의 값 전환을 검토할 때 후보가 된다. 30배속 재생에서는 프레임마다 숫자가 움직이면 읽기 어렵다. |
| [Embla Carousel](https://github.com/davidjerleke/embla-carousel) | `embla-carousel-react` | 장비 카탈로그의 다중 시점 이미지에 적합하다. 동시에 비교해야 하는 표와 차트는 나란히 둔다. |
| [dnd kit](https://github.com/clauderic/dnd-kit) | `@dnd-kit/react` | 향후 SU 구성 순서를 직접 바꾸는 경우 검토한다. 키보드 이동, 실행 취소, 슬롯 제약 확인이 함께 필요하다. |
| [DayPicker](https://github.com/gpbl/react-day-picker) | `@daypicker/react` | [v10 전환 안내](https://daypicker.dev/upgrading)에서 권장하는 이름이다. 조달 기간 선택에는 유용하다. 해석 경과 시간은 날짜와 구분한다. |
| [React Dropzone](https://github.com/react-dropzone/react-dropzone) | `react-dropzone` | 프로젝트나 카탈로그를 여러 개 가져올 때 검토한다. 기존 파일 검사와 미리보기, 덮어쓰기 확인을 유지한다. |
| [TanStack Table](https://github.com/TanStack/table) | `@tanstack/react-table` | 열 그룹이나 다중 정렬이 필요한 표에서 우선 검토한다. 현재 공통 표에는 키보드 정렬과 정렬 상태 안내를 추가했다. |
| [Floating UI](https://github.com/floating-ui/floating-ui) | `@floating-ui/dom` | **적용**. 용어 설명이 화면 밖으로 나가면 위아래 위치를 바꾸고, [스크롤과 크기 변화에 따라 위치를 갱신](https://floating-ui.com/docs/autoUpdate)한다. |

### 다른 화면에서 재사용할 패턴

| 원본과 라이선스 | 적용 위치와 판단 |
| --- | --- |
| [React Resizable Panels](https://github.com/bvaughn/react-resizable-panels) · MIT | 패널 크기 기억과 조절 방식을 참고해 기존 [Splitter](../../apps/web/src/ui/Splitter.tsx)를 재사용했다. 입력란의 포커스와 작성 중인 값을 유지한다. |
| [Radix Primitives](https://github.com/radix-ui/primitives) · MIT | 기존 [PanelTabs](../../apps/web/src/ui/PanelTabs.tsx)의 선택·초점 규칙을 유지한다. cmdk가 불러오는 Radix 모듈은 번들 고지에 포함된다. |
| [React Aria](https://github.com/adobe/react-spectrum) · Apache-2.0 | [수치 입력](https://react-aria.adobe.com/NumberField)의 단위, 현지화, 범위 안내를 참고한다. 앱은 수치 확정 시 한 번만 이력을 기록하므로 연속 변경 시 처리 방식을 먼저 확인한다. |
| [Base UI](https://github.com/mui/base-ui) · MIT | GPU·스위치 모델 후보가 많은 선택창에 [검색식 선택 목록](https://base-ui.com/react/components/combobox)을 검토한다. 이름이 비슷한 모델은 포트 수와 속도를 함께 보여준다. |
| [TanStack Virtual](https://github.com/TanStack/virtual) · MIT | 대규모 케이블 명세처럼 실제 렌더링 비용이 높은 표부터 측정한다. 화면 밖 행도 검색, CSV, 인쇄에 포함되어야 한다. |

## 구현과 검증

공통 배치는 [StudyLayout](../../apps/web/src/ui/StudyLayout.tsx)에 두고 해석과 유효성 검사는 각 패널이 담당한다. [QuickFind](../../apps/web/src/ui/QuickFind.tsx)는 페이지 목록과 해석 종류를 그대로 받아 검색한다. 설계 데이터와 검색어를 외부 서비스에 보내지 않는다.

새 패키지를 넣을 때는 앱 번들에 포함되는 코드와 의존 라이선스를 확인한다. 버전은 `package-lock.json`에 고정하며 고지는 `node tools/licenses/scan-npm.mjs --build --out _workspace/license-review --notices`로 갱신한다.

[데스크톱 검수](../../tools/quality/desktop-study-review.mjs)는 별도 프로필에서 MI355X 예제를 열어 입력 변경, 재계산, 검색, 키보드 조작, 창 배치, 저장과 재실행을 검사한다. `--view3d`를 주면 3D 캔버스에 실제 장면이 표시되는지도 검사한다. 화면 중앙의 색상 수는 빈 프레임을 거르는 기준이며 배관의 물리적 타당성을 판정하지 않는다.

```sh
node tools/quality/desktop-study-review.mjs --executable "/path/to/AIDC Studio.app/Contents/MacOS/AIDC Studio" --view3d
```
