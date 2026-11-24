"""共通CLIと、生成した編集可能なOOXMLを通して検証するテスト。

リポジトリのルートで実行: python -m unittest discover -s tests -v
requirements-pptx.txtの依存とPlaywright Chromiumが必要（README参照）。
"""
from __future__ import annotations

import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest import mock
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from pptx import Presentation
from pptx.enum.shapes import MSO_AUTO_SHAPE_TYPE, MSO_SHAPE_TYPE


ROOT = Path(__file__).resolve().parents[1]
CLI = ROOT / "scripts" / "html_to_pptx.py"
FIXTURES = Path(__file__).parent / "fixtures" / "html_to_pptx"
NS = {
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
    "asvg": "http://schemas.microsoft.com/office/drawing/2016/SVG/main",
}


def run_cli(input_path, output_path, *options):
    return subprocess.run(
        [sys.executable, str(CLI), str(input_path), "--output", str(output_path), *options],
        cwd=ROOT,
        capture_output=True,
        text=True,
        timeout=90,
    )


def text_of(slide):
    return "\n".join(shape.text for shape in slide.shapes if shape.has_text_frame)


class ConversionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory(prefix="uni06-pptx-tests-")
        cls.work = Path(cls.temp.name)
        cls.single_output = cls.work / "single.pptx"
        cls.single_report = cls.work / "single-report.json"
        cls.single_result = run_cli(
            FIXTURES / "single.html", cls.single_output,
            "--report", str(cls.single_report),
        )
        if cls.single_result.returncode:
            cls.temp.cleanup()
            raise RuntimeError("Single-slide conversion failed:\n" + cls.single_result.stdout + cls.single_result.stderr)
        cls.deck_output = cls.work / "deck.pptx"
        cls.deck_report = cls.work / "deck-report.json"
        cls.deck_result = run_cli(
            FIXTURES / "deck.html", cls.deck_output,
            "--mode", "editable", "--report", str(cls.deck_report),
        )
        if cls.deck_result.returncode:
            cls.temp.cleanup()
            raise RuntimeError("Multi-slide conversion failed:\n" + cls.deck_result.stdout + cls.deck_result.stderr)

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def assert_success(self, result):
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def write_html(self, name, body, head=""):
        target = self.work / name
        target.write_text(
            '<!doctype html><html lang="ja"><head><meta charset="utf-8">'
            '<style>html,body{margin:0}.slide{position:relative;width:960px;height:540px;'
            'background:white;font:32px "Hiragino Sans",sans-serif}</style>'
            + head + '</head><body><section class="slide" data-pptx-slide>'
            + body + '</section></body></html>', encoding="utf-8",
        )
        return target

    def test_single_slide_and_report(self):
        prs = Presentation(self.single_output)
        self.assertEqual(len(prs.slides), 1)
        self.assertAlmostEqual(prs.slide_width / prs.slide_height, 16 / 9, places=5)
        report = json.loads(self.single_report.read_text(encoding="utf-8"))
        self.assertEqual(report["mode"], "editable")
        self.assertEqual(report["slide_count"], 1)
        self.assertEqual((report["width_px"], report["height_px"]), (960, 540))
        self.assertGreater(report["slides"][0]["text_boxes"], 0)

    def test_japanese_text_is_native_and_formatted(self):
        prs = Presentation(self.single_output)
        self.assertIn("日本語の授業案内", text_of(prs.slides[0]))
        self.assertIn("編集できるテキスト 2026", text_of(prs.slides[0]))
        with ZipFile(self.single_output) as archive:
            slide_xml = ET.fromstring(archive.read("ppt/slides/slide1.xml"))
        native_text = "".join(el.text or "" for el in slide_xml.findall(".//p:sp/p:txBody//a:t", NS))
        self.assertIn("日本語の授業案内", native_text)
        heading = next(shape for shape in prs.slides[0].shapes if shape.has_text_frame and "日本語" in shape.text)
        heading_runs = [run for paragraph in heading.text_frame.paragraphs for run in paragraph.runs if run.text.strip()]
        self.assertTrue(any(run.font.bold for run in heading_runs))
        self.assertTrue(any(str(run.font.color.rgb) == "123456" for run in heading_runs))
        self.assertTrue(any(run.font.name == "Hiragino Sans" for run in heading_runs))
        ea_fonts = {node.get("typeface") for node in slide_xml.findall(".//a:ea", NS)}
        self.assertIn("Hiragino Sans", ea_fonts)

    def test_native_shapes_have_expected_geometry(self):
        prs = Presentation(self.single_output)
        shapes = prs.slides[0].shapes
        auto_shapes = [shape for shape in shapes if shape.shape_type == MSO_SHAPE_TYPE.AUTO_SHAPE]
        rectangle = next(shape for shape in auto_shapes if shape.auto_shape_type == MSO_AUTO_SHAPE_TYPE.RECTANGLE and abs(shape.width / prs.slide_width - 180 / 960) < .001)
        circle = next(shape for shape in auto_shapes if shape.auto_shape_type == MSO_AUTO_SHAPE_TYPE.OVAL)
        self.assertAlmostEqual(rectangle.left / prs.slide_width, 80 / 960, places=3)
        self.assertAlmostEqual(rectangle.top / prs.slide_height, 160 / 540, places=3)
        self.assertAlmostEqual(rectangle.height / prs.slide_height, 90 / 540, places=3)
        self.assertAlmostEqual(circle.left / prs.slide_width, 310 / 960, places=3)
        self.assertAlmostEqual(circle.width / prs.slide_width, 80 / 960, places=3)
        self.assertTrue(any(shape.shape_type == MSO_SHAPE_TYPE.LINE for shape in shapes), "CSS border-top should remain an editable line")
        self.assertFalse(any(shape.shape_type == MSO_SHAPE_TYPE.PICTURE for shape in shapes), "Basic slide must not become a screenshot")

    def test_multiple_slides_keep_order_and_japanese(self):
        prs = Presentation(self.deck_output)
        self.assertEqual(len(prs.slides), 2)
        self.assertIn("一枚目：画像とベクター", text_of(prs.slides[0]))
        self.assertIn("二枚目：装飾と文字を分離", text_of(prs.slides[1]))
        self.assertIn("グラデーションの上でも文字は編集可能。", text_of(prs.slides[1]))

    def test_table_cells_keep_separate_native_text_and_images(self):
        (self.work / "table-pixel.png").write_bytes((FIXTURES / "pixel.png").read_bytes())
        source = self.write_html(
            "table-cells.html",
            '<h1>左右の教室情報</h1>'
            '<table style="position:absolute;left:80px;top:160px;width:800px;table-layout:fixed;border-collapse:collapse;font-size:24px">'
            '<tbody><tr>'
            '<td style="width:400px;padding:20px;border:1px solid #336699">左側の教室案内<br>'
            '<img src="table-pixel.png" width="64" height="64" style="display:block"></td>'
            '<td style="width:400px;padding:20px;border:1px solid #336699">右側の教室案内<br>'
            '<img src="table-pixel.png" width="64" height="64" style="display:block"></td>'
            '</tr></tbody></table>',
        )
        output = self.work / "table-cells.pptx"
        result = run_cli(source, output)
        self.assert_success(result)
        prs = Presentation(output)
        shapes = list(prs.slides[0].shapes)
        left = next(shape for shape in shapes if shape.has_text_frame and "左側の教室案内" in shape.text)
        right = next(shape for shape in shapes if shape.has_text_frame and "右側の教室案内" in shape.text)
        self.assertIsNot(left, right, "Table cells must not be flattened into one text box")
        self.assertNotIn("右側の教室案内", left.text)
        self.assertLess(left.left + left.width, right.left)
        pictures = sorted((shape for shape in shapes if shape.shape_type == MSO_SHAPE_TYPE.PICTURE), key=lambda shape: shape.left)
        self.assertEqual(len(pictures), 2, "Images inside table cells must not be lost during text extraction")
        self.assertLess(pictures[0].left, prs.slide_width / 2)
        self.assertGreater(pictures[1].left, prs.slide_width / 2)
        self.assertAlmostEqual(pictures[0].width / prs.slide_width, 64 / 960, places=3)
        self.assertAlmostEqual(pictures[1].width / prs.slide_width, 64 / 960, places=3)

    def test_svg_vector_and_relative_image_are_embedded(self):
        prs = Presentation(self.deck_output)
        self.assertGreaterEqual(sum(shape.shape_type == MSO_SHAPE_TYPE.PICTURE for shape in prs.slides[0].shapes), 2)
        with ZipFile(self.deck_output) as archive:
            vectors = [name for name in archive.namelist() if name.startswith("ppt/media/") and name.endswith(".svg")]
            self.assertTrue(vectors, "SVG original must be retained as vector media")
            self.assertIn(b"<path", archive.read(vectors[0]))
            slide_xml = ET.fromstring(archive.read("ppt/slides/slide1.xml"))
            self.assertTrue(slide_xml.findall(".//asvg:svgBlip", NS), "PowerPoint SVG extension must reference the vector asset")
            self.assertTrue(any(name.startswith("ppt/media/") and name.endswith(".png") for name in archive.namelist()))
        scale = prs.slide_width / 960
        self.assertTrue(any(abs(shape.left / scale - 300) < 2 and abs(shape.width / scale - 64) < 2 for shape in prs.slides[0].shapes if shape.shape_type == MSO_SHAPE_TYPE.PICTURE))

    def test_complex_decoration_warns_and_keeps_text_editable(self):
        report = json.loads(self.deck_report.read_text(encoding="utf-8"))
        self.assertTrue(report["warnings"], "Rasterized decorations need a visible warning")
        self.assertIn("WARNING:", self.deck_result.stderr)
        self.assertGreater(report["slides"][1]["text_boxes"], 0)
        self.assertGreater(report["slides"][1]["pictures"], 0)

    def test_svg_local_gradient_references_remain_vector(self):
        source = self.write_html(
            "svg-gradient.html",
            '<h1>SVG内のグラデーション</h1>'
            '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100" viewBox="0 0 160 100" '
            'style="position:absolute;left:80px;top:180px">'
            '<defs><linearGradient id="gradient"><stop offset="0%" stop-color="#336699"/>'
            '<stop offset="100%" stop-color="#ee4455"/></linearGradient></defs>'
            '<rect width="160" height="100" fill="url(#gradient)"/></svg>',
        )
        output = self.work / "svg-gradient.pptx"
        result = run_cli(source, output)
        self.assert_success(result)
        with ZipFile(output) as archive:
            vectors = [name for name in archive.namelist() if name.startswith("ppt/media/") and name.endswith(".svg")]
            self.assertEqual(len(vectors), 1, "Internal gradient URLs must not force raster-only fallback")
            svg = ET.fromstring(archive.read(vectors[0]))
            svg_ns = {"svg": "http://www.w3.org/2000/svg"}
            gradient = svg.find(".//svg:defs/svg:linearGradient", svg_ns)
            self.assertIsNotNone(gradient)
            self.assertEqual(gradient.get("id"), "gradient")
            self.assertEqual(len(gradient.findall("svg:stop", svg_ns)), 2)
            rectangle = svg.find("svg:rect", svg_ns)
            self.assertIsNotNone(rectangle)
            self.assertEqual(rectangle.get("fill", "").replace('"', "").replace("'", ""), "url(#gradient)")
            self.assertNotIn("http", rectangle.get("style", ""), "Computed document URLs must become local SVG fragment references")
            slide_xml = ET.fromstring(archive.read("ppt/slides/slide1.xml"))
            self.assertTrue(slide_xml.findall(".//asvg:svgBlip", NS))

    def test_unsupported_css_is_reported(self):
        source = self.write_html("unsupported.html", '<p style="filter:blur(2px)">フィルター付きの文字</p>')
        report = self.work / "unsupported.json"
        result = run_cli(source, self.work / "unsupported.pptx", "--report", str(report))
        if result.returncode:
            self.assertTrue(result.stderr.strip(), "Failure must explain its cause")
        else:
            warnings = json.loads(report.read_text(encoding="utf-8"))["warnings"]
            self.assertTrue(any("filter" in warning.lower() or "フィルタ" in warning for warning in warnings), warnings)

    def test_visual_mode_is_explicit_and_image_only(self):
        output = self.work / "visual.pptx"
        report = self.work / "visual.json"
        result = run_cli(FIXTURES / "deck.html", output, "--mode", "visual", "--report", str(report))
        self.assert_success(result)
        prs = Presentation(output)
        self.assertEqual(len(prs.slides), 2)
        for slide in prs.slides:
            self.assertEqual(text_of(slide), "")
            self.assertEqual(sum(shape.shape_type == MSO_SHAPE_TYPE.PICTURE for shape in slide.shapes), 1)
        data = json.loads(report.read_text(encoding="utf-8"))
        self.assertEqual(data["mode"], "visual")
        self.assertTrue(data["warnings"], "Visual mode must disclose that text is not editable")

    def test_input_is_unchanged_and_temp_assets_are_not_leaked(self):
        source = self.write_html("immutable.html", "<h1>入力ファイルを保存</h1>")
        before = hashlib.sha256(source.read_bytes()).digest()
        output = self.work / "isolated" / "result.pptx"
        result = run_cli(source, output)
        self.assert_success(result)
        self.assertEqual(hashlib.sha256(source.read_bytes()).digest(), before)
        self.assertEqual({path.name for path in output.parent.iterdir()}, {"result.pptx"})

    def test_non_widescreen_aspect_ratio_is_preserved(self):
        source = self.write_html(
            "four-three.html", "<h1>縦横比を維持</h1>",
            "<style>.slide{width:800px;height:600px}</style>",
        )
        output = self.work / "four-three.pptx"
        result = run_cli(source, output)
        self.assert_success(result)
        prs = Presentation(output)
        self.assertAlmostEqual(prs.slide_width / prs.slide_height, 4 / 3, places=5)

    def test_input_scripts_are_disabled_by_default(self):
        source = self.write_html("script.html", '<h1 id="message">安全な既定値</h1><script>document.getElementById("message").textContent="SCRIPT_EXECUTED";</script>')
        output = self.work / "script.pptx"
        result = run_cli(source, output)
        self.assert_success(result)
        text = text_of(Presentation(output).slides[0])
        self.assertIn("安全な既定値", text)
        self.assertNotIn("SCRIPT_EXECUTED", text)

    def test_explicit_script_option_uses_trusted_local_javascript(self):
        source = self.write_html("trusted-script.html", '<h1 id="message">初期表示</h1><script>document.getElementById("message").textContent="許可したスクリプト";</script>')
        output = self.work / "trusted-script.pptx"
        result = run_cli(source, output, "--allow-scripts")
        self.assert_success(result)
        self.assertIn("許可したスクリプト", text_of(Presentation(output).slides[0]))

    def test_network_is_blocked_without_opt_in(self):
        requests = []

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                requests.append(self.path)
                self.send_response(200)
                self.send_header("Content-Type", "text/css")
                self.end_headers()
                self.wfile.write(b"h1 { color: red }")

            def log_message(self, *_args):
                pass

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            url = "http://127.0.0.1:%d/external.css" % server.server_address[1]
            source = self.write_html("network.html", "<h1>ローカルで変換</h1>", '<link rel="stylesheet" href="' + url + '">')
            report = self.work / "network.json"
            result = run_cli(source, self.work / "network.pptx", "--report", str(report))
            self.assert_success(result)
            self.assertEqual(requests, [], "Default conversion must not contact external servers")
            warnings = json.loads(report.read_text(encoding="utf-8"))["warnings"]
            self.assertTrue(any("127.0.0.1" in warning for warning in warnings), warnings)
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=5)

    def test_selector_failure_does_not_fall_back_to_visual(self):
        output = self.work / "selector-failure.pptx"
        result = run_cli(FIXTURES / "single.html", output, "--mode", "editable", "--selector", ".does-not-exist")
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(output.exists())
        self.assertTrue(result.stderr.strip(), "Failure must explain its cause")

    def test_missing_input_reports_cause(self):
        output = self.work / "missing.pptx"
        result = run_cli(self.work / "does-not-exist.html", output)
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(output.exists())
        self.assertIn("does-not-exist.html", result.stderr)

    def test_late_engine_failure_preserves_existing_output(self):
        # ブラウザでの測定後、成果物を確定する前に意図的なエラーを発生させる。
        # Python APIとCLIの共通経路で、visualモードへ切り替わらないことを確認する。
        from scripts.html_to_pptx import convert_html

        output = self.work / "existing-output.pptx"
        original = b"existing export must survive an engine failure"
        output.write_bytes(original)
        with mock.patch("scripts.pptx_engine.assemble_editable", side_effect=RuntimeError("deliberate engine failure")) as engine:
            with self.assertRaisesRegex(RuntimeError, "deliberate engine failure"):
                convert_html(FIXTURES / "single.html", output)
            engine.assert_called_once()
        self.assertEqual(output.read_bytes(), original)
        self.assertFalse(any(self.work.glob(".html-to-pptx-*")), "Failed exports must clean temporary assets")

    def test_mixed_page_sizes_fail_with_explicit_guidance(self):
        source = self.write_html("mixed-sizes.html", "<h1>ワイド</h1>")
        source.write_text(source.read_text(encoding="utf-8").replace(
            "</body>", '<section class="slide" data-pptx-slide style="width:800px;height:600px"><h1>標準</h1></section></body>',
        ), encoding="utf-8")
        output = self.work / "mixed-sizes.pptx"
        result = run_cli(source, output)
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(output.exists())
        self.assertIn("different sizes", result.stderr)
        self.assertIn("--width", result.stderr)
        self.assertIn("--height", result.stderr)

    def test_parent_asset_root_loads_sibling_images(self):
        asset_root = self.work / "parent-assets"
        slides = asset_root / "slides"
        images = asset_root / "images"
        slides.mkdir(parents=True)
        images.mkdir()
        (images / "local.png").write_bytes((FIXTURES / "pixel.png").read_bytes())
        source = slides / "source.html"
        source.write_text(
            '<!doctype html><meta charset="utf-8"><section data-pptx-slide style="position:relative;width:960px;height:540px">'
            '<h1>同じプロジェクトの画像</h1><img src="../images/local.png" width="64" height="64"></section>',
            encoding="utf-8",
        )
        output = self.work / "parent-assets.pptx"
        report = self.work / "parent-assets.json"
        result = run_cli(source, output, "--asset-root", str(asset_root), "--report", str(report))
        self.assert_success(result)
        self.assertTrue(any(shape.shape_type == MSO_SHAPE_TYPE.PICTURE for shape in Presentation(output).slides[0].shapes))
        warnings = json.loads(report.read_text(encoding="utf-8"))["warnings"]
        self.assertFalse(any("Missing or blocked image" in warning for warning in warnings), warnings)

    def test_asset_symlink_cannot_escape_selected_root(self):
        asset_root = self.work / "symlink-assets"
        asset_root.mkdir()
        outside = self.work / "outside-root.png"
        outside.write_bytes((FIXTURES / "pixel.png").read_bytes())
        (asset_root / "escape.png").symlink_to(outside)
        source = asset_root / "source.html"
        source.write_text(
            '<!doctype html><meta charset="utf-8"><section data-pptx-slide style="width:960px;height:540px">'
            '<h1>範囲外は読まない</h1><img src="escape.png" width="64" height="64"></section>',
            encoding="utf-8",
        )
        report = self.work / "symlink-assets.json"
        result = run_cli(source, self.work / "symlink-assets.pptx", "--asset-root", str(asset_root), "--report", str(report))
        if result.returncode:
            self.assertTrue(result.stderr.strip())
        else:
            warnings = json.loads(report.read_text(encoding="utf-8"))["warnings"]
            self.assertTrue(any("escape.png" in warning for warning in warnings), warnings)

    def test_dom_shape_order_preserves_covering_rectangle(self):
        source = self.write_html(
            "cover-order.html",
            '<h1 style="position:absolute;left:80px;top:50px;margin:0">背面の編集可能文字</h1>'
            '<div style="position:absolute;left:80px;top:50px;width:600px;height:100px;background:#ee4455"></div>',
        )
        output = self.work / "cover-order.pptx"
        result = run_cli(source, output)
        self.assert_success(result)
        shapes = list(Presentation(output).slides[0].shapes)
        text_index = next(i for i, shape in enumerate(shapes) if shape.has_text_frame and "背面の編集可能文字" in shape.text)
        covering_index = next(i for i, shape in enumerate(shapes) if shape.shape_type == MSO_SHAPE_TYPE.AUTO_SHAPE and str(shape.fill.fore_color.rgb) == "EE4455")
        self.assertLess(text_index, covering_index, "Later DOM shape must cover earlier text in PowerPoint")


if __name__ == "__main__":
    unittest.main()
