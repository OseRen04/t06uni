"""embed_fonts.py — fonts/内のTTFを指定したPPTXへ埋め込む。

測定JSONの全ページで使う文字に絞ってサブセット化し、14MBのフォント全体の埋め込みを避ける。

使用方法:
    python embed_fonts.py <in.pptx> <measurement.json> <out.pptx>

OOXMLのフォント埋め込み構造:
- ppt/fonts/fontN.fntdata           （TTFのデータを.fntdata拡張子で保存）
- ppt/_rels/presentation.xml.rels   （TTFごとにRelationshipを追加）
- ppt/presentation.xml              （<p:embeddedFontLst>に書体ごとの項目を追加）
- [Content_Types].xml               （拡張子のDefault定義を追加）
"""
import io
import json
import shutil
import sys
import zipfile
from pathlib import Path

from fontTools.subset import Subsetter
from fontTools.ttLib import TTFont
from lxml import etree

from font_paths import CACHE_DIR

# フォント設定を一元管理し、assemble.py / preflight.pyで対応表を生成する。
# フィールド: typeface（OOXMLのフォント名）/ charset / pitchFamily（<p:font>の必須属性）
#       / cjk / style（serif/sans/mono。欧文とCJKのフォントを対応付ける）
#       / slots（{regular,bold,italic,boldItalic}とTTFファイル名の対応）
#       / aliases（source-han系など、CSS上で同じ書体へ対応させる別名）
#
# 起動時は空。変換時にfont_resolverがHTMLで使用するフォントだけを登録する。
# 上流実装では欧文にGoogle Fonts CSS API、CJKにVARIABLE_RECIPESの直接URLを使う。
FONT_PLAN: list[dict] = []


# assemble.py / preflight.pyで使用する設定参照用の関数。

def bundled_family_names_lower() -> set[str]:
    """CSSのfont-familyに対応する書体名と別名を小文字で返す。
    preflight.pyで組み込み以外のフォントか判定するために使う。"""
    s = set()
    for p in FONT_PLAN:
        s.add(p["typeface"].lower())
        for a in p.get("aliases", []):
            s.add(a.lower())
    return s


def cjk_typefaces() -> set[str]:
    """cjk=Trueの書体名を、大文字・小文字を保って返す。"""
    return {p["typeface"] for p in FONT_PLAN if p.get("cjk")}


def family_alias_map() -> dict[str, str]:
    """CSSの書体名・別名とOOXMLの書体名の対応表を返す。
    書体自身への対応も含み、assemble.first_font()から参照する。"""
    m = {}
    for p in FONT_PLAN:
        m[p["typeface"]] = p["typeface"]
        m[p["typeface"].lower()] = p["typeface"]
        for a in p.get("aliases", []):
            m[a] = p["typeface"]
            m[a.lower()] = p["typeface"]
    return m


def weighted_family_map() -> dict[tuple[str, int, bool], str]:
    """CSSの書体名・別名の小文字表記、ウェイト、斜体の組をOOXMLの書体へ対応付ける。

    ウェイトごとに別書体として埋め込むフォントに使用する。
    例: CSS `Syne` 700 -> OOXML `Syne 700`、`Syne` 800 -> `Syne 800`。
    """
    m: dict[tuple[str, int, bool], str] = {}
    for p in FONT_PLAN:
        css_family = p.get("cssFamily")
        source_weight = p.get("sourceWeight")
        source_italic = bool(p.get("sourceItalic", False))
        if not css_family or source_weight is None:
            continue
        names = [css_family, *p.get("aliases", [])]
        for name in names:
            m[(name.lower(), int(source_weight), source_italic)] = p["typeface"]
    return m


def cjk_for_style(latin_style: str | None) -> str:
    """欧文フォントの種別（serif/sans/mono）に合うCJKフォントを選ぶ。
    CJKの等幅フォントがないため、monoもsansへフォールバックする。"""
    target = latin_style or "sans"
    if target == "mono":
        target = "sans"  # CJKの等幅フォントは定義されていない。
    for p in FONT_PLAN:
        if p.get("cjk") and p.get("style") == target:
            return p["typeface"]
    # 一致する種別がなければ、最初のCJKフォントを使う。
    for p in FONT_PLAN:
        if p.get("cjk"):
            return p["typeface"]
    return "Noto Sans SC"


def style_of_typeface(typeface: str) -> str | None:
    """書体名から種別を取得し、cjk_font()で欧文とCJKの種別を対応させる。"""
    for p in FONT_PLAN:
        if p["typeface"] == typeface:
            return p.get("style")
    return None

NS_P = "http://schemas.openxmlformats.org/presentationml/2006/main"
NS_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
NS_CT = "http://schemas.openxmlformats.org/package/2006/content-types"
NS_RELS = "http://schemas.openxmlformats.org/package/2006/relationships"


def chars_from_measurement(meas: dict) -> set[str]:
    """測定結果（slidesの一覧を含む）に登場するすべての文字を集める。"""
    chars: set[str] = set()
    slides = meas.get("slides") if "slides" in meas else [meas]
    for s in slides:
        for rec in s.get("records", []):
            for run in rec.get("runs", []) or []:
                t = run.get("text", "") or ""
                chars.update(t)
            txt = rec.get("text", "") or ""
            chars.update(txt)
            # 組み立て時のtext-transformによる変換に備え、大文字・小文字の両方を含める。
            chars.update(txt.upper())
            chars.update(txt.lower())
    # 基本的な記号と英数字も含めておく。
    chars.update(" ·—–-,，。.:：;；()（）/0123456789"
                 "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz")
    return chars


def subset_ttf(path_in: Path, chars: set[str]) -> bytes:
    font = TTFont(str(path_in))
    sub = Subsetter()
    text = "".join(sorted(chars))
    sub.populate(text=text)
    sub.subset(font)
    buf = io.BytesIO()
    font.save(buf)
    return buf.getvalue()


def embed(in_pptx: Path, measurement, out_pptx: Path):
    """measurementは辞書（直接呼び出し）またはPath/文字列（CLI）で指定できる。"""
    if isinstance(measurement, (str, Path)):
        meas = json.loads(Path(measurement).read_text(encoding="utf-8"))
    else:
        meas = measurement
    chars = chars_from_measurement(meas)
    print(f"汇总 {len(chars)} 个唯一字符用于 subset")

    # 1) 重複を除いてTTFを集め、各ファイルを1回ずつサブセット化する。
    file_blobs: dict[str, bytes] = {}
    for plan in FONT_PLAN:
        for slot, fname in plan["slots"].items():
            if fname in file_blobs:
                continue
            ttf_path = CACHE_DIR / fname
            if not ttf_path.exists():
                raise FileNotFoundError(f"字体未缓存：{ttf_path}（font_resolver 应已下载，可能离线 / GF 失败）")
            blob = subset_ttf(ttf_path, chars)
            file_blobs[fname] = blob
            print(f"  subset {fname:<32} {ttf_path.stat().st_size:>11,} → {len(blob):>9,} B")

    # 2) PPTXを複製し、ZIP内のXMLを編集する。
    shutil.copyfile(in_pptx, out_pptx)
    with zipfile.ZipFile(out_pptx, "r") as zin:
        entries = {n: zin.read(n) for n in zin.namelist()}

    # 3) ppt/fonts/へフォントを書き込み、各ファイルにrIdを割り当てる。
    file_to_rid: dict[str, str] = {}
    for i, (fname, blob) in enumerate(file_blobs.items(), start=1):
        part = f"ppt/fonts/font{i}.fntdata"
        entries[part] = blob
        file_to_rid[fname] = f"rIdFont{i}"

    # 4) presentation.xml.relsへ、ファイルごとのRelationshipを追加する。
    rels_path = "ppt/_rels/presentation.xml.rels"
    rels = etree.fromstring(entries[rels_path])
    # 再実行で重複しないよう、以前のフォントのRelationshipを削除する。
    for old in rels.findall(f"{{{NS_RELS}}}Relationship"):
        if old.get("Type", "").endswith("/font"):
            rels.remove(old)
    for i, (fname, rid) in enumerate(file_to_rid.items(), start=1):
        rel = etree.SubElement(rels, f"{{{NS_RELS}}}Relationship")
        rel.set("Id", rid)
        rel.set("Type", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/font")
        rel.set("Target", f"fonts/font{i}.fntdata")
    entries[rels_path] = etree.tostring(rels, xml_declaration=True, encoding="UTF-8", standalone=True)

    # 5) ppt/presentation.xmlへ<p:embeddedFontLst>を挿入する。
    pres_path = "ppt/presentation.xml"
    pres = etree.fromstring(entries[pres_path])
    for old in pres.findall(f"{{{NS_P}}}embeddedFontLst"):
        pres.remove(old)
    emb_list = etree.SubElement(pres, f"{{{NS_P}}}embeddedFontLst")
    for plan in FONT_PLAN:
        emb = etree.SubElement(emb_list, f"{{{NS_P}}}embeddedFont")
        font_el = etree.SubElement(emb, f"{{{NS_P}}}font")
        font_el.set("typeface", plan["typeface"])
        font_el.set("charset", plan["charset"])
        font_el.set("pitchFamily", plan["pitchFamily"])
        for slot in ("regular", "bold", "italic", "boldItalic"):
            if slot in plan["slots"]:
                fname = plan["slots"][slot]
                rid = file_to_rid[fname]
                slot_el = etree.SubElement(emb, f"{{{NS_P}}}{slot}")
                slot_el.set(f"{{{NS_R}}}id", rid)
    _reorder_pres_children(pres)
    entries[pres_path] = etree.tostring(pres, xml_declaration=True, encoding="UTF-8", standalone=True)

    # 6) [Content_Types].xmlへfntdataのDefault定義を追加する。
    ct_path = "[Content_Types].xml"
    ct = etree.fromstring(entries[ct_path])
    has_default = any(d.get("Extension") == "fntdata"
                      for d in ct.findall(f"{{{NS_CT}}}Default"))
    if not has_default:
        d = etree.Element(f"{{{NS_CT}}}Default")
        d.set("Extension", "fntdata")
        d.set("ContentType", "application/x-fontdata")
        ct.insert(0, d)
    entries[ct_path] = etree.tostring(ct, xml_declaration=True, encoding="UTF-8", standalone=True)

    # 7) ZIPを書き出す。
    with zipfile.ZipFile(out_pptx, "w", zipfile.ZIP_DEFLATED) as zout:
        for name, data in entries.items():
            zout.writestr(name, data)
    print(f"saved {out_pptx} ({out_pptx.stat().st_size:,} B)")


def _reorder_pres_children(pres):
    order = [
        "sldMasterIdLst", "notesMasterIdLst", "handoutMasterIdLst",
        "sldIdLst", "sldSz", "notesSz", "smartTags",
        "embeddedFontLst", "custShowLst", "photoAlbum", "custDataLst",
        "kinsoku", "defaultTextStyle", "modifyVerifier", "extLst",
    ]
    rank = {name: i for i, name in enumerate(order)}
    children = list(pres)
    def keyfn(el):
        tag = etree.QName(el.tag).localname
        return rank.get(tag, len(order))
    children.sort(key=keyfn)
    for el in children:
        pres.remove(el)
    for el in children:
        pres.append(el)


if __name__ == "__main__":
    if len(sys.argv) < 4:
        print(__doc__)
        sys.exit(1)
    embed(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve(), Path(sys.argv[3]).resolve())
