import { useEffect, useRef, useState } from "react";
import { searchCatalogApi } from "../api/client";

const dist = "https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist";
type Worker = {
  recognize: (file: File) => Promise<{ data: { text: string } }>;
  terminate: () => Promise<unknown>;
};
type Ocr = {
  createWorker: (languages: string[], engine: number, options: {
    workerPath: string;
    logger: (event: { status: string; progress: number }) => void;
  }) => Promise<Worker>;
};

let library: Promise<Ocr> | undefined;
function loadOcr() {
  if (!library) {
    library = new Promise<Ocr>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = dist + "/tesseract.min.js";
      script.onload = () => {
        const ocr = (window as Window & { Tesseract?: Ocr }).Tesseract;
        if (ocr) resolve(ocr);
        else reject(new Error("OCR initialization failed"));
      };
      script.onerror = () => reject(new Error("OCR download failed"));
      document.head.appendChild(script);
    }).catch((error) => { library = undefined; throw error; });
  }
  return library;
}

function compact(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
}

const TEXT_FILE = /\.(csv|tsv|txt)$/i;
const isTextFile = (file: File) => TEXT_FILE.test(file.name) || file.type.startsWith("text/");

/** CSV・TSV・テキストを読む。UTF-8 で読めなければ Excel が書き出す Shift_JIS として読む */
async function readTextFile(file: File) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("shift_jis").decode(bytes);
  }
}

/** CSV・TSV のセルを 1 つずつの文字列にする(引用符の中の区切りと "" に対応) */
function cellsOf(text: string) {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === "," || ch === "\t" || ch === "\n" || ch === "\r") {
      cells.push(cell);
      cell = "";
    } else {
      cell += ch;
    }
  }
  cells.push(cell);
  return cells.map(c => c.trim()).filter(Boolean);
}

export function ScreenshotCourseSearch({ termId, onSearch }: {
  termId: string;
  onSearch: (name: string) => void;
}) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [choices, setChoices] = useState<string[]>([]);
  const [selected, setSelected] = useState("");
  const active = useRef<AbortController | null>(null);
  const workerRef = useRef<Worker | null>(null);
  useEffect(() => () => {
    active.current?.abort();
    void workerRef.current?.terminate();
    workerRef.current = null;
  }, []);

  /** 画像を端末内で文字認識し、読み取った文字列を返す */
  async function recognizeImage(file: File, signal: AbortSignal) {
    setMessage("文字認識を準備しています…");
    const ocr = await loadOcr();
    if (signal.aborted) return null;
    const worker = await ocr.createWorker(["jpn", "eng"], 1, {
      workerPath: dist + "/worker.min.js",
      logger: e => {
        if (!signal.aborted && e.status === "recognizing text") {
          setMessage(`画像を読み取り中… ${Math.round(e.progress * 100)}%`);
        }
      },
    });
    if (signal.aborted) { await worker.terminate(); return null; }
    workerRef.current = worker;
    try {
      const { data } = await worker.recognize(file);
      return data.text;
    } finally {
      if (workerRef.current === worker) workerRef.current = null;
      void worker.terminate();
    }
  }

  /** 開講科目の一覧から、読み取った文字列に授業名が含まれるものを集める */
  async function matchCourses(text: string, signal: AbortSignal) {
    const recognized = compact(text);
    const matches = new Set<string>();
    let cursor: string | null = null;
    do {
      const page = await searchCatalogApi({ termId, limit: 200, cursor }, signal);
      for (const course of page.items) {
        const name = compact(course.name);
        if (name && recognized.includes(name)) matches.add(course.name);
      }
      cursor = page.nextCursor;
    } while (cursor && !signal.aborted);
    return [...matches];
  }

  async function scan(file: File) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    const textFile = isTextFile(file);
    setBusy(true);
    setChoices([]);
    setSelected("");
    let hasText = false;
    try {
      let text: string | null;
      if (textFile) {
        setMessage("ファイルを読み込んでいます…");
        text = cellsOf(await readTextFile(file)).join("\n");
      } else {
        text = await recognizeImage(file, signal);
      }
      if (text === null || signal.aborted) return;
      if (!text.trim()) {
        setMessage(textFile
          ? "ファイルに文字がありませんでした。"
          : "文字を読み取れませんでした。授業名が大きく写った画像で試してください。");
        return;
      }
      hasText = true;
      setMessage("開講科目と照合しています…");
      const names = await matchCourses(text, signal);
      if (signal.aborted) return;
      setChoices(names);
      setSelected(names[0] ?? "");
      setMessage(names.length
        ? `開講科目が${names.length}件見つかりました。候補から選んでください。`
        : `${textFile ? "ファイル" : "画像"}の中に、開講科目と一致する授業名が見つかりませんでした。`);
    } catch {
      if (!signal.aborted) setMessage(hasText
        ? "開講科目を取得できませんでした。通信環境を確認して、もう一度選んでください。"
        : textFile
          ? "ファイルを読み込めませんでした。CSV・TSV・テキストファイルを選んでください。"
          : "読み取りに失敗しました。通信環境と画像形式を確認してください。");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  return (
    <details className="mx-5 my-3 rounded-xl border p-3">
      <summary className="cursor-pointer py-1 font-bold">スクショ・CSVから講義を登録</summary>
      <p className="my-2 text-sm">
        時間割の画像か、授業名が入った CSV などのファイルを選ぶと、端末内で授業名を読み取ります。画像の初回は通信が必要です。
      </p>
      <input type="file" accept="image/png,image/jpeg,image/webp,.csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
        aria-label="時間割のスクショまたは CSV" disabled={busy}
        className="w-full text-sm" onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void scan(file);
        }} />
      <p role="status" className="my-2 text-sm">{message}</p>
      {choices.length > 0 && <div className="space-y-2">
        <label className="block text-sm">読み取り候補
          <select className="block w-full rounded border p-2" value={selected}
            onChange={e => setSelected(e.target.value)}>
            {choices.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <button type="button" className="rounded-lg bg-blue-700 px-4 py-2 text-white" disabled={busy || !selected}
          onClick={() => onSearch(selected)}>登録候補を表示</button>
      </div>}
    </details>
  );
}
