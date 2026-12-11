import os, re, hashlib, secrets, datetime as dt, hmac, json, urllib.request, urllib.error, uuid, logging
from pathlib import Path
from fastapi import FastAPI, Depends, HTTPException, Request, Query, Header
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer
from pydantic import BaseModel, field_validator
from sqlalchemy import create_engine, Column, Integer, String, ForeignKey, Date, DateTime, Float, Text, func, inspect, text
from sqlalchemy.orm import declarative_base, sessionmaker, relationship, Session
import jwt
from dotenv import load_dotenv
from email.message import EmailMessage
import smtplib

env_path = Path(__file__).resolve().parent / ".env"
load_dotenv(dotenv_path=env_path)

SECRET = os.getenv("JWT_SECRET", "dev")
DATABASE_URL = os.getenv("DATABASE_URL")
if not DATABASE_URL:
    raise RuntimeError(f"DATABASE_URL is missing. Make sure .env exists at {env_path}")

engine = create_engine(DATABASE_URL)
SessionLocal = sessionmaker(bind=engine)
Base = declarative_base()

class Role(Base):
    __tablename__ = "user_roles"
    id = Column(Integer, primary_key=True); code = Column(String, unique=True); name_ar = Column(String)
class Service(Base):
    __tablename__ = "services"
    id = Column(Integer, primary_key=True); code = Column(String, unique=True); name_ar = Column(String)
class UserService(Base):
    __tablename__ = "user_services"
    user_id = Column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    service_id = Column(ForeignKey("services.id"), primary_key=True)
    subscribed_at = Column(DateTime(timezone=True), server_default=func.now())
class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True); full_name = Column(String); phone = Column(String, unique=True)
    governorate = Column(String); role_id = Column(ForeignKey("user_roles.id")); voice = Column(String)
    email = Column(String, nullable=True, index=True)
    password_hash = Column(String); created_at = Column(DateTime(timezone=True), server_default=func.now())
    role = relationship(Role); services = relationship(Service, secondary="user_services")
    subscription = relationship("UserSubscription", back_populates="user", uselist=False, cascade="all, delete-orphan")

class UserSubscription(Base):
    __tablename__ = "user_subscriptions"
    id = Column(Integer, primary_key=True)
    user_id = Column(ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    plan = Column(String, nullable=False, default="trial")
    status = Column(String, nullable=False, default="trialing")
    starts_at = Column(DateTime(timezone=True), nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    user = relationship("User", back_populates="subscription")

class SubscriptionPayment(Base):
    __tablename__ = "subscription_payments"
    id = Column(Integer, primary_key=True)
    user_id = Column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    order_ref = Column(String, unique=True, nullable=False, index=True)
    paymob_order_id = Column(String, unique=True, nullable=True, index=True)
    plan = Column(String, nullable=False)
    amount_cents = Column(Integer, nullable=False)
    status = Column(String, nullable=False, default="pending")
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

class SubscriptionRequest(Base):
    __tablename__ = "subscription_requests"
    id = Column(Integer, primary_key=True)
    user_id = Column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    email = Column(String, nullable=False)
    plan = Column(String, nullable=False)
    status = Column(String, nullable=False, default="pending", index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    reviewed_at = Column(DateTime(timezone=True), nullable=True)

class SupportMessage(Base):
    __tablename__ = "support_messages"
    id = Column(Integer, primary_key=True)
    user_id = Column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    message = Column(Text, nullable=False)
    admin_reply = Column(Text, nullable=True)
    replied_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

class DiseaseDiagnosis(Base):
    __tablename__ = "disease_diagnoses"
    diagnosis_id = Column(Integer, primary_key=True)
    user_id = Column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    crop_name = Column(String(120))
    image_path = Column(Text, nullable=False)
    predicted_class = Column(String(120), nullable=False)
    arabic_disease_name = Column(String(200), nullable=False)
    confidence_score = Column(Float, nullable=False)
    diagnosis_status = Column(String(20), nullable=False)
    diagnosis_date = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    treatment_reference = Column(Text, nullable=False, default="[]")

class IrrigationFarm(Base):
    __tablename__ = "irrigation_farms"
    farm_id = Column(Integer, primary_key=True)
    user_id = Column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    farm_name = Column(String(100), nullable=False, default="أرضي")
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    area_feddan = Column(Float, nullable=False)
    crop_type = Column(String(30), nullable=False, default="rice")
    rice_variety = Column(String(100), nullable=False, default="غير محدد")
    planting_date = Column(Date, nullable=False)
    season_days = Column(Integer, nullable=False, default=150)
    irrigation_system = Column(String(40), nullable=False, default="flood")
    soil_texture = Column(String(20), nullable=False, default="unknown")
    efficiency_pct = Column(Float, nullable=False, default=60.0)
    percolation_mm_day = Column(Float, nullable=True)
    land_preparation_mm = Column(Float, nullable=False, default=200.0)
    establishment_water_mm = Column(Float, nullable=False, default=100.0)
    current_water_depth_mm = Column(Float, nullable=False, default=50.0)
    target_water_depth_mm = Column(Float, nullable=False, default=50.0)
    minimum_water_depth_mm = Column(Float, nullable=False, default=20.0)
    pump_flow_m3_h = Column(Float, nullable=True)
    max_daily_delivery_m3 = Column(Float, nullable=True)
    available_water_m3_week = Column(Float, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

class IrrigationRun(Base):
    __tablename__ = "irrigation_runs"
    run_id = Column(Integer, primary_key=True)
    farm_id = Column(ForeignKey("irrigation_farms.farm_id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    computed_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False, index=True)
    input_json = Column(Text, nullable=False)
    result_json = Column(Text, nullable=False)

class IrrigationRecord(Base):
    __tablename__ = "irrigation_records"
    record_id = Column(Integer, primary_key=True)
    farm_id = Column(ForeignKey("irrigation_farms.farm_id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    applied_at = Column(Date, nullable=False, index=True)
    water_m3 = Column(Float, nullable=False)
    depth_mm = Column(Float, nullable=False)
    note = Column(Text, nullable=False, default="")
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

ROLES = {"farmer":"فلاح","engineer":"مهندس زراعي","researcher":"باحث زراعي","customer":"عميل","driver":"سائق","trader":"تاجر","other":"أخرى"}
SERVICES = {"disease":"أمراض النباتات","irrigation":"الري الذكي","market":"السوق الزراعي"}

def seed():
    Base.metadata.create_all(engine)
    if "email" not in {column["name"] for column in inspect(engine).get_columns("users")}:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE users ADD COLUMN email VARCHAR"))
    support_columns = {column["name"] for column in inspect(engine).get_columns("support_messages")}
    with engine.begin() as connection:
        if "admin_reply" not in support_columns:
            connection.execute(text("ALTER TABLE support_messages ADD COLUMN admin_reply TEXT"))
        if "replied_at" not in support_columns:
            connection.execute(text("ALTER TABLE support_messages ADD COLUMN replied_at TIMESTAMP WITH TIME ZONE"))
    with SessionLocal() as s:
        for c, n in ROLES.items():
            if not s.query(Role).filter_by(code=c).first(): s.add(Role(code=c, name_ar=n))
        for c, n in SERVICES.items():
            if not s.query(Service).filter_by(code=c).first(): s.add(Service(code=c, name_ar=n))
        s.commit()
seed()
logger = logging.getLogger(__name__)

def hash_pw(pw, salt=None):
    salt = salt or secrets.token_hex(16)
    return salt + "$" + hashlib.pbkdf2_hmac("sha256", pw.encode(), salt.encode(), 200_000).hex()
def check_pw(pw, stored):
    return secrets.compare_digest(hash_pw(pw, stored.split("$")[0]), stored)
def db():
    s = SessionLocal()
    try: yield s
    finally: s.close()
def token(uid):
    return jwt.encode({"sub": str(uid), "exp": dt.datetime.utcnow() + dt.timedelta(days=7)}, SECRET, "HS256")
def utcnow():
    return dt.datetime.now(dt.timezone.utc)

def ensure_subscription(u: User, s: Session):
    if u.subscription is None:
        now = utcnow()
        u.subscription = UserSubscription(plan="trial", status="trialing", starts_at=now,
                                          expires_at=now + dt.timedelta(days=7))
        s.add(u); s.commit(); s.refresh(u)
    sub = u.subscription
    if sub.status in ("trialing", "active") and sub.expires_at <= utcnow():
        sub.status = "expired"
        s.commit()
    return sub

def current_user(cred=Depends(HTTPBearer()), s: Session = Depends(db)):
    try: uid = int(jwt.decode(cred.credentials, SECRET, ["HS256"])["sub"])
    except Exception: raise HTTPException(401, "الجلسة انتهت، سجّل دخولك تاني")
    u = s.get(User, uid)
    if not u: raise HTTPException(401, "المستخدم غير موجود")
    ensure_subscription(u, s)
    return u

def active_user(u: User = Depends(current_user), s: Session = Depends(db)):
    sub = ensure_subscription(u, s)
    if sub.status not in ("trialing", "active"):
        raise HTTPException(402, "انتهت فترة الاشتراك. اختاري خطة لمتابعة استخدام خدمات المنصة.")
    return u

def out(u):
    sub = u.subscription
    now = utcnow()
    sub_status = sub.status if sub else "trialing"
    sub_expires = sub.expires_at if sub else now + dt.timedelta(days=7)
    if sub_status in ("trialing", "active") and sub_expires <= now:
        sub_status = "expired"
    return {"id": u.id, "full_name": u.full_name, "phone": u.phone, "email": u.email, "governorate": u.governorate,
            "role": u.role.code, "role_ar": u.role.name_ar, "voice": u.voice,
            "services": [x.code for x in u.services], "created_at": u.created_at,
            "subscription": {"plan": sub.plan if sub else "trial", "status": sub_status,
                             "starts_at": sub.starts_at.isoformat() if sub else now.isoformat(),
                             "expires_at": sub_expires.isoformat()}}

class RegisterIn(BaseModel):
    full_name: str; phone: str; governorate: str; role: str; password: str; services: list[str]; email: str; voice: str = 'male'
    @field_validator("full_name")
    def _n(cls, v):
        if len(v.strip()) < 3: raise ValueError("اكتب الاسم بالكامل")
        return v.strip()
    @field_validator("phone")
    def _p(cls, v):
        if not re.fullmatch(r"01[0125]\d{8}", v): raise ValueError("رقم الموبايل غير صحيح")
        return v
    @field_validator("password")
    def _w(cls, v):
        if len(v) < 8: raise ValueError("كلمة المرور لازم تكون ٨ حروف على الأقل")
        return v
    @field_validator("email")
    @classmethod
    def valid_email(cls, value):
        value = value.strip().lower()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
            raise ValueError("اكتبي بريدًا إلكترونيًا صحيحًا")
        return value
class SupportMessageIn(BaseModel):
    message: str
    @field_validator("message")
    @classmethod
    def valid_message(cls, value):
        value = value.strip()
        if len(value) < 5 or len(value) > 3000:
            raise ValueError("اكتبي رسالتك (من ٥ إلى ٣٠٠٠ حرف)")
        return value
class SupportReplyIn(BaseModel):
    message: str
    @field_validator("message")
    @classmethod
    def valid_reply(cls, value):
        value = value.strip()
        if len(value) < 2 or len(value) > 3000:
            raise ValueError("اكتبي ردًا من حرفين إلى ٣٠٠٠ حرف")
        return value
class LoginIn(BaseModel): phone: str; password: str
class SubIn(BaseModel): services: list[str]
class SubscriptionRequestIn(BaseModel):
    plan: str
    email: str
    @field_validator("plan")
    @classmethod
    def valid_plan(cls, value):
        if value not in ("monthly", "annual"):
            raise ValueError("اختاري الخطة الشهرية أو السنوية")
        return value
    @field_validator("email")
    @classmethod
    def valid_email(cls, value):
        value = value.strip().lower()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
            raise ValueError("اكتبي بريدًا إلكترونيًا صحيحًا")
        return value
class CheckoutIn(BaseModel):
    plan: str
    email: str
    street: str
    city: str
    @field_validator("plan")
    @classmethod
    def valid_plan(cls, value):
        if value not in ("monthly", "annual"):
            raise ValueError("اختاري الاشتراك الشهري أو السنوي")
        return value
    @field_validator("street", "city")
    @classmethod
    def nonempty_billing(cls, value):
        if len(value.strip()) < 2:
            raise ValueError("اكتبي بيانات الفاتورة المطلوبة")
        return value.strip()
    @field_validator("email")
    @classmethod
    def valid_email(cls, value):
        value = value.strip()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
            raise ValueError("اكتبي بريدًا إلكترونيًا صحيحًا")
        return value

# This app does not configure OpenTelemetry. Disable FastAPI's automatic
# telemetry hooks so globally installed OpenTelemetry providers cannot break
# every request when their API version differs from FastAPI's expectations.
app = FastAPI(
    title="Zeraatuk Azka API",
    telemetry={"tracing": False, "metrics": False, "logs": False},
)
app.add_middleware(CORSMiddleware, allow_origins=os.getenv("CORS_ORIGINS", "*").split(","),
                   allow_methods=["*"], allow_headers=["*"])

@app.post("/api/auth/register", status_code=201)
def register(d: RegisterIn, s: Session = Depends(db)):
    if s.query(User).filter_by(phone=d.phone).first(): raise HTTPException(409, "رقم الموبايل ده مسجل قبل كده")
    if s.query(User).filter(func.lower(User.email) == d.email).first(): raise HTTPException(409, "البريد الإلكتروني ده مسجل قبل كده")
    role = s.query(Role).filter_by(code=d.role).first()
    svcs = s.query(Service).filter(Service.code.in_(d.services)).all()
    if not role or d.voice not in ("male", "female"): raise HTTPException(422, "بيانات غير صحيحة")
    if not svcs: raise HTTPException(422, "اختار خدمة واحدة على الأقل")
    u = User(full_name=d.full_name, phone=d.phone, email=d.email, governorate=d.governorate, role=role, voice=d.voice,
             password_hash=hash_pw(d.password), services=svcs)
    now = utcnow()
    u.subscription = UserSubscription(plan="trial", status="trialing", starts_at=now,
                                      expires_at=now + dt.timedelta(days=7))
    s.add(u); s.commit(); s.refresh(u)
    marketplace = None
    if "market" in d.services:
        marketplace = provision_marketplace_account(d)
    return {"token": token(u.id), "user": out(u), "marketplace_account": marketplace}

def provision_marketplace_account(d: RegisterIn) -> dict:
    base_url = os.getenv("AGRISMART_API_URL", "http://127.0.0.1:5174").strip().rstrip("/")
    secret = os.getenv("AGRISMART_PROVISION_KEY", "")
    local_url = base_url.startswith("http://127.0.0.1") or base_url.startswith("http://localhost")
    if not base_url or (not secret and not local_url):
        logger.warning("Marketplace account provisioning is not configured")
        return {"status": "not_configured"}
    if not base_url.startswith("https://") and not base_url.startswith("http://127.0.0.1") and not base_url.startswith("http://localhost"):
        logger.error("Marketplace provisioning URL must use HTTPS")
        return {"status": "unavailable"}
    role = "customer" if d.role == "customer" else "driver" if d.role == "driver" else "farmer"
    payload = json.dumps({
        "name": d.full_name, "email": d.email, "phone": d.phone,
        "password": d.password, "role": role,
    }).encode()
    request = urllib.request.Request(
        f"{base_url}/api/auth/provision", data=payload, method="POST",
        headers={"Content-Type": "application/json", **({"X-Platform-Provision-Key": secret} if secret else {})},
    )
    try:
        with urllib.request.urlopen(request, timeout=8) as response:
            result = json.loads(response.read().decode("utf-8"))
            return {"status": "created" if result.get("created") else "exists"}
    except Exception:
        logger.exception("Could not provision marketplace account")
        return {"status": "unavailable"}

def send_admin_subscription_email(request_row: SubscriptionRequest, user: User) -> bool:
    recipient = os.getenv("ADMIN_EMAIL", "").strip()
    host = os.getenv("SMTP_HOST", "").strip()
    username = os.getenv("SMTP_USER", "").strip()
    password = os.getenv("SMTP_PASSWORD", "")
    if not all((recipient, host, username, password)):
        return False
    message = EmailMessage()
    message["Subject"] = f"طلب اشتراك جديد - {user.full_name}"
    message["From"] = os.getenv("SMTP_FROM", username)
    message["To"] = recipient
    message.set_content(
        f"وصل طلب اشتراك جديد في منصة زراعتك أذكى.\n"
        f"الاسم: {user.full_name}\nرقم التليفون: {user.phone}\n"
        f"البريد الإلكتروني المسجل: {user.email}\nبريد التواصل للطلب: {request_row.email}\n"
        f"الخطة: {'شهري' if request_row.plan == 'monthly' else 'سنوي'}\n"
        f"رقم الطلب: {request_row.id}\n\nراجعي الطلب من لوحة الأدمن: "
        f"{os.getenv('FRONTEND_URL', 'http://localhost:5173').rstrip('/')}/?admin=subscriptions"
    )
    port = int(os.getenv("SMTP_PORT", "587"))
    with smtplib.SMTP(host, port, timeout=15) as smtp:
        smtp.starttls()
        smtp.login(username, password)
        smtp.send_message(message)
    return True

def send_admin_support_email(row: SupportMessage, user: User) -> bool:
    recipient = os.getenv("ADMIN_EMAIL", "").strip()
    host = os.getenv("SMTP_HOST", "").strip()
    username = os.getenv("SMTP_USER", "").strip()
    password = os.getenv("SMTP_PASSWORD", "")
    if not all((recipient, host, username, password)):
        return False
    message = EmailMessage()
    message["Subject"] = f"رسالة دعم جديدة - {user.full_name}"
    message["From"] = os.getenv("SMTP_FROM", username)
    message["To"] = recipient
    message.set_content(
        f"وصلت رسالة جديدة للدعم في منصة زراعتك أذكى.\n"
        f"الاسم: {user.full_name}\nرقم التليفون: {user.phone}\nالبريد الإلكتروني: {user.email}\n\n"
        f"الرسالة:\n{row.message}\n\nرقم الرسالة: {row.id}\n"
        f"لوحة متابعة الدعم: {os.getenv('FRONTEND_URL', 'http://localhost:5173').rstrip('/')}/?admin=support"
    )
    with smtplib.SMTP(host, int(os.getenv("SMTP_PORT", "587")), timeout=15) as smtp:
        smtp.starttls()
        smtp.login(username, password)
        smtp.send_message(message)
    return True

def send_support_reply_email(row: SupportMessage, user: User) -> bool:
    host = os.getenv("SMTP_HOST", "").strip()
    username = os.getenv("SMTP_USER", "").strip()
    password = os.getenv("SMTP_PASSWORD", "")
    if not all((user.email, host, username, password)):
        return False
    message = EmailMessage()
    message["Subject"] = "رد فريق الدعم - زراعتك أذكى"
    message["From"] = os.getenv("SMTP_FROM", username)
    message["To"] = user.email
    message.set_content(f"أهلاً {user.full_name}،\n\nرد فريق الدعم على رسالتك:\n{row.admin_reply}\n\nرسالتك الأصلية:\n{row.message}")
    with smtplib.SMTP(host, int(os.getenv("SMTP_PORT", "587")), timeout=15) as smtp:
        smtp.starttls()
        smtp.login(username, password)
        smtp.send_message(message)
    return True

@app.post("/api/support/messages", status_code=201)
def create_support_message(d: SupportMessageIn, u: User = Depends(current_user), s: Session = Depends(db)):
    row = SupportMessage(user_id=u.id, message=d.message)
    s.add(row); s.commit(); s.refresh(row)
    try:
        email_sent = send_admin_support_email(row, u)
    except Exception:
        logger.exception("Could not send support email")
        email_sent = False
    return {"id": row.id, "message": row.message, "created_at": row.created_at.isoformat(), "email_sent": email_sent}

@app.get("/api/support/messages")
def get_my_support_messages(u: User = Depends(current_user), s: Session = Depends(db)):
    rows = s.query(SupportMessage).filter_by(user_id=u.id).order_by(SupportMessage.created_at.asc()).limit(100).all()
    messages = []
    for row in rows:
        messages.append({"id": f"{row.id}-user", "message": row.message,
                         "created_at": row.created_at.isoformat(), "from_support": False})
        if row.admin_reply:
            messages.append({"id": f"{row.id}-reply", "message": row.admin_reply,
                             "created_at": row.replied_at.isoformat(), "from_support": True})
    return messages

def admin_access(x_admin_key: str | None = Header(default=None, alias="X-Admin-Key")):
    expected = os.getenv("ADMIN_API_KEY", "").strip()
    if not expected:
        raise HTTPException(503, "لم يتم إعداد مفتاح لوحة الأدمن على الخادم.")
    if not x_admin_key or not secrets.compare_digest(x_admin_key, expected):
        raise HTTPException(403, "مفتاح الأدمن غير صحيح.")

@app.get("/api/admin/support/messages", dependencies=[Depends(admin_access)])
def list_support_messages(s: Session = Depends(db)):
    rows = s.query(SupportMessage).order_by(SupportMessage.created_at.desc()).limit(200).all()
    return [{"id": row.id, "full_name": user.full_name, "phone": user.phone,
             "email": user.email, "message": row.message, "admin_reply": row.admin_reply,
             "created_at": row.created_at.isoformat()}
            for row in rows if (user := s.get(User, row.user_id)) is not None]

@app.post("/api/admin/support/messages/{message_id}/reply", dependencies=[Depends(admin_access)])
def reply_to_support_message(message_id: int, d: SupportReplyIn, s: Session = Depends(db)):
    row = s.get(SupportMessage, message_id)
    if not row:
        raise HTTPException(404, "رسالة الدعم غير موجودة.")
    user = s.get(User, row.user_id)
    row.admin_reply, row.replied_at = d.message, utcnow()
    s.commit(); s.refresh(row)
    try:
        email_sent = send_support_reply_email(row, user)
    except Exception:
        logger.exception("Could not send support reply email")
        email_sent = False
    return {"id": row.id, "admin_reply": row.admin_reply, "replied_at": row.replied_at.isoformat(), "email_sent": email_sent}

@app.post("/api/subscription/requests", status_code=201)
def request_subscription(d: SubscriptionRequestIn, u: User = Depends(current_user), s: Session = Depends(db)):
    u.email = d.email
    row = s.query(SubscriptionRequest).filter_by(user_id=u.id, status="pending").first()
    if row:
        row.email, row.plan, row.created_at = d.email, d.plan, utcnow()
    else:
        row = SubscriptionRequest(user_id=u.id, email=d.email, plan=d.plan, status="pending")
        s.add(row)
    s.commit(); s.refresh(row)
    try:
        email_sent = send_admin_subscription_email(row, u)
    except Exception:
        logger.exception("Could not send subscription request email")
        email_sent = False
    return {"request_id": row.id, "status": row.status, "email_sent": email_sent}

@app.get("/api/admin/subscription/requests", dependencies=[Depends(admin_access)])
def list_subscription_requests(s: Session = Depends(db)):
    rows = s.query(SubscriptionRequest).order_by(SubscriptionRequest.created_at.desc()).all()
    return [{"id": row.id, "user_id": row.user_id, "full_name": user.full_name,
             "phone": user.phone, "email": row.email, "plan": row.plan,
             "status": row.status, "created_at": row.created_at.isoformat()}
            for row in rows if (user := s.get(User, row.user_id)) is not None]

@app.post("/api/admin/subscription/requests/{request_id}/activate", dependencies=[Depends(admin_access)])
def activate_subscription_request(request_id: int, s: Session = Depends(db)):
    row = s.get(SubscriptionRequest, request_id)
    if not row:
        raise HTTPException(404, "طلب الاشتراك غير موجود.")
    if row.status == "approved":
        raise HTTPException(409, "تم تفعيل هذا الطلب مسبقًا.")
    user = s.get(User, row.user_id)
    now = utcnow()
    days = 30 if row.plan == "monthly" else 365
    subscription = s.query(UserSubscription).filter_by(user_id=user.id).first()
    if not subscription:
        subscription = UserSubscription(user_id=user.id, plan=row.plan, status="active", starts_at=now,
                                        expires_at=now + dt.timedelta(days=days))
        s.add(subscription)
    else:
        subscription.plan, subscription.status = row.plan, "active"
        subscription.starts_at, subscription.expires_at = now, now + dt.timedelta(days=days)
    row.status, row.reviewed_at = "approved", now
    s.commit()
    return {"request_id": row.id, "status": row.status, "expires_at": subscription.expires_at.isoformat()}

@app.post("/api/auth/login")
def login(d: LoginIn, s: Session = Depends(db)):
    u = s.query(User).filter_by(phone=d.phone).first()
    if not u or not check_pw(d.password, u.password_hash): raise HTTPException(401, "الرقم أو كلمة المرور غلط")
    ensure_subscription(u, s)
    marketplace = None
    if u.email and any(service.code == "market" for service in u.services):
        marketplace = provision_marketplace_account(RegisterIn(
            full_name=u.full_name, phone=u.phone, email=u.email,
            governorate=u.governorate, role=u.role.code, password=d.password,
            services=["market"], voice=u.voice or "male",
        ))
    return {"token": token(u.id), "user": out(u), "marketplace_account": marketplace}

@app.get("/api/me")
def me(u: User = Depends(current_user)): return out(u)

@app.post("/api/me/services")
def add_services(d: SubIn, u: User = Depends(active_user), s: Session = Depends(db)):
    have = {x.code for x in u.services}
    for x in s.query(Service).filter(Service.code.in_(d.services)).all():
        if x.code not in have: u.services.append(x)
    s.commit(); s.refresh(u); return out(u)

@app.delete("/api/me/services/{code}")
def remove_service(code: str, u: User = Depends(active_user), s: Session = Depends(db)):
    u.services = [x for x in u.services if x.code != code]
    s.commit(); s.refresh(u); return out(u)

@app.get("/api/services")
def services(s: Session = Depends(db)): return [{"code": x.code, "name_ar": x.name_ar} for x in s.query(Service)]

@app.post("/api/subscription/checkout")
def create_subscription_checkout(d: CheckoutIn, u: User = Depends(current_user), s: Session = Depends(db)):
    sub = ensure_subscription(u, s)
    if sub.status in ("trialing", "active") and sub.expires_at > utcnow():
        # Keep the existing entitlement while the member completes the next payment.
        pass
    secret_key = os.getenv("PAYMOB_SECRET_KEY", "").strip()
    public_key = os.getenv("PAYMOB_PUBLIC_KEY", "").strip()
    integration_id = os.getenv("PAYMOB_INTEGRATION_ID", "").strip()
    public_api_url = os.getenv("PUBLIC_API_URL", "").rstrip("/")
    if not all((secret_key, public_key, integration_id, public_api_url)):
        raise HTTPException(503, "الدفع لم يُفعّل بعد. يلزم إعداد حساب بوابة الدفع ومفاتيح Sandbox ورابط Webhook عام آمن.")
    if not public_api_url.startswith("https://"):
        raise HTTPException(503, "رابط Webhook للدفع يجب أن يكون HTTPS عامًا.")
    try:
        payment_method_id = int(integration_id)
    except ValueError:
        raise HTTPException(503, "رقم تكامل البطاقة في إعدادات بوابة الدفع غير صحيح.")

    plans = {"monthly": (10000, "اشتراك زراعتك أذكى الشهري"), "annual": (96000, "اشتراك زراعتك أذكى السنوي")}
    amount_cents, item_name = plans[d.plan]
    order_ref = uuid.uuid4().hex
    payment = SubscriptionPayment(user_id=u.id, order_ref=order_ref, plan=d.plan,
                                  amount_cents=amount_cents, status="pending")
    s.add(payment); s.commit(); s.refresh(payment)
    name_parts = u.full_name.strip().split()
    first_name = name_parts[0]
    last_name = " ".join(name_parts[1:]) or first_name
    body = {
        "amount": amount_cents,
        "currency": "EGP",
        "payment_methods": [payment_method_id],
        "items": [{"name": item_name, "amount": amount_cents, "description": item_name, "quantity": 1}],
        "billing_data": {
            "first_name": first_name, "last_name": last_name, "email": d.email,
            "phone_number": "+2" + u.phone, "street": d.street, "building": "1",
            "floor": "1", "apartment": "1", "city": d.city,
            "state": u.governorate, "country": "EG", "postal_code": "NA",
        },
        "special_reference": order_ref,
        "expiration": 3600,
        "notification_url": public_api_url + "/api/subscription/paymob/webhook",
        "redirection_url": os.getenv("FRONTEND_URL", "http://localhost:5173").rstrip("/") + "/?payment=complete",
        "extras": {"order_ref": order_ref, "user_id": u.id, "plan": d.plan},
    }
    req = urllib.request.Request(
        os.getenv("PAYMOB_API_URL", "https://accept.paymob.com/v1/intention/"),
        data=json.dumps(body).encode("utf-8"),
        headers={"Authorization": "Token " + secret_key, "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=25) as response:
            intention = json.loads(response.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, ValueError) as exc:
        payment.status = "failed"; s.commit()
        raise HTTPException(502, "تعذر إنشاء جلسة الدفع لدى البوابة. راجعي إعدادات Sandbox وحاولي مرة أخرى.") from exc
    client_secret = intention.get("client_secret")
    provider_order_id = intention.get("intention_order_id")
    if not client_secret or not provider_order_id:
        payment.status = "failed"; s.commit()
        raise HTTPException(502, "بوابة الدفع لم تُرجع بيانات جلسة صالحة.")
    payment.paymob_order_id = str(provider_order_id)
    s.commit()
    checkout_base = os.getenv("PAYMOB_CHECKOUT_URL", "https://eg.checkout.paymob.com/")
    from urllib.parse import urlencode
    checkout_url = checkout_base.rstrip("/") + "/?" + urlencode({"publicKey": public_key, "clientSecret": client_secret})
    return {"checkout_url": checkout_url, "order_ref": order_ref}

@app.post("/api/subscription/paymob/webhook")
async def paymob_webhook(request: Request, hmac_value: str | None = Query(default=None, alias="hmac"), s: Session = Depends(db)):
    secret = os.getenv("PAYMOB_HMAC_SECRET", "").strip()
    if not secret:
        raise HTTPException(503, "إعداد HMAC لبوابة الدفع غير مكتمل.")
    payload = await request.json()
    obj = payload.get("obj", {})
    source = obj.get("source_data") or {}
    order = obj.get("order") or {}
    values = [
        obj.get("amount_cents"), obj.get("created_at"), obj.get("currency"), obj.get("error_occured"),
        obj.get("has_parent_transaction"), obj.get("id"), obj.get("integration_id"), obj.get("is_3d_secure"),
        obj.get("is_auth"), obj.get("is_capture"), obj.get("is_refunded"), obj.get("is_standalone_payment"),
        obj.get("is_voided"), order.get("id"), obj.get("owner"), obj.get("pending"), source.get("pan"),
        source.get("sub_type"), source.get("type"), obj.get("success"),
    ]
    if any(value is None for value in values) or not hmac_value:
        raise HTTPException(400, "بيانات إشعار الدفع غير مكتملة.")
    signed_text = "".join(str(value).lower() if isinstance(value, bool) else str(value) for value in values)
    expected_hmac = hmac.new(secret.encode(), signed_text.encode(), hashlib.sha512).hexdigest()
    if not secrets.compare_digest(expected_hmac, hmac_value.lower()):
        raise HTTPException(401, "توقيع إشعار الدفع غير صحيح.")
    payment = s.query(SubscriptionPayment).filter_by(paymob_order_id=str(order.get("id"))).first()
    if not payment:
        raise HTTPException(404, "طلب الدفع غير موجود.")
    if int(obj.get("amount_cents")) != payment.amount_cents or obj.get("currency") != "EGP":
        raise HTTPException(400, "قيمة الدفع لا تطابق الطلب.")
    if payment.status == "paid":
        return {"received": True}
    if obj.get("success") is True and obj.get("pending") is False and not obj.get("error_occured"):
        now = utcnow()
        days = 30 if payment.plan == "monthly" else 365
        subscription = s.query(UserSubscription).filter_by(user_id=payment.user_id).first()
        if not subscription:
            subscription = UserSubscription(user_id=payment.user_id, plan=payment.plan, status="active",
                                            starts_at=now, expires_at=now + dt.timedelta(days=days))
            s.add(subscription)
        else:
            subscription.plan = payment.plan
            subscription.status = "active"
            subscription.starts_at = now
            subscription.expires_at = now + dt.timedelta(days=days)
        payment.status = "paid"
        s.commit()
    elif obj.get("success") is False or obj.get("error_occured"):
        payment.status = "failed"; s.commit()
    return {"received": True}

# The model is loaded on the first prediction request, so ordinary account and
# service endpoints remain usable even before the ML runtime is initialized.
_disease_predictor = None
UPLOAD_DIR = Path(__file__).resolve().parent / "uploads"

def get_disease_predictor():
    global _disease_predictor
    if _disease_predictor is None:
        from disease_module.predictor import PlantDiseasePredictor
        _disease_predictor = PlantDiseasePredictor()
    return _disease_predictor

from disease_module.routes import create_router as create_disease_router

app.include_router(
    create_disease_router(db, active_user, DiseaseDiagnosis, get_disease_predictor, UPLOAD_DIR)
)

from irrigation.routes import create_irrigation_router

app.include_router(create_irrigation_router(db, active_user, IrrigationFarm, IrrigationRun, IrrigationRecord))

