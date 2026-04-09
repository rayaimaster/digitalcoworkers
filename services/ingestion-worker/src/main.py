"""EntClaw Ingestion Worker — FastAPI KB ingestion service."""
import hashlib
import os
import re
from datetime import datetime, timezone
from typing import Optional
from contextlib import asynccontextmanager

import asyncpg
from fastapi import FastAPI, BackgroundTasks
from pydantic import BaseModel
from tenacity import retry, stop_after_attempt, wait_exponential

DATABASE_URL     = os.environ.get("DATABASE_URL", "postgresql://localhost:5432/entclaw")
AZURE_OPENAI_KEY = os.environ.get("AZURE_OPENAI_KEY", "")
AZURE_OPENAI_ENDPOINT = os.environ.get("AZURE_OPENAI_ENDPOINT", "")
AZURE_EMBED_DEPLOYMENT = os.environ.get("AZURE_EMBED_DEPLOYMENT", "text-embedding-3-large")
EMBED_BATCH  = 32
CHUNK_SIZE   = 500
CHUNK_OVERLAP = 100

pool: asyncpg.Pool

@asynccontextmanager
async def lifespan(app: FastAPI):
    global pool
    pool = await asyncpg.create_pool(DATABASE_URL, min_size=2, max_size=10)
    yield
    await pool.close()

app = FastAPI(title="EntClaw Ingestion Worker", lifespan=lifespan)

def normalize_text(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()

def parse_datetime(value) -> Optional[datetime]:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value
    raw = str(value).strip()
    if not raw:
        return None
    try:
        return datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return None

def calculate_freshness(source_updated_at: Optional[datetime]) -> float:
    if source_updated_at is None:
        return 0.65
    reference = source_updated_at if source_updated_at.tzinfo else source_updated_at.replace(tzinfo=timezone.utc)
    age_days = max((datetime.now(timezone.utc) - reference).days, 0)
    return round(max(0.1, min(1.0, 1 - (age_days / 365))), 3)

def chunk_text(text: str) -> list[str]:
    normalized = normalize_text(text)
    if not normalized:
        return []
    words = normalized.split(" ")
    step = max(CHUNK_SIZE - CHUNK_OVERLAP, 1)
    chunks = []
    for start in range(0, len(words), step):
        chunk_words = words[start:start + CHUNK_SIZE]
        if not chunk_words:
            break
        chunks.append(" ".join(chunk_words))
        if start + CHUNK_SIZE >= len(words):
            break
    return chunks

@retry(stop=stop_after_attempt(3), wait=wait_exponential(multiplier=1, min=2, max=10))
async def embed_texts(texts: list[str]) -> list[list[float]]:
    if not AZURE_OPENAI_KEY:
        # Stub for development
        import random
        return [[random.random() for _ in range(1536)] for _ in texts]
    import httpx
    async with httpx.AsyncClient(timeout=60) as client:
        resp = await client.post(
            f"{AZURE_OPENAI_ENDPOINT}openai/deployments/{AZURE_EMBED_DEPLOYMENT}/embeddings?api-version=2024-06-01",
            headers={"api-key": AZURE_OPENAI_KEY, "Content-Type": "application/json"},
            json={"input": texts},
        )
    resp.raise_for_status()
    return [item["embedding"] for item in resp.json()["data"]]

async def embed_many(texts: list[str]) -> list[list[float]]:
    if not texts:
        return []
    embeddings: list[list[float]] = []
    for offset in range(0, len(texts), EMBED_BATCH):
        embeddings.extend(await embed_texts(texts[offset:offset + EMBED_BATCH]))
    return embeddings

async def set_embedding_if_available(conn, table_name: str, record_id: str, embedding: list[float]):
    try:
        vector_literal = "[" + ",".join(str(float(x)) for x in embedding) + "]"
        await conn.execute(f"UPDATE {table_name} SET embedding = $1::vector WHERE id = $2", vector_literal, record_id)
        return
    except Exception:
        try:
            await conn.execute(f"UPDATE {table_name} SET embedding = $1 WHERE id = $2", embedding, record_id)
        except Exception:
            pass

async def store_article(tenant_id, source_id, source_type, title, content, url, embedding, source_updated_at, freshness_score, conn):
    stable_hash = hashlib.sha1(title.encode("utf-8")).hexdigest()[:12]
    article_id = f"{source_id}-{stable_hash}"
    await conn.execute("""
        INSERT INTO kb_articles (
            id, tenant_id, source_id, source, source_url, title, content,
            freshness_score, ingested_at, source_updated_at
        )
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW(),$9)
        ON CONFLICT (id) DO UPDATE SET
            source = EXCLUDED.source,
            source_url = EXCLUDED.source_url,
            title = EXCLUDED.title,
            content = EXCLUDED.content,
            freshness_score = EXCLUDED.freshness_score,
            ingested_at = NOW(),
            source_updated_at = EXCLUDED.source_updated_at
    """, article_id, tenant_id, source_id, source_type, url, title, content[:10000], freshness_score, source_updated_at)
    await set_embedding_if_available(conn, "kb_articles", article_id, embedding)
    return article_id

async def store_chunks(tenant_id, article_id, chunks, embeddings, freshness_score, conn):
    await conn.execute("DELETE FROM kb_chunks WHERE article_id = $1", article_id)
    for index, (chunk, embedding) in enumerate(zip(chunks, embeddings)):
        chunk_id = f"{article_id}-chunk-{index:04d}"
        await conn.execute("""
            INSERT INTO kb_chunks (
                id, tenant_id, article_id, chunk_index, content,
                keyword_score, vector_score, freshness_score, created_at
            )
            VALUES ($1,$2,$3,$4,$5,0,0,$6,NOW())
        """, chunk_id, tenant_id, article_id, index, chunk, freshness_score)
        await set_embedding_if_available(conn, "kb_chunks", chunk_id, embedding)

async def run_ingestion(source_id, tenant_id, source_type, config):
    from .connectors.confluence import ConfluenceConnector
    from .connectors.sharepoint import SharePointConnector
    connector = {"confluence": ConfluenceConnector, "sharepoint": SharePointConnector}.get(source_type)
    if not connector:
        raise ValueError(f"Unknown source type: {source_type}")
    conn = await pool.acquire()
    try:
        await conn.execute("UPDATE kb_sources SET status='running' WHERE id=$1", source_id)
        c = connector(config, tenant_id)
        count = 0
        buffer = []
        async for page in c.fetch_pages():
            buffer.append(page)
            if len(buffer) >= EMBED_BATCH:
                texts = [p["content"][:8000] for p in buffer]
                vecs = await embed_many(texts)
                for page, vec in zip(buffer, vecs):
                    source_updated_at = parse_datetime(page.get("updated_at"))
                    freshness_score = calculate_freshness(source_updated_at)
                    article_id = await store_article(
                        tenant_id,
                        source_id,
                        source_type,
                        page["title"],
                        page["content"],
                        page.get("url"),
                        vec,
                        source_updated_at,
                        freshness_score,
                        conn,
                    )
                    chunks = chunk_text(page["content"])
                    chunk_embeddings = await embed_many(chunks)
                    await store_chunks(tenant_id, article_id, chunks, chunk_embeddings, freshness_score, conn)
                    count += 1
                buffer = []
        if buffer:
            texts = [p["content"][:8000] for p in buffer]
            vecs = await embed_many(texts)
            for page, vec in zip(buffer, vecs):
                source_updated_at = parse_datetime(page.get("updated_at"))
                freshness_score = calculate_freshness(source_updated_at)
                article_id = await store_article(
                    tenant_id,
                    source_id,
                    source_type,
                    page["title"],
                    page["content"],
                    page.get("url"),
                    vec,
                    source_updated_at,
                    freshness_score,
                    conn,
                )
                chunks = chunk_text(page["content"])
                chunk_embeddings = await embed_many(chunks)
                await store_chunks(tenant_id, article_id, chunks, chunk_embeddings, freshness_score, conn)
                count += 1
        await conn.execute("UPDATE kb_sources SET status='active', last_sync_at=NOW() WHERE id=$1", source_id)
    except Exception as e:
        await conn.execute("UPDATE kb_sources SET status='error' WHERE id=$1", source_id)
        raise e
    finally:
        await pool.release(conn)

class CreateSourceRequest(BaseModel):
    source_type: str
    tenant_id: str
    connection_config: dict
    sync_schedule: Optional[str] = None

@app.post("/sources")
async def create_source(body: CreateSourceRequest):
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "INSERT INTO kb_sources(tenant_id,source_type,connection_config,sync_schedule,status) VALUES($1,$2,$3,$4,'active') RETURNING id",
            body.tenant_id, body.source_type, body.connection_config, body.sync_schedule
        )
        return {"id": row["id"]}

@app.get("/sources")
async def list_sources(tenant_id: str):
    async with pool.acquire() as conn:
        rows = await conn.fetch("SELECT * FROM kb_sources WHERE tenant_id=$1 ORDER BY created_at DESC", tenant_id)
        return {"items": [dict(r) for r in rows]}

@app.delete("/sources/{source_id}")
async def delete_source(source_id: str, tenant_id: str):
    async with pool.acquire() as conn:
        await conn.execute("DELETE FROM kb_sources WHERE id=$1 AND tenant_id=$2", source_id, tenant_id)
        return {"deleted": True}

@app.post("/sources/{source_id}/ingest")
async def trigger_ingest(source_id: str, background: BackgroundTasks):
    background.add_task(run_task, source_id)
    return {"status": "queued"}

async def run_task(source_id: str):
    async with pool.acquire() as conn:
        source = await conn.fetchrow("SELECT * FROM kb_sources WHERE id=$1", source_id)
        if source:
            await run_ingestion(source_id, source["tenant_id"], source["source_type"], dict(source["connection_config"]))

@app.get("/health")
async def health():
    return {"status": "ok", "service": "ingestion-worker"}
