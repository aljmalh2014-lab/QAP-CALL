from dotenv import load_dotenv
from pathlib import Path

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

import os
import uuid
import logging
import asyncio
import json
import bcrypt
import jwt
import requests
from datetime import datetime, timezone, timedelta
from typing import List, Optional, Dict, Any

from fastapi import (
    FastAPI, APIRouter, HTTPException, Depends, Request, Response,
    UploadFile, File, Form, WebSocket, WebSocketDisconnect, Query, Header
)
from fastapi.responses import StreamingResponse
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field, EmailStr

# -------- Setup --------
mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALGORITHM = "HS256"
APP_NAME = os.environ.get("APP_NAME", "qa-portal")
EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY", "")
STORAGE_URL = "https://integrations.emergentagent.com/objstore/api/v1/storage"

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)

app = FastAPI(title="QA Portal API")
api_router = APIRouter(prefix="/api")

# -------- Storage Helpers --------
storage_key: Optional[str] = None

def init_storage():
    global storage_key
    if storage_key:
        return storage_key
    try:
        resp = requests.post(f"{STORAGE_URL}/init", json={"emergent_key": EMERGENT_LLM_KEY}, timeout=30)
        resp.raise_for_status()
        storage_key = resp.json()["storage_key"]
        logger.info("Object storage initialized.")
        return storage_key
    except Exception as e:
        logger.error(f"Storage init failed: {e}")
        return None

def put_object(path: str, data: bytes, content_type: str) -> dict:
    key = init_storage()
    if not key:
        raise HTTPException(status_code=500, detail="Storage not initialized")
    resp = requests.put(
        f"{STORAGE_URL}/objects/{path}",
        headers={"X-Storage-Key": key, "Content-Type": content_type},
        data=data, timeout=120,
    )
    resp.raise_for_status()
    return resp.json()

def get_object(path: str):
    key = init_storage()
    if not key:
        raise HTTPException(status_code=500, detail="Storage not initialized")
    resp = requests.get(
        f"{STORAGE_URL}/objects/{path}",
        headers={"X-Storage-Key": key}, timeout=60,
    )
    resp.raise_for_status()
    return resp.content, resp.headers.get("Content-Type", "application/octet-stream")

# -------- Password & JWT --------
def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")

def verify_password(plain: str, hashed: str) -> bool:
    return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))

def create_access_token(user_id: str, role: str) -> str:
    payload = {
        "sub": user_id,
        "role": role,
        "exp": datetime.now(timezone.utc) + timedelta(hours=12),
        "type": "access",
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)

def decode_token(token: str) -> dict:
    return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])

async def get_current_user(request: Request) -> dict:
    token = request.cookies.get("access_token")
    if not token:
        auth = request.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            token = auth[7:]
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    try:
        payload = decode_token(token)
        if payload.get("type") != "access":
            raise HTTPException(status_code=401, detail="Invalid token")
        user = await db.users.find_one({"id": payload["sub"]}, {"_id": 0, "password_hash": 0})
        if not user:
            raise HTTPException(status_code=401, detail="User not found")
        if user.get("frozen"):
            raise HTTPException(status_code=403, detail="Account frozen")
        return user
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")

def require_roles(*roles):
    async def checker(user: dict = Depends(get_current_user)):
        if user["role"] not in roles:
            raise HTTPException(status_code=403, detail="Forbidden")
        return user
    return checker

# -------- WebSocket Manager --------
class WSManager:
    def __init__(self):
        self.active: Dict[str, List[WebSocket]] = {}

    async def connect(self, ws: WebSocket, user_id: str):
        await ws.accept()
        self.active.setdefault(user_id, []).append(ws)

    def disconnect(self, ws: WebSocket, user_id: str):
        if user_id in self.active:
            self.active[user_id] = [w for w in self.active[user_id] if w != ws]
            if not self.active[user_id]:
                del self.active[user_id]

    async def send_to_user(self, user_id: str, payload: dict):
        if user_id not in self.active:
            return
        dead = []
        for ws in self.active[user_id]:
            try:
                await ws.send_text(json.dumps(payload))
            except Exception:
                dead.append(ws)
        for d in dead:
            self.disconnect(d, user_id)

ws_manager = WSManager()

# -------- Audit & Notifications --------
async def log_audit(user_id: str, user_name: str, action: str, entity: str, entity_id: str, details: Optional[dict] = None):
    await db.audit_logs.insert_one({
        "id": str(uuid.uuid4()),
        "user_id": user_id,
        "user_name": user_name,
        "action": action,
        "entity_type": entity,
        "entity_id": entity_id,
        "details": details or {},
        "created_at": datetime.now(timezone.utc).isoformat(),
    })

async def push_notification(user_id: str, n_type: str, title: str, message: str, link: str = ""):
    doc = {
        "id": str(uuid.uuid4()),
        "user_id": user_id,
        "type": n_type,
        "title": title,
        "message": message,
        "link": link,
        "read": False,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.notifications.insert_one(doc)
    await ws_manager.send_to_user(user_id, {"event": "notification", "data": {k: v for k, v in doc.items() if k != "_id"}})

# -------- Models --------
class LoginIn(BaseModel):
    email: EmailStr
    password: str

class UserCreateIn(BaseModel):
    email: EmailStr
    password: str
    name: str
    role: str  # agent / qa / supervisor / management / it
    supervisor_id: Optional[str] = None

class UserUpdateIn(BaseModel):
    name: Optional[str] = None
    supervisor_id: Optional[str] = None
    frozen: Optional[bool] = None
    role: Optional[str] = None
    language: Optional[str] = None

class PasswordResetIn(BaseModel):
    user_id: str
    new_password: str

class CriterionIn(BaseModel):
    score: int
    notes: Optional[str] = ""
    weight: int  # percentage 0-100; sum of all 5 should equal 100

class EvaluationIn(BaseModel):
    agent_id: str
    month: str  # YYYY-MM
    welcome: CriterionIn
    tone: CriterionIn
    accuracy: CriterionIn
    procedures: CriterionIn
    closing: CriterionIn
    notes: Optional[str] = ""

class AppealIn(BaseModel):
    reason: str

class AppealDecisionIn(BaseModel):
    decision: str  # accepted / rejected
    response: str

class CommentIn(BaseModel):
    text: str
    is_coaching: bool = False

class KnowledgeIn(BaseModel):
    title: str
    content: str
    category: str

# -------- Auth Endpoints --------
@api_router.post("/auth/login")
async def login(payload: LoginIn, response: Response):
    email = payload.email.lower()
    user = await db.users.find_one({"email": email})
    if not user:
        raise HTTPException(status_code=401, detail="Invalid credentials")
    if user.get("frozen"):
        raise HTTPException(status_code=403, detail="Account frozen by IT")
    if not verify_password(payload.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid credentials")
    token = create_access_token(user["id"], user["role"])
    response.set_cookie(
        key="access_token", value=token, httponly=True,
        secure=False, samesite="lax", max_age=12 * 3600, path="/",
    )
    await log_audit(user["id"], user["name"], "login", "auth", user["id"])
    return {
        "token": token,
        "user": {
            "id": user["id"], "email": user["email"], "name": user["name"],
            "role": user["role"], "supervisor_id": user.get("supervisor_id"),
            "language": user.get("language", "ar"),
        },
    }

@api_router.post("/auth/logout")
async def logout(response: Response, user: dict = Depends(get_current_user)):
    response.delete_cookie("access_token", path="/")
    await log_audit(user["id"], user["name"], "logout", "auth", user["id"])
    return {"ok": True}

@api_router.get("/auth/me")
async def me(user: dict = Depends(get_current_user)):
    return user

# -------- IT: Users management & password reset --------
@api_router.get("/users")
async def list_users(user: dict = Depends(get_current_user)):
    if user["role"] == "it":
        rows = await db.users.find({}, {"_id": 0, "password_hash": 0}).to_list(1000)
    elif user["role"] in ("management", "qa"):
        rows = await db.users.find({"role": {"$in": ["agent", "supervisor", "qa"]}}, {"_id": 0, "password_hash": 0}).to_list(1000)
    elif user["role"] == "supervisor":
        rows = await db.users.find({"supervisor_id": user["id"]}, {"_id": 0, "password_hash": 0}).to_list(1000)
        rows.append({k: v for k, v in user.items() if k != "password_hash"})
    else:
        rows = [user]
    return rows

@api_router.post("/users")
async def create_user(payload: UserCreateIn, user: dict = Depends(require_roles("it"))):
    if payload.role not in ("agent", "qa", "supervisor", "management", "it"):
        raise HTTPException(status_code=400, detail="Invalid role")
    if await db.users.find_one({"email": payload.email.lower()}):
        raise HTTPException(status_code=400, detail="Email already exists")
    doc = {
        "id": str(uuid.uuid4()),
        "email": payload.email.lower(),
        "password_hash": hash_password(payload.password),
        "name": payload.name,
        "role": payload.role,
        "supervisor_id": payload.supervisor_id,
        "frozen": False,
        "language": "ar",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.users.insert_one(doc)
    await log_audit(user["id"], user["name"], "create_user", "user", doc["id"], {"role": payload.role})
    return {k: v for k, v in doc.items() if k not in ("password_hash", "_id")}

@api_router.patch("/users/{user_id}")
async def update_user(user_id: str, payload: UserUpdateIn, user: dict = Depends(get_current_user)):
    target = await db.users.find_one({"id": user_id})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    update = {}
    if user["role"] == "it":
        for f in ("name", "supervisor_id", "frozen", "role"):
            v = getattr(payload, f)
            if v is not None:
                update[f] = v
    # Anyone can update their own language
    if payload.language is not None and (user["id"] == user_id or user["role"] == "it"):
        update["language"] = payload.language
    if not update:
        raise HTTPException(status_code=400, detail="No allowed fields")
    await db.users.update_one({"id": user_id}, {"$set": update})
    await log_audit(user["id"], user["name"], "update_user", "user", user_id, update)
    return {"ok": True}

@api_router.post("/users/reset-password")
async def reset_password(payload: PasswordResetIn, user: dict = Depends(require_roles("it"))):
    target = await db.users.find_one({"id": payload.user_id})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    await db.users.update_one(
        {"id": payload.user_id},
        {"$set": {"password_hash": hash_password(payload.new_password)}},
    )
    await log_audit(user["id"], user["name"], "reset_password", "user", payload.user_id)
    await push_notification(payload.user_id, "system", "Password Reset", "Your password was reset by IT.")
    return {"ok": True}

@api_router.delete("/users/{user_id}")
async def delete_user(user_id: str, user: dict = Depends(require_roles("it"))):
    if user_id == user["id"]:
        raise HTTPException(status_code=400, detail="Cannot delete yourself")
    target = await db.users.find_one({"id": user_id})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    await db.users.delete_one({"id": user_id})
    await log_audit(user["id"], user["name"], "delete_user", "user", user_id, {"email": target.get("email")})
    return {"ok": True}

# -------- Evaluations --------
def compute_weighted_total(criteria: dict) -> float:
    """criteria: {welcome: {score, weight, notes}, ...}"""
    total_weight = sum(c.get("weight", 0) for c in criteria.values())
    if total_weight <= 0:
        # fallback equal weights
        scores = [c.get("score", 0) for c in criteria.values()]
        return round(sum(scores) / max(len(scores), 1), 2)
    weighted = sum(c.get("score", 0) * c.get("weight", 0) for c in criteria.values())
    return round(weighted / total_weight, 2)

@api_router.post("/evaluations")
async def create_evaluation(payload: EvaluationIn, user: dict = Depends(require_roles("qa"))):
    agent = await db.users.find_one({"id": payload.agent_id, "role": "agent"})
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")
    criteria = {
        "welcome": payload.welcome.model_dump(),
        "tone": payload.tone.model_dump(),
        "accuracy": payload.accuracy.model_dump(),
        "procedures": payload.procedures.model_dump(),
        "closing": payload.closing.model_dump(),
    }
    total = compute_weighted_total(criteria)
    doc = {
        "id": str(uuid.uuid4()),
        "agent_id": payload.agent_id,
        "agent_name": agent["name"],
        "qa_id": user["id"],
        "qa_name": user["name"],
        "month": payload.month,
        "criteria": criteria,
        "total": total,
        "notes": payload.notes or "",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.evaluations.insert_one(doc)
    await log_audit(user["id"], user["name"], "create_evaluation", "evaluation", doc["id"])
    await push_notification(payload.agent_id, "evaluation", "New Evaluation", f"Monthly evaluation for {payload.month} added.", f"/evaluations/{doc['id']}")
    return {k: v for k, v in doc.items() if k not in ("_id",)}

@api_router.get("/evaluations")
async def list_evaluations(user: dict = Depends(get_current_user)):
    # Agent has no access to evaluations per new workflow (internal use only)
    if user["role"] == "agent":
        raise HTTPException(status_code=403, detail="Evaluations are for internal use only")
    if user["role"] == "it":
        raise HTTPException(status_code=403, detail="Forbidden")
    q = {}
    if user["role"] == "supervisor":
        team = await db.users.find({"supervisor_id": user["id"]}).to_list(1000)
        q = {"agent_id": {"$in": [t["id"] for t in team]}}
    rows = await db.evaluations.find(q, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return rows

@api_router.post("/reports/monthly")
async def issue_monthly_report(month: str = Form(...), user: dict = Depends(require_roles("qa"))):
    """Aggregate monthly report for all agents and broadcast notifications."""
    agents = await db.users.find({"role": "agent"}).to_list(1000)
    items = []
    for ag in agents:
        evs = await db.evaluations.find({"agent_id": ag["id"], "month": month}).to_list(50)
        vios = await db.violations.count_documents({"agent_id": ag["id"]})
        avg = round(sum(e["total"] for e in evs) / len(evs), 2) if evs else None
        items.append({
            "agent_id": ag["id"], "agent_name": ag["name"],
            "avg_score": avg, "evaluations": len(evs), "violations": vios,
        })
        # Notify each agent
        await push_notification(
            ag["id"], "report", "Monthly Report Issued",
            f"Performance report for {month} is now available.", "/evaluations",
        )
    doc = {
        "id": str(uuid.uuid4()), "month": month, "items": items,
        "issued_by": user["id"], "issued_by_name": user["name"],
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.monthly_reports.insert_one(doc)
    await log_audit(user["id"], user["name"], "issue_monthly_report", "report", doc["id"], {"month": month})
    return {k: v for k, v in doc.items() if k != "_id"}

@api_router.get("/reports/monthly")
async def list_monthly_reports(user: dict = Depends(get_current_user)):
    if user["role"] == "it":
        raise HTTPException(status_code=403, detail="Forbidden")
    rows = await db.monthly_reports.find({}, {"_id": 0}).sort("created_at", -1).to_list(100)
    return rows

@api_router.get("/comments")
async def all_comments(user: dict = Depends(require_roles("management"))):
    rows = await db.comments.find({}, {"_id": 0}).sort("created_at", -1).limit(500).to_list(500)
    return rows

# -------- Violations --------
@api_router.post("/violations")
async def create_violation(
    agent_id: str = Form(...),
    call_status: str = Form(...),
    call_date: str = Form(...),
    description: str = Form(...),
    severity: str = Form("medium"),
    recording: UploadFile = File(...),
    user: dict = Depends(require_roles("qa", "supervisor")),
):
    agent = await db.users.find_one({"id": agent_id, "role": "agent"})
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")
    if user["role"] == "supervisor" and agent.get("supervisor_id") != user["id"]:
        raise HTTPException(status_code=403, detail="Agent not in your team")
    # Upload recording (mandatory)
    if not recording or not recording.filename:
        raise HTTPException(status_code=400, detail="Call recording is mandatory")
    ext = recording.filename.rsplit(".", 1)[-1].lower() if "." in recording.filename else "bin"
    path = f"{APP_NAME}/recordings/{user['id']}/{uuid.uuid4()}.{ext}"
    data = await recording.read()
    if len(data) == 0:
        raise HTTPException(status_code=400, detail="Empty recording file")
    content_type = recording.content_type or "audio/mpeg"
    put_object(path, data, content_type)

    source = "qa" if user["role"] == "qa" else "supervisor"
    now = datetime.now(timezone.utc)
    doc = {
        "id": str(uuid.uuid4()),
        "agent_id": agent_id,
        "agent_name": agent["name"],
        "source": source,
        "source_user_id": user["id"],
        "source_user_name": user["name"],
        "call_status": call_status,  # failed / needs_improvement / successful
        "call_date": call_date,
        "description": description,
        "severity": severity,
        "recording_path": path,
        "recording_filename": recording.filename,
        "recording_content_type": content_type,
        # Lifecycle: under_review (QA awaits sup review) -> open (after sup comment) -> acknowledged | appealed -> resolved | rejected | escalated
        "status": "open" if source == "supervisor" else "under_review",
        "supervisor_reviewed": source == "supervisor",
        "supervisor_review_at": now.isoformat() if source == "supervisor" else None,
        "appeal_deadline": (now + timedelta(hours=48)).isoformat(),
        "created_at": now.isoformat(),
    }
    await db.violations.insert_one(doc)
    await db.files.insert_one({
        "id": str(uuid.uuid4()),
        "storage_path": path,
        "violation_id": doc["id"],
        "original_filename": recording.filename,
        "content_type": content_type,
        "size": len(data),
        "is_deleted": False,
        "created_at": now.isoformat(),
    })
    await log_audit(user["id"], user["name"], "create_violation", "violation", doc["id"], {"source": source})
    if source == "supervisor":
        # Direct supervisor violation - agent can immediately appeal
        await push_notification(
            agent_id, "violation", "Supervisor Violation",
            f"{user['name']} logged a violation. You have 48h to appeal.",
            f"/violations/{doc['id']}",
        )
    else:
        # QA violation - notify supervisor first; agent sees status=under_review
        if agent.get("supervisor_id"):
            await push_notification(
                agent["supervisor_id"], "violation", "Pending Supervisor Review",
                f"New QA violation for {agent['name']} requires your review and coaching comment.",
                f"/violations/{doc['id']}",
            )
        # Also notify agent that a violation was logged (still under review)
        await push_notification(
            agent_id, "violation", "Violation Under Review",
            "QA logged a violation. Awaiting supervisor review.",
            f"/violations/{doc['id']}",
        )
    return {k: v for k, v in doc.items() if k != "_id"}

@api_router.get("/violations")
async def list_violations(user: dict = Depends(get_current_user)):
    q = {}
    if user["role"] == "agent":
        q = {"agent_id": user["id"]}
    elif user["role"] == "supervisor":
        team = await db.users.find({"supervisor_id": user["id"]}).to_list(1000)
        q = {"agent_id": {"$in": [t["id"] for t in team]}}
    elif user["role"] == "it":
        raise HTTPException(status_code=403, detail="IT cannot view violation details")
    rows = await db.violations.find(q, {"_id": 0}).sort("created_at", -1).to_list(2000)
    return rows

@api_router.get("/violations/{vid}")
async def get_violation(vid: str, user: dict = Depends(get_current_user)):
    if user["role"] == "it":
        raise HTTPException(status_code=403, detail="Forbidden")
    v = await db.violations.find_one({"id": vid}, {"_id": 0})
    if not v:
        raise HTTPException(status_code=404, detail="Not found")
    if user["role"] == "agent" and v["agent_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Forbidden")
    if user["role"] == "supervisor":
        ag = await db.users.find_one({"id": v["agent_id"]})
        if not ag or ag.get("supervisor_id") != user["id"]:
            raise HTTPException(status_code=403, detail="Forbidden")
    comments = await db.comments.find({"violation_id": vid}, {"_id": 0}).sort("created_at", 1).to_list(500)
    appeals = await db.appeals.find({"violation_id": vid}, {"_id": 0}).sort("created_at", 1).to_list(50)
    v["comments"] = comments
    v["appeals"] = appeals
    return v

@api_router.post("/violations/{vid}/acknowledge")
async def acknowledge_violation(vid: str, user: dict = Depends(require_roles("agent"))):
    v = await db.violations.find_one({"id": vid})
    if not v or v["agent_id"] != user["id"]:
        raise HTTPException(status_code=404, detail="Not found")
    if v.get("status") == "dismissed":
        raise HTTPException(status_code=400, detail="Violation dismissed by supervisor")
    if not v.get("supervisor_reviewed"):
        raise HTTPException(status_code=400, detail="Awaiting supervisor approval")
    await db.violations.update_one({"id": vid}, {"$set": {"status": "acknowledged", "acknowledged_at": datetime.now(timezone.utc).isoformat()}})
    await log_audit(user["id"], user["name"], "acknowledge_violation", "violation", vid)
    await push_notification(v["source_user_id"], "violation", "Violation Acknowledged",
                            f"Agent {user['name']} acknowledged a violation.", f"/violations/{vid}")
    return {"ok": True}

@api_router.post("/violations/{vid}/supervisor-review")
async def supervisor_review(vid: str, payload: CommentIn, user: dict = Depends(require_roles("supervisor"))):
    """Supervisor reviews a QA violation and adds a mandatory coaching comment.
    This unlocks the appeal/acknowledge actions for the agent."""
    v = await db.violations.find_one({"id": vid})
    if not v:
        raise HTTPException(status_code=404, detail="Not found")
    ag = await db.users.find_one({"id": v["agent_id"]})
    if not ag or ag.get("supervisor_id") != user["id"]:
        raise HTTPException(status_code=403, detail="Agent not in your team")
    if v.get("supervisor_reviewed"):
        raise HTTPException(status_code=400, detail="Already reviewed")
    if not payload.text or not payload.text.strip():
        raise HTTPException(status_code=400, detail="Coaching comment is required")
    now = datetime.now(timezone.utc)
    # Add the coaching comment
    comment_doc = {
        "id": str(uuid.uuid4()), "violation_id": vid,
        "user_id": user["id"], "user_name": user["name"], "user_role": "supervisor",
        "text": payload.text, "is_coaching": True,
        "is_review": True,
        "created_at": now.isoformat(),
    }
    await db.comments.insert_one(comment_doc)
    await db.violations.update_one({"id": vid}, {"$set": {
        "supervisor_reviewed": True,
        "supervisor_review_at": now.isoformat(),
        "supervisor_decision": "approved",
        "status": "open",
    }})
    await log_audit(user["id"], user["name"], "supervisor_approve", "violation", vid)
    # Notify agent + QA
    await push_notification(v["agent_id"], "violation", "Violation Approved",
                            f"Supervisor {user['name']} approved the violation. You can now appeal within 48h.",
                            f"/violations/{vid}")
    if v["source_user_id"] != user["id"]:
        await push_notification(v["source_user_id"], "violation", "Supervisor Approved",
                                f"Supervisor {user['name']} approved the violation.", f"/violations/{vid}")
    return {"ok": True, "comment": {k: cv for k, cv in comment_doc.items() if k != "_id"}}

@api_router.post("/violations/{vid}/supervisor-object")
async def supervisor_object(vid: str, payload: CommentIn, user: dict = Depends(require_roles("supervisor"))):
    """Supervisor objects to the QA violation - dismisses it entirely."""
    v = await db.violations.find_one({"id": vid})
    if not v:
        raise HTTPException(status_code=404, detail="Not found")
    ag = await db.users.find_one({"id": v["agent_id"]})
    if not ag or ag.get("supervisor_id") != user["id"]:
        raise HTTPException(status_code=403, detail="Agent not in your team")
    if v.get("source") == "supervisor":
        raise HTTPException(status_code=400, detail="Cannot object to your own violation")
    if v.get("supervisor_reviewed"):
        raise HTTPException(status_code=400, detail="Already reviewed")
    if not payload.text or not payload.text.strip():
        raise HTTPException(status_code=400, detail="Objection reason is required")
    now = datetime.now(timezone.utc)
    comment_doc = {
        "id": str(uuid.uuid4()), "violation_id": vid,
        "user_id": user["id"], "user_name": user["name"], "user_role": "supervisor",
        "text": payload.text, "is_coaching": False,
        "is_objection": True,
        "created_at": now.isoformat(),
    }
    await db.comments.insert_one(comment_doc)
    await db.violations.update_one({"id": vid}, {"$set": {
        "supervisor_reviewed": True,
        "supervisor_review_at": now.isoformat(),
        "supervisor_decision": "objected",
        "status": "dismissed",
    }})
    await log_audit(user["id"], user["name"], "supervisor_object", "violation", vid)
    await push_notification(v["agent_id"], "violation", "Violation Dismissed",
                            f"Supervisor {user['name']} objected to the violation. It has been dismissed.",
                            f"/violations/{vid}")
    if v["source_user_id"] != user["id"]:
        await push_notification(v["source_user_id"], "violation", "Supervisor Objected",
                                f"Supervisor {user['name']} objected and dismissed the violation. Reason: {payload.text[:80]}",
                                f"/violations/{vid}")
    return {"ok": True, "comment": {k: cv for k, cv in comment_doc.items() if k != "_id"}}

# Comments on violation
@api_router.post("/violations/{vid}/comments")
async def add_comment(vid: str, payload: CommentIn, user: dict = Depends(get_current_user)):
    v = await db.violations.find_one({"id": vid})
    if not v:
        raise HTTPException(status_code=404, detail="Not found")
    # Permission
    if user["role"] == "agent" and v["agent_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Forbidden")
    if user["role"] == "supervisor":
        ag = await db.users.find_one({"id": v["agent_id"]})
        if not ag or ag.get("supervisor_id") != user["id"]:
            raise HTTPException(status_code=403, detail="Forbidden")
    if user["role"] in ("management", "it"):
        raise HTTPException(status_code=403, detail="Forbidden")
    doc = {
        "id": str(uuid.uuid4()),
        "violation_id": vid,
        "user_id": user["id"],
        "user_name": user["name"],
        "user_role": user["role"],
        "text": payload.text,
        "is_coaching": payload.is_coaching and user["role"] == "supervisor",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.comments.insert_one(doc)
    await log_audit(user["id"], user["name"], "add_comment", "violation", vid)
    # Notify others
    targets = {v["agent_id"], v["source_user_id"]}
    targets.discard(user["id"])
    for t in targets:
        await push_notification(t, "comment", "New Comment", f"{user['name']} commented on a violation.", f"/violations/{vid}")
    return {k: v for k, v in doc.items() if k != "_id"}

# Appeals
@api_router.post("/violations/{vid}/appeals")
async def file_appeal(vid: str, payload: AppealIn, user: dict = Depends(require_roles("agent", "supervisor"))):
    v = await db.violations.find_one({"id": vid})
    if not v:
        raise HTTPException(status_code=404, detail="Not found")
    # Permission: agent can only appeal their own; supervisor can appeal on behalf of team member
    if user["role"] == "agent" and v["agent_id"] != user["id"]:
        raise HTTPException(status_code=404, detail="Not found")
    if user["role"] == "supervisor":
        ag = await db.users.find_one({"id": v["agent_id"]})
        if not ag or ag.get("supervisor_id") != user["id"]:
            raise HTTPException(status_code=403, detail="Agent not in your team")
    # Block until supervisor has approved (for QA-source violations)
    if v.get("status") == "dismissed":
        raise HTTPException(status_code=400, detail="Violation dismissed by supervisor")
    if not v.get("supervisor_reviewed"):
        raise HTTPException(status_code=400, detail="Appeal locked: awaiting supervisor approval")
    deadline = datetime.fromisoformat(v["appeal_deadline"])
    if datetime.now(timezone.utc) > deadline:
        raise HTTPException(status_code=400, detail="Appeal window closed (48h elapsed)")
    if await db.appeals.find_one({"violation_id": vid}):
        raise HTTPException(status_code=400, detail="Appeal already filed")
    now = datetime.now(timezone.utc)
    doc = {
        "id": str(uuid.uuid4()),
        "violation_id": vid,
        "agent_id": v["agent_id"],
        "reason": payload.reason,
        "filed_by_id": user["id"],
        "filed_by_name": user["name"],
        "filed_by_role": user["role"],
        "on_behalf": user["role"] == "supervisor",
        "status": "pending",
        "qa_decision": None,
        "qa_response": None,
        "decided_at": None,
        "qa_deadline": (now + timedelta(hours=48)).isoformat(),
        "escalated": False,
        "created_at": now.isoformat(),
    }
    await db.appeals.insert_one(doc)
    await db.violations.update_one({"id": vid}, {"$set": {"status": "appealed"}})
    await log_audit(user["id"], user["name"], "file_appeal", "appeal", doc["id"], {"on_behalf": doc["on_behalf"]})
    # Notify QA
    if v["source"] == "qa":
        await push_notification(v["source_user_id"], "appeal", "New Appeal", f"Agent {user['name']} filed an appeal. 48h to decide.", f"/appeals/{doc['id']}")
    else:
        # Supervisor violation - notify all QAs
        qas = await db.users.find({"role": "qa"}).to_list(100)
        for q in qas:
            await push_notification(q["id"], "appeal", "New Appeal", f"Agent {user['name']} appealed a supervisor violation.", f"/appeals/{doc['id']}")
    return {k: v for k, v in doc.items() if k != "_id"}

@api_router.get("/appeals")
async def list_appeals(user: dict = Depends(get_current_user)):
    if user["role"] == "qa":
        rows = await db.appeals.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)
    elif user["role"] == "supervisor":
        # Supervisor sees: appeals from their team (filed by themselves or by their agents), plus escalated to them
        team = await db.users.find({"supervisor_id": user["id"]}).to_list(1000)
        ids = [t["id"] for t in team]
        rows = await db.appeals.find({"agent_id": {"$in": ids}}, {"_id": 0}).sort("created_at", -1).to_list(500)
    elif user["role"] == "agent":
        rows = await db.appeals.find({"agent_id": user["id"]}, {"_id": 0}).sort("created_at", -1).to_list(500)
    elif user["role"] == "management":
        rows = await db.appeals.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)
    else:
        raise HTTPException(status_code=403, detail="Forbidden")
    return rows

@api_router.post("/appeals/{aid}/decide")
async def decide_appeal(aid: str, payload: AppealDecisionIn, user: dict = Depends(require_roles("qa", "supervisor"))):
    a = await db.appeals.find_one({"id": aid})
    if not a:
        raise HTTPException(status_code=404, detail="Not found")
    if payload.decision not in ("accepted", "rejected"):
        raise HTTPException(status_code=400, detail="Invalid decision")
    if user["role"] == "supervisor" and not a.get("escalated"):
        raise HTTPException(status_code=403, detail="Not escalated to you yet")
    await db.appeals.update_one({"id": aid}, {"$set": {
        "status": payload.decision,
        "qa_decision": payload.decision,
        "qa_response": payload.response,
        "decided_at": datetime.now(timezone.utc).isoformat(),
        "decided_by": user["id"],
        "decided_by_name": user["name"],
    }})
    new_status = "resolved" if payload.decision == "accepted" else "open"
    await db.violations.update_one({"id": a["violation_id"]}, {"$set": {"status": new_status}})
    await log_audit(user["id"], user["name"], "decide_appeal", "appeal", aid, {"decision": payload.decision})
    await push_notification(a["agent_id"], "appeal", "Appeal Decision",
                            f"Your appeal was {payload.decision}.", f"/violations/{a['violation_id']}")
    return {"ok": True}

# File download (recording)
@api_router.get("/files/recording/{vid}")
async def download_recording(vid: str, user: dict = Depends(get_current_user)):
    v = await db.violations.find_one({"id": vid})
    if not v:
        raise HTTPException(status_code=404, detail="Not found")
    if user["role"] == "agent" and v["agent_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Forbidden")
    if user["role"] == "supervisor":
        ag = await db.users.find_one({"id": v["agent_id"]})
        if not ag or ag.get("supervisor_id") != user["id"]:
            raise HTTPException(status_code=403, detail="Forbidden")
    if user["role"] == "it":
        raise HTTPException(status_code=403, detail="Forbidden")
    data, ct = get_object(v["recording_path"])
    return Response(content=data, media_type=v.get("recording_content_type", ct))

# -------- Knowledge Base --------
@api_router.get("/knowledge")
async def list_knowledge(user: dict = Depends(get_current_user)):
    rows = await db.knowledge.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)
    return rows

@api_router.post("/knowledge")
async def add_knowledge(payload: KnowledgeIn, user: dict = Depends(require_roles("qa", "supervisor", "it"))):
    doc = {
        "id": str(uuid.uuid4()),
        "title": payload.title,
        "content": payload.content,
        "category": payload.category,
        "author_id": user["id"],
        "author_name": user["name"],
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.knowledge.insert_one(doc)
    await log_audit(user["id"], user["name"], "create_kb", "knowledge", doc["id"])
    return {k: v for k, v in doc.items() if k != "_id"}

# -------- Notifications --------
@api_router.get("/notifications")
async def list_notifications(user: dict = Depends(get_current_user)):
    rows = await db.notifications.find({"user_id": user["id"]}, {"_id": 0}).sort("created_at", -1).limit(100).to_list(100)
    return rows

@api_router.post("/notifications/{nid}/read")
async def mark_read(nid: str, user: dict = Depends(get_current_user)):
    await db.notifications.update_one({"id": nid, "user_id": user["id"]}, {"$set": {"read": True}})
    return {"ok": True}

@api_router.post("/notifications/read-all")
async def mark_all_read(user: dict = Depends(get_current_user)):
    await db.notifications.update_many({"user_id": user["id"]}, {"$set": {"read": True}})
    return {"ok": True}

# -------- Audit Logs --------
@api_router.get("/audit-logs")
async def get_audit(user: dict = Depends(require_roles("it", "management"))):
    rows = await db.audit_logs.find({}, {"_id": 0}).sort("created_at", -1).limit(500).to_list(500)
    return rows

# -------- Stats --------
@api_router.get("/stats")
async def stats(user: dict = Depends(get_current_user)):
    out: Dict[str, Any] = {}
    if user["role"] == "agent":
        vios = await db.violations.find({"agent_id": user["id"]}).to_list(500)
        out = {
            "violations_count": len(vios),
            "under_review": sum(1 for v in vios if v["status"] == "under_review"),
            "open_violations": sum(1 for v in vios if v["status"] in ("open", "appealed")),
            "acknowledged": sum(1 for v in vios if v["status"] == "acknowledged"),
            "appealed": sum(1 for v in vios if v["status"] == "appealed"),
            "resolved": sum(1 for v in vios if v["status"] == "resolved"),
            "qa_violations": sum(1 for v in vios if v["source"] == "qa"),
            "supervisor_violations": sum(1 for v in vios if v["source"] == "supervisor"),
        }
    elif user["role"] == "qa":
        out = {
            "total_violations": await db.violations.count_documents({"source": "qa"}),
            "total_evaluations": await db.evaluations.count_documents({}),
            "pending_appeals": await db.appeals.count_documents({"status": "pending"}),
            "agents_count": await db.users.count_documents({"role": "agent"}),
        }
    elif user["role"] == "supervisor":
        team = await db.users.find({"supervisor_id": user["id"]}).to_list(1000)
        ids = [t["id"] for t in team]
        out = {
            "team_size": len(team),
            "team_violations": await db.violations.count_documents({"agent_id": {"$in": ids}}),
            "team_appeals": await db.appeals.count_documents({"agent_id": {"$in": ids}}),
            "team_appeals_escalated": await db.appeals.count_documents({"agent_id": {"$in": ids}, "escalated": True}),
            "supervisor_violations": await db.violations.count_documents({"source": "supervisor", "source_user_id": user["id"]}),
            "awaiting_review": await db.violations.count_documents({"agent_id": {"$in": ids}, "status": "under_review"}),
        }
    elif user["role"] == "management":
        agents = await db.users.find({"role": "agent"}).to_list(1000)
        ranking = []
        for ag in agents:
            evs = await db.evaluations.find({"agent_id": ag["id"]}).to_list(500)
            vios_count = await db.violations.count_documents({"agent_id": ag["id"]})
            avg = round(sum(e["total"] for e in evs) / len(evs), 2) if evs else 0
            ranking.append({
                "id": ag["id"], "name": ag["name"], "avg_score": avg,
                "violations": vios_count, "evaluations": len(evs),
            })
        ranking_by_errors = sorted(ranking, key=lambda x: -x["violations"])
        ranking_by_performance = sorted(ranking, key=lambda x: -x["avg_score"])
        out = {
            "agents_count": len(agents),
            "total_violations": await db.violations.count_documents({}),
            "total_evaluations": await db.evaluations.count_documents({}),
            "ranking": ranking_by_errors,
            "ranking_by_errors": ranking_by_errors,
            "ranking_by_performance": ranking_by_performance,
        }
    elif user["role"] == "it":
        out = {
            "users_total": await db.users.count_documents({}),
            "users_frozen": await db.users.count_documents({"frozen": True}),
            "users_by_role": {
                r: await db.users.count_documents({"role": r})
                for r in ["agent", "qa", "supervisor", "management", "it"]
            },
            "audit_logs_count": await db.audit_logs.count_documents({}),
        }
    return out

# -------- WebSocket --------
@app.websocket("/api/ws")
async def ws_endpoint(websocket: WebSocket, token: str = Query(...)):
    try:
        payload = decode_token(token)
        user_id = payload["sub"]
    except Exception:
        await websocket.close(code=4401)
        return
    await ws_manager.connect(websocket, user_id)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket, user_id)

# -------- Background: escalate appeals --------
async def escalation_worker():
    while True:
        try:
            now = datetime.now(timezone.utc)
            late = await db.appeals.find({
                "status": "pending", "escalated": False,
                "qa_deadline": {"$lt": now.isoformat()},
            }).to_list(100)
            for a in late:
                await db.appeals.update_one({"id": a["id"]}, {"$set": {"escalated": True, "escalated_at": now.isoformat()}})
                # Notify supervisor of agent
                agent = await db.users.find_one({"id": a["agent_id"]})
                if agent and agent.get("supervisor_id"):
                    await push_notification(agent["supervisor_id"], "appeal", "Escalated Appeal",
                                            f"Appeal from {agent['name']} escalated (QA delayed).", f"/appeals/{a['id']}")
        except Exception as e:
            logger.error(f"escalation worker error: {e}")
        await asyncio.sleep(60)

# -------- Seed Data --------
async def seed():
    if await db.users.count_documents({}) > 0:
        return
    logger.info("Seeding demo data...")
    now = datetime.now(timezone.utc)

    def make_user(email, name, role, supervisor_id=None, pwd="Pass@1234"):
        return {
            "id": str(uuid.uuid4()),
            "email": email.lower(),
            "password_hash": hash_password(pwd),
            "name": name,
            "role": role,
            "supervisor_id": supervisor_id,
            "frozen": False,
            "language": "ar",
            "created_at": now.isoformat(),
        }

    it_admin = make_user(os.environ["ADMIN_EMAIL"], "IT Admin", "it", pwd=os.environ["ADMIN_PASSWORD"])
    mgmt = make_user("manager@company.com", "سارة المنصور", "management")
    qa1 = make_user("qa1@company.com", "ليلى الحربي", "qa")
    sup1 = make_user("supervisor1@company.com", "أحمد العتيبي", "supervisor")
    sup2 = make_user("supervisor2@company.com", "خالد الزهراني", "supervisor")
    agent1 = make_user("agent1@company.com", "محمد الشمري", "agent", supervisor_id=sup1["id"])
    agent2 = make_user("agent2@company.com", "نورة القحطاني", "agent", supervisor_id=sup1["id"])
    agent3 = make_user("agent3@company.com", "عبدالله الدوسري", "agent", supervisor_id=sup2["id"])
    agent4 = make_user("agent4@company.com", "هند الغامدي", "agent", supervisor_id=sup2["id"])

    users = [it_admin, mgmt, qa1, sup1, sup2, agent1, agent2, agent3, agent4]
    await db.users.insert_many(users)

    # Evaluations (2 months for each agent) with weights + notes per criterion
    weights = {"welcome": 15, "tone": 20, "accuracy": 30, "procedures": 20, "closing": 15}
    notes_per_crit = {
        "welcome": "نص الترحيب المعتمد", "tone": "نبرة هادئة واحترافية",
        "accuracy": "دقة المعلومة المقدمة", "procedures": "اتباع الإجراءات", "closing": "ختام مهني",
    }
    for ag in [agent1, agent2, agent3, agent4]:
        for month_off, base in [("2025-12", 80), ("2026-01", 85)]:
            scores = {"welcome": base + 5, "tone": base + 3, "accuracy": base, "procedures": base + 2, "closing": base + 4}
            for k in scores:
                scores[k] = min(100, max(40, scores[k] + (5 if ag["id"] == agent2["id"] else -3)))
            criteria = {
                k: {"score": scores[k], "weight": weights[k], "notes": notes_per_crit[k]}
                for k in scores
            }
            total = compute_weighted_total(criteria)
            await db.evaluations.insert_one({
                "id": str(uuid.uuid4()),
                "agent_id": ag["id"], "agent_name": ag["name"],
                "qa_id": qa1["id"], "qa_name": qa1["name"],
                "month": month_off, "criteria": criteria, "total": total,
                "notes": "تقييم شهري شامل لأداء المكالمات.",
                "created_at": now.isoformat(),
            })

    # Sample violations (no recordings - text only, marked seed)
    # We seed without binary recordings; recording_path empty allowed only for seed - frontend won't try download.
    samples = [
        (agent1, qa1, "qa", "failed", "عدم اتباع نص الترحيب المعتمد للمكالمات.", "high"),
        (agent3, qa1, "qa", "failed", "تقديم معلومة غير دقيقة للعميل بخصوص سياسة الاسترداد.", "high"),
        (agent1, sup1, "supervisor", "needs_improvement", "تحسين نبرة الصوت أثناء التعامل مع شكوى العميل.", "medium"),
        (agent4, sup2, "supervisor", "successful", "ملاحظة توجيهية: استخدام عبارة الإغلاق بشكل أفضل.", "low"),
    ]
    # Add one pending-review sample to demo the workflow lock
    pending_id = str(uuid.uuid4())
    await db.violations.insert_one({
        "id": pending_id,
        "agent_id": agent2["id"], "agent_name": agent2["name"],
        "source": "qa", "source_user_id": qa1["id"], "source_user_name": qa1["name"],
        "call_status": "failed", "call_date": "2026-01-20",
        "description": "تأخر في فتح أمر الخدمة بعد انتهاء المكالمة.", "severity": "medium",
        "recording_path": "", "recording_filename": "seed-no-recording.mp3", "recording_content_type": "audio/mpeg",
        "status": "under_review",
        "supervisor_reviewed": False,
        "supervisor_review_at": None,
        "supervisor_decision": None,
        "appeal_deadline": (now + timedelta(hours=48)).isoformat(),
        "created_at": now.isoformat(),
        "is_seed": True,
    })
    for ag, src_user, src, status, desc, sev in samples:
        vid = str(uuid.uuid4())
        is_supervised = src == "supervisor"
        await db.violations.insert_one({
            "id": vid,
            "agent_id": ag["id"], "agent_name": ag["name"],
            "source": src, "source_user_id": src_user["id"], "source_user_name": src_user["name"],
            "call_status": status, "call_date": "2026-01-15", "description": desc, "severity": sev,
            "recording_path": "", "recording_filename": "seed-no-recording.mp3",
            "recording_content_type": "audio/mpeg",
            # For demo: QA-source seed violations are already reviewed and APPROVED by supervisor with a comment below
            "status": "open",
            "supervisor_reviewed": True,
            "supervisor_review_at": now.isoformat(),
            "supervisor_decision": "approved",
            "appeal_deadline": (now + timedelta(hours=48)).isoformat(),
            "created_at": now.isoformat(),
            "is_seed": True,
        })
        if not is_supervised:
            # Add the seeded supervisor coaching comment
            sup_id = ag.get("supervisor_id")
            if sup_id:
                sup_user = await db.users.find_one({"id": sup_id})
                if sup_user:
                    await db.comments.insert_one({
                        "id": str(uuid.uuid4()), "violation_id": vid,
                        "user_id": sup_id, "user_name": sup_user["name"], "user_role": "supervisor",
                        "text": "تمت المراجعة. يرجى الاطلاع على بنك المعرفة للتطوير.",
                        "is_coaching": True, "is_review": True,
                        "created_at": now.isoformat(),
                    })

    # Knowledge base
    kb_items = [
        ("نص الترحيب المعتمد", "ابدأ كل مكالمة بـ: «أهلاً بك، أنا [الاسم] من خدمة العملاء، كيف أستطيع مساعدتك؟»", "ترحيب"),
        ("نبرة الصوت", "حافظ على نبرة هادئة وواثقة، وتجنب رفع الصوت حتى في المكالمات الصعبة.", "نبرة الصوت"),
        ("دقة المعلومات", "تحقق دائماً من السياسات في النظام قبل تقديم أي معلومة للعميل.", "دقة المعلومة"),
        ("الإجراءات", "وثّق كل خطوة في النظام أثناء المكالمة لتجنب الأخطاء.", "الإجراءات"),
        ("إنهاء المكالمة", "اختم المكالمة بـ: «هل هناك شيء آخر يمكنني مساعدتك به؟ شكراً لاتصالك.»", "إنهاء المكالمة"),
    ]
    for title, content, cat in kb_items:
        await db.knowledge.insert_one({
            "id": str(uuid.uuid4()), "title": title, "content": content, "category": cat,
            "author_id": qa1["id"], "author_name": qa1["name"], "created_at": now.isoformat(),
        })

    logger.info("Seed complete.")

    # Write test creds
    creds_path = Path("/app/memory/test_credentials.md")
    creds_path.parent.mkdir(parents=True, exist_ok=True)
    creds_path.write_text(
        "# QA Portal Test Credentials\n\n"
        f"- IT Admin: `{it_admin['email']}` / `{os.environ['ADMIN_PASSWORD']}`\n"
        f"- Management: `{mgmt['email']}` / `Pass@1234`\n"
        f"- QA: `{qa1['email']}` / `Pass@1234`\n"
        f"- Supervisor 1: `{sup1['email']}` / `Pass@1234`\n"
        f"- Supervisor 2: `{sup2['email']}` / `Pass@1234`\n"
        f"- Agent 1: `{agent1['email']}` / `Pass@1234`\n"
        f"- Agent 2: `{agent2['email']}` / `Pass@1234`\n"
        f"- Agent 3: `{agent3['email']}` / `Pass@1234`\n"
        f"- Agent 4: `{agent4['email']}` / `Pass@1234`\n"
    )

@app.on_event("startup")
async def on_startup():
    await db.users.create_index("email", unique=True)
    await db.violations.create_index("agent_id")
    await db.evaluations.create_index("agent_id")
    await db.notifications.create_index([("user_id", 1), ("created_at", -1)])
    init_storage()
    await seed()
    asyncio.create_task(escalation_worker())

@app.on_event("shutdown")
async def on_shutdown():
    client.close()

# Health
@api_router.get("/")
async def root():
    return {"service": "qa-portal", "ok": True}

app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)
