"""font_paths.py — フォントキャッシュの保存先を一元管理する。

プロジェクト間で共有し、Skillを削除・再インストールしても保持する。
WindowsではLOCALAPPDATA、それ以外ではXDGの規約に従って ~/.cache を使う。
"""
import os
from pathlib import Path


def user_cache_dir() -> Path:
    """ユーザー用のフォントキャッシュディレクトリを作成して返す。"""
    if os.name == "nt":
        base = os.environ.get("LOCALAPPDATA")
        if not base:
            base = str(Path.home() / "AppData" / "Local")
        root = Path(base) / "html-to-pptx" / "fonts"
    else:
        base = os.environ.get("XDG_CACHE_HOME") or str(Path.home() / ".cache")
        root = Path(base) / "html-to-pptx" / "fonts"
    root.mkdir(parents=True, exist_ok=True)
    return root


# embed_fonts.py / font_resolver.pyで共有するモジュール定数。
CACHE_DIR = user_cache_dir()
