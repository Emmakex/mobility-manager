# Premium UX and accessibility

Design target: a coherent enterprise operator experience, not a development console. The current spreadsheet UI is the initial reference; the web UI is planned.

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
