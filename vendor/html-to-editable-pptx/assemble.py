"""assemble.py — measurement JSON から pptx を組み立てる。

使用方法:
    python assemble.py <measurement.json> <out.pptx>

設計:
- 標準の 16:9 スライド = 13.333" × 7.5" = 12192000 × 6858000 EMU
- 測定用ビューポート 1920×1080 → 1 CSS px = 6350 EMU = 0.5 pt
- spPr / txBody を lxml で直接操作し、python-pptx の上位 API の制約を避ける。
"""
import json
import re
import sys
from pathlib import Path

from pptx import Presentation
from pptx.util import Emu
from pptx.enum.shapes import MSO_SHAPE
from pptx.dml.color import RGBColor
from pptx.oxml.ns import qn
from lxml import etree

SLIDE_W_PX = 1920
SLIDE_H_PX = 1080
SLIDE_W_EMU = 12192000      # 13.333"
SLIDE_H_EMU = 6858000       # 7.5"
PX_TO_EMU = SLIDE_W_EMU / SLIDE_W_PX  # 6350
PX_TO_PT = 0.5

from embed_fonts import (
    family_alias_map, weighted_family_map, cjk_typefaces, cjk_for_style, style_of_typeface,
)
from text_utils import is_cjk_text

# フォントの対応表はすべて embed_fonts.FONT_PLAN から生成する。
# - FONT_FALLBACKS: CSS のフォント名 → OOXML typeface
# - CJK_FONTS: CJK として登録された typeface の集合
# FONT_PLAN は font_resolver が実行時に必要に応じて設定するため、convert.py は解決後に
# refresh_font_plan_caches() を呼び、モジュール単位のキャッシュを再生成する必要がある。
FONT_FALLBACKS: dict[str, str] = {}
WEIGHTED_FONT_FALLBACKS: dict[tuple[str, int, bool], str] = {}
CJK_FONTS: set[str] = set()
_CJK_ALIAS_SET: set[str] = set()


def refresh_font_plan_caches():
    """FONT_PLAN の更新後に呼び、first_font / cjk_font から新しい項目を参照できるようにする。"""
    global FONT_FALLBACKS, WEIGHTED_FONT_FALLBACKS, CJK_FONTS, _CJK_ALIAS_SET
    FONT_FALLBACKS = family_alias_map()
    WEIGHTED_FONT_FALLBACKS = weighted_family_map()
    CJK_FONTS = cjk_typefaces()
    _CJK_ALIAS_SET = {name.lower() for name, tf in FONT_FALLBACKS.items() if tf in CJK_FONTS}


# 読み込み時に実行する。embed CLI の単独実行時など、FONT_PLAN が設定済みの場合もある。
refresh_font_plan_caches()

def parse_text_shadow(value: str):
    """CSS text-shadow を解析し、(dx_px, dy_px, blur_px, (r,g,b,a)) または None を返す。
    複数の影がある場合は最初の一つだけを使う。値の例:
        "rgba(229, 57, 42, 1) 5px 5px 0px"
        "5px 5px rgb(0, 0, 0)"
        "rgb(244, 208, 63) 4px 4px 0px, rgb(15, 27, 61) 8px 8px 0px"  ← rgb() 内にもカンマがある。
    """
    if not value or value == "none":
        return None
    # 括弧の外側のカンマで区切る。算出値の色は rgb(R, G, B) を含むことが多いため、
    # split(",", 1) では "rgb(244" だけを最初の影として取り出してしまう。
    first = ""
    depth = 0
    for ch in value:
        if ch == "(":
            depth += 1
            first += ch
        elif ch == ")":
            depth -= 1
            first += ch
        elif ch == "," and depth == 0:
            break
        else:
            first += ch
    # 前後いずれかに現れる rgb()/rgba() を取り出す。
    rgba_m = re.search(r"rgba?\(([^)]+)\)", first)
    color_rgba = (0, 0, 0, 1.0)
    if rgba_m:
        parts = [p.strip() for p in rgba_m.group(1).split(",")]
        if len(parts) >= 3:
            color_rgba = (int(float(parts[0])), int(float(parts[1])), int(float(parts[2])),
                          float(parts[3]) if len(parts) >= 4 else 1.0)
        first = re.sub(r"rgba?\([^)]+\)", "", first)
    nums = [float(m.group(1)) for m in re.finditer(r"(-?\d+\.?\d*)px", first)]
    if len(nums) < 2:
        return None
    dx, dy = nums[0], nums[1]
    blur = nums[2] if len(nums) >= 3 else 0.0
    return (dx, dy, blur, color_rgba)


def parse_rgb(s: str):
    """(r,g,b) の組を返す。alpha が必要な場合は parse_rgba を使う。"""
    return parse_rgba(s)[:3]


def _clamp_byte(value: float) -> int:
    return max(0, min(255, int(round(value))))


def _parse_css_alpha(value: str | None) -> float:
    if value is None or value == "":
        return 1.0
    v = str(value).strip()
    try:
        if v.endswith("%"):
            return max(0.0, min(1.0, float(v[:-1]) / 100.0))
        return max(0.0, min(1.0, float(v)))
    except ValueError:
        return 1.0


def _parse_css_rgb_component(value: str, srgb_unit: bool = False) -> int:
    v = str(value).strip()
    if v.lower() == "none":
        return 0
    try:
        if v.endswith("%"):
            return _clamp_byte(float(v[:-1]) * 2.55)
        n = float(v)
    except ValueError:
        return 0
    if srgb_unit:
        return _clamp_byte(n * 255.0)
    return _clamp_byte(n)


def parse_rgba(s: str):
    """(r,g,b,a) を返す。a は 0.0〜1.0 の浮動小数で、既定値は 1.0。"""
    if not s:
        return (0, 0, 0, 1.0)
    value = str(s).strip()
    if value in ("transparent", "rgba(0, 0, 0, 0)"):
        return (0, 0, 0, 0.0)
    if value.startswith("#"):
        hex_v = value[1:]
        if len(hex_v) in (3, 4):
            hex_v = "".join(ch * 2 for ch in hex_v)
        if len(hex_v) in (6, 8):
            try:
                r = int(hex_v[0:2], 16)
                g = int(hex_v[2:4], 16)
                b = int(hex_v[4:6], 16)
                a = int(hex_v[6:8], 16) / 255.0 if len(hex_v) == 8 else 1.0
                return (r, g, b, a)
            except ValueError:
                return (0, 0, 0, 1.0)

    m = re.match(r"rgba?\(([^)]+)\)", value)
    if m:
        body = m.group(1).strip()
        if "," in body:
            parts = [p.strip() for p in body.split(",")]
            rgb_parts = parts[:3]
            alpha_part = parts[3] if len(parts) >= 4 else None
        else:
            left, sep, right = body.partition("/")
            rgb_parts = [p for p in left.split() if p]
            alpha_part = right.strip() if sep else None
        if len(rgb_parts) >= 3:
            return (
                _parse_css_rgb_component(rgb_parts[0]),
                _parse_css_rgb_component(rgb_parts[1]),
                _parse_css_rgb_component(rgb_parts[2]),
                _parse_css_alpha(alpha_part),
            )

    m = re.match(r"color\(\s*srgb\s+([^)]+)\)", value)
    if m:
        body = m.group(1).strip()
        left, sep, right = body.partition("/")
        parts = [p for p in left.split() if p]
        if len(parts) >= 3:
            return (
                _parse_css_rgb_component(parts[0], srgb_unit=True),
                _parse_css_rgb_component(parts[1], srgb_unit=True),
                _parse_css_rgb_component(parts[2], srgb_unit=True),
                _parse_css_alpha(right.strip() if sep else None),
            )

    return (0, 0, 0, 1.0)


GENERIC_FONT_KEYWORDS = {
    # CSS の汎用フォントファミリー名は具体的なフォントではないため除外する。
    "serif", "sans-serif", "monospace", "cursive", "fantasy",
    "system-ui", "ui-serif", "ui-sans-serif", "ui-monospace",
    "math", "emoji", "fangsong",
    # システム UI フォントの別名は CSS では現在の OS のフォントとして解決されるが、
    # OOXML の typeface に書くと PowerPoint/WPS は実フォントを特定できず既定値に戻る。
    # b="1" の run では擬似太字の二重描画も起こるため、汎用名として除外する。
    "-apple-system", "blinkmacsystemfont", "-webkit-system-font",
}

# CSS に具体的なフォント指定がない場合の最終代替。Calibri は PowerPoint 2007 以降の
# 既定の欧文フォント。未導入のビューアーでは、さらに各システムの代替フォントが使われる。
DEFAULT_LATIN_FALLBACK = "Calibri"


def first_font(font_family: str) -> str:
    """CSS font-family の最初の具体的な候補を欧文用に選び、引用符を取り除く。
    FONT_FALLBACKS の OOXML typeface を優先し、汎用フォント名は除外する。"""
    items = [x.strip().strip('"').strip("'") for x in font_family.split(",")]
    for it in items:
        if not it or it.lower() in GENERIC_FONT_KEYWORDS:
            continue
        # CSS の大文字・小文字の違いを吸収して FONT_FALLBACKS を検索する。
        if it in FONT_FALLBACKS:
            return FONT_FALLBACKS[it]
        if it.lower() in FONT_FALLBACKS:
            return FONT_FALLBACKS[it.lower()]
        return it  # 未導入のフォントは名前をそのまま渡し、表示時のシステム側の代替に任せる。
    # 候補がすべて汎用名の場合（例: font-family: system-ui）は最終代替を使う。
    # 汎用名を typeface に書くと、フォント未検出や擬似太字の二重描画につながる。
    return DEFAULT_LATIN_FALLBACK


def _normalize_weight_value(weight) -> int:
    try:
        return int(float(weight))
    except (TypeError, ValueError):
        if str(weight).lower() in ("bold", "bolder"):
            return 700
        return 400


def _is_italic_value(style) -> bool:
    return str(style or "").lower() == "italic"


def first_font_for_run(font_family: str, font_weight, font_style) -> tuple[str, bool]:
    """(OOXML typeface, exact_weight_face) を返す。

    font_resolver が元の太さごとのフォントを埋め込んだ場合は、run が要求する
    太さに応じて対応する typeface を選ぶ。
    """
    items = [x.strip().strip('"').strip("'") for x in font_family.split(",")]
    weight = _normalize_weight_value(font_weight)
    italic = _is_italic_value(font_style)

    for it in items:
        if not it or it.lower() in GENERIC_FONT_KEYWORDS:
            continue
        key = (it.lower(), weight, italic)
        if key in WEIGHTED_FONT_FALLBACKS:
            return WEIGHTED_FONT_FALLBACKS[key], True

        candidates = [
            (abs(w - weight), w > weight, w, typeface)
            for (fam, w, it_italic), typeface in WEIGHTED_FONT_FALLBACKS.items()
            if fam == it.lower() and it_italic == italic
        ]
        if candidates:
            return min(candidates)[3], True

    return first_font(font_family), False


def cjk_font(font_family: str, latin_name: str) -> str:
    """run で使う東アジアフォントを返す。

    FONT_PLAN に基づき、次の順序で選択する。
    1. CSS に CJK フォントまたは別名の明示指定があれば、対応する typeface を使う。
    2. 欧文の書体に合わせ、serif は CJK serif、sans/mono は CJK sans を使う。
    3. 書体が不明なら CJK sans を使う。
    """
    items = [x.strip().strip('"').strip("'") for x in font_family.split(",")]
    for it in items:
        if it.lower() in _CJK_ALIAS_SET:
            return FONT_FALLBACKS.get(it, FONT_FALLBACKS.get(it.lower(), it))
    # CJK の明示指定がなければ、欧文フォントの書体に対応する CJK フォントを選ぶ。
    latin_style = style_of_typeface(latin_name)
    return cjk_for_style(latin_style)


def px_to_emu(px: float) -> int:
    return int(round(px * PX_TO_EMU))


def _find_blank_layout(prs):
    """prs.slide_layouts から空白レイアウトを探す。添字 6 には固定しない。

    次の順序で選ぶ。
    1. layout.name == 'Blank'（python-pptx の既定テンプレートの名称）
    2. プレースホルダーのない、構造上空白のレイアウト
    3. 最後のレイアウト
    """
    layouts = list(prs.slide_layouts)
    for layout in layouts:
        if (layout.name or "").strip().lower() == "blank":
            return layout
    for layout in layouts:
        if len(list(layout.placeholders)) == 0:
            return layout
    return layouts[-1]


def _text_max_font_size(rec) -> float:
    runs = rec.get("runs", []) or []
    return max((float(run.get("fontSize", 16) or 16) for run in runs), default=16)


def _has_explicit_break(rec) -> bool:
    """rec の runs に明示的な <br> / \n による改行があるかを判定する。"""
    for run in (rec.get("runs", []) or []):
        text = run.get("text", "") or ""
        if run.get("linebreak") or (text.strip() and "\n" in text):
            return True
    return False


def _text_is_single_line(rec, max_fs: float) -> bool:
    """レコードが一行の文字列かを判定する。
    BCR.h から上下の CSS padding を引いた内容高を max_fs*1.8 と比較する。
    padding を引かないと button / badge / pill の短いラベルを複数行と誤判定し、
    PPT の文字幅の差により "SELECT" が "SELEC"/"T" に分かれるなどの問題が起こる。
    """
    r = rec["rect"]
    style = rec.get("style", {}) or {}
    pad_v = (style.get("paddingTop", 0) or 0) + (style.get("paddingBottom", 0) or 0)
    content_h = max(0, r["h"] - pad_v)
    return content_h < max_fs * 1.8 and not _has_explicit_break(rec)


def _text_box_size_px(rec, max_fs: float, is_single_line: bool) -> tuple[float, float]:
    """幅は HTML の BCR と一致させ、algn=ctr の見た目の中心を保つ。
    高さには少し余裕を持たせ、PPT の行高が大きい場合の下端の欠けを防ぐ。
    一行の折り返しは wrap='none' と tf.margin の内側余白で抑える。
    """
    r = rec["rect"]
    style = rec.get("style") or {}
    display = (style.get("display") or "").lower()
    align_items = (style.get("alignItems") or "").lower()
    # align-items:center/end の flex/grid では、BCR は文字ではなくコンテナーの範囲を示す。
    # PPT 側は anchor=ctr/b で垂直位置を決めるため、cy は r.h と一致させる。
    # h*1.4 などで拡張すると、中央揃えの文字がコンテナー下端より下にずれる。
    if ("flex" in display or "grid" in display) and align_items in ("center", "flex-end", "end"):
        return r["w"], r["h"]
    # 明示的な <br> / \n による改行はブラウザーで測定済みなので、cy は r.h を保つ。
    # さらに 1.3 倍に広げると、下の隣接段落を覆ってしまう。
    if _has_explicit_break(rec):
        return r["w"], r["h"]
    if is_single_line:
        return r["w"], max(r["h"] * 1.4, max_fs * 1.6)
    return r["w"], r["h"] * 1.3


def _prepare_text_layouts(records):
    """各文字列レコードのレイアウト（max_fs / is_single_line / 枠の寸法）をキャッシュする。
    self_check の text_box_overlap_warnings も _pptx_text_layout を再利用する。"""
    text_records = [rec for rec in records if rec.get("kind") == "text" and rec.get("rect")]
    for rec in text_records:
        max_fs = _text_max_font_size(rec)
        is_single_line = _text_is_single_line(rec, max_fs)
        w_px, h_px = _text_box_size_px(rec, max_fs, is_single_line)
        rec["_pptx_text_layout"] = {
            "max_fs": max_fs,
            "is_single_line": is_single_line,
            "w_px": w_px,
            "h_px": h_px,
        }


def make_rgb(rgb):
    r, g, b = rgb
    return RGBColor(r, g, b)


def _apply_rotation(shape, rec):
    """レコードの rotation が非ゼロなら、図形の xfrm を書き換える。
    - off/ext は回転前の naturalSize と、回転後の AABB の中心から求める。
    - rot を 1/60000 度単位で設定する。
    AABB の中心に配置してから回転することで、HTML の見た目を再現する。
    """
    rot_deg = rec.get("rotation") or 0.0
    if abs(rot_deg) < 0.5:
        return
    nat = rec.get("naturalSize") or {}
    nat_w = float(nat.get("w") or 0)
    nat_h = float(nat.get("h") or 0)
    if nat_w <= 0 or nat_h <= 0:
        return
    rect = rec["rect"]
    cx_px = rect["x"] + rect["w"] / 2.0
    cy_px = rect["y"] + rect["h"] / 2.0
    new_x = px_to_emu(cx_px - nat_w / 2.0)
    new_y = px_to_emu(cy_px - nat_h / 2.0)
    new_w = px_to_emu(nat_w)
    new_h = px_to_emu(nat_h)
    spPr = shape._element.find(qn("p:spPr"))
    if spPr is None:
        return
    xfrm = spPr.find(qn("a:xfrm"))
    if xfrm is None:
        return
    # OOXML の rot は 1/60000 度単位。正の値は時計回りを表す。
    rot_units = int(round(rot_deg * 60000)) % (360 * 60000)
    xfrm.set("rot", str(rot_units))
    off = xfrm.find(qn("a:off"))
    ext = xfrm.find(qn("a:ext"))
    if off is not None:
        off.set("x", str(new_x))
        off.set("y", str(new_y))
    if ext is not None:
        ext.set("cx", str(new_w))
        ext.set("cy", str(new_h))


def add_background(slide, rgb):
    """ページ全体の色は slide background へ設定し、選択可能な全画面矩形を作らない。"""
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = make_rgb(rgb)


def add_shape_box(slide, rec):
    """背景や枠線を持つ、文字以外の装飾要素を描く。

    枠線は辺ごとに判定する。
    - 四辺すべてに枠があれば、枠付きの矩形を描く。
    - 一部の辺だけ、または非対称なら、connectorStraightLine で各辺を描く。
    """
    r = rec["rect"]
    x, y, w, h = px_to_emu(r["x"]), px_to_emu(r["y"]), px_to_emu(r["w"]), px_to_emu(r["h"])
    if w <= 0 or h <= 0:
        return
    deco = rec.get("deco", {})

    sides = {
        "top":    (deco.get("borderTop"),    deco.get("borderTopWidth", 0)),
        "bottom": (deco.get("borderBottom"), deco.get("borderBottomWidth", 0)),
        "left":   (deco.get("borderLeft"),   deco.get("borderLeftWidth", 0)),
        "right":  (deco.get("borderRight"),  deco.get("borderRightWidth", 0)),
    }
    active_sides = [k for k, (present, _) in sides.items() if present]

    # border-radius >= 50% または >= min(w,h)/2 に応じて、楕円・ピル型・矩形を選ぶ。
    # 正方形に近ければ OVAL、細長ければ ROUNDED_RECTANGLE + adj=0.5、それ以外は RECTANGLE。
    kind = _round_kind(deco.get("borderRadius", ""), r["w"], r["h"])
    prst = {"oval": MSO_SHAPE.OVAL,
            "pill": MSO_SHAPE.ROUNDED_RECTANGLE,
            "rect": MSO_SHAPE.RECTANGLE}[kind]
    is_round = (kind != "rect")

    side_color_keys = {
        "top": "borderTopColor",
        "bottom": "borderBottomColor",
        "left": "borderLeftColor",
        "right": "borderRightColor",
    }

    def border_rgba_for(side):
        return parse_rgba(deco.get(side_color_keys[side]) or deco.get("borderColor", "rgb(127,127,127)"))

    border_rgba = border_rgba_for("top")
    same_border_colors = all(border_rgba_for(side) == border_rgba for side in active_sides)
    bw_top = deco.get("borderTopWidth", 0) or 0
    bw_bottom = deco.get("borderBottomWidth", 0) or 0
    bw_left = deco.get("borderLeftWidth", 0) or 0
    bw_right = deco.get("borderRightWidth", 0) or 0
    widest = max(bw_top, bw_bottom, bw_left, bw_right)
    collapsed_border_box = (
        r["h"] <= (bw_top + bw_bottom + 0.5)
        or r["w"] <= (bw_left + bw_right + 0.5)
    )
    equal_border_widths = (
        abs(bw_top - bw_bottom) < 0.01
        and abs(bw_top - bw_left) < 0.01
        and abs(bw_top - bw_right) < 0.01
    )

    # 単純な四辺の枠は、編集可能な PPT 図形一つで表す。従来の塗り矩形と四本の線では、
    # カード内に別々に選択できる背景オブジェクトが作られてしまうため、
    # 塗りと枠を同じ図形へまとめる。
    if same_border_colors and len(active_sides) == 4 and (not deco.get("hasBg") or (kind == "rect" and equal_border_widths)):
        shape = slide.shapes.add_shape(prst, x, y, w, h)
        if kind == "pill":
            shape.adjustments[0] = 0.5

        if deco.get("hasBg"):
            r_, g_, b_, a_ = parse_rgba(deco["bg"])
            shape.fill.solid()
            shape.fill.fore_color.rgb = RGBColor(r_, g_, b_)
            if a_ < 1.0:
                _set_fill_alpha(shape, a_)
        elif collapsed_border_box:
            # CSS の枠線はボーダーボックスの内側に描かれる。対向する枠線の合計より
            # ボックスが薄い場合、見た目は単色の帯になる。
            shape.fill.solid()
            shape.fill.fore_color.rgb = make_rgb(border_rgba[:3])
            if border_rgba[3] < 1.0:
                _set_fill_alpha(shape, border_rgba[3])
        else:
            shape.fill.background()

        if collapsed_border_box and not deco.get("hasBg"):
            shape.line.fill.background()
        else:
            shape.line.color.rgb = make_rgb(border_rgba[:3])
            shape.line.width = Emu(px_to_emu(widest or 1))
            _set_line_alpha(shape, border_rgba[3])
        _apply_rotation(shape, rec)
        return shape

    # 塗りがある場合は枠なしの図形を描く。枠線は後で個別に描く。
    fill_shape = None
    if deco.get("hasBg"):
        r_, g_, b_, a_ = parse_rgba(deco["bg"])
        shape = slide.shapes.add_shape(prst, x, y, w, h)
        if kind == "pill":
            shape.adjustments[0] = 0.5  # 角丸半径を短辺の 50% とし、両端を完全な半円にする。
        shape.fill.solid()
        shape.fill.fore_color.rgb = RGBColor(r_, g_, b_)
        # CSS の alpha を OOXML の a:alpha に変換する。単位は 1/1000%、100000 が 100%。
        if a_ < 1.0:
            _set_fill_alpha(shape, a_)
        if is_round and len(active_sides) == 4 and same_border_colors:
            # 円・ピル型の枠は辺ごとの直線に分解できないため、四辺が同色なら図形の輪郭に設定する。
            # これにより border-radius:50% と塗り・枠を持つ円形アイコンなどの輪郭欠落を防ぐ。
            shape.line.color.rgb = make_rgb(border_rgba[:3])
            shape.line.width = Emu(px_to_emu(widest or 1))
            _set_line_alpha(shape, border_rgba[3])
        else:
            shape.line.fill.background()
        _apply_rotation(shape, rec)
        fill_shape = shape

    # 楕円・ピル型は輪郭への統合済み、または直線で表せないため、辺ごとの描画を省く。
    if is_round and deco.get("hasBg"):
        return fill_shape

    # それ以外は border-top / border-bottom など、指定された辺だけを描く。
    for side in active_sides:
        side_rgba = border_rgba_for(side)
        rgb = side_rgba[:3]
        alpha = side_rgba[3]
        bw = sides[side][1] or 1
        if side == "top":
            _add_line(slide, x, y, x + w, y, rgb, bw, alpha)
        elif side == "bottom":
            _add_line(slide, x, y + h, x + w, y + h, rgb, bw, alpha)
        elif side == "left":
            _add_line(slide, x, y, x, y + h, rgb, bw, alpha)
        elif side == "right":
            _add_line(slide, x + w, y, x + w, y + h, rgb, bw, alpha)


def _round_kind(border_radius: str, w_px: float, h_px: float) -> str:
    """border-radius と幅・高さから 'oval' | 'pill' | 'rect' を選ぶ。

    - 半径が min(w,h)/2 * 0.9 または 50% に満たなければ rect。
    - 半径が十分で、縦横比が 0.67〜1.5 なら oval。
    - 半径が十分で、細長ければ pill（OOXML roundRect adj=0.5、両端が半円）。

    縦横比 1.5 までは扁平な楕円として扱い、それより細長い場合をピル型とする。
    """
    if not border_radius or border_radius == "0px":
        return "rect"
    s = str(border_radius).strip()
    big = False
    if s.endswith("%"):
        try:
            big = float(s[:-1]) >= 50.0   # 末尾の "%" を一文字取り除く。
        except ValueError:
            return "rect"
    elif s.endswith("px"):
        try:
            # 短辺/2 × 0.9 以上の場合を、端に届く角丸として扱う。
            big = float(s[:-2]) >= min(w_px, h_px) / 2 * 0.9
        except ValueError:
            return "rect"
    else:
        return "rect"
    if not big:
        return "rect"
    if w_px <= 0 or h_px <= 0:
        return "oval"
    ratio = w_px / h_px
    if 0.67 <= ratio <= 1.5:
        return "oval"
    return "pill"


def _set_fill_alpha(shape, alpha: float):
    """shape の solidFill に a:alpha を追加する。alpha の範囲は [0,1]。"""
    spPr = shape._element.find(qn("p:spPr"))
    if spPr is None:
        return
    solidFill = spPr.find(qn("a:solidFill"))
    if solidFill is None:
        return
    srgb = solidFill.find(qn("a:srgbClr"))
    if srgb is None:
        return
    # OOXML の a:alpha val は 1/1000% 単位。100000 が 100%。
    alpha_el = etree.SubElement(srgb, qn("a:alpha"))
    alpha_el.set("val", str(int(round(alpha * 100000))))


def _set_line_alpha(shape_or_line, alpha: float):
    """spPr/a:ln/a:solidFill/a:srgbClr に a:alpha を追加する。alpha の範囲は [0,1]。
    alpha >= 1.0 は OOXML の既定どおり不透明なので、追加しない。"""
    if alpha >= 1.0:
        return
    spPr = shape_or_line._element.find(qn("p:spPr"))
    if spPr is None:
        return
    ln = spPr.find(qn("a:ln"))
    if ln is None:
        return
    solid = ln.find(qn("a:solidFill"))
    if solid is None:
        return
    srgb = solid.find(qn("a:srgbClr"))
    if srgb is None:
        return
    alpha_el = etree.SubElement(srgb, qn("a:alpha"))
    alpha_el.set("val", str(int(round(alpha * 100000))))


def _add_line(slide, x1, y1, x2, y2, color_rgb, width_px, alpha: float = 1.0):
    """直線を描く。x1/y1/x2/y2 は EMU 単位。alpha で半透明も指定できる。"""
    from pptx.enum.shapes import MSO_CONNECTOR
    line = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, x1, y1, x2, y2)
    line.line.color.rgb = make_rgb(color_rgb)
    line.line.width = Emu(px_to_emu(width_px))
    _set_line_alpha(line, alpha)
    return line


def _normalize_runs(runs):
    """測定した runs を、OOXML 段落生成に使う (kind, ...) の列へまとめる。

    CSS と同じ空白折り畳みを行い、run 内の \\s+ を一つの空白へ変換する。
    前後の空白と空白だけの run は除き、run 境界の空白は SPACE として残す。

    list[(kind, ...)] を返す。kind は {"BREAK", "SPACE", "RUN"}。
    - ("BREAK", run)        明示的な <br> / \n
    - ("SPACE", None)       run 境界の空白
    - ("RUN", run, body)    実際の文字列
    """
    cleaned = []
    for i, run in enumerate(runs):
        text = run.get("text", "")
        if not text:
            continue
        if run.get("linebreak"):
            cleaned.append(("BREAK", run))
            continue
        collapsed = re.sub(r"\s+", " ", text)
        leading = collapsed.startswith(" ")
        trailing = collapsed.endswith(" ")
        body = collapsed.strip()
        if not body:
            # 先頭・末尾以外の空白だけの run は、run 間の空白として扱う。
            if cleaned and i != len(runs) - 1:
                cleaned.append(("SPACE", None))
            continue
        if leading and cleaned and cleaned[-1][0] != "BREAK":
            cleaned.append(("SPACE", None))
        cleaned.append(("RUN", run, body))
        if trailing and i != len(runs) - 1:
            cleaned.append(("SPACE", None))

    # 隣接する重複した SPACE を取り除く。
    deduped = []
    for item in cleaned:
        if item[0] == "SPACE" and deduped and deduped[-1][0] == "SPACE":
            continue
        deduped.append(item)
    return deduped


def _fix_empty_paragraph_sizes(tf, style_font_size_px):
    """空の段落（<a:p> に <a:r> がないもの）の endParaRPr.sz を本文サイズに合わせる。

    省略すると PPT の既定値 18pt と行間により約 43px の空行となり、
    後続の内容を枠の外へ押し出して下の隣接段落に重なってしまう。
    """
    fs_px = float(style_font_size_px or 16) or 16
    end_sz = max(100, int(round(fs_px * 0.5 * 100)))  # px → pt は px*0.5、OOXML の sz は pt*100。
    for para in tf.paragraphs:
        if para._p.find(qn("a:r")) is None:
            endR = para._p.find(qn("a:endParaRPr"))
            if endR is None:
                endR = etree.SubElement(para._p, qn("a:endParaRPr"))
            endR.set("sz", str(end_sz))


def _emit_line_break(paragraph, style_font_size_px):
    """現在の OOXML 段落内にソフト改行を挿入する。

    ブラウザーによる折り返しは CSS では同じ段落である。PPT の新しい段落にすると
    PowerPoint/WPS の段落間隔が加わり、HTML より行間が広がってしまう。
    """
    br = etree.SubElement(paragraph._p, qn("a:br"))
    rPr = etree.SubElement(br, qn("a:rPr"))
    fs_px = float(style_font_size_px or 16) or 16
    rPr.set("sz", str(max(100, int(round(fs_px * PX_TO_PT * 100)))))


def add_text_box(slide, rec):
    """文字列要素を、複数の書式 run を持つ pptx テキストボックスへ変換する。"""
    r = rec["rect"]
    # 文字の末端要素が背景色や枠も持つ場合（文字入りの棒グラフなど）は、
    # rec の deco に従って下地の図形を描き、その上にテキストボックスを置く。
    deco = rec.get("deco", {})
    has_decoration = deco.get("hasBg") or deco.get("borderTop") or deco.get("borderBottom") \
                     or deco.get("borderLeft") or deco.get("borderRight")
    if has_decoration:
        # deco だけを持つ一時的なレコードで add_shape_box を呼ぶ。
        synth = {"rect": r, "deco": deco, "kind": "shape", "tag": rec.get("tag", "div")}
        add_shape_box(slide, synth)

    # ブラウザーの測定高が主なフォントサイズの 1.8 倍未満なら一行と判定する。
    layout = rec.get("_pptx_text_layout")
    if layout is None:
        max_fs = _text_max_font_size(rec)
        is_single_line = _text_is_single_line(rec, max_fs)
        w_px, h_px = _text_box_size_px(rec, max_fs, is_single_line)
    else:
        max_fs = layout["max_fs"]
        is_single_line = layout["is_single_line"]
        w_px = layout["w_px"]
        h_px = layout["h_px"]

    x = px_to_emu(r["x"])
    y = px_to_emu(r["y"])
    w = px_to_emu(w_px)
    h = px_to_emu(h_px)
    if w <= 0:
        w = px_to_emu(50)
    if h <= 0:
        h = px_to_emu(20)

    tb = slide.shapes.add_textbox(x, y, w, h)
    _apply_rotation(tb, rec)
    tf = tb.text_frame
    # 自動折り返しを無効にする条件:
    # (1) 一行（h < max_fs*1.8）の短いラベルは、PPT の文字幅が多少広くても折り返さない。
    # (2) 行高が (br_count+1) × line-height に近い場合は、各段落がちょうど一行なので、
    # 幅の差によって作者の <br> による配置を崩さない（例: "Title<br>Subtitle"）。
    # 段落の高さに余裕がある場合は wrap=square で枠幅に合わせて折り返す。
    # そうしないと長い段落が一行のまま伸び、スライドの外まで続いてしまう。
    runs_raw = rec.get("runs") or []
    br_count = sum(1 for run in runs_raw if run.get("linebreak"))
    has_explicit_break = br_count > 0
    # 有効な行高は、末端要素の lineHeight と run 内の最大サイズの文字の lineHeight の大きい方。
    # 例えば親が 16px / 行高 14.72px、子の span が 144px / 行高 144px の場合、
    # 親の行高だけを使うと 144px の文字を 14.72px の行へ押し込み、重なってしまう。
    style_for_lh = rec.get("style", {})
    leaf_fs = style_for_lh.get("fontSize", 16)
    effective_lh_px = _line_height_px(style_for_lh.get("lineHeight"), leaf_fs)
    effective_fs = leaf_fs
    for run in runs_raw:
        if run.get("linebreak"):
            continue
        rfs = run.get("fontSize")
        rlh = run.get("lineHeight")
        if rfs and rlh:
            rlh_px = _line_height_px(rlh, rfs)
            if rlh_px > effective_lh_px:
                effective_lh_px = rlh_px
                effective_fs = rfs
    expected_lines = (r["h"] / effective_lh_px) if effective_lh_px > 0 else 1.0
    is_tight_layout = expected_lines <= br_count + 1 + 0.7
    no_auto_wrap = is_single_line or (has_explicit_break and is_tight_layout)
    tf.word_wrap = not no_auto_wrap
    # テキストボックスの範囲は HTML の BCR とし、CSS の padding を OOXML の内側余白へ写す。
    # これにより text-align:center の中心が HTML 要素の中心と一致し、
    # padding-left で ::before の記号用の空間を空ける配置も保たれる。
    style_padding = rec.get("style", {})
    tf.margin_left = px_to_emu(style_padding.get("paddingLeft", 0) or 0)
    tf.margin_right = px_to_emu(style_padding.get("paddingRight", 0) or 0)
    tf.margin_top = px_to_emu(style_padding.get("paddingTop", 0) or 0)
    tf.margin_bottom = px_to_emu(style_padding.get("paddingBottom", 0) or 0)
    # OOXML の wrap は square が枠内で折り返し、none が折り返さずにはみ出しを許可する。
    # wrap 属性は word_wrap 設定より優先されるため、tf.word_wrap と一致させる。
    bodyPr = tf._txBody.find(qn("a:bodyPr"))
    bodyPr.set("wrap", "none" if no_auto_wrap else "square")
    # 縦書き: CSS の writing-mode を OOXML の bodyPr vert へ変換する。
    # eaVert は CJK 文字を正立させて右から左へ並べる東アジアの縦書きで、vertical-rl に対応する。
    # vertical-lr も eaVert で代用する。OOXML に左から右の縦書きの専用表現はない。
    # sideways-* は文字全体を 90° 回転するが、OOXML に同じ表現がないため eaVert で代用する。
    # 欧文の縦向き表示は見た目が異なるため、transform: rotate(-90deg) の利用を推奨する。
    wm = (rec.get("style", {}).get("writingMode") or "").lower()
    if wm and wm not in ("horizontal-tb", "lr", "lr-tb"):
        bodyPr.set("vert", "eaVert")
    # flex/grid の align-items による垂直揃えを、OOXML の anchor に対応させる。
    style_for_anchor = rec.get("style", {})
    display = (style_for_anchor.get("display") or "").lower()
    align_items = (style_for_anchor.get("alignItems") or "").lower()
    anchor = "t"
    if "flex" in display or "grid" in display:
        if align_items == "center":
            anchor = "ctr"
        elif align_items in ("flex-end", "end"):
            anchor = "b"
    bodyPr.set("anchor", anchor)
    # PPT 側で文字が自動縮小されないように autofit を使わない。
    for child in list(bodyPr):
        if child.tag.endswith("normAutofit") or child.tag.endswith("spAutoFit"):
            bodyPr.remove(child)

    # 文字列の run を処理する。
    runs = rec.get("runs", [])
    text_transform = rec.get("style", {}).get("textTransform", "none")

    # 最初の段落を設定する。
    p = tf.paragraphs[0]
    pPr = p._pPr
    if pPr is None:
        pPr = p._p.get_or_add_pPr()
    # 水平方向は、flex/grid では justify-content、通常のブロックでは text-align で揃える。
    # OOXML の段落 algn は一つなので、flex/grid では justify-content を優先する。
    style_for_algn = rec.get("style", {})
    align = style_for_algn.get("textAlign", "start")
    align_map = {"start": "l", "left": "l", "center": "ctr", "right": "r", "end": "r"}
    justify_map = {"center": "ctr", "flex-end": "r", "end": "r", "right": "r",
                   "flex-start": "l", "start": "l", "left": "l",
                   "space-between": "just", "space-around": "ctr", "space-evenly": "ctr"}
    h_algn = align_map.get(align, "l")
    if "flex" in display or "grid" in display:
        jc = (style_for_algn.get("justifyContent") or "").lower()
        if jc in justify_map:
            h_algn = justify_map[jc]
    pPr.set("algn", h_algn)
    # HTML で測定した line-height/font-size の比率を使い、行間を明示する。
    # 省略すると CJK フォントの大きな既定行間が使われ、大見出しが下の要素に重なる。
    # effective_lh_px / effective_fs は no_auto_wrap の判定時に算出済み。
    _apply_line_spacing(
        pPr,
        f"{effective_lh_px}px" if effective_lh_px > 0 else rec.get("style", {}).get("lineHeight"),
        effective_fs,
    )

    # 既定の run を取り除く。
    for r_el in p._p.findall(qn("a:r")):
        p._p.remove(r_el)

    first_para = p
    cur_para = first_para

    _annotate_baseline_offsets(runs)
    deduped = _normalize_runs(runs)

    pending_space = False
    for item in deduped:
        kind = item[0]
        if kind == "BREAK":
            _emit_line_break(cur_para, style_for_lh.get("fontSize", 16))
            pending_space = False
        elif kind == "SPACE":
            pending_space = True
        else:  # 文字列の run を出力する。
            _, run, body = item
            if pending_space:
                body = " " + body
                pending_space = False
            _emit_run(cur_para, body, run, text_transform)

    _fix_empty_paragraph_sizes(tf, style_for_lh.get("fontSize", 16))

    return tb


def _line_height_px(line_height, font_size_px: float) -> float:
    """CSS line-height を px に変換し、テキストボックス内の表示行数の推定に使う。"""
    if not font_size_px or font_size_px <= 0:
        return 0.0
    s = str(line_height or "").strip()
    if not s or s.lower() == "normal":
        return font_size_px * 1.2
    try:
        if s.endswith("px"):
            return float(s[:-2])
        if s.endswith("%"):
            return float(s[:-1]) / 100.0 * font_size_px
        return float(s) * font_size_px
    except ValueError:
        return font_size_px * 1.2


def _parse_line_spacing(line_height: str | float | None, font_size_px: float) -> tuple[str, int] | None:
    """CSS line-height を DrawingML の行間へ変換する。

    px の line-height は基線間の固定距離なので spcPts を使う。PowerPoint/WPS は
    spcPct をフォント内部の行ボックスに対して適用するため、CSS より行間が広がりやすい。

    <a:spcPts> 用には ("pts", 1/100 pt 単位の値)、
    <a:spcPct> 用には ("pct", 1/1000% 単位の値) を返す。
    """
    if not line_height or not font_size_px or font_size_px <= 0:
        return None
    s = str(line_height).strip()
    if not s or s.lower() == "normal":
        return None
    # パーセント指定を処理する。
    if s.endswith("%"):
        try:
            return ("pct", int(float(s[:-1]) * 1000))
        except ValueError:
            return None
    # px の明示指定を処理する。
    if s.endswith("px"):
        try:
            px = float(s[:-2])
            return ("pts", max(100, int(round(px * PX_TO_PT * 100))))
        except ValueError:
            return None
    # 単位なしの数値（CSS line-height の倍率）を処理する。
    try:
        return ("pct", int(float(s) * 100000))
    except ValueError:
        return None


def _apply_line_spacing(pPr, line_height, font_size_px, default_pct=120000):
    """pPr に <a:lnSpc> を書き込む。

    PPT の CJK フォントの既定行間は CSS の約 1.8〜2.0 倍と大きいため、
    CSS の line-height を明示し、大見出しが下の要素に重なることを防ぐ。

    px 指定は <a:spcPts> の固定値、割合・倍率指定は <a:spcPct> へ変換する。
    "normal" は default_pct（120%）を使う。
    """
    spacing = _parse_line_spacing(line_height, font_size_px)
    if spacing is None:
        spacing = ("pct", default_pct)
    # 再実行で重複しないよう、既存の lnSpc を取り除く。
    for old in pPr.findall(qn("a:lnSpc")):
        pPr.remove(old)
    lnSpc = etree.SubElement(pPr, qn("a:lnSpc"))
    kind, val = spacing
    if kind == "pts":
        spc = etree.SubElement(lnSpc, qn("a:spcPts"))
    else:
        spc = etree.SubElement(lnSpc, qn("a:spcPct"))
    spc.set("val", str(val))
    # OOXML の順序に従い、lnSpc は pPr の先頭（buNone / buChar より前）へ置く。
    # pPr の子要素順は lnSpc, spcBef, spcAft, ..., defRPr。
    # lnSpc を先頭へ移動する。
    pPr.remove(lnSpc)
    pPr.insert(0, lnSpc)


def _annotate_baseline_offsets(runs):
    """CSS の上付き・下付き（<sup>/<sub> の vertical-align）を OOXML baseline へ変換する。

    同じ段落で verticalAlign=baseline の最大サイズの run の字形下端を参照基線とし、
    フォントのディセンダーを 0.2em と近似する。自身のサイズの 5% 以上の差だけを記録し、
    参照サイズの 1.2 倍を超える別行の位置差は除く。run["baselinePct"] に 1/1000% 単位で保存する。
    """
    ref = None
    for run in runs:
        if run.get("linebreak") or run.get("inkBottom") is None:
            continue
        fs = float(run.get("fontSize") or 16)
        if str(run.get("verticalAlign", "baseline")) == "baseline" \
                and (ref is None or fs > ref[0]):
            ref = (fs, float(run["inkBottom"]))
    if ref is None:
        return
    ref_fs, ref_ib = ref
    for run in runs:
        if run.get("linebreak") or run.get("inkBottom") is None:
            continue
        if str(run.get("verticalAlign", "baseline")) == "baseline":
            continue
        fs = float(run.get("fontSize") or 16)
        offset_px = (ref_ib - 0.2 * ref_fs) - (float(run["inkBottom"]) - 0.2 * fs)
        if abs(offset_px) > ref_fs * 1.2:
            continue  # 参照 run と同じ表示行にないため、この位置差は採用しない。
        pct = int(round(offset_px / fs * 100000))
        if abs(pct) >= 5000:
            run["baselinePct"] = max(-400000, min(400000, pct))


def _emit_run(paragraph, text, run, text_transform):
    """書式付き run を段落へ追加する。letterSpacing を正確に制御するため OOXML を直接操作する。"""
    if not text:
        return
    # text-transform は run 自身の textTransform を優先し、子要素側の上書きを反映する。
    # 例: 親が text-transform: uppercase、.it-emph の子が text-transform: none。
    effective_transform = run.get("textTransform") or text_transform
    if effective_transform == "uppercase":
        text = text.upper()
    elif effective_transform == "lowercase":
        text = text.lower()

    # 書式の引数を読み取る。
    weight = run.get("fontWeight", "400")
    italic = run.get("fontStyle", "normal") == "italic"
    font_name, exact_weight_face = first_font_for_run(
        run.get("fontFamily", DEFAULT_LATIN_FALLBACK),
        weight,
        run.get("fontStyle", "normal"),
    )
    font_size_px = run.get("fontSize", 16)
    font_size_pt = round(font_size_px * PX_TO_PT, 2)

    try:
        bold = int(weight) >= 600
    except ValueError:
        bold = weight in ("bold", "bolder")
    if exact_weight_face:
        # 埋め込みフォント自体が要求された太さと書体を持つ場合、b/i をさらに設定すると
        # PowerPoint が別の擬似書体を生成することがあるため、指定を無効にする。
        bold = False
        italic = False
    cr, cg, cb, color_alpha = parse_rgba(run.get("color", "rgb(0,0,0)"))
    color_rgb = (cr, cg, cb)

    # letter-spacing は "3.6px" / "normal" などの文字列で渡される。
    ls = run.get("letterSpacing", "normal")
    if isinstance(ls, str) and ls.endswith("px"):
        ls_px = float(ls[:-2])
    else:
        ls_px = 0.0
    # OOXML の spc は 1/100 pt 単位。
    spc_units = int(round(ls_px * PX_TO_PT * 100))

    # CJK と欧文は ea / latin で区別する。文字範囲は text_utils.CJK_RE を参照。
    is_chinese = is_cjk_text(text)

    # <a:r><a:rPr ...><a:rFont/></a:rPr><a:t>...</a:t></a:r> を構築する。
    r_el = etree.SubElement(paragraph._p, qn("a:r"))
    rPr = etree.SubElement(r_el, qn("a:rPr"))
    rPr.set("lang", "zh-CN" if is_chinese else "en-US")
    rPr.set("sz", str(int(round(font_size_pt * 100))))  # OOXML の sz は 1/100 pt 単位。
    if bold:
        rPr.set("b", "1")
    if italic:
        rPr.set("i", "1")
    if spc_units:
        rPr.set("spc", str(spc_units))
    if run.get("baselinePct"):
        rPr.set("baseline", str(run["baselinePct"]))
    rPr.set("dirty", "0")

    # RGBA の文字色は a:alpha も出力する。省略すると暗い背景上の
    # 半透明の文字（補助見出し・フッターなど）が、不透明な主色として表示されてしまう。
    solidFill = etree.SubElement(rPr, qn("a:solidFill"))
    srgb = etree.SubElement(solidFill, qn("a:srgbClr"))
    srgb.set("val", "{:02X}{:02X}{:02X}".format(*color_rgb))
    if color_alpha < 1.0:
        alpha_el = etree.SubElement(srgb, qn("a:alpha"))
        alpha_el.set("val", str(int(round(color_alpha * 100000))))

    # text-shadow を OOXML outerShdw へ変換する。solidFill の後、latin の前に置く。
    shadow = parse_text_shadow(run.get("textShadow", "none"))
    if shadow:
        import math
        dx, dy, blur, (sr, sg, sb, sa) = shadow
        dist_px = math.sqrt(dx * dx + dy * dy)
        if dist_px > 0.5 or blur > 0.5:
            angle_deg = math.degrees(math.atan2(dy, dx))
            if angle_deg < 0:
                angle_deg += 360
            effect_lst = etree.SubElement(rPr, qn("a:effectLst"))
            outer = etree.SubElement(effect_lst, qn("a:outerShdw"))
            outer.set("blurRad", str(int(blur * PX_TO_EMU)))
            outer.set("dist", str(int(dist_px * PX_TO_EMU)))
            outer.set("dir", str(int(angle_deg * 60000)))
            outer.set("algn", "ctr")
            outer.set("rotWithShape", "0")
            shd_clr = etree.SubElement(outer, qn("a:srgbClr"))
            shd_clr.set("val", f"{sr:02X}{sg:02X}{sb:02X}")
            if sa < 1.0:
                shd_a = etree.SubElement(shd_clr, qn("a:alpha"))
                shd_a.set("val", str(int(sa * 100000)))

    # フォントを分け、latin は CSS の最初の候補、ea は CJK フォント（Noto Serif/Sans SC）を使う。
    # PPT は文字に応じて latin / ea を選ぶため、IBM Plex Mono の文字列に含まれる CJK は
    # Noto Sans SC に切り替わり、文字が四角い未定義グリフになることを避けられる。
    #
    # run に CJK 文字を含む場合だけ <a:ea> を出力する。
    # PowerPoint は CJK に ea、欧文に latin を使う。
    # 一方 WPS は ea フォントの送り幅を欧文を含む run 全体へ適用することがあり、
    # 等幅 CJK の Noto Sans SC（約 1em/文字）では欧文まで全角幅になってしまう。
    # 欧文だけの run で ea を省けば、本来の欧文の送り幅を使い、はみ出しや過大な字間を防げる。
    latin_el = etree.SubElement(rPr, qn("a:latin"))
    latin_el.set("typeface", font_name)
    if is_chinese:
        ea_name = cjk_font(run.get("fontFamily", ""), font_name)
        ea_el = etree.SubElement(rPr, qn("a:ea"))
        ea_el.set("typeface", ea_name)
    elif any(ord(ch) > 0x7F for ch in text):
        # PowerPoint は × ÷ ° ± など東アジアの文字幅が曖昧な文字を ea に振り分ける。
        # 欧文 run で ea を省くとテーマ既定の東アジアフォントになり、隣接する太字数字と合わない。
        # この場合は ea にも latin と同じフォントを指定する。同じ字形寸法なので、
        # CJK フォントを ea に指定した場合の WPS の run 全体への送り幅適用を避けられる。
        ea_el = etree.SubElement(rPr, qn("a:ea"))
        ea_el.set("typeface", font_name)
    cs_el = etree.SubElement(rPr, qn("a:cs"))
    cs_el.set("typeface", font_name)

    t_el = etree.SubElement(r_el, qn("a:t"))
    t_el.text = text


def add_svg_picture(slide, rec):
    """measure で取得済みの SVG の PNG 画像を配置する。"""
    r = rec["rect"]
    if r["w"] <= 0 or r["h"] <= 0:
        return
    png_path = rec.get("screenshot")
    if not png_path or not Path(png_path).exists():
        print(f"  [skip svg] no screenshot for {rec.get('marker', '?')}")
        return
    slide.shapes.add_picture(png_path,
                             px_to_emu(r["x"]),
                             px_to_emu(r["y"]),
                             px_to_emu(r["w"]),
                             px_to_emu(r["h"]))


def add_img_picture(slide, rec):
    """measure で取得した <img> の PNG を配置する。元の src は PNG/JPG/SVG/外部 URL に対応する。
    src を直接埋め込まず画像を使うことで、オリジン制約や OOXML の SVG 対応の問題を避ける。"""
    r = rec["rect"]
    if r["w"] <= 0 or r["h"] <= 0:
        return
    png_path = rec.get("screenshot")
    if not png_path or not Path(png_path).exists():
        print(f"  [skip img] no screenshot for {rec.get('src', '?')}")
        return
    slide.shapes.add_picture(png_path,
                             px_to_emu(r["x"]),
                             px_to_emu(r["y"]),
                             px_to_emu(r["w"]),
                             px_to_emu(r["h"]))


def add_canvas_picture(slide, rec):
    """canvas（Chart.js / WebGL / 独自描画）を画像として埋め込む。
    measure は対象ページへの切り替え後、canvas の画素が安定してから取得する。
    """
    r = rec["rect"]
    if r["w"] <= 0 or r["h"] <= 0:
        return
    png_path = rec.get("screenshot")
    if not png_path or not Path(png_path).exists():
        print(f"  [skip canvas] no screenshot for {rec.get('marker', '?')}")
        return
    pic = slide.shapes.add_picture(png_path,
                                    px_to_emu(r["x"]),
                                    px_to_emu(r["y"]),
                                    px_to_emu(r["w"]),
                                    px_to_emu(r["h"]))
    _apply_rotation(pic, rec)
    return pic


def add_deco_snapshot(slide, rec):
    """背景画像・影・疑似要素・平行移動以外の変形などの装飾を画像として埋め込む。

    Playwright の locator.screenshot() は変形後の AABB を取得し、回転や傾斜も画素に含む。
    そのまま rec.rect.x/y/w/h へ配置し、_apply_rotation は呼ばない。
    再度回転させると二重回転と naturalSize による縮小が起こり、大きな回転矩形の表示が崩れる。

    子要素の文字や装飾は通常どおりこの画像より上に描く。
    """
    r = rec["rect"]
    if r["w"] <= 0 or r["h"] <= 0:
        return
    png_path = rec.get("screenshot")
    if not png_path or not Path(png_path).exists():
        return
    pic = slide.shapes.add_picture(png_path,
                                    px_to_emu(r["x"]),
                                    px_to_emu(r["y"]),
                                    px_to_emu(r["w"]),
                                    px_to_emu(r["h"]))
    return pic


def assemble_slide(slide, data):
    """一枚のスライドを組み立てる。"""
    bg_rgb = parse_rgb(data["slide"]["background"])
    add_background(slide, bg_rgb)
    _prepare_text_layouts(data["records"])

    text_records = []
    for rec in data["records"]:
        if rec["kind"] == "shape":
            # ページ全体の section は、背景と同じ不透明色で枠がない場合だけ省略する。
            # 背景は add_background で設定済みで、全画面の図形は WPS で選択・移動できるため。
            # 半透明の全画面マスク（inset:0 + rgba）や異なる色の全画面レイヤーは、色再現のため残す。
            if rec["rect"]["w"] >= SLIDE_W_PX * 0.99 and rec["rect"]["h"] >= SLIDE_H_PX * 0.99:
                deco = rec.get("deco") or {}
                borderless = not any(deco.get(k) for k in
                                     ("borderTop", "borderBottom", "borderLeft", "borderRight"))
                same_as_bg = True
                if deco.get("hasBg"):
                    r_, g_, b_, a_ = parse_rgba(deco.get("bg") or "")
                    same_as_bg = a_ >= 1.0 and (r_, g_, b_) == tuple(bg_rgb)
                if borderless and same_as_bg:
                    continue
            add_shape_box(slide, rec)
        elif rec["kind"] == "text":
            text_records.append(rec)
        elif rec["kind"] == "svg":
            add_svg_picture(slide, rec)
        elif rec["kind"] == "canvas":
            add_canvas_picture(slide, rec)
        elif rec["kind"] == "deco_snapshot":
            add_deco_snapshot(slide, rec)
        elif rec["kind"] == "img":
            add_img_picture(slide, rec)

    # 画像化した SVG/canvas/装飾より上に文字を描き、不透明な画像が
    # 本来その手前に表示すべき位置指定ラベルを覆わないようにする。
    for rec in text_records:
        add_text_box(slide, rec)


def assemble(measurement, out_path: Path):
    """measurement はプロセス内では dict、CLI では Path で受け取る。"""
    if isinstance(measurement, (str, Path)):
        data = json.loads(Path(measurement).read_text(encoding="utf-8"))
    else:
        data = measurement

    # 単一ページと複数ページの両形式に対応する。
    if "slides" in data:
        slides_data = data["slides"]
    else:
        slides_data = [data]

    prs = Presentation()
    prs.slide_width = SLIDE_W_EMU
    prs.slide_height = SLIDE_H_EMU
    blank_layout = _find_blank_layout(prs)

    for i, sdata in enumerate(slides_data):
        slide = prs.slides.add_slide(blank_layout)
        assemble_slide(slide, sdata)
        print(f"  page {i+1:02d}: {len(sdata.get('records', []))} records, theme={sdata['slide']['theme']}")

    out_path.parent.mkdir(parents=True, exist_ok=True)
    prs.save(str(out_path))
    print(f"saved {out_path} ({out_path.stat().st_size:,} B, {len(slides_data)} slides)")


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    assemble(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
