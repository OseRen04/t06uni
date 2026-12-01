// デモ用の時間割 10 件。frontend/src/app/App.tsx の INITIAL_COURSES と同じ内容
// (App.tsx は React の画面ファイルで import できないため、ここに写している。変えるときは両方を直す)

export type DemoCourse = {
  name: string; professor: string; day: number; period: number;
  building: string; floor: number; roomNumber: string; color: string;
};

export const DEMO_TIMETABLE: DemoCourse[] = [
  { name: "マーケティング・マネジメント", building: "学部棟",  floor: 2, roomNumber: "203",  professor: "田中 教授",   period: 1, day: 0, color: "#F9A8D4" },
  { name: "経営学概論",                   building: "学部棟",  floor: 3, roomNumber: "302",  professor: "佐藤 教授",   period: 2, day: 0, color: "#93C5FD" },
  { name: "情報処理入門",                 building: "研究棟A", floor: 1, roomNumber: "105",  professor: "山田 准教授", period: 1, day: 1, color: "#86EFAC" },
  { name: "統計学",                       building: "学部棟",  floor: 2, roomNumber: "201",  professor: "鈴木 教授",   period: 3, day: 1, color: "#FDE68A" },
  { name: "組織行動論",                   building: "学部棟",  floor: 3, roomNumber: "304",  professor: "高橋 教授",   period: 2, day: 2, color: "#C4B5FD" },
  { name: "会計学基礎",                   building: "図書館",  floor: 1, roomNumber: "L101", professor: "伊藤 教授",   period: 4, day: 2, color: "#FCA5A5" },
  { name: "ビジネス英語",                 building: "学部棟",  floor: 1, roomNumber: "104",  professor: "Smith 講師", period: 1, day: 3, color: "#6EE7B7" },
  { name: "国際経済論",                   building: "研究棟B", floor: 2, roomNumber: "205",  professor: "中村 教授",   period: 3, day: 3, color: "#FCA5A5" },
  { name: "データ分析",                   building: "研究棟A", floor: 1, roomNumber: "103",  professor: "渡辺 准教授", period: 2, day: 4, color: "#93C5FD" },
  { name: "経営戦略論",                   building: "学部棟",  floor: 3, roomNumber: "301",  professor: "小林 教授",   period: 4, day: 4, color: "#FDE68A" },
];
