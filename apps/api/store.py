"""Persistencia de la demo local de Kairos: agenda, propuestas pendientes e historial.

Módulo síncrono sobre SQLAlchemy 2 Core. Funciona con SQLite (archivo o memoria) y
con PostgreSQL. No hay autenticación: es un backend de demo.

Modelo
------
- ``kairos_state``: una sola fila (id=1) con la agenda vigente y su ``revision``.
- ``kairos_proposals``: solo propuestas pendientes. Al decidirse o invalidarse se
  borran; su copia íntegra queda en el historial cuando hay decisión.
- ``kairos_history``: decisiones (aprobación o rechazo), con la propuesta íntegra.

Concurrencia
------------
Toda operación abre una transacción y bloquea primero la fila de estado:
``BEGIN IMMEDIATE`` en SQLite y ``SELECT ... FOR UPDATE`` / ``FOR SHARE`` en
PostgreSQL. Así las escrituras quedan serializadas, el CAS sobre ``revision`` no
tiene carreras y ``get()`` devuelve una foto coherente.

Invariante: toda propuesta pendiente es de la revisión vigente. ``propose`` solo
acepta la revisión vigente, aprobar borra las pendientes de esa revisión y
``reset`` las borra todas.
"""

from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import (
    JSON,
    Column,
    Integer,
    MetaData,
    String,
    Table,
    Text,
    create_engine,
    delete,
    event,
    insert,
    select,
    update,
)
from sqlalchemy.engine import Connection, Engine, make_url
from sqlalchemy.exc import IntegrityError
from sqlalchemy.pool import StaticPool

__all__ = ["MAX_REASON", "Conflict", "Store"]

MAX_REASON = 2000
_RESERVED = ("id", "revision", "at")
_STATE_ID = 1

_metadata = MetaData()

_state = Table(
    "kairos_state",
    _metadata,
    Column("id", Integer, primary_key=True, autoincrement=False),
    Column("revision", Integer, nullable=False),
    Column("agenda", JSON, nullable=False),
)

_proposals = Table(
    "kairos_proposals",
    _metadata,
    Column("seq", Integer, primary_key=True, autoincrement=True),
    Column("id", String(32), nullable=False, unique=True),
    Column("revision", Integer, nullable=False, index=True),
    Column("at", String(40), nullable=False),
    Column("payload", JSON, nullable=False),
)

_history = Table(
    "kairos_history",
    _metadata,
    Column("seq", Integer, primary_key=True, autoincrement=True),
    Column("id", String(32), nullable=False),
    Column("at", String(40), nullable=False),
    Column("title", Text, nullable=False),
    Column("choice", Integer, nullable=True),
    Column("reason", Text, nullable=False),
    Column("revision", Integer, nullable=False),
    Column("proposal", JSON, nullable=False),
)


class Conflict(Exception):
    """Revisión obsoleta, o propuesta inexistente o ya decidida."""


def _now() -> str:
    """Hora UTC ISO 8601 con milisegundos y sufijo Z. Los tests pueden parchearla."""
    stamp = datetime.now(UTC).isoformat(timespec="milliseconds")
    return stamp.replace("+00:00", "Z")


def _json_copy(value: Any, what: str) -> Any:
    """Copia profunda vía JSON estricto: valida que se pueda guardar y desacopla al llamante."""
    try:
        return json.loads(json.dumps(value, allow_nan=False))
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{what} no es JSON válido: {exc}") from exc


def _is_int(value: Any) -> bool:
    return type(value) is int  # excluye bool


def _clean_payload(payload: Any) -> dict:
    if not isinstance(payload, dict):
        raise TypeError("payload debe ser un dict")
    clash = [key for key in _RESERVED if key in payload]
    if clash:
        raise ValueError(f"payload no puede llevar las claves reservadas {clash}")
    title = payload.get("title")
    if not isinstance(title, str) or not title.strip():
        raise ValueError("payload.title debe ser un texto no vacío")
    options = payload.get("options")
    if not isinstance(options, list) or not options:
        raise ValueError("payload.options debe ser una lista no vacía")
    for index, option in enumerate(options):
        if not isinstance(option, dict) or not isinstance(option.get("agenda"), dict):
            raise TypeError(f"payload.options[{index}] debe ser un dict con agenda: dict")
    return _json_copy(payload, "payload")


def _clean_reason(reason: Any) -> str:
    if not isinstance(reason, str) or not reason.strip():
        raise ValueError("reason debe ser un texto no vacío")
    reason = reason.strip()
    if len(reason) > MAX_REASON:
        raise ValueError(f"reason supera {MAX_REASON} caracteres")
    return reason


def _make_engine(url: str) -> Engine:
    parsed = make_url(url)
    if parsed.get_backend_name() != "sqlite":
        return create_engine(url, pool_pre_ping=True)

    kwargs: dict[str, Any] = {"connect_args": {"check_same_thread": False, "timeout": 30}}
    if parsed.database in (None, "", ":memory:"):
        # Una sola conexión compartida; si no, cada conexión vería una base vacía.
        kwargs["poolclass"] = StaticPool
    engine = create_engine(url, **kwargs)

    # pysqlite abre transacciones a su manera; las abrimos nosotros con
    # BEGIN IMMEDIATE para tomar el bloqueo de escritura desde el principio.
    @event.listens_for(engine, "connect")
    def _on_connect(dbapi_connection, _record):  # pragma: no cover - trivial
        dbapi_connection.isolation_level = None

    @event.listens_for(engine, "begin")
    def _on_begin(connection):  # pragma: no cover - trivial
        connection.exec_driver_sql("BEGIN IMMEDIATE")

    return engine


def _proposal_from_row(row: Any) -> dict:
    return {"id": row.id, "revision": row.revision, "at": row.at, **row.payload}


class Store:
    """Persistencia transaccional de agenda, propuestas e historial."""

    def __init__(self, url: str, initial: dict) -> None:
        if not isinstance(initial, dict):
            raise TypeError("initial debe ser un dict")
        self._initial = _json_copy(initial, "initial")
        self._engine = _make_engine(url)
        _metadata.create_all(self._engine)
        try:
            with self._engine.begin() as conn:
                exists = conn.execute(select(_state.c.id).where(_state.c.id == _STATE_ID)).first()
                if exists is None:
                    conn.execute(
                        insert(_state).values(id=_STATE_ID, revision=0, agenda=self._initial)
                    )
        except IntegrityError:
            pass  # otro proceso la creó a la vez; vale la suya

    def close(self) -> None:
        self._engine.dispose()

    # -- lectura ---------------------------------------------------------

    def get(self) -> dict:
        with self._engine.begin() as conn:
            return self._snapshot(conn)

    # -- escritura -------------------------------------------------------

    def propose(self, revision: int, payload: dict) -> dict:
        if not _is_int(revision):
            raise ValueError("revision debe ser un int")
        clean = _clean_payload(payload)
        with self._engine.begin() as conn:
            current = self._lock(conn)
            if revision != current:
                raise Conflict(f"revisión obsoleta: {revision}, vigente {current}")
            proposal_id = uuid.uuid4().hex
            at = _now()
            conn.execute(
                insert(_proposals).values(id=proposal_id, revision=current, at=at, payload=clean)
            )
        return {"id": proposal_id, "revision": current, "at": at, **clean}

    def decide(self, id: str, choice: int | None, reason: str) -> dict:
        reason = _clean_reason(reason)
        if choice is not None and not _is_int(choice):
            raise ValueError("choice debe ser un int o None")
        if not isinstance(id, str):
            raise Conflict(f"propuesta inexistente: {id!r}")
        with self._engine.begin() as conn:
            current = self._lock(conn)
            row = conn.execute(select(_proposals).where(_proposals.c.id == id)).one_or_none()
            if row is None:
                raise Conflict(f"propuesta inexistente o ya decidida: {id!r}")
            if row.revision != current:
                raise Conflict(f"propuesta de la revisión {row.revision}, vigente {current}")
            proposal = _proposal_from_row(row)
            options = proposal["options"]
            if choice is not None and not 0 <= choice < len(options):
                raise ValueError(f"choice fuera de rango: {choice} con {len(options)} opciones")

            if choice is None:
                new_revision = current
                conn.execute(delete(_proposals).where(_proposals.c.id == id))
            else:
                new_revision = current + 1
                result = conn.execute(
                    update(_state)
                    .where(_state.c.id == _STATE_ID, _state.c.revision == current)
                    .values(agenda=options[choice]["agenda"], revision=new_revision)
                )
                if result.rowcount != 1:
                    raise Conflict("la agenda cambió durante la decisión")
                # La aprobada y sus hermanas de la misma revisión dejan de estar pendientes.
                conn.execute(delete(_proposals).where(_proposals.c.revision == current))

            conn.execute(
                insert(_history).values(
                    id=proposal["id"],
                    at=_now(),
                    title=proposal["title"],
                    choice=choice,
                    reason=reason,
                    revision=new_revision,
                    proposal=proposal,
                )
            )
            return self._snapshot(conn)

    def reset(self) -> dict:
        with self._engine.begin() as conn:
            current = self._lock(conn)
            conn.execute(delete(_proposals))
            conn.execute(delete(_history))
            conn.execute(
                update(_state)
                .where(_state.c.id == _STATE_ID)
                .values(agenda=self._initial, revision=current + 1)
            )
            return self._snapshot(conn)

    # -- internos --------------------------------------------------------

    def _lock(self, conn: Connection) -> int:
        """Bloquea la fila de estado para escribir y devuelve la revisión vigente."""
        return conn.execute(
            select(_state.c.revision).where(_state.c.id == _STATE_ID).with_for_update()
        ).scalar_one()

    def _snapshot(self, conn: Connection) -> dict:
        state = conn.execute(
            select(_state.c.revision, _state.c.agenda)
            .where(_state.c.id == _STATE_ID)
            .with_for_update(read=True)
        ).one()
        pending = [
            _proposal_from_row(row)
            for row in conn.execute(select(_proposals).order_by(_proposals.c.seq.asc()))
        ]
        history = [
            {
                "id": row.id,
                "at": row.at,
                "title": row.title,
                "choice": row.choice,
                "reason": row.reason,
                "revision": row.revision,
                "proposal": row.proposal,
            }
            for row in conn.execute(select(_history).order_by(_history.c.seq.desc()))
        ]
        return {
            "revision": state.revision,
            "agenda": state.agenda,
            "pending": pending,
            "history": history,
        }
