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

## Implemented (2026-02)
- JWT auth (Bearer header + cookie), bcrypt, 12h tokens
- 5 role dashboards with auto-routing post-login
- Mandatory audio upload to Emergent Object Storage on violation creation
- 48h appeal window enforced server-side; auto-escalation worker (60s loop) reassigns to supervisor when QA misses 48h
- WebSocket `/api/ws?token=` for real-time notifications + persisted history
- Auto-tag violation source (QA red / Supervisor blue) and call status (failed / needs_improvement / successful)
- Performance color coding (green ≥90, yellow 75-89, red <74) on 5 criteria
- Bilingual UI (Arabic default, English toggle), full RTL with logical Tailwind props, Cairo / Space Grotesk typography
- Comprehensive audit log on every action (login, create, update, decide, etc.)
- IT can add users / freeze / **delete** / reset password (freeze blocks login; cannot self-delete)
- Knowledge Base (read for agents/qa/supervisor; write for qa/supervisor/it)
- **Evaluation criteria** support per-criterion `{score, weight, notes}` with auto weighted-total
- **Monthly performance reports** issued by QA, auto-notify every agent
- **Management dual ranking**: by errors (desc) AND by performance (desc), plus full comments log view
- **Agent call filter** includes "Reviewed by Supervisor" alongside successful/failed/needs_improvement
- Seed: 1 IT, 1 Management, 1 QA, 2 Supervisors, 4 Agents (2 per supervisor), 8 monthly evaluations w/ weights, 4 sample violations, 5 KB articles
- **45/45 backend tests passing**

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
