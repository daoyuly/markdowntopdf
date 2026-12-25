from pydantic_settings import BaseSettings
from pydantic import Field


class Settings(BaseSettings):
    """应用配置类"""

    # 应用基本信息
    app_name: str = "Markdown转PDF API"
    app_version: str = "1.0.0"
    debug: bool = False

    # 数据库配置
    database_url: str = "sqlite:///./markdown_to_pdf.db"
    sql_echo: bool = False

    # JWT配置
    secret_key: str = "your-secret-key-change-in-production"
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 30

    # 安全配置
    bcrypt_rounds: int = 12

    # 文件上传配置
    max_file_size: int = 10 * 1024 * 1024  # 10MB
    allowed_file_types: list[str] = Field(default_factory=lambda: [".md", ".txt"])

    # 加密分享快照（留空时从数据库目录推断）
    share_dir: str = ""
    share_storage_limit: int = 2 * 1024 * 1024 * 1024

    # 会员配置
    free_user_document_limit: int = 5
    free_user_conversion_limit: int = 10

    # CORS配置
    cors_origins: list[str] = Field(
        default_factory=lambda: [
            "http://localhost:3000",
            "http://localhost:5173",
            "http://127.0.0.1:3000",
            "http://127.0.0.1:5173",
        ]
    )

    class Config:
        env_file = ".env"
        case_sensitive = False


# 创建全局配置实例
settings = Settings()
