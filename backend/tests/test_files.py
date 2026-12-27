"""File decode/save + the path-traversal guard in resolve_file (regression)."""
import asyncio
import os

import app.config as cfg
from app.db import init_db
from tests.conftest import as_home
from app.files import decode_and_save, read_file, resolve_file


def _use_uploads(tmp_path, monkeypatch):
    base = tmp_path / "uploads"
    base.mkdir()
    monkeypatch.setattr(cfg, "UPLOAD_DIR", str(base))
    return base


def test_resolve_file_blocks_sibling_directory(tmp_path, monkeypatch):
    base = _use_uploads(tmp_path, monkeypatch)
    sibling = tmp_path / "uploads-evil"
    sibling.mkdir()
    (sibling / "x.txt").write_text("secret")
    # "<base>-evil" shares a prefix with the base dir but is NOT inside it.
    assert resolve_file("../uploads-evil/x.txt") is None


def test_resolve_file_blocks_parent_traversal(tmp_path, monkeypatch):
    _use_uploads(tmp_path, monkeypatch)
    assert resolve_file("../../etc/passwd") is None


def test_resolve_file_allows_path_inside_base(tmp_path, monkeypatch):
    base = _use_uploads(tmp_path, monkeypatch)
    sub = base / "p1"
    sub.mkdir()
    target = sub / "cdlFront.png"
    target.write_bytes(b"img")
    assert resolve_file("p1/cdlFront.png") == os.path.normpath(str(target))


def test_resolve_file_none_for_empty_or_missing(tmp_path, monkeypatch):
    _use_uploads(tmp_path, monkeypatch)
    assert resolve_file(None) is None
    assert resolve_file("") is None
    assert resolve_file("p1/does-not-exist.png") is None


def test_saved_files_are_kept_in_the_database():
    async def go():
        await init_db()
        out = await decode_and_save("p1", "cdlFront", {"dataUrl": "data:image/png;base64,aGVsbG8="})  # "hello"
        assert out["stored"].startswith("db:") and out["mime"] == "image/png" and out["name"] == "cdlFront.png"
        assert await read_file(out["stored"]) == b"hello"
        assert await read_file("db:nope") is None
        assert await decode_and_save("p1", "x", None) is None
        assert await decode_and_save("p1", "x", {"dataUrl": "not-a-data-url"}) is None
    asyncio.run(as_home(go)())


def test_files_saved_on_disk_earlier_still_open(tmp_path, monkeypatch):
    base = _use_uploads(tmp_path, monkeypatch)
    (base / "p1").mkdir()
    (base / "p1" / "old.png").write_bytes(b"old")
    assert asyncio.run(as_home(read_file)("p1/old.png")) == b"old"
    assert asyncio.run(as_home(read_file)("../../etc/passwd")) is None
