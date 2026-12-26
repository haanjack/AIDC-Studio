---
name: AIDC Studio
description: A data-centre design workspace for comparing and coordinating engineering options.
colors:
  background: "#0b0d10"
  accent: "#3987e5"
  action: "#2269bd"
  on-action: "#ffffff"
  success-text: "#7fd8b5"
  warning-text: "#e5b95e"
  error-text: "#f19a9a"
  info-text: "#93bdf0"
  text-primary: "#f2f3f4"
  text-secondary: "#c7cdd4"
  text-muted: "#a4abb4"
  scene-room: "#45576a"
  scene-room-selected: "#358add"
  scene-object: "#dab17c"
  scene-hall: "#657e92"
  scene-selected: "#58aaff"
  scene-invalid: "#e06754"
  viewport-equipment-fallback: "#738496"
  catalog-asset-default: "#3a3f44"
  cdu-port-fws: "#87939f"
  cdu-port-supply: "#216dcc"
  cdu-port-return: "#c52f32"
  blanking-fastener: "#999995"
rounded:
  default: "8px"
  small: "5px"
  pill: "999px"
  round: "50%"
---

# AIDC Studio

## Overview

AIDC Studio is a dense engineering workspace. Users need to identify the current project and hall, edit design assumptions, and inspect the resulting layout or calculations. Keep the scope and the consequence of an edit visible close to its controls. Use [the product guide](docs/PRODUCT.md) for role and workflow context.

See the [UI component and layout decisions](docs/designs/ui-components.ko.md) for search, editable studies, table behavior and desktop checks.

## Colors

[The theme stylesheet](apps/web/src/styles/theme.css) defines the dark and light variants. Use semantic CSS variables for panel surfaces, text, selection, borders, and focus. Use `--action-primary`, `--action-primary-hover`, and `--on-action` for primary actions. Use `--accent-soft` and `--accent-border` for selected controls. Menus and labels that float above a drawing or viewport use `--floating-bg` and the theme’s text and border tokens.

Use the status text and tint pairs (`--success-text` / `--success-soft`, `--warning-text` / `--warning-soft`, `--error-text` / `--error-soft`, `--info-text` / `--info-soft`) for badges and notices. Accompany status color with a label or an icon with an accessible name. Engineering palettes encode chart series, thermal scales, cable roles, and equipment categories. Their legends and graphical marks use the corresponding engineering palette.

The 3D viewport and site scene use fixed material colors that do not switch with the theme. The site scene in [SiteSceneEditor.tsx](apps/web/src/panels/SiteSceneEditor.tsx) uses `scene-room` and `scene-room-selected` for floor slabs and `scene-object`, `scene-hall`, `scene-selected`, and `scene-invalid` for placed objects. The compact equipment box in [Equipment.tsx](apps/web/src/viewer/Equipment.tsx) uses `viewport-equipment-fallback` when a catalog item has no asset color, and a new custom catalog item starts with `catalog-asset-default` in [CatalogPanel.tsx](apps/web/src/panels/CatalogPanel.tsx). Record a new material color in the frontmatter when it is introduced. The 3D viewer follows the same rule: CDU ports in [models.ts](apps/web/src/viewer/models.ts) use `cdu-port-supply`, `cdu-port-return`, and `cdu-port-fws` by circuit, and a blanking-panel fastener uses `blanking-fastener` in [rackDetailModel.ts](apps/web/src/viewer/rackDetailModel.ts).

## Corner radius

| Token | Value | Use |
| --- | --- | --- |
| `--radius` | 8px | Cards, data table frames, dialogs, menus, floating panels |
| `--radius-sm` | 5px | Buttons, inputs, dropdowns, compact badges |
| `--radius-pill` | 999px | Status pills and meter tracks |
| `--radius-round` | 50% | Circular indicators |

## Typography

Use the system UI stack via `--font`, including the Korean fallbacks, and `--mono` for technical identifiers where alignment matters. Workspace titles are 20px. Use the 14px label token for field labels, units, table text, and the project or hall scope. Use the 15px base size for values and general text. Keep units next to values. Placeholder text uses `--text-muted`, which clears 4.5:1 on both themes' input surfaces. Use the component's hint position for additional meaning such as what zero represents.

## Layout

The shell places project actions above workspace navigation, hall selection, the current panel, and the viewport. The active workspace is marked by a tint, a heavier label, and the accent icon, with no side stripe. Keep project, hall, and draft scope near the panel title. Use tabs to switch distinct tasks and use section navigation only where the contents extend beyond the viewport. Keep the current workspace, the personal review count, and the next unreviewed workspace visible together. Record opened and manually reviewed states separately for each project. Put the values needed to judge an edit before commonly edited fields. Group specialist settings in a named disclosure and open it when a direct edit link points inside. Show the current result near the top when users need it to interpret edits, as in Power. In list workspaces, place search and results before export and reporting controls, as in Cable Workspace. Use one column for forms when the panel is too narrow for readable labels and values. The reference for the narrower form treatment is Site Settings.

## Components

| Pattern | Implementation | Usage |
| --- | --- | --- |
| Action | `.btn`, `.btn.primary`, `.btn.ghost`, `.btn.danger` | Give the primary action to the current task. Place the action that finishes a section at the right edge, after secondary actions in keyboard order. Keep status and instructions at the start of the row. Shared action buttons are 40px high for primary actions, 34px for regular actions, and 28px for small actions. Primary height takes precedence when a button also uses the small variant. Button width follows the label. Single-line text fields, searches, numeric fields, date fields, and dropdowns use the same 34px regular height. In a shared row, match the field to the adjacent action’s height and use the 8px control gap. Multiline editors keep their own usable height. |
| Workspace tabs | `PanelTabs` | Use for sibling views. Preserve selected state, focus, arrow keys and the relationship between the tab and its panel. |
| Parameter choice | `SelectField`, `Toggle`, or `Seg` | Use a select for longer option lists, a toggle for a boolean, and segmented choices for a short set of mutually exclusive values. |
| Engineering value | `NumberField` and `Field` | Label each input, keep the unit visible, and explain valid bounds or special values where they affect the calculation. Make commit timing clear when introducing a new flow. |
| Search | `SearchField` | Supply a meaningful accessible label and a way to clear the query. Use entity terms familiar to users. |
| Section heading | `Section` and `.section-heading` | Use a 16px heading, with 16px before the section and 8px below its heading. Align its actions on the same row where space permits. The workspace's hidden `h1` names the app and the project, and the panel title is an `h2`; a section heading is an `h3`, and an `h4` inside another section. |
| Cards | `.card`, `.stat` and the shared grids | Use 12px padding and 12px gaps for related cards. Keep card and section headings on the same scale. Inside a card, a table or a stat has no frame of its own. |
| Data tables | `DataTable`, `.table-wrap` and `table.data` | Use 14px type, 10px horizontal cell padding, 8px header padding and 6px body padding. Align text to the start and comparable numeric columns to the end. Keep accessible column headers and sorting when changing the layout. A `small` sub-label in a cell is 12px. |

Shared controls are in [controls.tsx](apps/web/src/ui/controls.tsx) and [PanelTabs.tsx](apps/web/src/ui/PanelTabs.tsx).

## Do’s and Don’ts

- Label a field or action according to what it changes, including the affected hall or row when several rows share the same field.
- Group parameters that engineers consult together. Make less frequent groups discoverable by name and provide a direct path to them in long forms.
- Keep draft, preview, applied, and error states distinguishable in plain text. Use the existing draft/apply interaction where the change affects placement or other dependent results.
- Verify keyboard traversal and narrow panel widths with Korean and English labels before promoting a change to a shared pattern.
