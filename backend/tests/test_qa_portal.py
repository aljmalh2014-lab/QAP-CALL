"""QA Portal backend tests - role auth, violations, appeals, comments, stats, audit, users, KB, notifications."""
import os
import io
import time
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://call-quality-hub-2.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

CREDS = {
    "it":         ("it.admin@company.com",    "ITAdmin@123"),
    "manager":    ("manager@company.com",     "Pass@1234"),
    "qa":         ("qa1@company.com",         "Pass@1234"),
    "supervisor": ("supervisor1@company.com", "Pass@1234"),
    "sup2":       ("supervisor2@company.com", "Pass@1234"),
    "agent":      ("agent1@company.com",      "Pass@1234"),
    "agent2":     ("agent2@company.com",      "Pass@1234"),
    "agent3":     ("agent3@company.com",      "Pass@1234"),  # supervisor2's team
}

# ---------------- Fixtures ----------------
@pytest.fixture(scope="session")
def tokens():
    out = {}
    for role, (email, pwd) in CREDS.items():
        r = requests.post(f"{API}/auth/login", json={"email": email, "password": pwd}, timeout=30)
        assert r.status_code == 200, f"login failed for {role}: {r.status_code} {r.text}"
        body = r.json()
        assert "token" in body and "user" in body
        out[role] = {"token": body["token"], "user": body["user"]}
    return out


def h(tok):
    return {"Authorization": f"Bearer {tok}"}


# ---------------- Auth ----------------
class TestAuth:
    def test_login_all_roles_returns_token_and_role(self, tokens):
        assert tokens["it"]["user"]["role"] == "it"
        assert tokens["manager"]["user"]["role"] == "management"
        assert tokens["qa"]["user"]["role"] == "qa"
        assert tokens["supervisor"]["user"]["role"] == "supervisor"
        assert tokens["agent"]["user"]["role"] == "agent"

    def test_login_bad_password(self):
        r = requests.post(f"{API}/auth/login", json={"email": "agent1@company.com", "password": "bad"}, timeout=30)
        assert r.status_code == 401

    def test_auth_me_bearer(self, tokens):
        r = requests.get(f"{API}/auth/me", headers=h(tokens["agent"]["token"]), timeout=30)
        assert r.status_code == 200
        assert r.json()["email"] == "agent1@company.com"
        assert "password_hash" not in r.json()

    def test_me_unauthorized_without_token(self):
        r = requests.get(f"{API}/auth/me", timeout=30)
        assert r.status_code == 401


# ---------------- Violations: role-based access ----------------
class TestViolationsAccess:
    def test_qa_sees_all_violations(self, tokens):
        r = requests.get(f"{API}/violations", headers=h(tokens["qa"]["token"]), timeout=30)
        assert r.status_code == 200
        assert isinstance(r.json(), list)
        assert len(r.json()) >= 1

    def test_agent_sees_only_own_violations(self, tokens):
        r = requests.get(f"{API}/violations", headers=h(tokens["agent"]["token"]), timeout=30)
        assert r.status_code == 200
        rows = r.json()
        agent_id = tokens["agent"]["user"]["id"]
        for v in rows:
            assert v["agent_id"] == agent_id

    def test_supervisor_sees_only_team_violations(self, tokens):
        r = requests.get(f"{API}/violations", headers=h(tokens["supervisor"]["token"]), timeout=30)
        assert r.status_code == 200
        # supervisor1 team has agent1, agent2 - none should be agent3/agent4
        agent3_id = tokens["agent3"]["user"]["id"]
        for v in r.json():
            assert v["agent_id"] != agent3_id

    def test_it_forbidden_on_violations(self, tokens):
        r = requests.get(f"{API}/violations", headers=h(tokens["it"]["token"]), timeout=30)
        assert r.status_code == 403

    def test_agent_cannot_create_evaluation(self, tokens):
        crit = {"score": 90, "weight": 20, "notes": ""}
        r = requests.post(f"{API}/evaluations", headers=h(tokens["agent"]["token"]),
                          json={"agent_id": tokens["agent"]["user"]["id"], "month": "2026-01",
                                "welcome": crit, "tone": crit, "accuracy": crit, "procedures": crit, "closing": crit},
                          timeout=30)
        assert r.status_code == 403


# ---------------- Evaluations: weighted schema ----------------
class TestEvaluationsWeighted:
    def test_qa_creates_evaluation_with_weighted_criteria(self, tokens):
        agent_id = tokens["agent"]["user"]["id"]
        payload = {
            "agent_id": agent_id, "month": "2026-02",
            "welcome":    {"score": 80, "weight": 10, "notes": "ok"},
            "tone":       {"score": 90, "weight": 20, "notes": "good"},
            "accuracy":   {"score": 70, "weight": 40, "notes": "needs improvement"},
            "procedures": {"score": 100, "weight": 20, "notes": "perfect"},
            "closing":    {"score": 60, "weight": 10, "notes": "abrupt"},
            "notes": "TEST_eval weighted",
        }
        r = requests.post(f"{API}/evaluations", headers=h(tokens["qa"]["token"]),
                          json=payload, timeout=30)
        assert r.status_code == 200, r.text
        body = r.json()
        # expected weighted: (80*10+90*20+70*40+100*20+60*10)/100 = (800+1800+2800+2000+600)/100 = 80.0
        assert body["total"] == 80.0
        assert body["criteria"]["welcome"]["score"] == 80
        assert body["criteria"]["welcome"]["weight"] == 10
        assert body["criteria"]["welcome"]["notes"] == "ok"

    def test_qa_creates_evaluation_with_uneven_weights(self, tokens):
        # Weights don't need to sum to 100 (server uses weighted avg over actual weights)
        agent_id = tokens["agent"]["user"]["id"]
        crit = lambda s, w: {"score": s, "weight": w, "notes": ""}
        payload = {
            "agent_id": agent_id, "month": "2026-02",
            "welcome": crit(100, 1), "tone": crit(100, 1), "accuracy": crit(100, 1),
            "procedures": crit(100, 1), "closing": crit(100, 1), "notes": "all 100s",
        }
        r = requests.post(f"{API}/evaluations", headers=h(tokens["qa"]["token"]), json=payload, timeout=30)
        assert r.status_code == 200
        assert r.json()["total"] == 100.0

    def test_list_evaluations_criteria_are_objects(self, tokens):
        r = requests.get(f"{API}/evaluations", headers=h(tokens["qa"]["token"]), timeout=30)
        assert r.status_code == 200
        rows = r.json()
        assert len(rows) >= 1
        for ev in rows:
            assert isinstance(ev.get("criteria"), dict), "criteria should be dict"
            for k in ("welcome", "tone", "accuracy", "procedures", "closing"):
                assert k in ev["criteria"], f"missing {k}"
                c = ev["criteria"][k]
                assert isinstance(c, dict), f"{k} should be dict not number"
                assert "score" in c and "weight" in c and "notes" in c


# ---------------- Monthly reports ----------------
class TestMonthlyReports:
    def test_qa_issues_monthly_report_and_notifies_agents(self, tokens):
        # Read agent notification count before
        before = requests.get(f"{API}/notifications", headers=h(tokens["agent"]["token"]), timeout=30).json()
        report_titles_before = sum(1 for n in before if n.get("type") == "report")

        r = requests.post(f"{API}/reports/monthly", headers=h(tokens["qa"]["token"]),
                          data={"month": "2026-01"}, timeout=30)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["month"] == "2026-01"
        assert isinstance(body["items"], list) and len(body["items"]) >= 1
        for item in body["items"]:
            for k in ("agent_id", "agent_name", "avg_score", "evaluations", "violations"):
                assert k in item
        # Verify agent got a report notification
        after = requests.get(f"{API}/notifications", headers=h(tokens["agent"]["token"]), timeout=30).json()
        report_titles_after = sum(1 for n in after if n.get("type") == "report")
        assert report_titles_after > report_titles_before, "agent should receive a 'report' notification"

    def test_non_qa_cannot_issue_monthly_report(self, tokens):
        r = requests.post(f"{API}/reports/monthly", headers=h(tokens["manager"]["token"]),
                          data={"month": "2026-01"}, timeout=30)
        assert r.status_code == 403

    def test_list_reports_by_role(self, tokens):
        for role in ("qa", "agent", "supervisor", "manager"):
            r = requests.get(f"{API}/reports/monthly", headers=h(tokens[role]["token"]), timeout=30)
            assert r.status_code == 200, f"{role} should access reports: {r.status_code}"
            assert isinstance(r.json(), list)

    def test_it_forbidden_on_reports(self, tokens):
        r = requests.get(f"{API}/reports/monthly", headers=h(tokens["it"]["token"]), timeout=30)
        assert r.status_code == 403


# ---------------- All comments (management) ----------------
class TestAllComments:
    def test_management_can_view_all_comments(self, tokens):
        r = requests.get(f"{API}/comments", headers=h(tokens["manager"]["token"]), timeout=30)
        assert r.status_code == 200
        assert isinstance(r.json(), list)

    def test_non_management_forbidden_on_all_comments(self, tokens):
        for role in ("qa", "supervisor", "agent", "it"):
            r = requests.get(f"{API}/comments", headers=h(tokens[role]["token"]), timeout=30)
            assert r.status_code == 403, f"{role} should be 403, got {r.status_code}"


# ---------------- Delete user (IT) ----------------
class TestDeleteUser:
    def test_it_can_delete_user_and_not_found_on_subsequent_login(self, tokens):
        email = f"test_delete_{int(time.time())}@company.com"
        c = requests.post(f"{API}/users", headers=h(tokens["it"]["token"]),
                          json={"email": email, "password": "Temp@123", "name": "TEST_del",
                                "role": "agent"}, timeout=30)
        assert c.status_code == 200, c.text
        uid = c.json()["id"]
        # Delete
        d = requests.delete(f"{API}/users/{uid}", headers=h(tokens["it"]["token"]), timeout=30)
        assert d.status_code == 200
        # Login fails (user gone)
        l = requests.post(f"{API}/auth/login", json={"email": email, "password": "Temp@123"}, timeout=30)
        assert l.status_code == 401
        # Subsequent delete: 404
        d2 = requests.delete(f"{API}/users/{uid}", headers=h(tokens["it"]["token"]), timeout=30)
        assert d2.status_code == 404

    def test_non_it_cannot_delete_user(self, tokens):
        # Try deleting any random uuid as non-IT
        target = tokens["agent2"]["user"]["id"]
        for role in ("qa", "supervisor", "manager", "agent"):
            r = requests.delete(f"{API}/users/{target}", headers=h(tokens[role]["token"]), timeout=30)
            assert r.status_code == 403, f"{role} got {r.status_code}"

    def test_it_cannot_delete_self(self, tokens):
        self_id = tokens["it"]["user"]["id"]
        r = requests.delete(f"{API}/users/{self_id}", headers=h(tokens["it"]["token"]), timeout=30)
        assert r.status_code == 400


# ---------------- Management dashboard rankings ----------------
class TestManagementRankings:
    def test_ranking_by_errors_and_performance(self, tokens):
        r = requests.get(f"{API}/stats", headers=h(tokens["manager"]["token"]), timeout=30)
        assert r.status_code == 200
        d = r.json()
        assert "ranking_by_errors" in d
        assert "ranking_by_performance" in d
        viols = [x["violations"] for x in d["ranking_by_errors"]]
        assert viols == sorted(viols, reverse=True), "ranking_by_errors should be desc"
        scores = [x["avg_score"] for x in d["ranking_by_performance"]]
        assert scores == sorted(scores, reverse=True), "ranking_by_performance should be desc"


# ---------------- Violations: create / acknowledge / appeal ----------------
@pytest.fixture(scope="session")
def created_violation(tokens):
    """QA creates a violation for agent1 with a real recording file."""
    agent_id = tokens["agent"]["user"]["id"]
    files = {"recording": ("test_call.mp3", io.BytesIO(b"FAKE_AUDIO_BYTES_TEST_" * 50), "audio/mpeg")}
    data = {
        "agent_id": agent_id,
        "call_status": "failed",
        "call_date": "2026-01-20",
        "description": "TEST_violation - tone issue",
        "severity": "medium",
    }
    r = requests.post(f"{API}/violations", headers=h(tokens["qa"]["token"]), data=data, files=files, timeout=60)
    assert r.status_code == 200, f"create violation failed: {r.status_code} {r.text}"
    v = r.json()
    assert v["recording_path"]
    assert v["source"] == "qa"
    assert v["status"] == "open"
    assert v["agent_id"] == agent_id
    return v


class TestViolationCreate:
    def test_qa_can_create_violation_with_recording(self, created_violation):
        assert created_violation["id"]
        assert created_violation["recording_filename"] == "test_call.mp3"

    def test_violation_persists_via_get(self, tokens, created_violation):
        r = requests.get(f"{API}/violations/{created_violation['id']}", headers=h(tokens["qa"]["token"]), timeout=30)
        assert r.status_code == 200
        assert r.json()["id"] == created_violation["id"]
        assert r.json()["description"] == "TEST_violation - tone issue"

    def test_violation_without_recording_returns_400_or_422(self, tokens):
        # No file part -> FastAPI returns 422 for missing required UploadFile
        data = {"agent_id": tokens["agent"]["user"]["id"], "call_status": "failed",
                "call_date": "2026-01-20", "description": "no rec", "severity": "low"}
        r = requests.post(f"{API}/violations", headers=h(tokens["qa"]["token"]), data=data, timeout=30)
        assert r.status_code in (400, 422)

    def test_violation_empty_recording_returns_400(self, tokens):
        files = {"recording": ("empty.mp3", io.BytesIO(b""), "audio/mpeg")}
        data = {"agent_id": tokens["agent"]["user"]["id"], "call_status": "failed",
                "call_date": "2026-01-20", "description": "empty rec", "severity": "low"}
        r = requests.post(f"{API}/violations", headers=h(tokens["qa"]["token"]), data=data, files=files, timeout=30)
        assert r.status_code == 400


class TestAcknowledgeAndAppeal:
    def test_agent_acknowledges_violation(self, tokens, created_violation):
        # Use a fresh violation so appeal flow stays clean later
        agent_id = tokens["agent"]["user"]["id"]
        files = {"recording": ("ack.mp3", io.BytesIO(b"AUDIO" * 30), "audio/mpeg")}
        data = {"agent_id": agent_id, "call_status": "needs_improvement",
                "call_date": "2026-01-19", "description": "TEST_ack flow", "severity": "low"}
        c = requests.post(f"{API}/violations", headers=h(tokens["qa"]["token"]), data=data, files=files, timeout=60)
        assert c.status_code == 200
        vid = c.json()["id"]
        r = requests.post(f"{API}/violations/{vid}/acknowledge", headers=h(tokens["agent"]["token"]), timeout=30)
        assert r.status_code == 200
        # verify status persisted
        g = requests.get(f"{API}/violations/{vid}", headers=h(tokens["agent"]["token"]), timeout=30)
        assert g.json()["status"] == "acknowledged"

    def test_agent_files_appeal_then_second_rejected(self, tokens, created_violation):
        vid = created_violation["id"]
        r = requests.post(f"{API}/violations/{vid}/appeals", headers=h(tokens["agent"]["token"]),
                          json={"reason": "TEST_unfair tagging"}, timeout=30)
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "pending"
        # Second appeal must fail
        r2 = requests.post(f"{API}/violations/{vid}/appeals", headers=h(tokens["agent"]["token"]),
                           json={"reason": "again"}, timeout=30)
        assert r2.status_code == 400


class TestAppealDecision:
    def test_qa_decides_appeal(self, tokens, created_violation):
        # Find appeal for created_violation
        r = requests.get(f"{API}/appeals", headers=h(tokens["qa"]["token"]), timeout=30)
        assert r.status_code == 200
        appeal = next((a for a in r.json() if a["violation_id"] == created_violation["id"]), None)
        assert appeal, "Appeal from prior test not found"
        d = requests.post(f"{API}/appeals/{appeal['id']}/decide", headers=h(tokens["qa"]["token"]),
                          json={"decision": "rejected", "response": "TEST_evidence stands"}, timeout=30)
        assert d.status_code == 200
        # Verify appeal status + violation status
        g = requests.get(f"{API}/violations/{created_violation['id']}", headers=h(tokens["qa"]["token"]), timeout=30)
        assert g.status_code == 200
        # Appeal embedded
        assert g.json()["appeals"][0]["status"] == "rejected"


# ---------------- Comments ----------------
class TestComments:
    def test_supervisor_coaching_comment(self, tokens, created_violation):
        # supervisor1 owns agent1 -> can comment
        r = requests.post(f"{API}/violations/{created_violation['id']}/comments",
                          headers=h(tokens["supervisor"]["token"]),
                          json={"text": "TEST_coaching note", "is_coaching": True}, timeout=30)
        assert r.status_code == 200, r.text
        assert r.json()["is_coaching"] is True
        assert r.json()["user_role"] == "supervisor"


# ---------------- Stats ----------------
class TestStats:
    def test_agent_stats(self, tokens):
        r = requests.get(f"{API}/stats", headers=h(tokens["agent"]["token"]), timeout=30)
        assert r.status_code == 200
        d = r.json()
        for k in ("avg_score", "evaluations_count", "violations_count", "qa_violations", "supervisor_violations"):
            assert k in d

    def test_qa_stats(self, tokens):
        r = requests.get(f"{API}/stats", headers=h(tokens["qa"]["token"]), timeout=30)
        assert r.status_code == 200
        assert "total_violations" in r.json()

    def test_management_stats_with_ranking(self, tokens):
        r = requests.get(f"{API}/stats", headers=h(tokens["manager"]["token"]), timeout=30)
        assert r.status_code == 200
        d = r.json()
        assert "ranking" in d and isinstance(d["ranking"], list)
        # Sorted by violations desc
        viols = [x["violations"] for x in d["ranking"]]
        assert viols == sorted(viols, reverse=True)

    def test_it_stats(self, tokens):
        r = requests.get(f"{API}/stats", headers=h(tokens["it"]["token"]), timeout=30)
        assert r.status_code == 200
        assert "users_by_role" in r.json()


# ---------------- Audit logs ----------------
class TestAuditLogs:
    def test_it_can_read_audit(self, tokens):
        r = requests.get(f"{API}/audit-logs", headers=h(tokens["it"]["token"]), timeout=30)
        assert r.status_code == 200
        assert isinstance(r.json(), list)

    def test_management_can_read_audit(self, tokens):
        r = requests.get(f"{API}/audit-logs", headers=h(tokens["manager"]["token"]), timeout=30)
        assert r.status_code == 200

    def test_agent_forbidden_audit(self, tokens):
        r = requests.get(f"{API}/audit-logs", headers=h(tokens["agent"]["token"]), timeout=30)
        assert r.status_code == 403

    def test_qa_forbidden_audit(self, tokens):
        r = requests.get(f"{API}/audit-logs", headers=h(tokens["qa"]["token"]), timeout=30)
        assert r.status_code == 403


# ---------------- IT user management ----------------
class TestUserManagement:
    def test_it_creates_user_then_login_then_freeze_blocks_login(self, tokens):
        email = f"test_user_{int(time.time())}@company.com"
        # Create
        r = requests.post(f"{API}/users", headers=h(tokens["it"]["token"]),
                          json={"email": email, "password": "TempPass@123", "name": "TEST_user",
                                "role": "agent"}, timeout=30)
        assert r.status_code == 200, r.text
        uid = r.json()["id"]
        # Login should work
        l = requests.post(f"{API}/auth/login", json={"email": email, "password": "TempPass@123"}, timeout=30)
        assert l.status_code == 200
        # Reset password
        rp = requests.post(f"{API}/users/reset-password", headers=h(tokens["it"]["token"]),
                           json={"user_id": uid, "new_password": "NewPass@456"}, timeout=30)
        assert rp.status_code == 200
        l2 = requests.post(f"{API}/auth/login", json={"email": email, "password": "NewPass@456"}, timeout=30)
        assert l2.status_code == 200
        # Freeze
        f = requests.patch(f"{API}/users/{uid}", headers=h(tokens["it"]["token"]),
                           json={"frozen": True}, timeout=30)
        assert f.status_code == 200
        # Login blocked
        l3 = requests.post(f"{API}/auth/login", json={"email": email, "password": "NewPass@456"}, timeout=30)
        assert l3.status_code == 403

    def test_non_it_cannot_create_user(self, tokens):
        r = requests.post(f"{API}/users", headers=h(tokens["qa"]["token"]),
                          json={"email": "x@y.com", "password": "p", "name": "n", "role": "agent"}, timeout=30)
        assert r.status_code == 403


# ---------------- Notifications ----------------
class TestNotifications:
    def test_list_and_read_all(self, tokens):
        r = requests.get(f"{API}/notifications", headers=h(tokens["agent"]["token"]), timeout=30)
        assert r.status_code == 200
        assert isinstance(r.json(), list)
        rr = requests.post(f"{API}/notifications/read-all", headers=h(tokens["agent"]["token"]), timeout=30)
        assert rr.status_code == 200
        r2 = requests.get(f"{API}/notifications", headers=h(tokens["agent"]["token"]), timeout=30)
        for n in r2.json():
            assert n["read"] is True


# ---------------- Knowledge Base ----------------
class TestKnowledge:
    def test_all_roles_can_read_knowledge(self, tokens):
        for role in ("agent", "qa", "supervisor", "manager", "it"):
            r = requests.get(f"{API}/knowledge", headers=h(tokens[role]["token"]), timeout=30)
            assert r.status_code == 200, f"{role} cannot read KB"

    def test_qa_can_create_knowledge(self, tokens):
        r = requests.post(f"{API}/knowledge", headers=h(tokens["qa"]["token"]),
                          json={"title": "TEST_KB", "content": "x", "category": "test"}, timeout=30)
        assert r.status_code == 200

    def test_agent_cannot_create_knowledge(self, tokens):
        r = requests.post(f"{API}/knowledge", headers=h(tokens["agent"]["token"]),
                          json={"title": "no", "content": "x", "category": "test"}, timeout=30)
        assert r.status_code == 403

    def test_manager_cannot_create_knowledge(self, tokens):
        r = requests.post(f"{API}/knowledge", headers=h(tokens["manager"]["token"]),
                          json={"title": "no", "content": "x", "category": "test"}, timeout=30)
        assert r.status_code == 403
