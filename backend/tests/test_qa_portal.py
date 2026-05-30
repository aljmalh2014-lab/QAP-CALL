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


# ---------------- Evaluations: agent has NO access (new lifecycle) ----------------
class TestEvaluationsAgentForbidden:
    def test_agent_get_evaluations_forbidden(self, tokens):
        r = requests.get(f"{API}/evaluations", headers=h(tokens["agent"]["token"]), timeout=30)
        assert r.status_code == 403
        assert "internal" in r.json().get("detail", "").lower()

    def test_it_get_evaluations_forbidden(self, tokens):
        r = requests.get(f"{API}/evaluations", headers=h(tokens["it"]["token"]), timeout=30)
        assert r.status_code == 403

    def test_qa_supervisor_management_get_evaluations(self, tokens):
        for role in ("qa", "supervisor", "manager"):
            r = requests.get(f"{API}/evaluations", headers=h(tokens[role]["token"]), timeout=30)
            assert r.status_code == 200, f"{role} should access evaluations, got {r.status_code}"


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
def _create_qa_violation(tokens, agent_token_role="agent", description="TEST_violation - tone issue"):
    """Helper: QA creates a violation (under_review)."""
    agent_id = tokens[agent_token_role]["user"]["id"]
    files = {"recording": ("test_call.mp3", io.BytesIO(b"FAKE_AUDIO_BYTES_TEST_" * 50), "audio/mpeg")}
    data = {"agent_id": agent_id, "call_status": "failed", "call_date": "2026-01-20",
            "description": description, "severity": "medium"}
    r = requests.post(f"{API}/violations", headers=h(tokens["qa"]["token"]), data=data, files=files, timeout=60)
    assert r.status_code == 200, f"create violation failed: {r.status_code} {r.text}"
    return r.json()


def _supervisor_review(tokens, vid, sup_role="supervisor", text="TEST_coaching review"):
    r = requests.post(f"{API}/violations/{vid}/supervisor-review",
                      headers=h(tokens[sup_role]["token"]),
                      json={"text": text}, timeout=30)
    return r


def _supervisor_object(tokens, vid, sup_role="supervisor", text="TEST_objection reason"):
    r = requests.post(f"{API}/violations/{vid}/supervisor-object",
                      headers=h(tokens[sup_role]["token"]),
                      json={"text": text}, timeout=30)
    return r


@pytest.fixture(scope="session")
def created_violation(tokens):
    """QA creates a violation for agent1 → status=under_review (NEW lifecycle)."""
    v = _create_qa_violation(tokens, "agent")
    assert v["recording_path"]
    assert v["source"] == "qa"
    assert v["status"] == "under_review"
    assert v["supervisor_reviewed"] is False
    assert v["supervisor_review_at"] is None
    return v


@pytest.fixture(scope="session")
def reviewed_violation(tokens, created_violation):
    """Same violation but supervisor-reviewed → status=open, supervisor_reviewed=True."""
    rr = _supervisor_review(tokens, created_violation["id"])
    assert rr.status_code == 200, rr.text
    g = requests.get(f"{API}/violations/{created_violation['id']}",
                     headers=h(tokens["qa"]["token"]), timeout=30).json()
    assert g["status"] == "open"
    assert g["supervisor_reviewed"] is True
    return g


class TestViolationCreate:
    def test_qa_can_create_violation_with_recording(self, created_violation):
        assert created_violation["id"]
        assert created_violation["recording_filename"] == "test_call.mp3"
        # NEW: QA-source violations begin at under_review with supervisor_reviewed=False
        assert created_violation["status"] == "under_review"
        assert created_violation["supervisor_reviewed"] is False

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
    def test_appeal_locked_when_under_review(self, tokens):
        """NEW: Agent cannot appeal until supervisor reviews QA-source violation."""
        v = _create_qa_violation(tokens, "agent", description="TEST_appeal_locked")
        r = requests.post(f"{API}/violations/{v['id']}/appeals", headers=h(tokens["agent"]["token"]),
                          json={"reason": "trying early"}, timeout=30)
        assert r.status_code == 400
        detail = r.json().get("detail", "").lower()
        # NEW message: "Appeal locked: awaiting supervisor approval"
        assert "supervisor" in detail and "approval" in detail, f"Expected approval wording, got: {detail}"

    def test_acknowledge_locked_when_under_review(self, tokens):
        """NEW: Agent cannot acknowledge until supervisor reviews."""
        v = _create_qa_violation(tokens, "agent", description="TEST_ack_locked")
        r = requests.post(f"{API}/violations/{v['id']}/acknowledge", headers=h(tokens["agent"]["token"]), timeout=30)
        assert r.status_code == 400
        detail = r.json().get("detail", "").lower()
        # NEW message: "Awaiting supervisor approval"
        assert "supervisor" in detail and "approval" in detail, f"Expected approval wording, got: {detail}"

    def test_agent_acknowledges_after_supervisor_review(self, tokens):
        v = _create_qa_violation(tokens, "agent", description="TEST_ack flow")
        rr = _supervisor_review(tokens, v["id"], text="coach: be polite")
        assert rr.status_code == 200, rr.text
        r = requests.post(f"{API}/violations/{v['id']}/acknowledge", headers=h(tokens["agent"]["token"]), timeout=30)
        assert r.status_code == 200
        g = requests.get(f"{API}/violations/{v['id']}", headers=h(tokens["agent"]["token"]), timeout=30)
        assert g.json()["status"] == "acknowledged"

    def test_agent_files_appeal_then_second_rejected(self, tokens, reviewed_violation):
        vid = reviewed_violation["id"]
        r = requests.post(f"{API}/violations/{vid}/appeals", headers=h(tokens["agent"]["token"]),
                          json={"reason": "TEST_unfair tagging"}, timeout=30)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["status"] == "pending"
        assert body["on_behalf"] is False
        assert body["filed_by_role"] == "agent"
        # Second appeal must fail
        r2 = requests.post(f"{API}/violations/{vid}/appeals", headers=h(tokens["agent"]["token"]),
                           json={"reason": "again"}, timeout=30)
        assert r2.status_code == 400


class TestAppealDecision:
    def test_qa_decides_appeal(self, tokens, created_violation, reviewed_violation):
        # Find appeal for created_violation (filed in previous test)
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
        # NEW lifecycle: no avg_score/evaluations_count; status counters instead
        assert "avg_score" not in d
        assert "evaluations_count" not in d
        for k in ("violations_count", "under_review", "open_violations",
                  "acknowledged", "appealed", "resolved",
                  "qa_violations", "supervisor_violations"):
            assert k in d, f"missing key {k}"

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


# ---------------- NEW: Supervisor review lifecycle ----------------
class TestSupervisorReview:
    def test_supervisor_review_success_creates_review_coaching_comment(self, tokens):
        v = _create_qa_violation(tokens, "agent", description="TEST_sup_review_ok")
        vid = v["id"]
        r = requests.post(f"{API}/violations/{vid}/supervisor-review",
                          headers=h(tokens["supervisor"]["token"]),
                          json={"text": "TEST_supervisor coaching"}, timeout=30)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body.get("ok") is True
        comment = body.get("comment", {})
        assert comment.get("is_review") is True
        assert comment.get("is_coaching") is True
        assert comment.get("user_role") == "supervisor"
        # Verify violation state in DB
        g = requests.get(f"{API}/violations/{vid}", headers=h(tokens["qa"]["token"]), timeout=30).json()
        assert g["supervisor_reviewed"] is True
        assert g["status"] == "open"
        assert g.get("supervisor_review_at")
        # NEW: supervisor-review sets supervisor_decision='approved'
        assert g.get("supervisor_decision") == "approved"

    def test_supervisor_review_non_team_forbidden(self, tokens):
        # Create violation on agent1 (sup1 team). Have sup2 try to review → 403.
        v = _create_qa_violation(tokens, "agent", description="TEST_sup2_not_my_team")
        r = requests.post(f"{API}/violations/{v['id']}/supervisor-review",
                          headers=h(tokens["sup2"]["token"]),
                          json={"text": "should be blocked"}, timeout=30)
        assert r.status_code == 403

    def test_supervisor_review_empty_text_rejected(self, tokens):
        v = _create_qa_violation(tokens, "agent", description="TEST_empty_text")
        r = requests.post(f"{API}/violations/{v['id']}/supervisor-review",
                          headers=h(tokens["supervisor"]["token"]),
                          json={"text": "   "}, timeout=30)
        assert r.status_code == 400
        assert "coaching" in r.json().get("detail", "").lower()

    def test_supervisor_review_twice_rejected(self, tokens):
        v = _create_qa_violation(tokens, "agent", description="TEST_review_twice")
        r1 = _supervisor_review(tokens, v["id"], text="first coach")
        assert r1.status_code == 200, r1.text
        r2 = _supervisor_review(tokens, v["id"], text="second coach")
        assert r2.status_code == 400
        assert "already" in r2.json().get("detail", "").lower()

    def test_non_supervisor_cannot_call_supervisor_review(self, tokens):
        v = _create_qa_violation(tokens, "agent", description="TEST_role_block_review")
        for role in ("agent", "qa", "manager", "it"):
            r = requests.post(f"{API}/violations/{v['id']}/supervisor-review",
                              headers=h(tokens[role]["token"]),
                              json={"text": "x"}, timeout=30)
            assert r.status_code == 403, f"{role} should be 403, got {r.status_code}"


# ---------------- NEW: Supervisor-source violations skip under_review ----------------
class TestSupervisorViolationCreation:
    def test_supervisor_creates_violation_starts_open_and_reviewed(self, tokens):
        agent_id = tokens["agent"]["user"]["id"]
        files = {"recording": ("sup_call.mp3", io.BytesIO(b"SUPAUDIO" * 60), "audio/mpeg")}
        data = {"agent_id": agent_id, "call_status": "failed", "call_date": "2026-01-18",
                "description": "TEST_supervisor_source_violation", "severity": "high"}
        r = requests.post(f"{API}/violations", headers=h(tokens["supervisor"]["token"]),
                          data=data, files=files, timeout=60)
        assert r.status_code == 200, r.text
        v = r.json()
        assert v["source"] == "supervisor"
        assert v["status"] == "open"
        assert v["supervisor_reviewed"] is True
        assert v.get("supervisor_review_at")

    def test_supervisor_cannot_create_for_non_team_agent(self, tokens):
        agent3_id = tokens["agent3"]["user"]["id"]  # sup2's team
        files = {"recording": ("bad.mp3", io.BytesIO(b"x" * 20), "audio/mpeg")}
        data = {"agent_id": agent3_id, "call_status": "failed", "call_date": "2026-01-18",
                "description": "TEST_non_team", "severity": "low"}
        r = requests.post(f"{API}/violations", headers=h(tokens["supervisor"]["token"]),
                          data=data, files=files, timeout=60)
        assert r.status_code == 403


# ---------------- NEW: Supervisor-on-behalf appeals ----------------
class TestSupervisorOnBehalfAppeal:
    def test_supervisor_files_appeal_on_behalf_of_team_agent(self, tokens):
        # Create QA violation for agent1, supervisor1 reviews, then supervisor1 appeals on behalf
        v = _create_qa_violation(tokens, "agent", description="TEST_sup_on_behalf")
        rr = _supervisor_review(tokens, v["id"], text="needs improvement coach")
        assert rr.status_code == 200, rr.text
        r = requests.post(f"{API}/violations/{v['id']}/appeals",
                          headers=h(tokens["supervisor"]["token"]),
                          json={"reason": "TEST_sup_on_behalf reason"}, timeout=30)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["on_behalf"] is True
        assert body["filed_by_role"] == "supervisor"
        assert body["agent_id"] == tokens["agent"]["user"]["id"]

    def test_supervisor_cannot_appeal_for_non_team_agent(self, tokens):
        # agent3 is sup2's team. supervisor1 creates QA-like? No - QA creates.
        v = _create_qa_violation(tokens, "agent3", description="TEST_sup1_appeal_blocked")
        # Have sup2 review (sup2 is agent3's supervisor) so that supervisor_reviewed=True
        rr = _supervisor_review(tokens, v["id"], sup_role="sup2", text="sup2 coach")
        assert rr.status_code == 200, rr.text
        # supervisor1 attempts to appeal agent3's violation
        r = requests.post(f"{API}/violations/{v['id']}/appeals",
                          headers=h(tokens["supervisor"]["token"]),
                          json={"reason": "should be blocked"}, timeout=30)
        assert r.status_code == 403
        assert "team" in r.json().get("detail", "").lower()


# ---------------- NEW: Supervisor appeals listing includes ALL team appeals ----------------
class TestSupervisorAppealsListing:
    def test_supervisor_sees_all_team_appeals_not_only_escalated(self, tokens):
        """Supervisor1's listing should include appeals filed BY supervisor1 on behalf,
        appeals filed by agent1/agent2, etc., regardless of escalation flag."""
        # Ensure there is at least one non-escalated appeal in sup1's team.
        v = _create_qa_violation(tokens, "agent", description="TEST_sup_appeals_listing")
        rr = _supervisor_review(tokens, v["id"], text="coach for listing")
        assert rr.status_code == 200, rr.text
        a = requests.post(f"{API}/violations/{v['id']}/appeals",
                          headers=h(tokens["agent"]["token"]),
                          json={"reason": "TEST_listing_appeal"}, timeout=30)
        assert a.status_code == 200, a.text
        appeal_id = a.json()["id"]
        # Now sup1 lists appeals - must include this non-escalated appeal
        r = requests.get(f"{API}/appeals", headers=h(tokens["supervisor"]["token"]), timeout=30)
        assert r.status_code == 200
        appeals = r.json()
        ids = [x["id"] for x in appeals]
        assert appeal_id in ids, "Supervisor listing must include non-escalated team appeals"
        # Sanity: every appeal returned belongs to sup1's team (agent1 or agent2 only)
        sup1_team_ids = {tokens["agent"]["user"]["id"], tokens["agent2"]["user"]["id"]}
        for ap in appeals:
            assert ap["agent_id"] in sup1_team_ids, (
                f"Appeal {ap['id']} agent_id {ap['agent_id']} not in sup1 team")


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


# ---------------- NEW: Supervisor OBJECT (dismiss) lifecycle ----------------
class TestSupervisorObject:
    def test_supervisor_object_success_dismisses_violation(self, tokens):
        """Supervisor objects to a QA violation -> 200, comment.is_objection=true,
        DB violation status='dismissed', supervisor_reviewed=true, supervisor_decision='objected'."""
        v = _create_qa_violation(tokens, "agent", description="TEST_obj_success")
        r = _supervisor_object(tokens, v["id"], text="TEST_objection_reason call was actually fine")
        assert r.status_code == 200, r.text
        body = r.json()
        assert body.get("ok") is True
        comment = body.get("comment", {})
        assert comment.get("is_objection") is True
        assert comment.get("user_role") == "supervisor"
        assert comment.get("text") == "TEST_objection_reason call was actually fine"
        # Verify DB state
        g = requests.get(f"{API}/violations/{v['id']}", headers=h(tokens["qa"]["token"]), timeout=30).json()
        assert g["status"] == "dismissed", f"expected dismissed, got {g['status']}"
        assert g["supervisor_reviewed"] is True
        assert g.get("supervisor_decision") == "objected"
        assert g.get("supervisor_review_at")

    def test_supervisor_object_empty_text_rejected(self, tokens):
        """Whitespace-only text returns 400 'Objection reason is required'."""
        v = _create_qa_violation(tokens, "agent", description="TEST_obj_empty")
        r = _supervisor_object(tokens, v["id"], text="   ")
        assert r.status_code == 400
        assert "objection reason is required" in r.json().get("detail", "").lower()

    def test_supervisor_object_missing_text_rejected(self, tokens):
        """Empty string text returns 400 'Objection reason is required'."""
        v = _create_qa_violation(tokens, "agent", description="TEST_obj_blank")
        r = _supervisor_object(tokens, v["id"], text="")
        assert r.status_code == 400
        assert "objection reason is required" in r.json().get("detail", "").lower()

    def test_supervisor_object_non_team_forbidden(self, tokens):
        """sup2 objects to agent1 (sup1 team) violation -> 403 'Agent not in your team'."""
        v = _create_qa_violation(tokens, "agent", description="TEST_obj_non_team")
        r = _supervisor_object(tokens, v["id"], sup_role="sup2", text="should fail")
        assert r.status_code == 403
        assert "team" in r.json().get("detail", "").lower()

    def test_supervisor_cannot_object_to_own_violation(self, tokens):
        """source='supervisor' violation -> object returns 400 'Cannot object to your own violation'."""
        # Supervisor1 creates a violation against agent1 (own team) - this is source='supervisor'.
        agent_id = tokens["agent"]["user"]["id"]
        files = {"recording": ("own_call.mp3", io.BytesIO(b"SUPSELF" * 60), "audio/mpeg")}
        data = {"agent_id": agent_id, "call_status": "failed", "call_date": "2026-01-18",
                "description": "TEST_obj_own_source", "severity": "low"}
        cr = requests.post(f"{API}/violations", headers=h(tokens["supervisor"]["token"]),
                           data=data, files=files, timeout=60)
        assert cr.status_code == 200, cr.text
        v = cr.json()
        assert v["source"] == "supervisor"
        # Now supervisor1 tries to object to their own violation
        r = _supervisor_object(tokens, v["id"], text="changing mind")
        assert r.status_code == 400, f"expected 400, got {r.status_code} {r.text}"
        detail = r.json().get("detail", "").lower()
        assert "cannot object to your own violation" in detail, (
            f"expected 'Cannot object to your own violation' but got: {detail}")

    def test_supervisor_object_already_reviewed_rejected(self, tokens):
        """If supervisor already reviewed/approved, object returns 400 'Already reviewed'."""
        v = _create_qa_violation(tokens, "agent", description="TEST_obj_already_reviewed")
        rr = _supervisor_review(tokens, v["id"], text="coach approved")
        assert rr.status_code == 200, rr.text
        # Try to object after approve
        r = _supervisor_object(tokens, v["id"], text="changed mind, want to dismiss")
        assert r.status_code == 400
        assert "already reviewed" in r.json().get("detail", "").lower()

    def test_supervisor_object_twice_rejected(self, tokens):
        """Second object call on same violation returns 400 'Already reviewed'."""
        v = _create_qa_violation(tokens, "agent", description="TEST_obj_twice")
        r1 = _supervisor_object(tokens, v["id"], text="first object")
        assert r1.status_code == 200, r1.text
        r2 = _supervisor_object(tokens, v["id"], text="second object")
        assert r2.status_code == 400
        assert "already reviewed" in r2.json().get("detail", "").lower()

    def test_supervisor_review_after_object_rejected(self, tokens):
        """Cannot supervisor-review after object - 400 'Already reviewed'."""
        v = _create_qa_violation(tokens, "agent", description="TEST_review_after_object")
        ro = _supervisor_object(tokens, v["id"], text="dismissed first")
        assert ro.status_code == 200, ro.text
        rr = _supervisor_review(tokens, v["id"], text="too late")
        assert rr.status_code == 400
        assert "already reviewed" in rr.json().get("detail", "").lower()

    def test_non_supervisor_cannot_call_supervisor_object(self, tokens):
        """agent/qa/manager/it all -> 403."""
        v = _create_qa_violation(tokens, "agent", description="TEST_obj_role_block")
        for role in ("agent", "qa", "manager", "it"):
            r = requests.post(f"{API}/violations/{v['id']}/supervisor-object",
                              headers=h(tokens[role]["token"]),
                              json={"text": "x"}, timeout=30)
            assert r.status_code == 403, f"{role} should be 403, got {r.status_code}: {r.text}"

    def test_acknowledge_blocked_after_object(self, tokens):
        """After object, POST /api/violations/{id}/acknowledge by agent
        returns 400 'Violation dismissed by supervisor'."""
        v = _create_qa_violation(tokens, "agent", description="TEST_ack_after_object")
        ro = _supervisor_object(tokens, v["id"], text="dismissed - acknowledged blocked")
        assert ro.status_code == 200, ro.text
        r = requests.post(f"{API}/violations/{v['id']}/acknowledge",
                          headers=h(tokens["agent"]["token"]), timeout=30)
        assert r.status_code == 400
        assert "dismissed by supervisor" in r.json().get("detail", "").lower()

    def test_agent_appeal_blocked_after_object(self, tokens):
        """After object, agent POST /api/violations/{id}/appeals returns 400 'Violation dismissed by supervisor'."""
        v = _create_qa_violation(tokens, "agent", description="TEST_agent_appeal_after_object")
        ro = _supervisor_object(tokens, v["id"], text="dismissed - agent appeal blocked")
        assert ro.status_code == 200, ro.text
        r = requests.post(f"{API}/violations/{v['id']}/appeals",
                          headers=h(tokens["agent"]["token"]),
                          json={"reason": "trying to appeal dismissed"}, timeout=30)
        assert r.status_code == 400
        assert "dismissed by supervisor" in r.json().get("detail", "").lower()

    def test_supervisor_on_behalf_appeal_blocked_after_object(self, tokens):
        """After object, supervisor POST /api/violations/{id}/appeals returns 400 'Violation dismissed by supervisor'."""
        v = _create_qa_violation(tokens, "agent", description="TEST_sup_appeal_after_object")
        ro = _supervisor_object(tokens, v["id"], text="dismissed - supervisor appeal blocked")
        assert ro.status_code == 200, ro.text
        r = requests.post(f"{API}/violations/{v['id']}/appeals",
                          headers=h(tokens["supervisor"]["token"]),
                          json={"reason": "on behalf of dismissed"}, timeout=30)
        assert r.status_code == 400
        assert "dismissed by supervisor" in r.json().get("detail", "").lower()

    def test_supervisor_object_not_found_for_invalid_id(self, tokens):
        r = _supervisor_object(tokens, "non-existent-id-xyz", text="nope")
        assert r.status_code == 404

