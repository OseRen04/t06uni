#!/usr/bin/env python3
"""アプリケーション・Codex・Claude Codeで共有するローカルHTMLスライド変換。

Pythonからconvert_html()を呼ぶか、このファイルを--help付きで実行して使い方を確認する。
描画・変換はローカルで行い、入力HTMLのスクリプト実行と外部通信には明示的な指定が必要。
"""
from __future__ import annotations

import argparse
import contextlib
import functools
import io
import json
import mimetypes
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit


class ConversionError(RuntimeError):
    """原因を報告できる変換エラー。変換モードは自動で切り替えない。"""


class _AssetHandler(BaseHTTPRequestHandler):
    """指定された素材ルート内の通常ファイルだけを配信する。"""

    def __init__(self, *args, root: Path, allow_scripts=False, **kwargs):
        self.root = root
        self.allow_scripts = allow_scripts
        super().__init__(*args, **kwargs)

    def log_message(self, *_args):
        pass

    def do_GET(self):
        relative = unquote(urlsplit(self.path).path).lstrip("/")
        path = (self.root / relative).resolve()
        if not path.is_relative_to(self.root) or not path.is_file():
            self.send_error(404, "Asset not found inside asset root")
            return
        try:
            data = path.read_bytes()
        except OSError:
            self.send_error(404, "Cannot read asset")
            return
        self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(path.name)[0] or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if not self.allow_scripts:
            # 入力HTMLのスクリプト・イベント・Workerを遮断しつつ、
            # Playwrightによる測定用JavaScriptとrequestAnimationFrameは使用可能にする。
            self.send_header("Content-Security-Policy", "script-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()
        self.wfile.write(data)


@contextlib.contextmanager
def _asset_server(root, allow_scripts=False):
    handler = functools.partial(_AssetHandler, root=root, allow_scripts=allow_scripts)
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


_DISCOVER = r"""(selector) => {
    let nodes, source;
    if (selector) {
        nodes = [...document.querySelectorAll(selector)]; source = selector;
    } else {
        for (const candidate of ['[data-pptx-slide]', '.slide',
             '.reveal .slides section', 'svg[data-marpit-svg] foreignObject > section',
             '.marpit > section', '.cover, .toc, section.doc']) {
            nodes = [...document.querySelectorAll(candidate)];
            if (nodes.length) { source = candidate; break; }
        }
        if (!nodes || !nodes.length) { nodes = [document.body]; source = 'body'; }
    }
    // Revealの縦方向グループはsectionを内包するため、末端のスライドだけをページにする。
    nodes = nodes.filter(n => !nodes.some(other => n !== other && n.contains(other)));
    if (!nodes.length) throw new Error('No slides match selector: ' + selector);
    for (const old of document.querySelectorAll('[data-pptx-slide]')) old.removeAttribute('data-pptx-slide');
    for (const n of nodes) n.setAttribute('data-pptx-slide', '');
    window.__exportSlides = nodes;
    const sizes = nodes.map(n => {
        const cs = getComputedStyle(n), rect = n.getBoundingClientRect();
        // offsetWidthでMarpのSVGコンテナを含むプレゼン表示用CSSの拡大縮小を除外する。
        return {w: n.offsetWidth || parseFloat(cs.width) || rect.width,
                h: n.offsetHeight || parseFloat(cs.height) || rect.height};
    });
    return {source, sizes, scripts: document.querySelectorAll('script').length};
}"""

_NORMALIZE = r"""({width, height}) => {
    // MarpはSVGのforeignObject内にXHTMLのsectionを置く。CSSセレクターを維持し、
    // 外側のSVG・foreignObjectからプレゼン表示用の拡大縮小だけを取り除く。
    for (const slide of window.__exportSlides) {
        let parent = slide.parentElement;
        while (parent && parent !== document.body) {
            const tag = parent.tagName.toLowerCase();
            if (tag === 'svg' && parent.hasAttribute('data-marpit-svg')) {
                parent.setAttribute('viewBox', `0 0 ${width} ${height}`);
                parent.style.cssText += `;position:fixed!important;top:0!important;left:0!important;width:${width}px!important;height:${height}px!important;transform:none!important;`;
            }
            if (tag === 'foreignobject') {
                parent.setAttribute('width', width); parent.setAttribute('height', height);
                parent.setAttribute('x', 0); parent.setAttribute('y', 0);
            }
            parent = parent.parentElement;
        }
    }
    const style = document.createElement('style');
    style.textContent = `html,body {margin:0!important;}
      [data-pptx-slide] {visibility:hidden!important;}
      [data-pptx-slide][data-pptx-target] {visibility:visible!important;box-sizing:border-box!important;}
      *,*::before,*::after {animation:none!important;transition:none!important;caret-color:transparent!important;}`;
    document.head.append(style);
}"""

_INSPECT = r"""() => {
    const root = document.querySelector('[data-pptx-target]');
    const issues = new Set();
    for (const el of [root, ...root.querySelectorAll('*')]) {
        const s = getComputedStyle(el);
        if (s.display === 'none' || s.visibility === 'hidden') continue;
        for (const prop of ['clip-path','mask-image','filter','backdrop-filter','mix-blend-mode']) {
            const v = s.getPropertyValue(prop);
            if (v && v !== 'none' && v !== 'normal') issues.add(`Unsupported CSS ${prop}: ${v} (layout/appearance may differ)`);
        }
        if (el !== root && s.zIndex !== 'auto' && s.position !== 'static')
            issues.add('CSS stacking contexts/z-index are approximated by DOM order');
        if (el.tagName === 'VIDEO' || el.tagName === 'IFRAME')
            issues.add('Video/iframe content is not converted into editable objects');
        if (el.tagName === 'IMG' && (!el.complete || el.naturalWidth === 0))
            issues.add('Missing or blocked image: ' + el.getAttribute('src'));
    }
    const r = root.getBoundingClientRect();
    if (root.scrollWidth > r.width + 2 || root.scrollHeight > r.height + 2)
        issues.add('Slide content overflows its page; it is not automatically paginated');
    return [...issues];
}"""

_SVG = r"""(marker) => {
    const svg = document.querySelector(`[data-pptx-svg-id="${marker}"]`);
    if (!svg) return null;
    const clone = svg.cloneNode(true);
    const originals = [svg, ...svg.querySelectorAll('*')];
    const copies = [clone, ...clone.querySelectorAll('*')];
    const props = ['fill','fill-opacity','fill-rule','stroke','stroke-width',
      'stroke-opacity','stroke-dasharray','stroke-linecap','stroke-linejoin',
      'opacity','color','font-family','font-size','font-weight','font-style',
      'text-anchor','dominant-baseline','visibility','display','stop-color','stop-opacity'];
    // foreignObjectはHTMLの描画機能を必要とする。削除するとSVGの表示内容が欠落するため、
    // 含まれる場合はPNG代替画像を使用する。
    let external = Boolean(svg.querySelector('foreignObject'));
    const normalizeURL = value => {
        if (value.startsWith('#') || value.startsWith('data:')) return value;
        try {
            const url = new URL(value, document.baseURI);
            if (url.hash && url.href.split('#')[0] === location.href.split('#')[0]) return url.hash;
        } catch (_) {}
        external = true;
        return value;
    };
    const normalizePaint = value => value.replace(/url\(([^)]+)\)/gi, (_, target) => {
        const url = normalizeURL(target.trim().replace(/^["']|["']$/g, ''));
        return `url("${url}")`;
    });
    originals.forEach((el,i) => {
        const cs = getComputedStyle(el);
        for (const p of props) copies[i].style.setProperty(p, normalizePaint(cs.getPropertyValue(p)));
        for (const a of [...copies[i].attributes]) {
            if (/^on/i.test(a.name)) copies[i].removeAttribute(a.name);
            if (a.localName === 'href') copies[i].setAttributeNS(a.namespaceURI, a.name, normalizeURL(a.value));
            else if (/url\(/i.test(a.value)) copies[i].setAttributeNS(a.namespaceURI, a.name, normalizePaint(a.value));
        }
    });
    for (const el of clone.querySelectorAll('script,style,foreignObject')) el.remove();
    clone.setAttribute('xmlns','http://www.w3.org/2000/svg');
    // 外部リソースに依存するSVGは、ローカルで撮影したPNG代替画像を使う。
    return {xml: external ? null : new XMLSerializer().serializeToString(clone), external};
}"""


def _origin(value):
    parsed = urlsplit(value)
    if parsed.scheme not in ("http", "https") or not parsed.netloc or parsed.username or parsed.password:
        raise ConversionError(f"Expected HTTP(S) origin, got: {value}")
    if parsed.path not in ("", "/") or parsed.query or parsed.fragment:
        raise ConversionError(f"Use an origin without a path: {value}")
    return f"{parsed.scheme}://{parsed.netloc.lower()}"


def _page_size(discovery, width, height):
    if (width is None) != (height is None):
        raise ConversionError("Specify both --width and --height")
    if width is None:
        if discovery["source"] == "body":
            width, height = 1280, 720
        else:
            first = discovery["sizes"][0]
            width, height = round(first["w"]), round(first["h"])
            for size in discovery["sizes"][1:]:
                if abs(size["w"] - width) > 2 or abs(size["h"] - height) > 2:
                    raise ConversionError("Slides have different sizes. Specify a common --width and --height explicitly.")
    if not (32 <= width <= 8192 and 32 <= height <= 8192):
        raise ConversionError("Slide size must be between 32 and 8192 pixels; specify --width and --height for hidden slides")
    return int(width), int(height)


def _validate_pptx(output, count, mode):
    from pptx import Presentation
    presentation = Presentation(output)
    if len(presentation.slides) != count:
        raise ConversionError(f"Slide count mismatch: expected {count}, got {len(presentation.slides)}")
    slides = []
    for i, slide in enumerate(presentation.slides, 1):
        slides.append({"index": i,
                       "text_boxes": sum(bool(s.has_text_frame and s.text) for s in slide.shapes),
                       "shapes": sum(s.shape_type in (1, 5, 9) for s in slide.shapes),
                       "pictures": sum(s.shape_type == 13 for s in slide.shapes)})
    return slides


def convert_html(input_path, output_path, *, mode="editable", selector=None,
                 width=None, height=None, asset_root=None, allow_scripts=False,
                 allow_network=(), report=None, browser_executable=None, timeout=30):
    """HTMLを変更せずに変換し、JSONとして保存できる結果を返す。

    呼び出しは同期的に実行する。上流の組み立て処理はモジュール単位のレイアウト設定を持つため、
    アプリケーションで同時に変換する場合は別のワーカープロセスを使う。
    """
    if sys.version_info < (3, 11):
        raise ConversionError("Python 3.11 or newer is required; use the project's .venv Python")
    source, output = Path(input_path).resolve(), Path(output_path).resolve()
    if not source.is_file():
        raise ConversionError(f"Input HTML does not exist: {source}")
    if source == output or (report and Path(report).resolve() in (source, output)):
        raise ConversionError("Input, PPTX output and report must be different files")
    if output.suffix.lower() != ".pptx":
        raise ConversionError("Output must have a .pptx extension")
    if mode not in ("editable", "visual"):
        raise ConversionError(f"Unknown mode: {mode}")
    if timeout <= 0:
        raise ConversionError("Timeout must be positive")
    root = Path(asset_root).resolve() if asset_root else source.parent
    if not root.is_dir() or not source.is_relative_to(root):
        raise ConversionError("--asset-root must be a directory containing the input HTML")
    allowed = {_origin(o) for o in allow_network}
    warnings, requested_origins = [], set()
    if mode == "visual":
        warnings.append("Visual mode: each slide is a picture; its text and shapes are not editable.")
    if allow_scripts:
        warnings.append("HTML JavaScript execution enabled; use trusted HTML only.")
    if allowed:
        warnings.append("External resource access enabled for: " + ", ".join(sorted(allowed)))
    try:
        from playwright.sync_api import sync_playwright
        from pptx import Presentation
        from pptx.util import Emu
        if __package__:
            from .pptx_engine import load_engine, assemble_editable
        else:
            from pptx_engine import load_engine, assemble_editable
    except ImportError as exc:
        raise ConversionError("Missing dependency. Install requirements-pptx.txt in Python >=3.11: " + str(exc)) from exc

    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".html-to-pptx-", dir=output.parent) as temp, _asset_server(root, allow_scripts) as local_origin:
        temporary = Path(temp)
        url = local_origin + "/" + quote(source.relative_to(root).as_posix())
        with sync_playwright() as playwright:
            launch = {"args": ["--disable-background-networking"]}
            if browser_executable:
                launch["executable_path"] = str(Path(browser_executable).resolve())
            try:
                browser = playwright.chromium.launch(**launch)
            except Exception as exc:
                raise ConversionError("Cannot launch Chromium. Run `python -m playwright install chromium` or specify --browser-executable. " + str(exc)) from exc
            try:
                context = browser.new_context(viewport={"width": width or 1280, "height": height or 720},
                                              device_scale_factor=1, java_script_enabled=True,
                                              service_workers="block", accept_downloads=False)
                context.set_default_timeout(timeout * 1000)

                def route_request(route):
                    request = route.request
                    parsed = urlsplit(request.url)
                    origin = f"{parsed.scheme}://{parsed.netloc.lower()}"
                    # 静的な出力には、メイン文書のリダイレクト、iframe、file://、
                    # WebSocket、およびGET以外のローカルリクエストは不要。
                    if request.is_navigation_request() and request.url != url:
                        warnings.append("Blocked document navigation: " + request.url)
                        route.abort()
                    elif origin == local_origin and request.method == "GET":
                        route.continue_()
                    elif origin in allowed and request.method == "GET":
                        requested_origins.add(origin)
                        route.continue_()
                    elif parsed.scheme in ("data", "blob"):
                        route.continue_()
                    else:
                        warnings.append("Blocked external/network request: " + request.url)
                        route.abort()

                context.route("**/*", route_request)
                # WebSocketのリクエストは通常のroute()を通らないため、別途遮断する。
                context.route_web_socket("**/*", lambda websocket: websocket.close())
                page = context.new_page()
                page.on("dialog", lambda dialog: dialog.dismiss())
                page.on("pageerror", lambda error: warnings.append("HTML script error: " + str(error)))
                response = page.goto(url, wait_until="load", timeout=timeout * 1000)
                if not response or response.status != 200:
                    raise ConversionError("Could not load input HTML from the local asset server")
                page.evaluate("() => document.fonts.ready")
                discovery = page.evaluate(_DISCOVER, selector)
                width, height = _page_size(discovery, width, height)
                page.set_viewport_size({"width": width, "height": height})
                page.evaluate(_NORMALIZE, {"width": width, "height": height})
                if discovery["scripts"] and not allow_scripts:
                    warnings.append("HTML JavaScript was disabled. Use --allow-scripts only if dynamic slide rendering is required and the input is trusted.")
                if discovery["source"] == "body":
                    warnings.append("No slide containers detected; exporting body as one slide at the selected viewport size.")
                count = len(discovery["sizes"])
                engine, assembler = load_engine()
                captured = io.StringIO()
                if mode == "editable":
                    with contextlib.redirect_stdout(captured):
                        measurement = engine.measure(source, temporary / "measurements.json", page=page, verbose=False)
                    if len(measurement.get("slides", [])) != count:
                        raise ConversionError("Slide detection changed during conversion; use an explicit --selector")
                else:
                    # 非表示ページも含め、上流エンジンのスライド有効化処理を再利用する。
                    import adapters
                    page.evaluate(adapters.PREPARE_JS)
                    measurement = {"slides": [{} for _ in range(count)]}
                import adapters
                images = []
                for i, slide in enumerate(measurement["slides"]):
                    page.evaluate(adapters.ACTIVATE_JS, i)
                    page.evaluate("() => new Promise(r => requestAnimationFrame(r))")
                    warnings.extend(f"Slide {i+1}: {w}" for w in page.evaluate(_INSPECT))
                    if mode == "visual":
                        image = temporary / f"slide-{i+1}.png"
                        page.screenshot(path=str(image))
                        images.append(image)
                        continue
                    for record in slide.get("records", []):
                        kind = record["kind"]
                        if kind in ("svg", "img", "canvas", "deco_snapshot") and not record.get("screenshot"):
                            raise ConversionError(f"Slide {i+1}: failed to capture {kind}; conversion stopped without changing mode")
                        if kind == "svg":
                            svg = page.evaluate(_SVG, record["marker"])
                            if svg and svg["xml"]:
                                record["svg_xml"] = svg["xml"]
                            else:
                                warnings.append(f"Slide {i+1}: SVG with external dependencies or foreignObject uses a PNG fallback.")
                        if kind == "deco_snapshot":
                            warnings.append(f"Slide {i+1}: complex decoration rasterized; text remains a separate editable object where supported.")
                        if kind == "canvas":
                            warnings.append(f"Slide {i+1}: canvas captured as a picture; its contents are not editable.")
                staging = temporary / "output.pptx"
                if mode == "editable":
                    with contextlib.redirect_stdout(captured):
                        assemble_editable(measurement, staging, width, height)
                else:
                    pptx = Presentation()
                    pptx.slide_width, pptx.slide_height = Emu(width * 9525), Emu(height * 9525)
                    blank = assembler._find_blank_layout(pptx)
                    for image in images:
                        pptx.slides.add_slide(blank).shapes.add_picture(str(image), 0, 0, width=pptx.slide_width, height=pptx.slide_height)
                    pptx.save(staging)
                for line in captured.getvalue().splitlines():
                    if "[warn]" in line or "[skip" in line:
                        warnings.append(line.strip())
                slides = _validate_pptx(staging, count, mode)
                staging.replace(output)
            finally:
                browser.close()
    result = {"input": str(source), "output": str(output), "mode": mode,
              "slide_count": count, "width_px": width, "height_px": height,
              "slides": slides, "warnings": list(dict.fromkeys(warnings)),
              "network_origins": sorted(requested_origins)}
    if report:
        target = Path(report).resolve()
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return result


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="Input HTML (never modified)")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--mode", choices=("editable", "visual"), default="editable")
    parser.add_argument("--selector", help="CSS selector for slide containers")
    parser.add_argument("--width", type=int, help="Slide width in CSS pixels; use with --height")
    parser.add_argument("--height", type=int, help="Slide height in CSS pixels; use with --width")
    parser.add_argument("--asset-root", type=Path, help="Local resource root (default: input directory)")
    parser.add_argument("--allow-scripts", action="store_true", help="Execute trusted input JavaScript")
    parser.add_argument("--allow-network", action="append", default=[], metavar="ORIGIN", help="Permit resource GETs to this HTTP(S) origin; repeat as needed")
    parser.add_argument("--report", type=Path, help="Save conversion result and warnings as JSON")
    parser.add_argument("--browser-executable", type=Path, help="Use an installed Chromium/Chrome executable")
    parser.add_argument("--timeout", type=float, default=30, help="Browser operation timeout in seconds")
    args = parser.parse_args(argv)
    try:
        result = convert_html(args.input, args.output, mode=args.mode, selector=args.selector,
                              width=args.width, height=args.height, asset_root=args.asset_root,
                              allow_scripts=args.allow_scripts, allow_network=args.allow_network,
                              report=args.report, browser_executable=args.browser_executable,
                              timeout=args.timeout)
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    for warning in result["warnings"]:
        print("WARNING: " + warning, file=sys.stderr)
    print(f"Converted {result['slide_count']} slide(s) ({result['width_px']}x{result['height_px']}, {result['mode']}) -> {result['output']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
