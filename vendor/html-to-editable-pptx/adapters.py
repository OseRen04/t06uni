"""adapters.py — スライドの検出と強制アクティブ化。

特定のテンプレートに依存しない、単一のヒューリスティックを使う。
- 検出: 明示的な `[data-pptx-slide]` を優先し、それ以外は同じタグと画面サイズから兄弟要素群を探す。
- 有効化: 共通クラスを付け、祖先の変形を解除し、位置を固定するCSSで表示を補う。
- 特定のタグ名・クラス名・ID・ライブラリ名・bodyクラスの規約に依存しない。

詳細は上流の references/methodology.md の手順1〜2を参照。
"""


# transitionとanimationをほぼ停止し、一般的な登場アニメーションの要素を表示する。
ZERO_ANIMATIONS_CSS = r"""
    if (!document.getElementById('pptx-zero-anim')) {
        const styleEl = document.createElement('style');
        styleEl.id = 'pptx-zero-anim';
        styleEl.textContent = `
            *, *::before, *::after {
                animation-duration: 0.0001s !important;
                animation-delay: 0s !important;
                transition-duration: 0s !important;
                transition-delay: 0s !important;
            }
            /* 一般的な登場アニメーションの初期状態を、表示済みの状態に戻す。 */
            [data-anim], [data-animate], [data-aos], [data-scroll],
            [data-motion], [data-reveal], [data-fade], [data-stagger],
            .reveal, .fade-in, .animate-in, .aos-init, .motion-element {
                opacity: 1 !important;
                transform: none !important;
                visibility: visible !important;
                filter: none !important;
            }
        `;
        document.head.appendChild(styleEl);
    }
"""


# スライドを一度検出し、要素の配列と本来のdisplay値を保存する。
DISCOVER_JS = r"""
() => {
    // 1) 明示的な指定を優先する: [data-pptx-slide]
    const explicit = document.querySelectorAll('[data-pptx-slide]');
    let group = explicit.length >= 1 ? Array.from(explicit) : null;

    // 2) 同じタグの兄弟要素を持つ親を、次の条件で推定する。
    //      - 少なくとも1つの要素の外接矩形が画面の50%以上を占める。
    //      - 条件を満たす兄弟要素が多い組を優先する。
    //      - 同じタグに限定し、headerやfooterなどの別種の要素を除く。
    if (!group) {
        const vw = window.innerWidth, vh = window.innerHeight;
        const minW = vw * 0.5, minH = vh * 0.5;
        const candidates = [];
        for (const el of document.body.querySelectorAll('*')) {
            const r = el.getBoundingClientRect();
            if (r.width >= minW && r.height >= minH) candidates.push(el);
        }
        let bestGroup = [], bestScore = 1;
        for (const cand of candidates) {
            const parent = cand.parentElement;
            if (!parent || parent === document.documentElement) continue;
            const sameTag = Array.from(parent.children).filter(ch => {
                if (ch.tagName !== cand.tagName) return false;
                const r = ch.getBoundingClientRect();
                // ページに相当する兄弟要素は画面に近いサイズか、ページ切替で
                // 非表示になっているためサイズが0になる。表示中でも画面の半分に
                // 満たない装飾・ナビゲーション・進捗表示はスライド群に含めない。
                return (r.width >= minW && r.height >= minH)
                    || r.width === 0 || r.height === 0;
            });
            if (sameTag.length > bestScore) {
                bestScore = sameTag.length;
                bestGroup = sameTag;
            }
        }
        if (bestGroup.length === 0 && candidates.length >= 1) {
            // 単一ページの場合は、テキストを持つ画面サイズの要素のうち最も深いものを使う。
            // 空の全画面オーバーレイはスライドより深くても、内容がないため優先しない。
            candidates.sort((a, b) => {
                let da = 0, db = 0;
                for (let c = a; c; c = c.parentElement) da++;
                for (let c = b; c; c = c.parentElement) db++;
                return db - da;
            });
            bestGroup = [candidates.find(c => (c.innerText || '').trim()) || candidates[0]];
        }
        group = bestGroup;
    }

    // 現在表示されているスライドから、本来のdisplay値を調べる。
    // 有効化時にdisplay:noneを解除しても、flexやgridのレイアウトを維持する。
    let naturalDisplay = 'block';
    for (const s of group) {
        const d = getComputedStyle(s).display;
        if (d && d !== 'none') { naturalDisplay = d; break; }
    }

    window.__pptxSlides = group;
    window.__pptxNaturalDisplay = naturalDisplay;
    return group;
}
"""


# [data-pptx-target] のスライドだけに、位置を固定するCSSを挿入する。
# !importantで(0,0,100vw,100vh)に固定し、.slide:not(.active)などの規則より優先する。
FORCE_POSITION_CSS = r"""
    if (!document.getElementById('pptx-force-position')) {
        const s = document.createElement('style');
        s.id = 'pptx-force-position';
        s.textContent = `
            [data-pptx-target] {
                position: fixed !important;
                top: 0 !important;
                left: 0 !important;
                right: 0 !important;
                bottom: 0 !important;
                width: 100vw !important;
                height: 100vh !important;
                margin: 0 !important;
                transform: none !important;
                opacity: 1 !important;
                visibility: visible !important;
                z-index: 2147483647 !important;
            }
        `;
        document.head.appendChild(s);
    }
"""


# テンプレートに依存せず、idx番目のスライドを有効にする。
# 前回の表示状態を戻して対象にクラスを付け、祖先の変形を解除する。
# 位置固定CSSと強制再レイアウトにより、画面内に表示する。
ACTIVATE_JS = r"""
(idx) => {
    const slides = window.__pptxSlides || [];
    if (!slides[idx]) return { error: 'index out of range' };
    const target = slides[idx];
    const naturalDisplay = window.__pptxNaturalDisplay || 'block';

    // 手順1: 前回の有効化で付けたマーカーとインラインスタイルを戻す。
    for (const s of slides) {
        s.removeAttribute('data-pptx-target');
        s.classList.remove('is-active', 'active');
        s.style.removeProperty('display');
    }
    // 前回の有効化で解除した祖先のtransformを戻す。
    if (window.__pptxClearedAncestors) {
        for (const [el, prev] of window.__pptxClearedAncestors) {
            if (prev === '') el.style.removeProperty('transform');
            else el.style.setProperty('transform', prev);
        }
    }
    window.__pptxClearedAncestors = [];

    // 手順2: 対象に共通の有効化クラスと、位置固定CSS用のマーカーを付ける。
    target.setAttribute('data-pptx-target', '');
    target.classList.add('is-active', 'active');
    target.style.setProperty('display', naturalDisplay, 'important');

    // 手順3: 対象スライドのすべての祖先からtransformを解除する。
    // CSSではtransform・filter・perspective・will-changeなどを持つ最も近い祖先が
    // position:fixedの包含ブロックとなり、該当する祖先がない場合だけ画面が基準になる。
    // 解除しないと位置固定CSSのinset:0が画面ではなく祖先の変形を基準にしてしまう。
    let cur = target.parentElement;
    while (cur && cur !== document.body) {
        const cs = getComputedStyle(cur);
        if (cs.transform && cs.transform !== 'none') {
            window.__pptxClearedAncestors.push([cur, cur.style.transform || '']);
            cur.style.setProperty('transform', 'none', 'important');
        }
        cur = cur.parentElement;
    }

    // 手順4: 再レイアウトを強制し、後続の外接矩形の取得に最新の位置を反映する。
    target.getBoundingClientRect();
    return { ok: true };
}
"""


# 初期化時にアニメーション抑制CSSと位置固定CSSを挿入し、スライドを検出する。
PREPARE_JS = """
    () => {
        """ + ZERO_ANIMATIONS_CSS + """
        """ + FORCE_POSITION_CSS + """
        (""" + DISCOVER_JS + """)();
    }
"""

ENUMERATE_JS = "() => (window.__pptxSlides || []).length"
