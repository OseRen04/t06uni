// 検索語・表記の共通処理(フロントの lib/search.ts・lib/schedule.ts と同じ規則)

/** NFKC で正規化(全角の英数字を半角に)し、小文字にして、全角・半角スペースで語に分ける */
export const tokenize = (q: string) =>
  q.normalize("NFKC").trim().toLowerCase().split(/[\s　]+/).filter(Boolean);

/** 比べる側の文字列も同じ規則にそろえる */
export const normalize = (s: string) => s.normalize("NFKC").toLowerCase();

/** 「104」→「104号室」。「アリーナ」のように番号でない教室名はそのまま */
export const formatRoom = (roomNumber: string) =>
  /^[\dA-Z]+$/i.test(roomNumber) ? `${roomNumber}号室` : roomNumber;

/** 教室番号の自然順(101 → 102 → 110) */
export const compareRoomNumber = (a: string, b: string) => a.localeCompare(b, "ja", { numeric: true });

/** SQL の LIKE で使う文字(% _ \)をエスケープする */
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, m => `\\${m}`);

/** 日本時間の今日("YYYY-MM-DD") */
export const todayJst = (now = new Date()) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(now);

/** 時間割の色(フロントの App.tsx の COLORS と同じ順) */
export const COLORS = [
  "#F9A8D4", "#93C5FD", "#86EFAC", "#FDE68A", "#C4B5FD",
  "#FCA5A5", "#6EE7B7", "#FCD34D", "#A5B4FC", "#FDBA74",
];
