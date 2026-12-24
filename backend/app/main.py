from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .config import get_settings
from .routers import agent, chat, code, docs, tasks, workflows


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="Beacon Workspace API", version="0.2.0")

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "database": settings.firestore_database_id}

    app.include_router(workflows.router)
    app.include_router(workflows.ws_router)
    app.include_router(tasks.router)
    app.include_router(code.router)
    app.include_router(agent.router)
    app.include_router(chat.router)
    app.include_router(chat.ws_router)
    app.include_router(docs.router)

    static_dir: Path = settings.static_dir
    assets_dir = static_dir / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    pdf_dir = static_dir / "kumi-pdf"
    if pdf_dir.is_dir():
        app.mount("/kumi-pdf", StaticFiles(directory=pdf_dir), name="kumi-pdf")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str) -> FileResponse:
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found.")
        candidate = (static_dir / full_path).resolve()
        if full_path and candidate.is_file() and static_dir.resolve() in candidate.parents:
            return FileResponse(candidate)
        index_html = static_dir / "index.html"
        if index_html.is_file():
            return FileResponse(index_html)
        raise HTTPException(status_code=404, detail="Frontend bundle not built.")

    return app


app = create_app()
