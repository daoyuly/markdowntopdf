from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from typing import Dict, List, Set

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from db.database import get_db
from db.models import SiteEvent
from db.schemas import (
    SiteDailyStats,
    SiteEventCreate,
    SiteStatsCounts,
    SiteStatsSummary,
    SiteTopPage,
)

router = APIRouter(prefix="/stats", tags=["站点统计"])

# 站点统计按中国标准时间（UTC+8）切分自然日
LOCAL_TZ = timezone(timedelta(hours=8))
MAX_TOP_PAGES = 10


def _local_date(value: datetime) -> date:
    """Convert a stored (naive UTC) datetime to its local (UTC+8) date."""
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(LOCAL_TZ).date()


def _count_events(db: Session, event_type: str) -> int:
    return int(
        db.query(func.count(SiteEvent.id))
        .filter(SiteEvent.event_type == event_type)
        .scalar()
        or 0
    )


@router.post("/events", status_code=status.HTTP_201_CREATED)
async def collect_event(payload: SiteEventCreate, db: Session = Depends(get_db)):
    """Collect one anonymous site analytics event (page view / export / new doc)."""
    path = (payload.path or "/").strip() or "/"
    if not path.startswith("/") or "\n" in path or "\r" in path:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="无效的页面路径",
        )

    visitor_id = payload.visitor_id.strip()
    if len(visitor_id) < 8:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="无效的访客标识",
        )

    db.add(
        SiteEvent(
            event_type=payload.event,
            path=path,
            visitor_id=visitor_id,
        )
    )
    db.commit()
    return {"ok": True}


@router.get("/summary", response_model=SiteStatsSummary)
async def get_summary(
    days: int = Query(30, ge=1, le=365, description="统计最近多少天（含今天）"),
    db: Session = Depends(get_db),
):
    """Return aggregate site statistics. No visitor identifiers are exposed."""
    now_utc = datetime.now(timezone.utc)
    today_local = now_utc.astimezone(LOCAL_TZ).date()
    start_local = today_local - timedelta(days=days - 1)
    start_utc = datetime.combine(start_local, time.min, tzinfo=LOCAL_TZ).astimezone(
        timezone.utc
    ).replace(tzinfo=None)

    rows = (
        db.query(
            SiteEvent.event_type,
            SiteEvent.path,
            SiteEvent.visitor_id,
            SiteEvent.created_at,
        )
        .filter(SiteEvent.created_at >= start_utc)
        .all()
    )

    daily: Dict[str, Dict[str, int]] = {}
    for offset in range(days):
        day_key = (start_local + timedelta(days=offset)).isoformat()
        daily[day_key] = {
            "views": 0,
            "visitors": 0,
            "pdf_exports": 0,
            "new_documents": 0,
        }

    daily_visitors: Dict[str, Set[str]] = defaultdict(set)
    top_pages: Dict[str, int] = defaultdict(int)

    for event_type, path, visitor_id, created_at in rows:
        if created_at is None:
            continue
        day_key = _local_date(created_at).isoformat()
        bucket = daily.get(day_key)
        if bucket is None:
            continue

        if event_type == "page_view":
            bucket["views"] += 1
            daily_visitors[day_key].add(visitor_id)
            top_pages[path or "/"] += 1
        elif event_type == "pdf_export":
            bucket["pdf_exports"] += 1
        elif event_type == "new_document":
            bucket["new_documents"] += 1

    for day_key, visitors in daily_visitors.items():
        daily[day_key]["visitors"] = len(visitors)

    daily_rows: List[SiteDailyStats] = [
        SiteDailyStats(date=day_key, **counts)
        for day_key, counts in sorted(daily.items())
    ]

    total_visitors = int(
        db.query(func.count(func.distinct(SiteEvent.visitor_id)))
        .filter(SiteEvent.event_type == "page_view")
        .scalar()
        or 0
    )
    totals = SiteStatsCounts(
        views=_count_events(db, "page_view"),
        visitors=total_visitors,
        pdf_exports=_count_events(db, "pdf_export"),
        new_documents=_count_events(db, "new_document"),
    )

    today_counts = daily[today_local.isoformat()]
    today = SiteStatsCounts(
        views=today_counts["views"],
        visitors=today_counts["visitors"],
        pdf_exports=today_counts["pdf_exports"],
        new_documents=today_counts["new_documents"],
    )

    top_page_rows = [
        SiteTopPage(path=path, views=views)
        for path, views in sorted(
            top_pages.items(), key=lambda item: (-item[1], item[0])
        )[:MAX_TOP_PAGES]
    ]

    return SiteStatsSummary(
        generated_at=now_utc,
        days=days,
        timezone="UTC+8",
        totals=totals,
        today=today,
        daily=daily_rows,
        top_pages=top_page_rows,
    )
