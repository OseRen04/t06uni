"""固定したHTML測定・PPTX組み立てエンジン用のアダプター。

上流コードのコメント・説明文のみを日本語化し、処理の補正はこのファイルに集約する。
96dpiでの座標、日本語フォント情報、レコード順の描画を補い、SVG原本と
旧版のPowerPoint用にブラウザで描画したPNG代替画像を併せて保持する。
"""
from __future__ import annotations

import copy
from functools import lru_cache
import importlib
from pathlib import Path
import re
import sys
from threading import RLock
from types import ModuleType

VENDOR = Path(__file__).resolve().parents[1] / "vendor" / "html-to-editable-pptx"
_ASSEMBLY_LOCK = RLock()
_ASVG_NS = "http://schemas.microsoft.com/office/drawing/2016/SVG/main"
_SVG_EXT_URI = "{96DAC541-7B7A-43D3-8B79-37D633B846F1}"


@lru_cache(maxsize=1)
def load_engine() -> tuple[ModuleType, ModuleType]:
    """測定・組み立てモジュールの組を返す。フォントの取得・インストールは行わない。"""
    if not VENDOR.is_dir():
        raise RuntimeError(f"Pinned HTML-to-PPTX engine is missing: {VENDOR}")
    # 上流のスクリプトはmeasure()内のadaptersなど、同じディレクトリのモジュールを参照する。
    # 元のインポート方法を維持するため、同梱ディレクトリを検索パスへ追加する。
    sys.path.insert(0, str(VENDOR))
    measure = importlib.import_module("measure")
    assemble = importlib.import_module("assemble")
    for module in (measure, assemble):
        if Path(module.__file__).resolve().parent != VENDOR:
            raise RuntimeError(f"Conflicting Python module loaded: {module.__name__}")
    # 上流ではTABLE/THEAD/TBODYが1つのインライン文字列とみなされ、セルの配置や画像が欠落する。
    # 既存の走査対象タグを拡張し、セルごとに位置・文字・画像を測定する。
    table_anchor = "'FIGURE','FIGCAPTION','TABLE','PRE','BLOCKQUOTE',"
    if measure.EXTRACT_JS.count(table_anchor) != 1:
        raise RuntimeError("Pinned engine text traversal changed; review the table adapter")
    measure.EXTRACT_JS = measure.EXTRACT_JS.replace(
        table_anchor,
        table_anchor + "\n                              "
        "'THEAD','TBODY','TFOOT','TR','TH','TD','CAPTION','COLGROUP','COL',",
        1,
    )
    return measure, assemble


def _east_asian_font(assemble: ModuleType, font_stack: str, latin_name: str) -> str:
    """上流の簡体字フォントへの代替を避け、CSSで指定した日本語・CJKフォントを使う。"""
    families = [family.strip().strip("\"'") for family in font_stack.split(",")]
    cjk_name = re.compile(
        r"hiragino|meiryo|mincho|gothic|\bipa|\bcjk\b|\b(?:sans|serif)\s+(?:jp|sc|tc|kr)\b|"
        r"ゴシック|明朝|メイリオ|ヒラギノ|游|宋体|黑体|微软雅黑",
        re.IGNORECASE,
    )
    for family in families:
        if family and cjk_name.search(family):
            return family
    # 汎用CSSフォント名の代替はPowerPointに任せる。
    # 明示された書体名を保持し、別言語の書体への置換やネットワークからのフォント取得は行わない。
    return assemble.first_font(font_stack) if font_stack else latin_name


def _add_svg_vector(slide, picture, svg_xml: str | bytes) -> None:
    """MicrosoftのSVG画像拡張で原本を添付し、PNG代替画像も保持する。"""
    from lxml import etree
    from pptx.opc.constants import RELATIONSHIP_TYPE as RT
    from pptx.opc.package import Part
    from pptx.oxml.ns import qn

    blob = svg_xml.encode("utf-8") if isinstance(svg_xml, str) else svg_xml
    parser = etree.XMLParser(resolve_entities=False, no_network=True)
    svg = etree.fromstring(blob, parser=parser)
    if svg.tag != "{http://www.w3.org/2000/svg}svg":
        raise ValueError("Vector SVG must have an SVG namespace and an <svg> root")
    if svg.getroottree().docinfo.doctype:
        raise ValueError("DOCTYPE is not allowed in embedded SVG")
    for element in svg.iter():
        if not isinstance(element.tag, str):
            continue
        tag = etree.QName(element).localname.lower()
        if tag == "script":
            raise ValueError("Scripts are not allowed in embedded SVG")
        values = list(element.attrib.values())
        if tag == "style":
            stylesheet = "".join(element.itertext())
            if re.search(r"@import\b", stylesheet, re.IGNORECASE):
                raise ValueError("External CSS imports are not allowed in embedded SVG")
            values.append(stylesheet)
        for value in values:
            for _, resource in re.findall(r"url\(\s*(['\"]?)(.*?)\1\s*\)", value, re.IGNORECASE):
                if not resource.strip().startswith(("#", "data:")):
                    raise ValueError("SVG CSS resources must be embedded as data URLs")
        for attribute, value in element.attrib.items():
            name = etree.QName(attribute).localname.lower()
            if name.startswith("on"):
                raise ValueError("Event handlers are not allowed in embedded SVG")
            if name in {"href", "src"} and not value.startswith(("#", "data:")):
                raise ValueError("SVG resources must be embedded as data URLs")

    package = slide.part.package
    partname = package.next_partname("/ppt/media/vector%d.svg")
    vector_part = Part(partname, "image/svg+xml", package, blob)
    rid = slide.part.relate_to(vector_part, RT.IMAGE)
    blip = picture._element.find(".//" + qn("a:blip"))
    if blip is None:
        raise RuntimeError("SVG fallback picture has no DrawingML blip")
    extension_list = etree.SubElement(blip, qn("a:extLst"))
    extension = etree.SubElement(extension_list, qn("a:ext"), uri=_SVG_EXT_URI)
    svg_blip = etree.SubElement(
        extension, f"{{{_ASVG_NS}}}svgBlip", nsmap={"asvg": _ASVG_NS},
    )
    svg_blip.set(qn("r:embed"), rid)


def assemble_editable(
    measurement: dict, output: Path, width: int, height: int,
) -> None:
    """編集可能な文字・基本図形、画像、SVGベクター画像を組み立てる。

    レコードは受け取った順に描画する。CSSの重なり順は呼び出し側で整える。
    SVGは拡大縮小可能な画像として保持し、内部のパスは個別編集できない。
    複雑なCSS装飾はPNGとして保持する。
    """
    if width <= 0 or height <= 0:
        raise ValueError("Slide dimensions must be positive")
    from pptx import Presentation
    from pptx.oxml.ns import qn

    _, assemble = load_engine()
    data = copy.deepcopy(measurement)
    slides = data.get("slides", [data])
    if not slides:
        raise ValueError("No slides were measured")
    constants = {
        "SLIDE_W_PX": width,
        "SLIDE_H_PX": height,
        "SLIDE_W_EMU": round(width * 9525),
        "SLIDE_H_EMU": round(height * 9525),
        "PX_TO_EMU": 9525,
        "PX_TO_PT": 0.75,
    }
    with _ASSEMBLY_LOCK:
        previous = {name: getattr(assemble, name) for name in constants}
        previous_cjk_font = assemble.cjk_font
        try:
            for name, value in constants.items():
                setattr(assemble, name, value)
            assemble.cjk_font = lambda stack, latin: _east_asian_font(assemble, stack, latin)
            presentation = Presentation()
            presentation.slide_width = constants["SLIDE_W_EMU"]
            presentation.slide_height = constants["SLIDE_H_EMU"]
            layout = assemble._find_blank_layout(presentation)
            for slide_data in slides:
                slide = presentation.slides.add_slide(layout)
                background = slide_data.get("slide", {}).get("background", "rgb(255,255,255)")
                assemble.add_background(slide, assemble.parse_rgb(background))
                records = slide_data.get("records", [])
                assemble._prepare_text_layouts(records)
                for record in records:
                    kind = record.get("kind")
                    if kind == "text":
                        textbox = assemble.add_text_box(slide, record)
                        for run in textbox._element.iter(qn("a:rPr")):
                            if run.get("lang") == "zh-CN":
                                run.set("lang", "ja-JP")
                    elif kind == "shape":
                        assemble.add_shape_box(slide, record)
                    elif kind in {"svg", "img", "canvas", "deco_snapshot"}:
                        screenshot = record.get("screenshot")
                        if not screenshot or not Path(screenshot).is_file():
                            raise ValueError(
                                f"Missing browser snapshot for {kind}: {record.get('marker', '?')}"
                            )
                        before = len(slide.shapes)
                        handlers = {
                            "svg": assemble.add_svg_picture,
                            "img": assemble.add_img_picture,
                            "canvas": assemble.add_canvas_picture,
                            "deco_snapshot": assemble.add_deco_snapshot,
                        }
                        handlers[kind](slide, record)
                        if kind == "svg" and record.get("svg_xml"):
                            if len(slide.shapes) != before + 1:
                                raise ValueError("Could not create SVG fallback picture")
                            _add_svg_vector(slide, slide.shapes[-1], record["svg_xml"])
                    else:
                        raise ValueError(f"Unsupported measurement record type: {kind!r}")
            output = Path(output)
            output.parent.mkdir(parents=True, exist_ok=True)
            presentation.save(output)
        finally:
            for name, value in previous.items():
                setattr(assemble, name, value)
            assemble.cjk_font = previous_cjk_font
