const https = require("https");
const fs = require("fs");
const path = require("path");

const BASE_URL =
  "https://www.dhlottery.co.kr/lt645/selectPstLt645InfoNew.do";

// CSV에 저장할 필드 정의
const FIELDS = [
  { key: "ltEpsd", header: "회차" },
  { key: "tm1WnNo", header: "당첨번호1" },
  { key: "tm2WnNo", header: "당첨번호2" },
  { key: "tm3WnNo", header: "당첨번호3" },
  { key: "tm4WnNo", header: "당첨번호4" },
  { key: "tm5WnNo", header: "당첨번호5" },
  { key: "tm6WnNo", header: "당첨번호6" },
  { key: "bnsWnNo", header: "보너스번호" },
  { key: "rnk1WnNope", header: "1등 당첨자수" },
  { key: "rnk1WnAmt", header: "1등 개인별당첨금" },
  { key: "rnk1SumWnAmt", header: "1등 총당첨금" },
  { key: "rnk2WnNope", header: "2등 당첨자수" },
  { key: "rnk2WnAmt", header: "2등 개인별당첨금" },
  { key: "rnk2SumWnAmt", header: "2등 총당첨금" },
  { key: "rnk3WnNope", header: "3등 당첨자수" },
  { key: "rnk3WnAmt", header: "3등 개인별당첨금" },
  { key: "rnk3SumWnAmt", header: "3등 총당첨금" },
  { key: "rnk4WnNope", header: "4등 당첨자수" },
  { key: "rnk4WnAmt", header: "4등 개인별당첨금" },
  { key: "rnk4SumWnAmt", header: "4등 총당첨금" },
  { key: "rnk5WnNope", header: "5등 당첨자수" },
  { key: "rnk5WnAmt", header: "5등 개인별당첨금" },
  { key: "rnk5SumWnAmt", header: "5등 총당첨금" },
];

function fetch(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { "User-Agent": "Mozilla/5.0" } }, (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve(body));
      })
      .on("error", reject);
  });
}

async function fetchPage(srchDir, epsd) {
  const ts = Date.now();
  let url;
  if (srchDir === "center") {
    url = `${BASE_URL}?srchDir=center&srchLtEpsd=${epsd}&_=${ts}`;
  } else {
    url = `${BASE_URL}?srchDir=older&srchCursorLtEpsd=${epsd}&_=${ts}`;
  }

  const raw = await fetch(url);
  try {
    const json = JSON.parse(raw);
    return json.data?.list ?? [];
  } catch {
    console.error("JSON 파싱 실패:", raw.substring(0, 200));
    return [];
  }
}

async function getLatestEpisode() {
  // 이진 탐색으로 최신 회차를 찾는다
  let lo = 1, hi = 2000;
  let latestFound = 0;

  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const list = await fetchPage("center", mid);
    await sleep(200);

    if (list.length > 0) {
      const maxEpsd = Math.max(...list.map((item) => item.ltEpsd));
      latestFound = Math.max(latestFound, maxEpsd);
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (latestFound === 0) {
    throw new Error("최신 회차 정보를 가져올 수 없습니다.");
  }
  return latestFound;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  console.log("🎱 로또 6/45 전체 회차 크롤링 시작...\n");

  // 1) 최신 회차 확인
  const latestEpsd = await getLatestEpisode();
  console.log(`📌 최신 회차: ${latestEpsd}회\n`);

  const allData = [];

  // 2) 첫 번째 요청: center로 최신 회차 기준
  let list = await fetchPage("center", latestEpsd);
  if (list.length === 0) {
    console.error("데이터를 가져올 수 없습니다.");
    return;
  }
  allData.push(...list);
  console.log(
    `✅ ${list[0].ltEpsd}회 ~ ${list[list.length - 1].ltEpsd}회 수집 (총 ${allData.length}건)`
  );

  // 3) older 방향으로 계속 페이징
  while (true) {
    const lastEpsd = Math.min(...allData.map((item) => item.ltEpsd));
    if (lastEpsd <= 1) break;

    await sleep(300); // 서버 부하 방지

    list = await fetchPage("older", lastEpsd);
    if (list.length === 0) break;

    // 중복 제거
    const existingEpsds = new Set(allData.map((d) => d.ltEpsd));
    const newItems = list.filter((item) => !existingEpsds.has(item.ltEpsd));
    if (newItems.length === 0) break;

    allData.push(...newItems);
    console.log(
      `✅ ${newItems[0].ltEpsd}회 ~ ${newItems[newItems.length - 1].ltEpsd}회 수집 (총 ${allData.length}건)`
    );
  }

  // 4) 회차순 정렬 (오름차순)
  allData.sort((a, b) => a.ltEpsd - b.ltEpsd);

  console.log(`\n📊 총 ${allData.length}개 회차 수집 완료!`);

  // 5) CSV 생성 (UTF-8 BOM)
  const BOM = "\uFEFF";
  const headerLine = FIELDS.map((f) => f.header).join(",");
  const rows = allData.map((item) =>
    FIELDS.map((f) => item[f.key] ?? "").join(",")
  );

  const csvContent = BOM + headerLine + "\n" + rows.join("\n") + "\n";

  const outputPath = path.join(__dirname, "lotto_results.csv");
  fs.writeFileSync(outputPath, csvContent, "utf-8");

  console.log(`\n💾 CSV 파일 저장 완료: ${outputPath}`);
}

main().catch((err) => {
  console.error("❌ 에러 발생:", err.message);
  process.exit(1);
});
