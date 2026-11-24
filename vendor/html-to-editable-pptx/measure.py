"""measure.py — ブラウザでHTML内の全スライドの可視要素を測定し、measurement JSONを出力する。

実行方法:
    python measure.py <html_path> <out_json> [slide_index]
    - slide_indexを省略：全スライドを抽出し、{ "slides": [ {slide:..., records:[...]}, ... ] }を出力する。
    - slide_indexを指定：単一ページを抽出し、{ "slide":..., "records":[...] }を出力する（旧API互換）。

前提条件:
- ビューポートは1920x1080固定。
- adapters.DISCOVER_JSでスライドを検出する。明示的な[data-pptx-slide]を優先し、
  未指定なら同じタグの兄弟要素と、1個以上がビューポートの50%以上であることを基準にする。slide_indexは0始まり。
"""
import contextlib
import json
import re
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

from _js_snippets import DECO_HELPERS

VIEWPORT = {"width": 1920, "height": 1080}

# ブラウザ内で実行し、アダプターが指定したスライドの可視描画要素を抽出する。
# activate_jsは対象スライドにdata-pptx-target属性を設定しておく必要がある。
# DECO_HELPERSはisNonTranslateTransform / isClippingContainerWithTransformedChildren /
# hasPseudoDecoration / hasComplexDecorationを注入する。measureとpreflightで共有し、
# 判定の不一致を防ぐ。修正箇所は_js_snippets.pyに集約する。
EXTRACT_JS = r"""
(slideIndex) => {
  const slide = document.querySelector('[data-pptx-target]');
  if (!slide) return { error: 'no slide tagged with data-pptx-target' };

  // scroll-snapを使うコンテナーでも、対象スライドをビューポート内へ移動する。
  slide.scrollIntoView({block:'start', inline:'start', behavior:'instant'});

  // DOMの座標取得で再レイアウトを確定させ、安定した位置を取得する。
  const slideRect = slide.getBoundingClientRect();

  // 次の要素を抽出する。
  // 1) テキストの末端要素：textContentを持ち、可視の子テキストと重複しない最深ノード
  // 2) <img>画像
  // 3) <svg>全体
  // 4) 枠線や不透明な背景などを持つ装飾要素

  const css = (el, prop) => getComputedStyle(el).getPropertyValue(prop);
  const isHidden = (el) => {
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) === 0) return true;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return true;
    return false;
  };

""" + DECO_HELPERS + r"""

  // 祖先要素も含めたtransformの回転角度を度数で合計する。
  // matrix(a, b, ...)からatan2(b, a)で純粋な回転成分だけを取り出す。
  // skewと不均一なscaleの復元には対応しない。
  const cumulativeRotation = (el) => {
    let total = 0;
    let cur = el;
    while (cur && cur !== document.body) {
      const t = getComputedStyle(cur).transform;
      if (t && t !== 'none') {
        // matrix(a, b, c, d, e, f)またはmatrix3d(...)を解析する。
        const m = t.match(/matrix(?:3d)?\(([^)]+)\)/);
        if (m) {
          const v = m[1].split(',').map(parseFloat);
          // 2D行列のa, b、または3D行列のm11, m12を取得する。
          const a = v[0], b = v[1];
          total += Math.atan2(b, a) * 180 / Math.PI;
        }
      }
      cur = cur.parentElement;
    }
    return total;
  };

  const records = [];
  let nodeId = 0;

  // テキストの末端要素とは、textContentを持ち、子がテキストか分割不要なインライン装飾である要素。
  // 簡略化のため、ブロック要素の子を持たない要素を末端として扱う。
  // ASIDEなどを除外すると、親のインライングループが子ツリー全体を取り込み、
  // walkのブロック要素走査も行われず、独立したレコードが失われる。
  // HTML5のセクション・グループ要素も含める：ASIDE / BLOCKQUOTE / DL / DT / DD / FORM / ADDRESS / HR / DETAILS / SUMMARY。
  const BLOCK_TAGS = new Set(['DIV','SECTION','ARTICLE','ASIDE','HEADER','FOOTER','MAIN','NAV',
                              'P','H1','H2','H3','H4','H5','H6','UL','OL','LI',
                              'FIGURE','FIGCAPTION','TABLE','PRE','BLOCKQUOTE',
                              'DL','DT','DD','FORM','ADDRESS','HR','DETAILS','SUMMARY',
                              'SVG','IMG','CANVAS','VIDEO']);
  const isAtomicInline = (node) => {
    if (!node || node.nodeType !== 1) return false;
    if (BLOCK_TAGS.has(node.tagName.toUpperCase())) return false;
    const s = getComputedStyle(node);
    const bg = s.backgroundColor;
    const hasBg = bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent';
    const hasBorder = parseFloat(s.borderTopWidth) > 0 || parseFloat(s.borderBottomWidth) > 0 ||
                      parseFloat(s.borderLeftWidth) > 0 || parseFloat(s.borderRightWidth) > 0;
    return s.position === 'absolute' || s.position === 'fixed' ||
           s.display === 'inline-block' || s.display === 'inline-flex' ||
           hasBg || hasBorder;
  };

  const decoFromStyle = (s, hasBg, bg, borderTop, borderBottom, borderLeft, borderRight) => ({
    hasBg, bg, borderTop, borderBottom, borderLeft, borderRight,
    borderColor: s.borderTopColor,
    borderTopColor: s.borderTopColor,
    borderBottomColor: s.borderBottomColor,
    borderLeftColor: s.borderLeftColor,
    borderRightColor: s.borderRightColor,
    borderTopWidth: parseFloat(s.borderTopWidth) || 0,
    borderBottomWidth: parseFloat(s.borderBottomWidth) || 0,
    borderLeftWidth: parseFloat(s.borderLeftWidth) || 0,
    borderRightWidth: parseFloat(s.borderRightWidth) || 0,
    borderRadius: s.borderTopLeftRadius,
  });
  // svgやimgはHTMLのブロック要素でなくても、テキスト末端判定から除外する。
  // そうしないと、svgとspanを持つコンテナー全体が単一のテキストとして取り込まれる。
  // 子が2個以上で、justify-contentによって間隔を空けるflex/gridも個別に扱う。
  // 末端要素のBCRをまとめると、両端配置・等間隔配置の空白まで含まれてしまう。
  // 単一のOOXMLテキストボックスでは「AGENDAは左、時刻は右」を表現できないため、
  // 各子要素を、それぞれのBCRを持つ独立レコードとして出力する。
  const SPACING_JUSTIFY = new Set(['space-between','space-around','space-evenly',
                                    'end','flex-end','right']);
  const isFlexSpacingContainer = (el) => {
    if (!el || el.nodeType !== 1 || el.children.length < 2) return false;
    const s = getComputedStyle(el);
    const isFG = s.display === 'flex' || s.display === 'inline-flex' ||
                 s.display === 'grid' || s.display === 'inline-grid';
    return isFG && SPACING_JUSTIFY.has(s.justifyContent);
  };
  const isTextLeaf = (el) => {
    if (!el.textContent || !el.textContent.trim()) return false;
    if (isFlexSpacingContainer(el)) return false;
    for (const ch of el.children) {
      if (BLOCK_TAGS.has(ch.tagName.toUpperCase())) return false;
      if (isAtomicInline(ch)) return false;
    }
    return true;
  };

  // ::before / ::afterの疑似要素から文字列のcontentを抽出する。
  // 疑似要素はchildNodesには含まれないが、getComputedStyle(el, '::before').contentで取得できる。
  // 装飾接頭辞の↑↓、リストのマーカー、NEWのバッジ、引用符など、文字列リテラルだけを対象とする。
  // url() / attr() / counter() / open-quoteなどの複雑な値は対象外とする。
  // 疑似要素の幅は親のBCRに含まれるため、テキストボックスの座標調整は不要。
  const extractPseudoRun = (el, pseudo) => {
    const s = getComputedStyle(el, pseudo);
    const c = s.content;
    if (!c || c === 'none' || c === 'normal') return null;
    const m = c.match(/^["'](.*)["']$/);
    if (!m || !m[1]) return null;
    return {
      text: m[1],
      fontFamily: s.fontFamily,
      fontSize: parseFloat(s.fontSize),
      fontWeight: s.fontWeight,
      fontStyle: s.fontStyle,
      color: s.color,
      letterSpacing: s.letterSpacing,
      textDecoration: s.textDecorationLine,
      textShadow: s.textShadow,
      textTransform: s.textTransform,
    };
  };

  const isTextOnlyPseudoMarker = (el, pseudo) => {
    if (!extractPseudoRun(el, pseudo)) return false;
    const ps = getComputedStyle(el, pseudo);
    if (ps.display === 'none' || ps.visibility === 'hidden') return false;
    if (parseFloat(ps.opacity || '1') < 0.999) return false;
    if (ps.position === 'absolute' || ps.position === 'fixed') return false;
    if (ps.backgroundImage && ps.backgroundImage !== 'none') return false;
    const bg = ps.backgroundColor;
    if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return false;
    if (parseFloat(ps.borderTopWidth) > 0 || parseFloat(ps.borderBottomWidth) > 0 ||
        parseFloat(ps.borderLeftWidth) > 0 || parseFloat(ps.borderRightWidth) > 0) return false;
    if (ps.outlineStyle && ps.outlineStyle !== 'none' && parseFloat(ps.outlineWidth) > 0) return false;
    if (ps.boxShadow && ps.boxShadow !== 'none') return false;
    if (ps.filter && ps.filter !== 'none') return false;
    if (ps.mixBlendMode && ps.mixBlendMode !== 'normal') return false;
    if (ps.transform && ps.transform !== 'none') return false;
    if (ps.textShadow && ps.textShadow !== 'none') return false;
    return true;
  };

  const hasNonPseudoComplexDecoration = (s, el) => {
    if (s.backgroundImage && s.backgroundImage !== 'none') return true;
    if (s.boxShadow && s.boxShadow !== 'none') return true;
    if (s.outlineStyle && s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) return true;
    if (isClippingContainerWithTransformedChildren(s, el)) return true;
    if (s.backdropFilter && s.backdropFilter !== 'none') return true;
    if (hasNontrivialFilter(s.filter)) return true;
    if (s.mixBlendMode && s.mixBlendMode !== 'normal') return true;
    if (isUnrepresentableTransform(s.transform)) return true;
    return false;
  };

  const textStyleFromComputed = (s) => ({
    color: s.color,
    fontFamily: s.fontFamily,
    fontSize: parseFloat(s.fontSize),
    fontWeight: s.fontWeight,
    fontStyle: s.fontStyle,
    lineHeight: s.lineHeight,
    letterSpacing: s.letterSpacing,
    textAlign: s.textAlign,
    textTransform: s.textTransform,
    opacity: s.opacity,
    paddingTop: parseFloat(s.paddingTop) || 0,
    paddingRight: parseFloat(s.paddingRight) || 0,
    paddingBottom: parseFloat(s.paddingBottom) || 0,
    paddingLeft: parseFloat(s.paddingLeft) || 0,
    display: s.display,
    alignItems: s.alignItems,
    justifyContent: s.justifyContent,
    writingMode: s.writingMode,
  });

  // リッチテキストを複数のrunに分け、それぞれのcomputed styleを保持する。
  // これにより、emなどのインライン強調にも独立したフォントを指定できる。
  const extractRuns = (el, includePseudo = true) => {
    const runs = [];
    const walk = (n) => {
      if (n.nodeType === 3) {
        const text = n.nodeValue;
        if (!text) return;
        const parent = n.parentElement;
        const s = getComputedStyle(parent);
        // インラインの上付き・下付き文字（sup / sub / vertical-align）は描画領域の下端を記録する。
        // assembleでOOXMLのbaselineオフセットへ変換し、上付き文字が通常の基線へ戻るのを防ぐ。
        const rng = document.createRange();
        rng.selectNodeContents(n);
        const rr = rng.getBoundingClientRect();
        runs.push({
          text,
          fontFamily: s.fontFamily,
          fontSize: parseFloat(s.fontSize),
          fontWeight: s.fontWeight,
          fontStyle: s.fontStyle,
          color: s.color,
          letterSpacing: s.letterSpacing,
          textDecoration: s.textDecorationLine,
          textShadow: s.textShadow,
          lineHeight: s.lineHeight,
          textTransform: s.textTransform,
          verticalAlign: s.verticalAlign,
          inkBottom: rr.height > 0 ? rr.bottom : null,
        });
      } else if (n.nodeType === 1) {
        // brはソフト改行のマーカーとして出力する。
        if (n.tagName === 'BR') {
          runs.push({ text: '\n', linebreak: true });
          return;
        }
        // display:none / visibility:hiddenのインライン子ツリーはHTML上で不可視なのでrunに含めない。
        if (isHidden(n)) return;
        const before = includePseudo ? extractPseudoRun(n, '::before') : null;
        if (before) runs.push(before);
        for (const ch of n.childNodes) walk(ch);
        const after = includePseudo ? extractPseudoRun(n, '::after') : null;
        if (after) runs.push(after);
      }
    };
    walk(el);
    return applyNaturalLineBreaks(el, runs, !includePseudo);
  };

  const sameRunStyle = (a, b) => {
    return a.fontFamily === b.fontFamily
      && a.fontSize === b.fontSize
      && a.fontWeight === b.fontWeight
      && a.fontStyle === b.fontStyle
      && a.color === b.color
      && a.letterSpacing === b.letterSpacing
      && a.textDecoration === b.textDecoration
      && a.textShadow === b.textShadow
      && a.textTransform === b.textTransform;
  };

  const pushStyledText = (runs, text, style) => {
    if (!text) return;
    const last = runs[runs.length - 1];
    if (last && !last.linebreak && sameRunStyle(last, style)) {
      last.text += text;
    } else {
      runs.push({ ...style, text });
    }
  };

  const applyNaturalLineBreaks = (el, originalRuns, ignorePseudo = false) => {
    if (!originalRuns.length || originalRuns.some(r => r.linebreak)) return originalRuns;
    // リストマーカーなどの疑似要素の文字は親のBCRに含まれるが、DOM Rangeを持たない。
    // そのようなレコードには従来の処理を適用する。
    if (!ignorePseudo && (extractPseudoRun(el, '::before') || extractPseudoRun(el, '::after'))) return originalRuns;

    const tokens = [];
    let splitTokenAcrossLines = false;
    const range = document.createRange();
    const collect = (n) => {
      if (n.nodeType === 3) {
        const raw = n.nodeValue || '';
        const parent = n.parentElement;
        if (!parent) return;
        const s = getComputedStyle(parent);
        const style = {
          fontFamily: s.fontFamily,
          fontSize: parseFloat(s.fontSize),
          fontWeight: s.fontWeight,
          fontStyle: s.fontStyle,
          color: s.color,
          letterSpacing: s.letterSpacing,
          textDecoration: s.textDecorationLine,
          textShadow: s.textShadow,
          lineHeight: s.lineHeight,
          textTransform: s.textTransform,
          verticalAlign: s.verticalAlign,
        };
        for (const m of raw.matchAll(/\S+/g)) {
          range.setStart(n, m.index);
          range.setEnd(n, m.index + m[0].length);
          const rects = Array.from(range.getClientRects())
            .filter(r => r.width > 0 && r.height > 0);
          if (!rects.length) continue;
          if (rects.length > 1) splitTokenAcrossLines = true;
          const r = rects[0];
          tokens.push({ text: m[0], top: r.top, bottom: r.bottom,
                        left: r.left, right: r.right, node: n, style });
        }
      } else if (n.nodeType === 1) {
        if (n.tagName === 'BR') return;
        // visibility:hiddenの文字にもclient rectが存在するため、明示的に除外する。
        if (isHidden(n)) return;
        for (const ch of n.childNodes) collect(ch);
      }
    };
    collect(el);
    range.detach();
    if (splitTokenAcrossLines || tokens.length < 2) return originalRuns;

    const lines = [];
    const tolerance = Math.max(2, parseFloat(getComputedStyle(el).fontSize || '16') * 0.35);
    // 2個のトークンが同じ行にあるかは、次のどちらかで判定する。
    //   a) 上端が近い。同じ文字サイズの通常の複数行では、差は描画上のずれ程度になる。
    //   b) 垂直方向の重なりが小さい要素の高さの50%以上。同じ基線で文字サイズが異なる場合に使う。
    //      例えば$29 + <span>/mo</span>では、小さい文字の上端がアセンダー差の分だけ下がる。
    //      上端だけでは改行と誤判定するが、小さい文字は大きい文字の高さにほぼ完全に収まる。
    // 行高が小さい場合、隣接行の描画領域はアセンダー・ディセンダーの分だけ重なる。
    // 例：144pxの文字でline-height:1なら、描画領域173pxに対して行間144pxとなり29px重なる。
    // 50%の閾値で、この小さな重なりと同一行の大小文字の重なりを区別する。
    const sameLine = (tok, line) => {
      if (Math.abs(tok.top - line.top) <= tolerance) return true;
      const overlap = Math.min(tok.bottom, line.bottom) - Math.max(tok.top, line.top);
      if (overlap <= tolerance) return false;
      const minHeight = Math.min(tok.bottom - tok.top, line.bottom - line.top);
      return overlap >= minHeight * 0.5;
    };
    for (const tok of tokens) {
      const last = lines[lines.length - 1];
      if (last && sameLine(tok, last)) {
        last.tokens.push(tok);
        last.top = Math.min(last.top, tok.top);
        last.bottom = Math.max(last.bottom, tok.bottom);
      } else {
        lines.push({ top: tok.top, bottom: tok.bottom, tokens: [tok] });
      }
    }
    if (lines.length <= 1) return originalRuns;

    const out = [];
    lines.forEach((line, lineIdx) => {
      line.tokens.sort((a, b) => a.left - b.left);
      let prev = null;
      for (const tok of line.tokens) {
        let sep = '';
        if (prev) {
          if (prev.node === tok.node) {
            // 同じテキストノード内の隣接した\S+トークン間には元の空白があるため、空白を復元する。
            sep = ' ';
          } else {
            // ノード間は実測の間隔で判断する。Ship<span>Fast</span>のように隙間がない場合、
            // 空白を挿入すると内容が変わる。実際の空白やgapは、おおむね0.2em以上の間隔を持つ。
            const ls = parseFloat(tok.style.letterSpacing) || 0;
            sep = (tok.left - prev.right) > ls + tok.style.fontSize * 0.12 ? ' ' : '';
          }
        }
        pushStyledText(out, sep + tok.text, { ...tok.style, inkBottom: tok.bottom });
        prev = tok;
      }
      if (lineIdx !== lines.length - 1) out.push({ text: '\n', linebreak: true });
    });
    return out.length ? out : originalRuns;
  };

  const textContentDomRect = (el) => {
    const nodes = [];
    const collect = (n) => {
      if (n.nodeType === 3 && n.nodeValue && /\S/.test(n.nodeValue)) {
        nodes.push(n);
      } else if (n.nodeType === 1) {
        if (n.tagName === 'BR') return;
        for (const ch of n.childNodes) collect(ch);
      }
    };
    collect(el);
    if (!nodes.length) return null;

    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    const firstIndex = first.nodeValue.search(/\S/);
    const lastMatch = [...last.nodeValue.matchAll(/\S/g)].pop();
    if (firstIndex < 0 || !lastMatch) return null;

    const range = document.createRange();
    range.setStart(first, firstIndex);
    range.setEnd(last, lastMatch.index + lastMatch[0].length);
    const rects = Array.from(range.getClientRects()).filter(r => r.width > 0 && r.height > 0);
    range.detach();
    if (!rects.length) return null;

    const left = Math.min(...rects.map(r => r.left));
    const top = Math.min(...rects.map(r => r.top));
    const right = Math.max(...rects.map(r => r.right));
    const bottom = Math.max(...rects.map(r => r.bottom));
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  };

  // 出力対象のノードを選ぶ。
  const walk = (el) => {
    if (!el || el.nodeType !== 1) return;
    if (isHidden(el)) return;

    // SVGは全体を1個のノードとして出力する。
    if (el.tagName.toLowerCase() === 'svg') {
      const r = el.getBoundingClientRect();
      // Playwrightが後から対象を撮影できるよう、要素にmarkerを付ける。
      const svgIndex = records.filter(x => x.kind === 'svg').length;
      el.setAttribute('data-pptx-svg-id', `slide${slideIndex+1}-svg${svgIndex+1}`);
      records.push({
        id: nodeId++,
        kind: 'svg',
        tag: 'svg',
        rect: rectRel(r),
        marker: `slide${slideIndex+1}-svg${svgIndex+1}`,
        outerHTML: el.outerHTML,
        color: css(el, 'color'),
      });
      return; // SVG全体を1枚の画像として扱い、子要素へは進まない。
    }

    if (el.tagName.toLowerCase() === 'img') {
      const r = el.getBoundingClientRect();
      const imgIndex = records.filter(x => x.kind === 'img').length;
      el.setAttribute('data-pptx-img-id', `slide${slideIndex+1}-img${imgIndex+1}`);
      records.push({
        id: nodeId++,
        kind: 'img',
        tag: 'img',
        rect: rectRel(r),
        marker: `slide${slideIndex+1}-img${imgIndex+1}`,
        src: el.currentSrc || el.src,
      });
      return;
    }

    // canvas / videoは全体を撮影し、画像として埋め込む。
    // - canvas（Chart.js / WebGL / 自作描画）：ピクセルをOOXMLで表せないため、アニメーション安定後のフレームを使う。
    // - video：OOXMLの動画再生へは変換せず、静止フレームの画像として出力する。
    // どちらもkind='canvas'と同じmarker属性を使い、既存の_MARKER_SHOOT_SPECSとassembleの画像処理を再利用する。
    // tagには元のcanvas / videoを保持し、監査側で由来を識別できるようにする。
    const tagLow = el.tagName.toLowerCase();
    if (tagLow === 'canvas' || tagLow === 'video') {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        const canvasIndex = records.filter(x => x.kind === 'canvas').length;
        const marker = `slide${slideIndex+1}-canvas${canvasIndex+1}`;
        el.setAttribute('data-pptx-canvas-id', marker);
        records.push({
          id: nodeId++,
          kind: 'canvas',
          tag: tagLow,
          rect: rectRel(r),
          naturalSize: { w: el.offsetWidth, h: el.offsetHeight },
          rotation: cumulativeRotation(el),
          marker,
        });
      }
      return;
    }

    const s = getComputedStyle(el);

    // 枠線または透明でない背景色を持つ要素を装飾として扱う。
    const bg = s.backgroundColor;
    const hasBg = bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent';
    const borderTop = parseFloat(s.borderTopWidth) > 0;
    const borderBottom = parseFloat(s.borderBottomWidth) > 0;
    const borderLeft = parseFloat(s.borderLeftWidth) > 0;
    const borderRight = parseFloat(s.borderRightWidth) > 0;
    const hasBorder = borderTop || borderBottom || borderLeft || borderRight;

    const textLeaf = isTextLeaf(el);
    const pseudoNeedsSnapshot = (pseudo) =>
      hasRasterPseudoDecoration(el, pseudo) && !(textLeaf && isTextOnlyPseudoMarker(el, pseudo));
    const complexDecoration = hasNonPseudoComplexDecoration(s, el) ||
      pseudoNeedsSnapshot('::before') || pseudoNeedsSnapshot('::after');
    const pseudoVectorShapes = complexDecoration ? { before: [], after: [] } : simplePseudoLineShapeRecords(el);
    for (const rec of pseudoVectorShapes.before) records.push(rec);

    // ベクター形式を優先する。
    // - 単色背景・枠線・単純な疑似要素の線はPowerPoint図形として保持する。
    // - OOXMLで安定して表せない装飾だけを画像化する。
    //     対象例：画像、影、フィルター、合成、skew、複雑な疑似要素。
    //
    // background-image / box-shadow / 複雑な疑似要素の装飾を持つ要素は、
    // 装飾を撮影して最背面へ配置し、子の文字や装飾を通常の処理でその上へ重ねる。
    // PowerPointの基本図形で表せない装飾を、この共通処理で扱う。
    if (complexDecoration) {
      const r = decorationCaptureRect(el);
      if (r.width > 0 && r.height > 0) {
        const decoIndex = records.filter(x => x.kind === 'deco_snapshot').length;
        const marker = `slide${slideIndex+1}-deco${decoIndex+1}`;
        el.setAttribute('data-pptx-deco-id', marker);
        records.push({
          id: nodeId++,
          kind: 'deco_snapshot',
          tag: el.tagName.toLowerCase(),
          rect: rectRel(r),
          naturalSize: { w: el.offsetWidth, h: el.offsetHeight },
          rotation: cumulativeRotation(el),
          marker,
          screenshotClip: {
            x: r.left,
            y: r.top,
            w: r.width,
            h: r.height,
          },
        });
        // overflow:hiddenの切り抜きコンテナーは、PNGに切り抜き後の子装飾を含むため、子の個別処理を省く。
        // 回転した子のAABBを個別描画すると、切り抜き枠より大きな色面が周囲を覆ってしまう。
        // ただしスライドのルート要素は例外とする。ルートのoverflow:hiddenはビューポートを切り抜く構造であり、
        // 装飾の切り抜きではない。ここで処理を止めると、配下の全テキスト・SVGレコードが失われる。
        if (el !== slide && isClippingContainerWithTransformedChildren(s, el)) {
          return;
        }
        // その他の背景画像・影・疑似要素・filter / mix-blend-mode /
        // backdrop-filter / 複雑なtransformは、装飾だけを撮影する。_DECO_HIDE_FOREGROUND_JSで
        // 文字を持つ子を隠し、装飾自身のcolorを透明にした後、文字を別レコードとして出力する。
        // 文字を編集可能なベクターとして画像に重ねるため、filter / blend / skewの効果は
        // 文字自体には反映されない。見た目の完全一致より編集可能性を優先する。
      }
    }

    // テキストの末端要素は、そのままテキストレコードへ出力する。
    if (textLeaf) {
      const r = el.getBoundingClientRect();
      const runs = extractRuns(el);
      const rotDeg = cumulativeRotation(el);
      const decoForText = complexDecoration
        ? { hasBg: false, bg: 'rgba(0, 0, 0, 0)', borderTop: false, borderBottom: false,
            borderLeft: false, borderRight: false, borderColor: s.borderTopColor,
            borderTopColor: s.borderTopColor, borderBottomColor: s.borderBottomColor,
            borderLeftColor: s.borderLeftColor, borderRightColor: s.borderRightColor,
            borderTopWidth: 0, borderBottomWidth: 0, borderLeftWidth: 0, borderRightWidth: 0,
            borderRadius: s.borderTopLeftRadius }
        : decoFromStyle(s, hasBg, bg, borderTop, borderBottom, borderLeft, borderRight);
      const baseStyle = textStyleFromComputed(s);
      const beforeMarker = isTextOnlyPseudoMarker(el, '::before') ? extractPseudoRun(el, '::before') : null;
      const afterMarker = isTextOnlyPseudoMarker(el, '::after') ? extractPseudoRun(el, '::after') : null;
      const contentRect = beforeMarker && !afterMarker ? textContentDomRect(el) : null;
      if (contentRect) {
        const bodyLeft = Math.min(Math.max(contentRect.left, r.left), r.right);
        const markerRect = { left: r.left, top: r.top, width: Math.max(1, bodyLeft - r.left), height: r.height };
        const bodyRect = { left: bodyLeft, top: r.top, width: Math.max(1, r.right - bodyLeft), height: r.height };
        const ps = getComputedStyle(el, '::before');
        for (const rec of pseudoVectorShapes.after) records.push(rec);
        records.push({
          id: nodeId++,
          kind: 'text',
          tag: el.tagName.toLowerCase() + '::before',
          className: el.className || '',
          rect: rectRel(markerRect),
          naturalSize: { w: markerRect.width, h: markerRect.height },
          rotation: rotDeg,
          runs: [beforeMarker],
          style: textStyleFromComputed(ps),
          deco: { hasBg: false, bg: 'rgba(0, 0, 0, 0)', borderTop: false, borderBottom: false,
                  borderLeft: false, borderRight: false, borderColor: ps.color,
                  borderTopColor: ps.color, borderBottomColor: ps.color,
                  borderLeftColor: ps.color, borderRightColor: ps.color,
                  borderTopWidth: 0, borderBottomWidth: 0, borderLeftWidth: 0, borderRightWidth: 0,
                  borderRadius: ps.borderTopLeftRadius },
          text: beforeMarker.text,
        });
        records.push({
          id: nodeId++,
          kind: 'text',
          tag: el.tagName.toLowerCase(),
          className: el.className || '',
          rect: rectRel(bodyRect),
          naturalSize: { w: bodyRect.width, h: bodyRect.height },
          rotation: rotDeg,
          runs: extractRuns(el, false),
          style: baseStyle,
          deco: decoForText,
          text: el.innerText,
        });
        return;
      }
      for (const rec of pseudoVectorShapes.after) records.push(rec);
      records.push({
        id: nodeId++,
        kind: 'text',
        tag: el.tagName.toLowerCase(),
        className: el.className || '',
        rect: rectRel(r),
        // transformを含まない回転前の寸法を記録し、回転の復元に使う。
        naturalSize: { w: el.offsetWidth, h: el.offsetHeight },
        rotation: rotDeg,
        runs,
        style: baseStyle,
        deco: decoForText,
        text: el.innerText,
      });
      return;
    }

    // テキスト末端ではない装飾要素は図形として出力し、文字は子要素側で処理する。
    if (!complexDecoration && (hasBg || hasBorder)) {
      const r = el.getBoundingClientRect();
      const rotDeg = cumulativeRotation(el);
      records.push({
        id: nodeId++,
        kind: 'shape',
        tag: el.tagName.toLowerCase(),
        rect: rectRel(r),
        // transformを含まない回転前の寸法を記録し、回転の復元に使う。
        naturalSize: { w: el.offsetWidth, h: el.offsetHeight },
        rotation: rotDeg,
        deco: decoFromStyle(s, hasBg, bg, borderTop, borderBottom, borderLeft, borderRight),
      });
    }
    for (const rec of pseudoVectorShapes.after) records.push(rec);

    // 間隔を持つflex/gridでは、各直接子（要素または空でないテキスト）を独立したflexアイテムとして出力する。
    // - 複数アイテムをまとめると、コンテナーが空けた間隔が失われる。
    // - el.childrenだけでは、直接のテキストからなる匿名flexアイテムを取得できない。
    //     例：<div display:flex justify-between>AGENDA<span>09:00</span></div>のAGENDA。
    // - spanなどのインライン要素も含めるため、ブロック要素だけに限定しない。
    if (isFlexSpacingContainer(el)) {
      for (const ch of el.childNodes) {
        if (ch.nodeType === 1) {
          walk(ch);
        } else if (ch.nodeType === 3 && ch.nodeValue && ch.nodeValue.trim()) {
          emitInlineGroup([ch], el);
        }
      }
      return;
    }

    // ブロック要素と直接のテキスト・インライン要素が混在するコンテナーも処理する。
    // 直接のテキストはel.childrenにもテキスト末端の処理にも含まれないため、
    // 独立したインライングループのレコードとして抽出し、calloutなどの文字欠落を防ぐ。
    emitInlineGroupsAround(el);

    // ブロック要素の子を再帰的に処理する。
    for (const ch of el.children) {
      if (BLOCK_TAGS.has(ch.tagName.toUpperCase())) walk(ch);
    }
  };

  // 先頭と末尾のbrを除いたインライングループを、1件のテキストレコードとして出力する。
  // emitInlineGroupsAroundと、間隔を持つflexコンテナーでこの共通処理を使う。
  const emitInlineGroup = (trimmed, hostEl) => {
    if (!trimmed.length) return;
    const range = document.createRange();
    range.setStartBefore(trimmed[0]);
    range.setEndAfter(trimmed[trimmed.length - 1]);
    const rects = range.getClientRects();
    if (!rects.length) return;
    // グループ全体の外接矩形を取得する。複数行でも全体の範囲が得られる。
    const atomicEl = trimmed.length === 1 && isAtomicInline(trimmed[0]) ? trimmed[0] : null;
    const r = atomicEl ? atomicEl.getBoundingClientRect() : range.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    // 前後の空白を除いた後に文字がなければ処理しない。
    const txt = (atomicEl ? atomicEl.textContent : range.toString()).replace(/\s+/g, ' ').trim();
    if (!txt) return;

    // trimmed内の最初の要素からスタイルを取得し、要素がなければhostElを使う。
    // 元のgroupには先頭のbrが含まれ、誤ったスタイル取得元になる可能性があるため、trimmedを使う。
    let styleHost = hostEl;
    for (const n of trimmed) { if (n.nodeType === 1) { styleHost = n; break; } }
    const gs = getComputedStyle(styleHost);
    const bg = gs.backgroundColor;
    const hasBg = bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent';
    const borderTop = parseFloat(gs.borderTopWidth) > 0;
    const borderBottom = parseFloat(gs.borderBottomWidth) > 0;
    const borderLeft = parseFloat(gs.borderLeftWidth) > 0;
    const borderRight = parseFloat(gs.borderRightWidth) > 0;

    // グループの各要素からrunを抽出する。
    // 先頭・末尾のbrを除外し、OOXMLの余計な空行による高さの増加や位置ずれを防ぐ。
    const runs = [];
    const walkInline = (n) => {
      if (n.nodeType === 3) {
        if (!n.nodeValue) return;
        // 直接のテキストノード（匿名flexアイテムなど）のparentElementはhostElになる。
        const p = n.parentElement || hostEl;
        const ps = getComputedStyle(p);
        const irng = document.createRange();
        irng.selectNodeContents(n);
        const irr = irng.getBoundingClientRect();
        runs.push({
          text: n.nodeValue,
          fontFamily: ps.fontFamily,
          fontSize: parseFloat(ps.fontSize),
          fontWeight: ps.fontWeight,
          fontStyle: ps.fontStyle,
          color: ps.color,
          letterSpacing: ps.letterSpacing,
          textDecoration: ps.textDecorationLine,
          textShadow: ps.textShadow,
          lineHeight: ps.lineHeight,
          textTransform: ps.textTransform,
          verticalAlign: ps.verticalAlign,
          inkBottom: irr.height > 0 ? irr.bottom : null,
        });
      } else if (n.nodeType === 1) {
        if (n.tagName === 'BR') { runs.push({ text: '\n', linebreak: true }); return; }
        // extractRuns.walkと同様に、非表示のインライン子ツリーはrunに含めない。
        if (isHidden(n)) return;
        const before = extractPseudoRun(n, '::before');
        if (before) runs.push(before);
        for (const c of n.childNodes) walkInline(c);
        const after = extractPseudoRun(n, '::after');
        if (after) runs.push(after);
      }
    };
    for (const n of trimmed) walkInline(n);

    // display:inline-block / inline-flexのbuttonなどは、不可分なインライン要素として扱う。
    // これらはwalkではなくemitInlineGroupで処理されるため、通常のcomplexDecoration判定を通らない。
    // box-shadow / background-image / 複雑な疑似要素があれば、ここでも装飾を撮影する。
    // 装飾PNGを背面へ置き、文字レコードの背景・枠線を消して二重描画を防ぐ。
    let inlineDecoCleared = false;
    if (atomicEl) {
      const aS = getComputedStyle(atomicEl);
      const aTextLeaf = isTextLeaf(atomicEl);
      const aPseudoNeedsSnap = (pseudo) =>
        hasRasterPseudoDecoration(atomicEl, pseudo) && !(aTextLeaf && isTextOnlyPseudoMarker(atomicEl, pseudo));
      const aComplex = hasNonPseudoComplexDecoration(aS, atomicEl) ||
        aPseudoNeedsSnap('::before') || aPseudoNeedsSnap('::after');
      if (aComplex) {
        const aR = decorationCaptureRect(atomicEl);
        if (aR.width > 0 && aR.height > 0) {
          const decoIndex = records.filter(x => x.kind === 'deco_snapshot').length;
          const marker = `slide${slideIndex+1}-deco${decoIndex+1}`;
          atomicEl.setAttribute('data-pptx-deco-id', marker);
          records.push({
            id: nodeId++,
            kind: 'deco_snapshot',
            tag: atomicEl.tagName.toLowerCase(),
            rect: rectRel(aR),
            naturalSize: { w: atomicEl.offsetWidth, h: atomicEl.offsetHeight },
            rotation: cumulativeRotation(atomicEl),
            marker,
            screenshotClip: { x: aR.left, y: aR.top, w: aR.width, h: aR.height },
          });
          inlineDecoCleared = true;
        }
      }
    }
    const decoForInline = inlineDecoCleared
      ? { hasBg: false, bg: 'rgba(0, 0, 0, 0)', borderTop: false, borderBottom: false,
          borderLeft: false, borderRight: false, borderColor: gs.borderTopColor,
          borderTopColor: gs.borderTopColor, borderBottomColor: gs.borderBottomColor,
          borderLeftColor: gs.borderLeftColor, borderRightColor: gs.borderRightColor,
          borderTopWidth: 0, borderBottomWidth: 0, borderLeftWidth: 0, borderRightWidth: 0,
          borderRadius: gs.borderTopLeftRadius }
      : decoFromStyle(gs, hasBg, bg, borderTop, borderBottom, borderLeft, borderRight);

    records.push({
      id: nodeId++,
      kind: 'text',
      tag: styleHost.tagName.toLowerCase() + '#inline',
      className: styleHost.className || '',
      rect: rectRel(r),
      runs,
      style: {
        color: gs.color,
        fontFamily: gs.fontFamily,
        fontSize: parseFloat(gs.fontSize),
        fontWeight: gs.fontWeight,
        fontStyle: gs.fontStyle,
        lineHeight: gs.lineHeight,
        letterSpacing: gs.letterSpacing,
        textAlign: gs.textAlign,
        textTransform: gs.textTransform,
        opacity: gs.opacity,
        paddingTop: parseFloat(gs.paddingTop) || 0,
        paddingRight: parseFloat(gs.paddingRight) || 0,
        paddingBottom: parseFloat(gs.paddingBottom) || 0,
        paddingLeft: parseFloat(gs.paddingLeft) || 0,
        display: gs.display,
        alignItems: gs.alignItems,
        justifyContent: gs.justifyContent,
        writingMode: gs.writingMode,
      },
      deco: decoForInline,
      text: txt,
    });
  };

  // 子ノードをブロック要素の境界で区切り、各インライングループを別のテキストレコードにする。
  const emitInlineGroupsAround = (el) => {
    const groups = [];
    let cur = null;
    for (const ch of el.childNodes) {
      const isElem = ch.nodeType === 1;
      const isBlock = isElem && BLOCK_TAGS.has(ch.tagName.toUpperCase());
      const atomic = isAtomicInline(ch);
      if (isBlock || atomic) {
        if (cur) { groups.push(cur); cur = null; }
        if (atomic) groups.push([ch]);
        continue;
      }
      // テキストノードまたはインライン要素を処理する。
      if (ch.nodeType === 3 && (!ch.nodeValue || !ch.nodeValue.trim())) {
        // 空白だけのテキストノードは、処理中のグループがあれば加え、なければ無視する。
        if (cur) cur.push(ch);
        continue;
      }
      if (!cur) cur = [];
      cur.push(ch);
    }
    if (cur) groups.push(cur);

    for (const group of groups) {
      if (!group.length) continue;
      // グループ両端のbrは幅を持たないソフト改行なので除外する。
      // 残すとRangeが前後の行へ広がり、高さの増加と隣接テキストボックスの重なりを招く。
      let trimmed = group;
      while (trimmed.length && trimmed[0].nodeType === 1 && trimmed[0].tagName === 'BR') {
        trimmed = trimmed.slice(1);
      }
      while (trimmed.length && trimmed[trimmed.length - 1].nodeType === 1 && trimmed[trimmed.length - 1].tagName === 'BR') {
        trimmed = trimmed.slice(0, -1);
      }
      emitInlineGroup(trimmed, el);
    }
  };

  const rectRel = (r) => ({
    x: r.left - slideRect.left,
    y: r.top - slideRect.top,
    w: r.width,
    h: r.height,
  });

  const unionRect = (a, b) => {
    if (!b || b.width <= 0 || b.height <= 0) return a;
    const left = Math.min(a.left, b.left);
    const top = Math.min(a.top, b.top);
    const right = Math.max(a.left + a.width, b.left + b.width);
    const bottom = Math.max(a.top + a.height, b.top + b.height);
    return { left, top, width: right - left, height: bottom - top };
  };

  const pxOrNull = (v) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : null;
  };

  const pseudoAbsRect = (el, pseudo, base) => {
    if (!hasPseudoDecoration(el, pseudo)) return null;
    const ps = getComputedStyle(el, pseudo);
    if (ps.display === 'none' || ps.visibility === 'hidden') return null;
    if (ps.position !== 'absolute' && ps.position !== 'fixed') return null;

    const left = pxOrNull(ps.left);
    const right = pxOrNull(ps.right);
    const top = pxOrNull(ps.top);
    const bottom = pxOrNull(ps.bottom);
    let w = pxOrNull(ps.width) || 0;
    let h = pxOrNull(ps.height) || 0;
    if (ps.boxSizing !== 'border-box') {
      w += (pxOrNull(ps.paddingLeft) || 0) + (pxOrNull(ps.paddingRight) || 0)
           + (pxOrNull(ps.borderLeftWidth) || 0) + (pxOrNull(ps.borderRightWidth) || 0);
      h += (pxOrNull(ps.paddingTop) || 0) + (pxOrNull(ps.paddingBottom) || 0)
           + (pxOrNull(ps.borderTopWidth) || 0) + (pxOrNull(ps.borderBottomWidth) || 0);
    }

    let x1 = left !== null ? base.left + left
             : (right !== null ? base.left + base.width - right - w : base.left);
    let x2 = right !== null ? base.left + base.width - right : x1 + w;
    let y1 = top !== null ? base.top + top
             : (bottom !== null ? base.top + base.height - bottom - h : base.top);
    let y2 = bottom !== null ? base.top + base.height - bottom : y1 + h;
    const l = Math.min(x1, x2);
    const t = Math.min(y1, y2);
    return { left: l, top: t, width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
  };

  // box-shadowの外側への広がりを求める。複数の影を含み、外接矩形に影響しない内側の影は除外する。
  // 入力例：computed boxShadowの値 "rgb(244, 208, 63) 8px 8px 0px"
  //                            または "rgb(15, 27, 61) 4px 0px 0px 0px, rgba(244,208,63,1) 8px 8px 0px 0px"
  // 出力：各方向の広がり{top, right, bottom, left}。すべて0なら広がりなし。
  const parseBoxShadowExtent = (value) => {
    const zero = { top: 0, right: 0, bottom: 0, left: 0 };
    if (!value || value === 'none') return zero;
    // 括弧内を除くカンマで分割する。単純なsplit(',')ではrgb() / rgba()の色を壊してしまう。
    const parts = [];
    let depth = 0, cur = '';
    for (const ch of value) {
      if (ch === '(') { depth++; cur += ch; }
      else if (ch === ')') { depth--; cur += ch; }
      else if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    if (cur.trim()) parts.push(cur.trim());
    const ext = { top: 0, right: 0, bottom: 0, left: 0 };
    for (const part of parts) {
      if (/\binset\b/i.test(part)) continue;
      // 色トークンを除去して数値だけを残す。
      const numsOnly = part.replace(/rgba?\([^)]+\)/g, '').replace(/#[\dA-Fa-f]+/g, '');
      const nums = (numsOnly.match(/-?\d+\.?\d*(?=px)/g) || []).map(parseFloat);
      if (nums.length < 2) continue;
      const dx = nums[0], dy = nums[1];
      const blur = nums.length >= 3 ? nums[2] : 0;
      const spread = nums.length >= 4 ? nums[3] : 0;
      const r = blur + spread;
      ext.right = Math.max(ext.right, dx + r);
      ext.left = Math.max(ext.left, -dx + r);
      ext.bottom = Math.max(ext.bottom, dy + r);
      ext.top = Math.max(ext.top, -dy + r);
    }
    for (const k of Object.keys(ext)) ext[k] = Math.max(0, ext[k]);
    return ext;
  };

  const decorationCaptureRect = (el) => {
    const baseDom = el.getBoundingClientRect();
    const base = { left: baseDom.left, top: baseDom.top, width: baseDom.width, height: baseDom.height };
    let r = base;
    r = unionRect(r, pseudoAbsRect(el, '::before', base));
    r = unionRect(r, pseudoAbsRect(el, '::after', base));
    const s = getComputedStyle(el);
    const outline = (s.outlineStyle && s.outlineStyle !== 'none') ? (pxOrNull(s.outlineWidth) || 0) : 0;
    if (outline > 0) {
      r = { left: r.left - outline, top: r.top - outline,
            width: r.width + outline * 2, height: r.height + outline * 2 };
    }
    // box-shadowの外側への広がりは、位置のずれ・ぼかし・拡張量から求める。未指定なら0。
    // 広がりを含めないと撮影時に影が切れ、8-bit風テンプレートなどの段差状の影が失われる。
    const shx = parseBoxShadowExtent(s.boxShadow);
    if (shx.top || shx.right || shx.bottom || shx.left) {
      r = { left: r.left - shx.left, top: r.top - shx.top,
            width: r.width + shx.left + shx.right,
            height: r.height + shx.top + shx.bottom };
    }
    return r;
  };

  const pseudoLineShapeRecord = (el, pseudo) => {
    if (!isSimplePseudoLineDecoration(el, pseudo)) return null;
    const baseDom = el.getBoundingClientRect();
    const base = { left: baseDom.left, top: baseDom.top, width: baseDom.width, height: baseDom.height };
    const r = pseudoAbsRect(el, pseudo, base);
    if (!r || r.width <= 0 || r.height <= 0) return null;
    const ps = getComputedStyle(el, pseudo);
    const z = parseInt(ps.zIndex, 10);
    const deco = {
      hasBg: false,
      bg: ps.backgroundColor,
      borderTop: parseFloat(ps.borderTopWidth) > 0,
      borderBottom: parseFloat(ps.borderBottomWidth) > 0,
      borderLeft: parseFloat(ps.borderLeftWidth) > 0,
      borderRight: parseFloat(ps.borderRightWidth) > 0,
      borderColor: ps.borderTopColor,
      borderTopColor: ps.borderTopColor,
      borderBottomColor: ps.borderBottomColor,
      borderLeftColor: ps.borderLeftColor,
      borderRightColor: ps.borderRightColor,
      borderTopWidth: parseFloat(ps.borderTopWidth) || 0,
      borderBottomWidth: parseFloat(ps.borderBottomWidth) || 0,
      borderLeftWidth: parseFloat(ps.borderLeftWidth) || 0,
      borderRightWidth: parseFloat(ps.borderRightWidth) || 0,
      borderRadius: ps.borderTopLeftRadius,
    };
    return {
      id: nodeId++,
      kind: 'shape',
      tag: el.tagName.toLowerCase() + pseudo,
      className: el.className || '',
      rect: rectRel(r),
      naturalSize: { w: r.width, h: r.height },
      rotation: cumulativeRotation(el),
      deco,
      paintBeforeHost: Number.isFinite(z) && z < 0,
    };
  };

  const simplePseudoLineShapeRecords = (el) => {
    const out = { before: [], after: [] };
    for (const pseudo of ['::before', '::after']) {
      const rec = pseudoLineShapeRecord(el, pseudo);
      if (!rec) continue;
      const target = rec.paintBeforeHost ? out.before : out.after;
      delete rec.paintBeforeHost;
      target.push(rec);
    }
    return out;
  };

  walk(slide);

  // スライドが透明ならbodyまで祖先をさかのぼり、実際の背景色を取得する。
  const opaqueBg = (el) => {
    let cur = el;
    while (cur) {
      const bg = getComputedStyle(cur).backgroundColor;
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return bg;
      cur = cur.parentElement;
    }
    return 'rgb(255, 255, 255)';
  };

  return {
    slide: {
      width: slideRect.width,
      height: slideRect.height,
      theme: slide.className,  // hero dark / lightなどのクラス名
      background: opaqueBg(slide),
      color: getComputedStyle(slide).color,
    },
    records,
  };
}
"""


_DECO_HIDE_FOREGROUND_JS = r"""(marker) => {
    const deco = document.querySelector(`[data-pptx-deco-id='${marker}']`);
    if (!deco) return;
    const slide = deco.closest('[data-pptx-target]') || document.querySelector('[data-pptx-target]');
    if (!slide) return;
    const isAncestor = (el) => {
        let cur = deco.parentElement;
        while (cur) { if (cur === el) return true; cur = cur.parentElement; }
        return false;
    };
    const hasDirectText = (el) => {
        for (const ch of el.childNodes) {
            if (ch.nodeType === 3 && ch.nodeValue && ch.nodeValue.trim()) return true;
        }
        return false;
    };
    const isTransparentColor = (value) => {
        return !value || value === 'transparent' || value === 'rgba(0, 0, 0, 0)';
    };
    const px = (value) => {
        const n = parseFloat(value || '0');
        return Number.isFinite(n) ? n : 0;
    };
    const hasVisibleBoxDecoration = (el) => {
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || px(cs.opacity || '1') <= 0) return false;
        const rect = el.getBoundingClientRect();
        if (rect.width < 0.5 || rect.height < 0.5) return false;
        const borderVisible = (side) => {
            return px(cs[`border${side}Width`]) > 0
                && cs[`border${side}Style`] !== 'none'
                && !isTransparentColor(cs[`border${side}Color`]);
        };
        const outlineVisible = px(cs.outlineWidth) > 0
            && cs.outlineStyle !== 'none'
            && !isTransparentColor(cs.outlineColor);
        const shadowVisible = cs.boxShadow && cs.boxShadow !== 'none';
        return !isTransparentColor(cs.backgroundColor)
            || borderVisible('Top')
            || borderVisible('Right')
            || borderVisible('Bottom')
            || borderVisible('Left')
            || outlineVisible
            || shadowVisible;
    };
    const MEDIA = new Set(['SVG','IMG','CANVAS','VIDEO']);
    const isSlideRootDeco = deco === slide;
    const hidden = [];
    for (const el of slide.querySelectorAll('*')) {
        if (el === deco) continue;
        if (isAncestor(el)) continue;
        const otherDeco = el.hasAttribute('data-pptx-deco-id');
        const media = MEDIA.has(el.tagName.toUpperCase());
        const directText = hasDirectText(el);
        const shapeLike = hasVisibleBoxDecoration(el);
        const insideDeco = deco.contains(el);
        if (otherDeco || media || directText || (shapeLike && (isSlideRootDeco || !insideDeco))) {
            hidden.push([el, el.style.visibility, el.style.getPropertyPriority('visibility')]);
            // adaptersが注入する[data-anim]{visibility:visible!important}を上書きするため、インラインの!importantを使う。
            el.style.setProperty('visibility', 'hidden', 'important');
        }
    }
    window.__pptx_deco_hidden = hidden;
    // 装飾自身に直接のテキストがある場合、colorとtext-shadowを一時的に消してPNGへの焼き込みを防ぐ。
    window.__pptx_deco_self = null;
    if (hasDirectText(deco)) {
        window.__pptx_deco_self = {
            el: deco,
            color: deco.style.color,
            shadow: deco.style.textShadow
        };
        deco.style.setProperty('color', 'transparent', 'important');
        deco.style.setProperty('text-shadow', 'none', 'important');
    }
}"""

_DECO_RESTORE_FOREGROUND_JS = r"""() => {
    for (const item of (window.__pptx_deco_hidden || [])) {
        const [el, v, prio] = item;
        el.style.removeProperty('visibility');
        if (v) el.style.setProperty('visibility', v, prio || '');
    }
    window.__pptx_deco_hidden = null;
    const s = window.__pptx_deco_self;
    if (s) {
        s.el.style.removeProperty('color');
        s.el.style.removeProperty('text-shadow');
        if (s.color) s.el.style.color = s.color;
        if (s.shadow) s.el.style.textShadow = s.shadow;
    }
    window.__pptx_deco_self = null;
}"""

_SVG_HIDE_SIBLINGS_JS = r"""(marker) => {
    const svg = document.querySelector(`[data-pptx-svg-id='${marker}']`);
    if (!svg) return;
    const parent = svg.parentElement;
    if (!parent) return;
    window.__pptx_hidden = [];
    for (const ch of parent.children) {
        if (ch === svg) continue;
        window.__pptx_hidden.push([ch, ch.style.visibility]);
        ch.style.visibility = 'hidden';
    }
}"""

_SVG_RESTORE_SIBLINGS_JS = r"""() => {
    for (const [ch, v] of (window.__pptx_hidden || [])) ch.style.visibility = v;
    window.__pptx_hidden = [];
}"""


# キャプチャ仕様：(kind, attr, omit_bg, pre_js, post_js)
_MARKER_SHOOT_SPECS = {
    "deco_snapshot": ("data-pptx-deco-id", False, _DECO_HIDE_FOREGROUND_JS, _DECO_RESTORE_FOREGROUND_JS),
    "svg":           ("data-pptx-svg-id",  True,  _SVG_HIDE_SIBLINGS_JS,    _SVG_RESTORE_SIBLINGS_JS),
    "canvas":        ("data-pptx-canvas-id", False, None, None),
    "img":           ("data-pptx-img-id",  True,  None, None),
}


def _shoot_marker_records(page, records, out_dir: Path):
    """deco_snapshot / svg / canvas / imgのmarkerを共通の処理で撮影する。

    種類ごとの差分は_MARKER_SHOOT_SPECSに定義する。
    - deco/svg：撮影前後にJSで前景または兄弟要素を非表示・復元する。
    - canvas/img：前後処理を行わずに撮影する。
    成功時はrec["screenshot"]を設定し、失敗時は警告だけを表示してrecを維持する。
    """
    for rec in records:
        kind = rec.get("kind")
        spec = _MARKER_SHOOT_SPECS.get(kind)
        if spec is None or not rec.get("marker"):
            continue
        attr, omit_bg, pre_js, post_js = spec
        marker = rec["marker"]
        sel = f"[{attr}='{marker}']"
        out_png = out_dir / f"{marker}.png"
        try:
            if pre_js is not None:
                page.evaluate(pre_js, marker)
            clip = rec.get("screenshotClip") if kind == "deco_snapshot" else None
            if clip:
                viewport = page.viewport_size or VIEWPORT
                x0, y0 = float(clip.get("x", 0)), float(clip.get("y", 0))
                w0, h0 = float(clip.get("w", 1)), float(clip.get("h", 1))
                x, y = max(0.0, x0), max(0.0, y0)
                dx, dy = x - x0, y - y0  # ビューポートの左・上にはみ出し、切り捨てられた量
                w = max(1, min(w0 - dx, max(1, viewport["width"] - x)))
                h = max(1, min(h0 - dy, max(1, viewport["height"] - y)))
                page.screenshot(path=str(out_png),
                                clip={"x": x, "y": y, "width": w, "height": h},
                                omit_background=omit_bg)
                # rectとscreenshotClipは同じ撮影範囲を、スライド相対座標とビューポート絶対座標で表したもの。
                # 範囲をビューポート内に制限した後はrectにも反映し、実際に撮影できた領域へ画像を配置する。
                # 反映しないと、画像が本来の位置から|dx| / |dy|ピクセルずれ、幅と高さも引き伸ばされる。
                if dx or dy or w != w0 or h != h0:
                    rec["rect"]["x"] += dx
                    rec["rect"]["y"] += dy
                    rec["rect"]["w"] = w
                    rec["rect"]["h"] = h
            else:
                page.locator(sel).screenshot(path=str(out_png), omit_background=omit_bg)
            rec["screenshot"] = str(out_png)
        except Exception as e:
            print(f"    [warn] {kind} shoot fail {marker}: {e}")
        finally:
            # 撮影が成功したかに関係なく、pre_jsで隠した前景を復元する。復元しないと後続の装飾画像や
            # 参照画像から前景が失われる。次のpre_jsが非表示一覧を上書きすると、復元できなくなる。
            if post_js is not None:
                try:
                    page.evaluate(post_js)
                except Exception as e:
                    print(f"    [warn] {kind} restore fail {marker}: {e}")


@contextlib.contextmanager
def open_deck_page(html_path: Path):
    """スライド用の共有Playwrightセッションを開く。

    preflightとmeasureに同じpageを渡してセッションを再利用し、Chromiumの再起動と
    networkidleまでの全ページ再描画（フォント・画像・canvasの再読込み）を省く。"""
    url = Path(html_path).resolve().as_uri()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(viewport=VIEWPORT, device_scale_factor=1)
        page = ctx.new_page()
        page.goto(url, wait_until="networkidle")
        # deck-stageなどのカスタム要素の初期化が完了していないことがあるため、追加でフレームを待つ。
        page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
        try:
            yield page
        finally:
            browser.close()


def measure(html_path: Path, out_json: Path | None = None, *,
            single_index: int | None = None,
            only_indices: set[int] | None = None,
            no_screenshots: bool = True,
            verbose: bool = True,
            page=None) -> dict:
    """HTML内の全スライドを測定し、measurementの辞書を返す。
    out_json指定時はJSONも保存する。SVG画像はout_jsonに隣接する_svg_assets/へ保存する。

    only_indices（1始まりの集合）は差分モードで、指定ページだけを有効化・測定・撮影する。
    他の参照PNGは残し、返すデータに_partial_indicesと_totalを付ける。
    呼び出し側はこれらの情報を使い、前回の測定キャッシュと統合する。

    single_index（0始まりの整数、CLI互換）は単一ページ用で、only_indicesとは併用できない。
    """
    if single_index is not None and only_indices is not None:
        raise ValueError("measure: single_index 与 only_indices 互斥，只能给一个")
    html_path = Path(html_path).resolve()

    with contextlib.ExitStack() as _stack:
        # pageが渡された場合は呼び出し元のブラウザを再利用し、未指定なら自分で起動・終了する。
        if page is None:
            page = _stack.enter_context(open_deck_page(html_path))

        # canvasの開始アニメーション（Chart.js / WebGL / 自作描画）はJSのrAFで動くため、
        # CSSアニメーションの停止では止まらない。特定のライブラリに依存せず、描画の安定を判定する。
        # 1. 全canvasのピクセルハッシュが2回連続で一致すれば、安定したとみなす。
        # 2. 待機は最大2.0秒とし、Chart.jsの既定1000msに余裕を加える。
        has_canvas = page.evaluate("() => document.querySelectorAll('canvas').length > 0")
        if has_canvas:
            try:
                page.wait_for_function(r"""
                () => {
                    const cans = document.querySelectorAll('canvas');
                    if (!cans.length) return true;
                    const sample = (cv) => {
                        // ピクセルを間引いてハッシュ化し、大量のデータ読出しを避ける。
                        try {
                            const ctx = cv.getContext('2d', { willReadFrequently: true });
                            if (!ctx) return cv.width + 'x' + cv.height;
                            const w = Math.max(1, Math.min(cv.width, 32));
                            const h = Math.max(1, Math.min(cv.height, 32));
                            const data = ctx.getImageData(0, 0, w, h).data;
                            let acc = 0;
                            for (let i = 0; i < data.length; i += 16) acc = (acc * 31 + data[i]) | 0;
                            return acc.toString();
                        } catch (e) {
                            // WebGLのcanvasではgetContext('2d')が失敗するため、toDataURLの先頭部分を使う。
                            try { return cv.toDataURL().slice(0, 64); } catch (_) { return ''; }
                        }
                    };
                    const snap = Array.from(cans).map(sample).join('|');
                    window.__pptxCanvasSnap = window.__pptxCanvasSnap || '';
                    const prev = window.__pptxCanvasSnap;
                    window.__pptxCanvasSnap = snap;
                    return prev === snap && snap !== '';
                }
                """, timeout=2000)
            except Exception:
                # WebGL背景などのループアニメーションでは、連続フレームのハッシュが一致しないことがある。
                # タイムアウトをエラーにせず、現在のフレームで測定を続ける。
                print("  [canvas] 2s 内未稳定（可能是持续动画），按当前帧继续")

        # アニメーション停止、force-position用CSSの注入、スライド検出を一度だけ行う。
        from adapters import PREPARE_JS, ENUMERATE_JS, ACTIVATE_JS
        page.evaluate(PREPARE_JS)
        page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")

        total = page.evaluate(ENUMERATE_JS)
        if verbose:
            print(f"[measure] 共 {total} 张 slide")

        # SVGと参照画像はout_jsonを基準に保存し、未指定なら一時ディレクトリを使う。
        if out_json is not None:
            anchor = Path(out_json)
            anchor.parent.mkdir(parents=True, exist_ok=True)
        else:
            anchor = Path(tempfile.mkdtemp(prefix="h2p_meas_")) / "measurements.json"

        screenshots_dir = Path(str(anchor.with_suffix("")) + "_screenshots")
        if not no_screenshots:
            screenshots_dir.mkdir(exist_ok=True, parents=True)

        svg_dir = anchor.parent / (anchor.stem + "_svg_assets")
        svg_dir.mkdir(parents=True, exist_ok=True)

        if single_index is not None:
            indices = [single_index]
        elif only_indices is not None:
            # 1始まりの入力を、内部ループ用の0始まりへ変換する。
            indices = sorted(i - 1 for i in only_indices)
            out_of_range = [i + 1 for i in indices if i < 0 or i >= total]
            if out_of_range:
                raise ValueError(f"measure: only_indices {out_of_range} 超出 HTML 实际页数 {total}")
        else:
            indices = list(range(total))

        slides_data = []
        for i in indices:
            page.evaluate(ACTIVATE_JS, i)
            # activeクラス切替後のcomputed styleとtransformが反映されるまで、1フレーム待つ。
            page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")

            # 代表的な3種類の属性に対応し、カウンターアニメーションの完了を待つ。
            #   対象属性：data-target / data-count-to / data-counter。
            # textContentがdatasetの目標値を含むまで待ち、タイムアウト時は最終値を強制設定する。
            # 待たないと最終値ではなく途中の数値（例：42+ 20+ 7+ 100ではなく1+ 0+ 0+ 3）を取得してしまう。
            # 他の属性を使うスライドは対象外となる。数値のずれを見つけた場合は、上記の属性へ修正できる。
            # これはスクリプトによる補完と、エージェントによる確認の分担である。
            page.evaluate(r"""() => {
                // 各属性のカウンターを、後続の待機・補完処理から共通に参照できるようにする。
                const SELECTOR = '[data-target], [data-count-to], [data-counter]';
                window.__pptxCounters = Array.from(document.querySelectorAll(SELECTOR));
                window.__pptxCounterTarget = (el) =>
                    el.dataset.target || el.dataset.countTo || el.dataset.counter || '';
            }""")
            has_counter = page.evaluate("() => (window.__pptxCounters || []).length > 0")
            if has_counter:
                try:
                    page.wait_for_function(
                        """() => (window.__pptxCounters || []).every(c => {
                            const t = window.__pptxCounterTarget(c);
                            return t && c.textContent.includes(t);
                        })""",
                        timeout=2500,
                    )
                except Exception:
                    # IntersectionObserverが未発火などの理由で完了しなければ、最終値を強制設定する。
                    page.evaluate("""() => {
                        for (const c of (window.__pptxCounters || [])) {
                            const t = window.__pptxCounterTarget(c);
                            if (t) c.textContent = t;
                        }
                    }""")
            data = page.evaluate(EXTRACT_JS, i)

            # deco_snapshot / svg / canvas / imgの4種類を共通の撮影処理へ渡す。
            # 種類ごとの違いは_MARKER_SHOOT_SPECS（前後のJS、背景の透過設定）に集約する。
            _shoot_marker_records(page, data.get("records", []), svg_dir)

            slides_data.append(data)
            if no_screenshots:
                if verbose:
                    print(f"  slide {i+1:02d}: {len(data.get('records', []))} records")
            else:
                # 参照画像は成果物なので、verboseのログ設定に関係なく保存する。
                ss = screenshots_dir / f"slide_{i+1:02d}.png"
                # 現在のactiveスライドは必ずdata-pptx-targetを持つため、アダプターのセレクターには依存しない。
                page.locator("[data-pptx-target]").first.screenshot(path=str(ss))
                if verbose:
                    print(f"  slide {i+1:02d}: {len(data.get('records', []))} records → {ss.name}")

        # スライド数が減った場合は、現在の総数を超えるページ番号の古い参照画像を削除する。
        # 残すと後段の比較処理が、実在するページの画像として扱ってしまう。
        if not no_screenshots:
            for p in screenshots_dir.glob("slide_*.png"):
                m = re.fullmatch(r"slide_(\d+)\.png", p.name)
                if m and int(m.group(1)) > total:
                    try:
                        p.unlink()
                    except OSError:
                        pass

        if single_index is not None:
            payload = slides_data[0]
        elif only_indices is not None:
            payload = {
                "slides": slides_data,
                "_partial_indices": sorted(only_indices),
                "_total": total,
            }
        else:
            payload = {"slides": slides_data}

        if out_json is not None:
            Path(out_json).write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
            if verbose:
                print(f"wrote {out_json}")

    return payload


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    flags = {a for a in sys.argv[1:] if a.startswith("--")}
    no_screenshots = "--no-screenshots" in flags
    if len(args) < 2:
        print(__doc__)
        sys.exit(1)
    html_path = Path(args[0]).resolve()
    out_json = Path(args[1]).resolve()
    single_index = int(args[2]) if len(args) >= 3 else None
    measure(html_path, out_json, single_index=single_index, no_screenshots=no_screenshots)


if __name__ == "__main__":
    main()
