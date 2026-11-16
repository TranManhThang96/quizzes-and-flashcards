"""Runner sinh nội dung chạy trong process api, bầu chọn bằng advisory lock."""

import asyncio
import contextlib
import logging

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
)

from app.clock import utcnow
from app.config import Settings
from app.embeddings import Embeddings
from app.generation import GenerationError, run_job
from app.jobs import claim_next, finish, heartbeat, reclaim_stale
from app.llm import JsonLlm
from app.models import GenerationJob

log = logging.getLogger(__name__)


class GenerationRunner:
    """Chủ sở hữu advisory lock và vòng lặp claim job của instance này."""

    def __init__(
        self,
        *,
        engine: AsyncEngine,
        sessionmaker: async_sessionmaker[AsyncSession],
        settings: Settings,
        llm: JsonLlm,
        embedder: Embeddings | None,
    ) -> None:
        self._engine = engine
        self._sessionmaker = sessionmaker
        self._settings = settings
        self._llm = llm
        self._embedder = embedder
        self._task: asyncio.Task[None] | None = None
        self._stop = asyncio.Event()
        self._lock_connection: AsyncConnection | None = None

    @property
    def running(self) -> bool:
        return self._task is not None and not self._task.done()

    async def start(self) -> bool:
        connection = await self._engine.connect()
        locked = await connection.scalar(
            select(func.pg_try_advisory_lock(self._settings.runner_lock_key))
        )
        if not locked:
            await connection.close()
            return False
        self._lock_connection = connection
        self._stop.clear()
        self._task = asyncio.create_task(self._loop(), name="generation-runner")
        return True

    async def stop(self) -> None:
        self._stop.set()
        if self._task is not None:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
            self._task = None
        if self._lock_connection is not None:
            with contextlib.suppress(Exception):
                await self._lock_connection.execute(
                    text("select pg_advisory_unlock(:key)"),
                    {"key": self._settings.runner_lock_key},
                )
            await self._lock_connection.close()
            self._lock_connection = None

    async def _loop(self) -> None:
        while not self._stop.is_set():
            try:
                did_work = await self.run_once()
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001 - một job lỗi không được giết runner
                log.exception("Generation runner iteration failed")
                did_work = False
            if not did_work:
                with contextlib.suppress(asyncio.TimeoutError):
                    await asyncio.wait_for(
                        self._stop.wait(),
                        timeout=self._settings.worker_poll_seconds,
                    )

    async def run_once(self) -> bool:
        async with self._sessionmaker() as session:
            await reclaim_stale(
                session,
                now=utcnow,
                stale_seconds=self._settings.worker_stale_seconds,
                max_attempts=self._settings.worker_max_attempts,
            )
            job = await claim_next(session, now=utcnow)
        if job is None:
            return False

        job_id = job.id
        beat = asyncio.create_task(self._heartbeat(job_id))
        try:
            async with self._sessionmaker() as session:
                stored = await session.get(GenerationJob, job_id)
                if stored is None:
                    return False
                result = await run_job(
                    session,
                    stored,
                    llm=self._llm,
                    embedder=self._embedder,
                    settings=self._settings,
                    now=utcnow,
                )
            async with self._sessionmaker() as session:
                await finish(
                    session, job_id, status="succeeded", result=result, now=utcnow
                )
        except GenerationError as exc:
            async with self._sessionmaker() as session:
                await finish(
                    session, job_id, status="failed", error=str(exc), now=utcnow
                )
        except Exception as exc:  # noqa: BLE001 - ghi lý do rồi để runner tiếp tục
            log.exception("Job %s failed", job_id)
            async with self._sessionmaker() as session:
                await finish(
                    session, job_id, status="failed", error=str(exc), now=utcnow
                )
        finally:
            beat.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await beat
        return True

    async def _heartbeat(self, job_id: int) -> None:
        while True:
            await asyncio.sleep(self._settings.worker_heartbeat_seconds)
            async with self._sessionmaker() as session:
                if not await heartbeat(session, job_id, now=utcnow):
                    return
