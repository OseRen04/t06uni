"""text_utils.py — テキスト処理用の共通関数。

CJK文字の範囲を一元定義し、assemble.py / convert.py / preflight.pyで共有する。
preflight内のJavaScriptでも同じUnicode範囲を使うため、更新時は同期する。
"""
import re

# CJK文字のUnicode範囲。preflightのSCAN_JSにあるcjkReと一致させる。
# - U+3000-U+303F  CJKの記号と句読点（全角スペース、句点、引用符など）
# - U+3040-U+30FF  ひらがな・カタカナ
# - U+3400-U+4DBF  CJK統合漢字拡張A
# - U+4E00-U+9FFF  CJK統合漢字（主に使用される範囲）
# - U+F900-U+FAFF  CJK互換漢字
# - U+FF00-U+FFEF  半角形・全角形（中国語の句読点も含む）
CJK_RE = re.compile(
    "["
    "　-〿"
    "぀-ヿ"
    "㐀-鿿"
    "豈-﫿"
    "＀-￯"
    "]"
)


def is_cjk_text(s: str | None) -> bool:
    """CJK文字が含まれていればTrue、空文字列・NoneならFalseを返す。"""
    return bool(s) and bool(CJK_RE.search(s))


# JavaScript用の同等な範囲文字列。preflight.SCAN_JSへ埋め込むため、上の定義と同期する。
CJK_JS_RANGE = r"[　-〿぀-ヿ㐀-鿿豈-﫿＀-￯]"
