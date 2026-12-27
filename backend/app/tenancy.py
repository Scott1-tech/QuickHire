"""Which company the current work belongs to.

Every request and every background job acts for exactly one company. The id lives
in a context variable, so it follows the work into the tasks it starts, and
``app.db`` adds it to every query by itself. Code that forgets to choose a company
gets an error, never someone else's data.
"""
from contextlib import contextmanager
from contextvars import ContextVar

from . import config

# The company that runs this server. Settings in the server's environment
# (RINGCENTRAL_*, TWILIO_*, lead secrets...) belong to it and to nobody else.
HOME = "home"

_company: ContextVar[str | None] = ContextVar("company", default=None)
_connections: ContextVar[dict] = ContextVar("connections", default={})
_card: ContextVar[tuple[str, str]] = ContextVar("card", default=("", ""))  # (name, contact email)


class NoCompany(RuntimeError):
    """Company data was touched without saying whose."""


def current() -> str:
    org = _company.get()
    if not org:
        raise NoCompany("No company is selected for this work")
    return org


def current_or_none() -> str | None:
    return _company.get()


def is_home() -> bool:
    return _company.get() == HOME


def connection_values() -> dict:
    return _connections.get()


def company_name() -> str:
    """How the company signs its emails and texts."""
    return _card.get()[0] or config.COMPANY_NAME


def contact_email() -> str:
    """Where drivers' replies go. Never another company's mailbox."""
    return _card.get()[1] or (config.SUPPORT_CONTACT if is_home() else "")


def enter(org_id: str, connections: dict | None = None, name: str = "", contact: str = "") -> None:
    """Act for a company until the end of this request or task."""
    _company.set(org_id)
    _connections.set(connections or {})
    _card.set((name, contact))


@contextmanager
def acting_as(org_id: str, connections: dict | None = None, name: str = "", contact: str = ""):
    a, b, c = _company.set(org_id), _connections.set(connections or {}), _card.set((name, contact))
    try:
        yield
    finally:
        _company.reset(a)
        _connections.reset(b)
        _card.reset(c)
