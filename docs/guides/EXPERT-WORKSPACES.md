# Expert workspaces

The workspaces use original AIDC geometry and generic exchange formats. No external simulator account or proprietary asset pack is required.

## Cabling

Open **Network → Cable schedule**. The workbench searches the complete schedule and pages through 50 connections at a time. Select a row to inspect its endpoints, show its physical tray route in 3D, or edit its rack / port, medium, speed and length. A replacement can be excluded or restored to automatic generation. New links use the current physical port inventory.

Changes are stored in `project.network.cableEdits`, use the normal Undo / Redo and project save path, and survive layout regeneration. Stable equipment and port IDs identify replacements; renamed rack labels do not invalidate them. Removed equipment or ports leave a visible conflict requiring review. Invalid or excluded connections do not enter the effective physical BOM. Physical cable cost, lengths, optics power and exports use the same merged plan. Fabric throughput remains a sizing estimate; it is not a protocol simulation of a manually rewired graph.

CSV / printable HTML export the filtered active connections. **Topology JSON** exports the complete active physical graph as `aidc.topology/1` with equipment IDs, local ports, switch inventory, fabric and cable properties. It is an adapter input, not a ready-to-run NOS or containerlab deployment. Unresolved automatic endpoints are counted explicitly.

## Spaces

Open **Site → Space design**. Existing halls are linked spaces; electrical rooms, battery rooms, network rooms, mechanical rooms, cooling yards and circulation spaces can be added independently. A space records building, level, site origin, clear height and a local footprint. Use the visible room-type palette: choose a type and click the plan, or drag its icon onto the plan. Set width, depth and height before placement, review the new draft, then save. A new data hall creates an empty linked hall; support spaces stay independent. Same-floor occupied areas may touch but may not overlap when saving a space.

Rectangles, orthogonal L / T outlines and internal courtyards are supported. Use the presets, edit corner coordinates, or draw orthogonal corners. Drawing shows the exact snapped segment, its length, a cursor crosshair and a dashed closing guide before each click. Choose a 0.1 / 0.5 / 1 m snap. Enter closes, Backspace removes the previous corner, and Esc cancels drawing. When placing a new rectangular space, arrow keys move its preview and Enter places it. Focus the selected space when the full campus becomes too small to inspect. Saving a linked hall changes its shell and area without moving its equipment. Check any resulting boundary errors. The shared geometry supplies equipment / containment / pathway validation, scene floor and wall primitives, 3D floors, drawing outlines, USD floor cells, and the CFD domain mask. Layout JSON includes `floorRegions`; the bundled Godot and Unreal importers prefer those exact cells. Automatic layout remains a rectangular grid search: irregular shapes require manual review rather than an optimal polygon packing claim.

**Spaces JSON** uses `{ "schema": "aidc.spaces/1", "units": "m", "spaces": [...] }`. Imports are validated before a single undoable application. Matching space IDs or hall links update existing records; others are merged. A hall link must name an existing hall. DXF import accepts closed, straight, orthogonal ASCII `LWPOLYLINE` entities with explicit `$INSUNITS` (m, mm, cm, ft or in), up to 5 MB. Curves, open outlines and unknown units are rejected. IFC / RVT require conversion through a CAD / BIM tool; there is no native IFC integration or round-trip claim.

## Virtual operations

Open **Power → Virtual operations**. The current design initializes IT demand and fixed facility overhead. All operating limits and battery values are explicit, editable scenario assumptions. A showcase project supplies storage and no-storage comparisons.

The deterministic `aidc-capacity/1` model advances in one-minute intervals, for up to 24 hours. Grid and cooling events apply on `[startMin, endMin)`. Concurrent limits take the minimum; overlapping demand traces are rejected. Cooling limits are IT-equivalent heat removal, not chiller electrical input. Battery power and stored energy are constrained by charge / discharge rates, reserve and per-transfer efficiency. The result reports admitted IT, curtailed energy, supply shortfall, grid consumption and battery state. Fixed overhead that cannot be supplied makes the scenario explicitly infeasible.

The model assumes immediate IT adjustment and fixed overhead. It does not predict thermal transients, control latency, packets, tokens/s or service SLOs. Scenario battery capacity is separate from UPS runtime. A saved run keeps the exact project snapshot, scenario, solver version and input fingerprint. CSV exports the timeline; JSON exports the replay and its design snapshot. Browser-only runs remain exportable while the server is unavailable.

## Facility assets and observation plan

Open **Site → Facility assets**. The plan combines the original hall equipment footprints with manually sized envelopes for existing power-design asset groups: transformers, switchgear, UPS blocks, UPS battery groups, generators and mechanical loads. The selected room opens in detail; **Show all spaces** shows the current building and level. The default **Equipment placement** tab presents a catalog palette; **Observations & history** contains measurements, imports and history. Selecting an asset on the plan or in the list opens its placement and supply relationships.

An envelope is a planning area for an aggregate design node. Its dimensions are explicit user inputs. It does not create a second item in the BOM, change capacity, relocate hall racks in 3D or establish manufacturer service clearances. Individual racks continue to use **Layout** and the catalog footprint. The showcase includes 12 envelopes for aggregate facility groups and seven separate catalog planning items. UPS battery envelopes do not represent the scenario's separate 6 MWh BESS.

Use **Add catalog equipment** to choose UPS, transformer, switchgear, generator, battery, RPP, CDU, CRAH, chiller, dry cooler, cooling tower or network-rack models from the effective catalog. Set 1–50 items, rotation, gap and columns. **Place on plan** arms a cursor preview; its blue button also supports drag and drop. Click or Enter commits the full quantity, R rotates the preview, arrows move by 0.1 m (Shift: 1 m), and Esc cancels. The position is the minimum local corner of the first item. Columns control the manual array; **Fill free positions** searches the room by footprint and gap. It is a bounded deterministic grid scan, not optimal packing. If any item fails, the entire batch stays uncommitted. Each batch is one Undo / Redo step.

Catalog planning items use `facilityEquipment` records (`id`, `catalogId`, `name`), `facility:<id>` inventory identifiers and ordinary `facilityPlacements`. They reference catalog dimensions and may receive observations using those stable IDs. They do not automatically contribute capacity, rack / GPU totals, BOM quantities or cost: reconcile engineering design separately. Deleting a planned item removes its placement and review rules; already recorded database observations remain historical. These support-space items appear in the facility Plan and Volume views; the main hall 3D scene still renders the hall equipment model.

Use **Show unplaced design groups**, **All assets** or **Unplaced facility groups** to find an existing aggregate group, then place it in a support room. Edit local coordinates or use **Pick position on plan**. `position` identifies the minimum X/Y corner after orientation; quarter turns swap the footprint width and depth. Save / remove uses normal project persistence and Undo / Redo. Checks cover finite geometry, room boundaries and holes, clear height, duplicate asset assignments, and envelope overlap on the same building level. They do not infer service clearance, floor loading or cable / pipe connections. Existing invalid references are kept for review after a room or design change and produce a project validation warning.

Project JSON stores `facilityEquipment`, `facilityPlacements` and `monitoringRules`. **Export assets & placements** produces `aidc.facility/1` review data containing the inventory, spaces, catalog planning items, envelopes and rules. This is not an IFC round-trip format; use the ordinary project file for a complete editable copy. Space-only JSON / DXF remains a geometry import.

### Observation sets and review criteria

The **Observation set** selector separates **File observations** (`dataKind: "unspecified"`, including older imports) and **Synthetic example** (`dataKind: "synthetic"`). Latest-value selection partitions by asset, metric and this kind, so a synthetic value cannot replace a file value. The source field is supplied by the file and is not independently verified. Values are never labelled live BMS readings.

**Preview synthetic observations** generates 39 explicit sample records for three existing groups. Nothing is stored until **Import synthetic example** is selected. The example demonstrates a UPS temperature above a user range, battery SOC within its user range, and an old cooling-plant observation. Download the input or use the fixed-date [showcase observation bundle](../../examples/mirae-kimi-k3/observations.json). Synthetic records use explicit event IDs and the source `AIDC synthetic showcase`.

For the selected asset and metric, define an optional minimum / maximum and a freshness interval (default 15 minutes). These are user review rules, not equipment control setpoints or manufacturer safety limits. No range means **range not set**, rather than a healthy-state claim. Freshness is based on `observedAt`, not upload time. Future timestamps more than one minute ahead are flagged separately. Old or future values retain their recorded range comparison but cannot colour the plan as fresh within range. Observations for assets removed from the current design remain stored and are counted outside the current plan.

History ends at the selected latest measurement, with an explicit date range and a 1-hour / 24-hour / 7-day lookback. It preserves measurement timestamps, units, sources and data kind. Missing values are not filled; plotted lines stop at gaps longer than the freshness interval. The recorded-value table and JSON export remain available. The UI requests the latest 500 points and indicates truncation.

### Operations database

The server lazily creates `<dataDir>/.operations/operations.sqlite`. Node.js **22.13+**, preferably **24**, is required for this workspace's SQLite storage; older Node versions can still run unrelated server functions. The database contains design revisions, assets, relationships, scenario runs, samples and imported observations. A run and its full timeline are committed in one transaction. Schema version 2 adds `data_kind`; existing version-1 observations migrate to `unspecified` without changing their event IDs or values. The database is separate from editable project JSON; include both locations in backups. Deleting a project to trash does not purge its operations history.

Routes under `/api/operations/:projectId`:

| Route | Purpose |
| --- | --- |
| `POST /runs` | `{project, scenario}` → saved run and immutable project snapshot |
| `GET /runs` | Latest 50 run summaries |
| `GET /runs/:id` | Replay for this project only |
| `POST /observations` | `{project, observations}` → validated atomic import |
| `GET /observations` | Latest value per asset, metric and data kind, ordered by measurement time; up to 5,000 pairs with a `truncated` flag |
| `GET /observations/history` | `assetId`, `metric`, timezone-qualified `from`, `to`, optional `limit` (1–2,000, default 500), `dataKind` (default `unspecified`); up to 366 days, ascending returned timestamps and explicit truncation |

The existing optional `AIDC_SHARED_SECRET` applies to these routes. Scenario runs do not edit the project or require its design lock.

### Infrastructure observations

Export **Assets and input template** to obtain current asset IDs, relationships and an empty observation bundle. Import a JSON array or the `observations` property of this bundle. Example (replace the asset ID with one from the exported inventory):

```json
{
  "schema": "aidc.observations/1",
  "observations": [{
    "id": "meter-001-20261103T010000Z",
    "assetId": "equipment:YOUR_EQUIPMENT_ID",
    "metric": "powerKW",
    "value": 52.7,
    "unit": "kW",
    "observedAt": "2026-11-03T01:00:00Z",
    "source": "manual-meter-export",
    "dataKind": "unspecified"
  }]
}
```

Supported metrics: `powerKW` / `kW`, `temperatureC` / `°C`, `socPct` / `%`. IDs must be unique and values finite; SOC must be 0–100. Timestamps require a timezone. Identical event IDs are idempotent; changed values or data kind under the same ID reject the entire batch. At most 5,000 records are accepted per import. Values are marked **imported**, separate from **simulated** scenario runs; synthetic imported observations also retain their explicit kind. There is no live BMS / DCIM connector or assertion that an uploaded source is independently verified.

## 3D navigation and equipment

With focus in the 3D viewport, W/A/S/D pans in orbit mode; Q/E turns around the current target (tap for a small step or hold for continuous rotation). Walkthrough keeps Q/E yaw and its existing movement controls. Inputs, other panes and modifier shortcuts are not captured. R rotates selected equipment in orbit edit mode; during Walk, R/F controls the viewing pitch.

Procedural equipment uses real box geometry, original frame rails, server bezels from the catalog U-map, handles and mechanical louvers. These details are merged by material and instanced across racks; they are schematic, not manufacturer CAD. The 2D plan remains a flat drawing. Runtime performance adaptation lowers rendering resolution or post-processing, not equipment height. Actual performance depends on the browser, driver and visible scene; no GPU benchmark is implied.

### Walk controls

Walk can be controlled with the left hand: W/S forward/back, A/D strafe, Q/E turn, Shift+W/S rise/descend, R/F look up/down. R looks up and F looks down. Pitch is limited to ±85° and height stays inside the hall viewing envelope. Mouse look remains available. Modifier combinations do not bind Ctrl+W (the browser close-tab shortcut). Input fields and 2D panes keep their own keyboard scope.


### Example display names

The examples are named **MI355X cluster** and **GB300 NVL72 cluster**. Exact former default names are upgraded when loaded, preserving project IDs and custom names. Hardware catalog specifications and external source attribution retain their actual product and vendor names. The example directory and template IDs stay compatible with saved references.

### Facility volume drawing

In **Site → Facility assets**, switch **Plan / Volume** above the drawing. Volume uses a GPU-independent SVG orthographic projection of the same floor cells, rotated footprints, elevations and stored heights. It preserves courtyard voids and separates levels. Rotate in 15° steps or use the arrow keys; view elevation ranges from 15° to 60°. Click equipment to inspect it in the same asset panel. Placement tools and coordinate edits return to Plan for review, and saved changes also appear in Volume.

Solid outlines identify catalog planning items and hall equipment; dashed boxes identify aggregate design planning envelopes. Missing/inconsistent asset geometry is marked or counted for review. The massing view does not change capacity or cost and does not introduce detailed CAD, clearances, native IFC or a campus walkthrough into the main hall viewer.

### Scale-out optical paths

In **Network → Cable schedule**, choose **Show scale-out optical links** to filter active MMF/SMF/AOC links and open a selected connection preview. The preview shows both rack/port addresses, cable type, speed and planned cable length, with a Plan/Volume switch. Solid green is the hall route; dashed green is the site pathway between halls. A/B markers use representative rack positions. Missing path segments are reported without inventing straight links.

Use **Show 3D route** to focus one cable in the main hall scene. The 3D toolbar uses one **Cables** toggle. The overview uses batched lines for visibility; focused cables use an emphasized tube and A/B markers with rack/port tooltips. An inter-hall link is shown across both halls in the preview; the main scene renders its current-hall segment. These are planning paths, with unchanged design quantities and costs. Connector-level CAD, patch-panel internals, strand allocation, optical loss and bend radius checks are outside this view.

### Rack termination detail

Select a cable, then open **Expand rack port connections** in its preview. Both rack elevations use the shared U/OU map and highlight the server/NIC or switch associated with the current port address. Slots include their model and data source; unknown or inconsistent addresses have no invented position. In the 3D scene, enabling **Cables** also displays rack termination leaders without requiring a schedule selection. Clicking a rack narrows these leaders to that rack; clicking the floor clears the selection. A selected schedule cable narrows the view to its two ends. Overview preserves individual port leads, including all eight RDMA NICs, with a 65,536-termination per-hall budget. Only common risers are bundled; estimated shared logical cages use one physical lead. Selecting a rack adds solid generic plugs and tubes for up to 1,024 terminations. Normal depth testing keeps hidden cables behind equipment. The corner caption reports terminations, unknown positions and budget omissions. Rack entry and front-face coordinates are representative. This does not generate GPU scale-up wiring, internal circuit traces, patch-panel internals or connector CAD. Automatic-only projects resolve their generated schedule as well as manually edited plans.

### 실사 장면의 자원 상세

상면 장면에서 자원 하나를 클릭하면 오른쪽 상세 패널이 열립니다. 랙 안의 서버·스위치는 **랙 내부 구조** 트리 또는 U/OU 입면도에서 골라 확인합니다. 제원, 네트워크, 시뮬레이션, 관측값 탭을 제공합니다. 좁은 장면에서는 패널이 아래에 나타납니다.

네트워크 탭의 연결을 누르면 해당 3D 케이블 경로를 강조합니다. 시뮬레이션 탭은 전력 시나리오와 마지막 열 해석을 보여줍니다. 내부 서버를 선택해도 랙 단위 전력·열 결과를 서버별로 나누지 않으며, 워크로드 메모리와 트래픽도 분석 범위를 따로 표시합니다.

관측값 탭에서 실제 자산 ID가 포함된 양식을 내려받아 JSON을 가져올 수 있습니다. 기존 전력·온도·충전율 외에 memoryUsedGB (GB), memoryUtilizationPct (%), rxGbps/txGbps (Gb/s)를 지원합니다. 출처·측정 시각을 입력해야 하며 합성 데이터는 dataKind: synthetic으로 표시합니다. 실시간 장비 수집 연결은 제공하지 않습니다.

### 랙 구조 트리와 공통 형상

상세 패널의 **랙 내부 구조**에서 서버·네트워크·전원 등의 가지를 펼쳐 장치를 선택합니다. 옆의 U/OU 입면도를 클릭해도 같은 장치를 선택합니다. 트리는 방향키로 이동하고 Enter로 선택할 수 있습니다. 랙 전체 항목으로 돌아가면 내부 선택이 해제됩니다. 내부 조회 중에는 랙 삭제·회전 명령을 막고 편집 모드를 해제합니다.

기존 구성의 장치 참조가 있으면 저장된 노드의 CPU·GPU·시스템 메모리·NIC 정보를 표시합니다. 입면도, 범용 3D 장치 구분선, 선택 외곽선, 케이블 종단 높이는 공통 U/OU 기준을 사용합니다. 너비·깊이·프레임 내 기준 위치 등 범용 가정은 제원 탭에 따로 설명합니다. 등록된 자산 이미지가 있는 경우 참고용으로 펼쳐 볼 수 있습니다.

### 랙 더블클릭 정면 보기와 상세 패널

3D 장면에서 단일 클릭은 자원 선택과 상세 패널 열기만 수행합니다. 랙을 더블클릭하면 실제 회전 방향을 기준으로 해당 랙 정면으로 이동합니다. 배치 편집 중과 Shift/Ctrl/Cmd 다중 선택에는 정면 이동을 적용하지 않습니다. 좁은 통로에서 전경 장치가 랙을 가리는 것을 피하기 위해 정면 보기에서는 카메라의 앞쪽 클리핑 거리를 조정합니다. 카메라를 직접 조작하거나 다른 보기로 이동하면 복원합니다. 상세 패널의 **장면에서 보기**도 정면 보기를 사용합니다.

상세 패널은 왼쪽에 랙 입면도와 구조 트리, 오른쪽에 상세 탭을 배치합니다. 패널 왼쪽 경계를 드래그해 너비를 조절합니다. 경계에 키보드 포커스를 두고 좌우 방향키(Shift: 큰 간격)로 조절하거나 Home/End를 사용할 수 있습니다. 경계 더블클릭은 기본 너비로 복원합니다. 너비는 브라우저에 기억하며, 좁은 화면에서는 아래쪽 전체 너비 패널을 사용합니다.

### 랙 구성 변경과 사용자 정의 프레임

랙 상세의 **랙 구성 편집**을 누르면 기존 구성을 복사한 편집기가 열립니다. 서버 수·노드 종류·스위치·U 배치를 바꾸고 새 프로젝트 구성으로 저장할 수 있습니다. **저장하고 랙에 적용**에서는 한 랙 또는 같은 구성 전체를 고릅니다. 적용한 뒤 배치 화면에서 공급 전력, 냉각·유량과 네트워크 포트 여유를 다시 확인하세요. 입력한 워크로드 할당과 운영 시나리오는 유지합니다.

프레임 목록의 **사용자 정의 랙 프레임**에서 폭·깊이·높이·U/OU·빈 프레임 무게를 입력합니다. 높이가 U/OU 피치에 못 미치거나 장치가 U 공간을 넘으면 저장하지 않습니다. 수냉 8대와 공랭 4대는 설계 프리셋이며 고정 최대 수가 아닙니다. 수냉 노드의 잔여 공기 발열도 함께 검토해야 합니다. 새 MI355X 예제는 8대 구성이고, 기존 4대 프로젝트는 자동 변경하지 않습니다.

### 케이블 색상과 전면 연결

케이블 범례는 RoCE(파랑), 일반 Ethernet/Front-end(주황), OOB/관리(보라), Storage(분홍), InfiniBand(녹색)를 구분합니다. 색은 망 용도이며 실제 케이블 피복 규격이 아닙니다. 랙을 선택하면 개별 포트의 범용 소켓·커넥터·서비스 루프를 표시하고, 연결 하나를 선택하면 해당 포트 이름을 표시합니다. 주 트레이 경로가 없는 종단은 미연결 수로 안내합니다. 포트 위치·형상·굴곡은 범용 표현이며 제조사 CAD 또는 굽힘 반경 검증은 아닙니다.

랙은 선택·케이블 표시와 관계없이 같은 공유 U/OU 배치와 장치 형상을 사용합니다. 네트워크 랙에는 분석에서 배치한 leaf/spine/core 스위치와 포트 뱅크, 역할·U 라벨을 표시합니다. MI355X cluster 예제의 scale-out leaf는 별도 NET 랙에 배치되므로 GPU 랙 안에 임의로 추가하지 않습니다. 빈 스위치 포트를 포함한 번호 기반 위치를 유지하며, 케이블은 커넥터에서 축 방향으로 나온 뒤 처지는 곡선을 거쳐 측면 정리대로 들어갑니다. 같은 랙의 패치는 측면에서 두 끝을 연결하고, 랙 밖으로 나가는 케이블은 상부 라이저와 트레이에 이어집니다.

케이블 표시를 켜거나 연결을 선택해도 서버 형상은 유지되고 연결선·플러그만 표시됩니다. MI355X 4U 범용 서버는 8개 RDMA NIC를 중앙 기준 대칭으로 두고, Host/Front-end·Storage NIC·BMC를 별도 높이의 서비스 영역으로 나눕니다. 이 영역은 서버 안의 네트워크 인터페이스를 구분하며, 별도의 관리 서버나 스토리지 서버를 생성하지 않습니다. 포트 수는 노드 구성/기존 제원에서 가져오지만 각 영역의 좌표는 범용 시각화 가정입니다.

광섬유+분리형 모듈은 금속 트랜시버와 MPO 또는 duplex LC를, AOC는 광 모듈 일체형 하우징을, DAC/AEC/ACC는 일체형 구리 플러그를 표시합니다. Cat6A는 RJ-45로 표시합니다. 케이블은 부츠 끝에서 시작합니다. 고밀도 스위치의 논리 포트 수가 범용 케이지 수를 넘으면 같은 케이지에 묶어 표시하고 선택 라벨에 추정 배치임을 알립니다. 이 묶음은 검증된 제조사별 breakout 배선도가 아닙니다.

전체 보기에서도 서버 포트마다 전면 연결선을 펼쳐 표시합니다. 공통 수직 정리 구간은 묶고, 랙을 선택하면 입체 커넥터와 튜브로 전환합니다. 전체 보기와 상세 보기는 같은 소켓 좌표를 사용합니다. 서버 전면의 NIC 카세트, Host/Storage/BMC 서비스 베젤, 트레이 테두리와 돌출 손잡이는 실제 메시이며 포트 구멍을 유지합니다. 이는 범용 장비 형상으로, 실제 로컬 디스크 수나 제조사 내부 부품 배치를 추가하는 기능은 아닙니다.

공식 GPU 서버 사진의 은색 섀시·긴 타공 브래킷·검은 베이 커버와 제어부 구성을 참고한 자체 제작 형상을 사용합니다. 공랭형의 팬 트레이와 수냉형의 냉각 커넥터는 범용 외형 요소로, 팬 수·냉각 회로·스토리지 BOM을 새로 산정하지 않습니다. 사진마다 전후면의 포트 배치가 다르므로 특정 제조사 제품의 정확한 전면 복제라고 보지 마세요.
