from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from contextlib import asynccontextmanager
import uvicorn
import os

from app.config import settings
from app.api import auth, users, documents, stats, shares
from db.database import create_tables

@asynccontextmanager
async def lifespan(app: FastAPI):
    """应用生命周期管理"""
    # 启动时创建数据库表
    create_tables()
    async with shares.share_lifespan(app):
        yield
    # 关闭时的清理工作
    pass

# 创建FastAPI应用
app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description="Markdown转PDF API服务",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan
)

# 配置静态文件服务
static_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), "static")
if os.path.exists(static_dir):
    app.mount("/static", StaticFiles(directory=static_dir), name="static")

# 配置模板
templates_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), "templates")
if os.path.exists(templates_dir):
    templates = Jinja2Templates(directory=templates_dir)
else:
    templates = None

# 配置CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 注册路由
app.include_router(auth.router, prefix="/api")
app.include_router(users.router, prefix="/api")
app.include_router(documents.router, prefix="/api")
app.include_router(stats.router, prefix="/api")
app.include_router(shares.router, prefix="/api")

# 根路径 - 提供HTML页面
@app.get("/", response_class=HTMLResponse)
async def root(request: Request):
    """根路径 - 提供HTML页面"""
    return templates.TemplateResponse("tpl_demo.html", {
        "request": request,
        "title": "模板演示页面",
        "message": "这是一个使用 Jinja2 模板引擎渲染的页面！",
        "settings": settings.app_version
    })
    # return HTMLResponse(content=html_content)


@app.get("/static-demo", response_class=HTMLResponse)
async def static_demo(request: Request):
    return HTMLResponse(content=open("static/demo.html", "r").read())

@app.get("/index", response_class=HTMLResponse)
async def index(request: Request):
    return HTMLResponse(content=open("static/index.html", "r").read())

# 健康检查
@app.get("/health")
async def health_check():
    """健康检查"""
    return {
        "status": "healthy",
        "service": settings.app_name,
        "version": settings.app_version
    }

# 模板演示页面
@app.get("/template-demo", response_class=HTMLResponse)
async def template_demo(request: Request):
    """模板演示页面"""
    if templates is None:
        return HTMLResponse(content="<h1>模板目录不存在</h1>")

    return templates.TemplateResponse("base.html", {
        "request": request,
        "title": "模板演示页面",
        "message": "这是一个使用 Jinja2 模板引擎渲染的页面！"
    })

# 全局异常处理
@app.exception_handler(HTTPException)
async def http_exception_handler(request, exc):
    """HTTP异常处理"""
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "error": exc.detail,
            "status_code": exc.status_code
        }
    )

@app.exception_handler(Exception)
async def general_exception_handler(request, exc):
    """通用异常处理"""
    return JSONResponse(
        status_code=500,
        content={
            "error": "内部服务器错误",
            "detail": str(exc) if settings.debug else "请稍后重试"
        }
    )

if __name__ == "__main__":
    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=8000,
        reload=settings.debug,
        log_level="info"
    )
