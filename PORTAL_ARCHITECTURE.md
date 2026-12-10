# Main portal structure optimization
Baseline: eb94ef1a723a1ecaa8765b3e8fd62bb45b291681
Phase 1: extract three large stylesheets in their exact cascade positions, retaining element IDs; keep critical authorization and mobile login styles inline. No authentication, permission, session, admin, routing, storage or server changes. Exact original reconstruction and existing isolated regression gates required.
Phase 2: isolate main classic script at its original execution position only after phase 1 succeeds.
Phase 3: remove only proven unused or shadowed code after scope/reference verification. Preserve all authentication and permission logic.
Phase 4: defer optional code only if safe; verify login/logout, permissions, navigation, desktop/mobile and all earlier stages. No production deployment on any failed gate.
