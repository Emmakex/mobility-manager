# Premium UX and accessibility

Design target: a coherent enterprise operator experience, not a development console. The spreadsheet UI was the initial reference; all nine synthetic web pages are now implemented and published.

| Area | Color |
| --- | --- |
| Executive | #14243B |
| Commercial | #345685 |
| Transport | #075B66 |
| Automotive | #754526 |
| Finance | #4C466F |

Use restrained surfaces, typography, spacing and responsive layout; color is supplementary, never the only status indicator. Validate WCAG 2.2 AA criteria relevant to the implemented flows; no conformance claim without an audit.

Navigation: Dashboard, Clients, Opportunities, Transport, Routes, Fleet, Automotive, Inventory, Finance, Approvals, Activity and Settings. Spanish first; English-ready labels. Contextual forms with clear required fields, validation, units, editable vs calculated fields, confirmation of exact impact, no raw configuration exposed to normal users.

Acceptance: keyboard-only workflow, visible focus, screen-reader labels and semantic headings, error association, contrast checks, mobile and desktop layout, no clipped controls, clear loading/empty/error states, safe confirmation and cancellation, and user testing for daily tasks. Keep design tokens in the UI layer and business logic in domain modules. No mockups presented as deployed software.

## 09J.1 — shared UI refinement candidate

All nine pages share section context, page description, explicit read-only mode, area accent colors, adjusted spacing and metric labels without orphan heading levels. Desktop sidebar is bounded and scrollable; mobile navigation uses a compact responsive grid. Table regions keep horizontal scrolling and long values wrap. Focus, forced colors and reduced-motion styles are retained or strengthened. Five static regression tests pending CI. No business-engine changes, new dependencies, new browser modules or Caddy changes. Public release remains 10a226c2f9fcef6b397b0945607babc39dbeaaa7. Static tests do not establish browser usability or WCAG conformance.

## 09J.2 — browser acceptance checklist

Use the exact deployed candidate (after CI and byte comparison). At 320, 390, 768 and 1440 CSS pixels, inspect all nine pages for clipping, readable cards and navigation, and horizontal overflow contained to tables. At 200% zoom, check keyboard access to the navigation, skip link, scrollable table regions, native details and calculator. On /transportes, calculate defaults, change a value, confirm prior results hide, enter an invalid value, restore valid inputs and recalculate; check live announcements with a screen reader. Test keyboard focus visibility, link targets, forced colors and contrast in an actual browser. Record browser/version, viewport, outcome and any screenshots; no live data or writes. Resolve findings before acceptance. No WCAG conformance claim without an appropriate audit.

## 09J.2 deployment evidence — 2026-12-06

CI 47681367202 core passed five UX tests, npm test 257/257 plus 3/3 separate Node tests; four of five jobs passed, enrollment failed at PASSWORD_UPDATE. Owner installed exact release d0d5801ffb137b8ca1683e8a8f9300e5f6204f15 over 10a226c2f9fcef6b397b0945607babc39dbeaaa7. Ten expected changes, four unchanged JavaScript modules, baseline and backup verified; all fourteen HTTPS responses byte-matched, seven denied routes, POST 405, CSP and unchanged Caddy verified. Backup mobility-ux-backup.YXRy0Pnk retained. MOBILITY_UX_RELEASE_OK, ALL_14_ASSETS_VERIFIED, CALCULATOR_JS_UNCHANGED, SYNTHETIC_DATA_ONLY, CRM_WRITES_DISABLED. Browser visual, interactive and accessibility acceptance remains pending; no WCAG conformance claim.

## 09J.3 owner acceptance — 2026-12-06

Owner explicitly confirmed all seven user-facing checks for the deployed UX: desktop design, module navigation, mobile/tablet display, card and table readability, keyboard navigation, calculator operation and visual consistency across nine modules. User-facing acceptance of the synthetic interface is complete. Browser versions, viewport-specific measurements, screenshots, assistive-technology results and independent WCAG audit were not supplied; no formal accessibility conformance or operational readiness claim. No further interface development required for this pilot unless a defect is found.
