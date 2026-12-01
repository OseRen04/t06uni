"""_js_snippets.py — measure.pyとpreflight.pyで共有するブラウザ用JavaScript。

装飾の検出条件を両方で一致させるため、共通の判定関数を切り出している。
preflightがdeco_snapshot対象として報告する要素と、measureが実際に画像化する要素を一致させる。

各constは即時実行関数に挿入できる関数定義である。
`from _js_snippets import DECO_HELPERS`で読み込み、JavaScript文字列の先頭に連結して使う。
"""

# 即時実行関数の先頭に挿入する補助関数群。
# - isNonTranslateTransform(transformStr) → bool
# - isClippingContainerWithTransformedChildren(s, el) → bool
# - hasPseudoDecoration(el, pseudo) → bool（::before/::afterに装飾があるか）
# - isSimplePseudoLineDecoration(el, pseudo) → bool（PPTの図形にできる疑似要素の枠線か）
# - hasComplexDecoration(s, el) → bool（該当するとmeasureでdeco_snapshotを使う）
DECO_HELPERS = r"""
  // CSS transformが平行移動以外の変換（回転・せん断・拡大縮小）を含むか調べる。
  // matrix(a,b,c,d,tx,ty)の平行移動はa=d=1かつb=c=0。matrix3dやキーワード形式も対象とする。
  const isNonTranslateTransform = (transformStr) => {
    if (!transformStr || transformStr === 'none') return false;
    const m = transformStr.match(/^matrix\(([^)]+)\)$/);
    if (m) {
      const v = m[1].split(',').map(parseFloat);
      const [a, b, c, d] = v;
      return Math.abs(b) > 0.001 || Math.abs(c) > 0.001 ||
             Math.abs(a - 1) > 0.001 || Math.abs(d - 1) > 0.001;
    }
    return true;
  };

  // overflow:hidden/clipのコンテナーに変形した子がある場合、コンテナーが子を切り抜く。
  // 回転した子の外接矩形を個別に描くとはみ出すため、この場合はコンテナー全体を画像化する。
  const isClippingContainerWithTransformedChildren = (s, el) => {
    const ov = s.overflow, ovx = s.overflowX, ovy = s.overflowY;
    const clipped = ov === 'hidden' || ov === 'clip' ||
                    ovx === 'hidden' || ovx === 'clip' ||
                    ovy === 'hidden' || ovy === 'clip';
    if (!clipped || !el.children.length) return false;
    for (const ch of el.children) {
      const cs = getComputedStyle(ch);
      if (isNonTranslateTransform(cs.transform)) return true;
    }
    return false;
  };

  // 疑似要素の装飾は、空でないcontent（文字列・URL・counterなど）、または
  // 空のcontentに可視の背景画像・単色背景・枠線を組み合わせたもの。
  // background-colorやborderの検出を省くと、単色塗りと非対称な角丸を持つ
  // doodle-frame::afterなどが消える。通常の図形だけでは::afterを描画できない。
  // preflightでも装飾の有無を調べられるように共通化する。preflightでは撮影しない。
  const hasPseudoDecoration = (el, pseudo) => {
    const ps = getComputedStyle(el, pseudo);
    const content = ps.content;
    const hasContent = content && content !== 'none' && content !== 'normal'
                       && content !== '""' && content !== "''";
    if (hasContent) return true;
    if (content === '""' || content === "''") {
      if (ps.backgroundImage && ps.backgroundImage !== 'none') return true;
      const bg = ps.backgroundColor;
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return true;
      if (parseFloat(ps.borderTopWidth) > 0 || parseFloat(ps.borderBottomWidth) > 0 ||
          parseFloat(ps.borderLeftWidth) > 0 || parseFloat(ps.borderRightWidth) > 0) return true;
    }
    return false;
  };

  const isZeroCssLength = (value) => {
    if (!value) return true;
    const n = parseFloat(value);
    return Number.isFinite(n) && Math.abs(n) < 0.001;
  };

  // 空のcontent・透明背景・単純なborderでできた疑似要素の枠線はベクター化できる。
  // deco_snapshotを使わず、PPTの図形にして編集可能な状態を維持する。
  // 対象はtransform・filter・shadow・radius・background-imageを持たない要素に限る。
  const isSimplePseudoLineDecoration = (el, pseudo) => {
    const ps = getComputedStyle(el, pseudo);
    const content = ps.content;
    const emptyContent = content === '""' || content === "''";
    if (!emptyContent) return false;
    if (ps.display === 'none' || ps.visibility === 'hidden') return false;
    if (ps.backgroundImage && ps.backgroundImage !== 'none') return false;
    const bg = ps.backgroundColor;
    if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return false;
    if (ps.boxShadow && ps.boxShadow !== 'none') return false;
    if (ps.filter && ps.filter !== 'none') return false;
    if (ps.mixBlendMode && ps.mixBlendMode !== 'normal') return false;
    if (ps.transform && ps.transform !== 'none') return false;
    if (!isZeroCssLength(ps.borderTopLeftRadius) ||
        !isZeroCssLength(ps.borderTopRightRadius) ||
        !isZeroCssLength(ps.borderBottomRightRadius) ||
        !isZeroCssLength(ps.borderBottomLeftRadius)) return false;
    return parseFloat(ps.borderTopWidth) > 0 || parseFloat(ps.borderBottomWidth) > 0 ||
           parseFloat(ps.borderLeftWidth) > 0 || parseFloat(ps.borderRightWidth) > 0;
  };

  const hasRasterPseudoDecoration = (el, pseudo) =>
    hasPseudoDecoration(el, pseudo) && !isSimplePseudoLineDecoration(el, pseudo);

  // CSS transform行列が回転と平行移動以外（せん断・非一様な拡大縮小）を含むか調べる。
  // 回転と平行移動だけの2次元行列は、a²+b² ≈ 1、c²+d² ≈ 1、a*c+b*d ≈ 0を満たす。
  // 満たさない変換はOOXMLのrotで表現できないため、画像化する。
  // 平行移動だけの場合は既にレイアウト処理で扱っている。
  const isUnrepresentableTransform = (transformStr) => {
    if (!transformStr || transformStr === 'none') return false;
    const m = transformStr.match(/^matrix\(([^)]+)\)$/);
    if (!m) return true;  // matrix3dやキーワード形式は表現できないものとして扱う。
    const v = m[1].split(',').map(parseFloat);
    const [a, b, c, d] = v;
    const len1 = a*a + b*b;
    const len2 = c*c + d*d;
    const dot  = a*c + b*d;
    const eps  = 0.005;
    return Math.abs(len1 - 1) > eps || Math.abs(len2 - 1) > eps || Math.abs(dot) > eps;
  };

  // 空やnone以外のfilterを検出する。drop-shadow・blur・saturateなどが該当する。
  const hasNontrivialFilter = (filterStr) => {
    if (!filterStr) return false;
    const t = filterStr.trim();
    return t !== '' && t !== 'none';
  };

  // 複雑な装飾のいずれかに該当すると、measureで要素全体を撮影して埋め込む。
  const hasComplexDecoration = (s, el) => {
    if (s.backgroundImage && s.backgroundImage !== 'none') return true;
    if (s.boxShadow && s.boxShadow !== 'none') return true;
    if (s.outlineStyle && s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) return true;
    if (hasRasterPseudoDecoration(el, '::before')) return true;
    if (hasRasterPseudoDecoration(el, '::after')) return true;
    if (isClippingContainerWithTransformedChildren(s, el)) return true;
    // backdrop-filterはOOXMLで表現できない。撮影した画像にはぼかした背景も含まれる。
    if (s.backdropFilter && s.backdropFilter !== 'none') return true;
    // filter（blur・drop-shadow・saturateなど）も同様に画像化する。
    if (hasNontrivialFilter(s.filter)) return true;
    // mix-blend-modeの合成結果はOOXMLで表現できないため、ブラウザの描画結果を使う。
    if (s.mixBlendMode && s.mixBlendMode !== 'normal') return true;
    // せん断や非一様な拡大縮小はOOXMLのrotで表現できないため、画像化する。
    if (isUnrepresentableTransform(s.transform)) return true;
    return false;
  };
"""
