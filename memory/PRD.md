# QA Portal — Product Requirements (PRD)

## Original Problem Statement (Arabic)
بوابة إلكترونية متكاملة لتقييمات ومخالفات موظفي الشركة بأسلوب Structure Theme لإدارة 5 أنواع من المستخدمين: الموظف (Agent)، موظف الجودة (QA)، المشرف (Supervisor)، الإدارة (Management)، تقنية المعلومات (IT).

## Roles & Permissions Matrix
| Feature | Agent | QA | Supervisor | Management | IT |
|---|---|---|---|---|---|
| View own evals/violations | ✓ | — | — | — | — |
| Log violation with mandatory recording | — | ✓ (all agents) | ✓ (team only) | — | — |
| Monthly evaluations | — | ✓ | — | view | — |
| Acknowledge violation | ✓ | — | — | — | — |
| File appeal (48h window) | ✓ | — | — | — | — |
| Decide appeal | — | ✓ | ✓ (after escalation) | — | — |
| Coaching comments | — | — | ✓ | — | — |
| Manage users (add/freeze/reset) | — | — | — | — | ✓ |
| View audit logs | — | — | — | ✓ | ✓ |
| Read-only ranking by errors | — | — | — | ✓ | — |
| Knowledge Base read | ✓ | ✓ | ✓ | — | ✓ |

## Implemented (2026-02 — Final Workflow)
- **Violation lifecycle**: QA creates → `under_review` → Supervisor reviews + mandatory coaching comment → `open` → Agent acknowledges OR appeals → QA decides → `resolved`/`rejected`/`escalated`
- Supervisor-source violations skip review (auto `supervisor_reviewed=true`, status `open`)
- **Appeals locked** for agent until supervisor reviews (HTTP 400 with explicit message)
- **Supervisor can appeal on behalf** of team agent (`on_behalf=true`, `filed_by_role=supervisor`)
- **Agent has NO access to evaluations** (GET /api/evaluations → 403)
- Agent stats: status counters only (no avg_score / evaluations_count)
- Supervisor sees ALL team appeals (filed + escalated) in `/api/appeals`; stats now expose both `team_appeals` (all) and `team_appeals_escalated`
- **Dedicated pages per role**: `/violations`, `/evaluations`, `/appeals`, `/team`, `/knowledge`, `/audit`, `/users`
- Dashboards reduced to KPIs + Quick-nav cards + Recent-activity feed (no operations)
- JWT auth (Bearer + cookie), bcrypt, 12h tokens
- Mandatory audio upload to Emergent Object Storage; recording-less submission rejected
- 48h appeal window enforced server-side; auto-escalation worker (60s loop) routes to supervisor when QA delays
- WebSocket `/api/ws?token=` for real-time notifications + persisted history
- Auto-tag violation source (QA red 🔴 / Supervisor blue 🔵)
- Performance color coding (green ≥90, yellow 75-89, red <74) on 5 weighted criteria
- Per-criterion `{score, weight, notes}` with auto weighted-total
- Bilingual UI (Arabic default, English toggle), full RTL, Cairo / Space Grotesk typography
- Comprehensive audit log on every action
- IT: add / freeze / **delete** / reset-password (cannot self-delete)
- Knowledge Base (read for agents/qa/supervisor; write for qa/supervisor/it)
- Monthly performance reports issued by QA, auto-notify every agent
- Management dual ranking (errors / performance) + full comments log view
- Seed: 1 IT, 1 Management, 1 QA, 2 Supervisors, 4 Agents, 8 monthly evaluations, 5 sample violations (1 under_review demo), 5 KB articles
- **60/60 backend tests passing**

## Tech Stack
- Backend: FastAPI + Motor (MongoDB) + PyJWT + bcrypt + emergentintegrations object storage
- Frontend: React 19 + React Router 7 + Tailwind + Shadcn/UI + lucide-react + sonner
- Realtime: native WebSocket

## Backlog (P1/P2)
- P1: Frontend e2e testing pass; nicer audio player with waveform
- P1: Recordings player inside agent details (currently link-only)
- P2: Email digests (Resend) for managers
- P2: Exportable PDF monthly evaluation report
- P2: Bulk import agents (CSV) from IT
- P2: Server-side brute-force lockout (5 fails / 15min)
- P2: Refactor server.py into routers (auth/users/violations/appeals/stats/kb)

## Test Credentials
See `/app/memory/test_credentials.md`
