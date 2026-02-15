const fs = require("fs");
const path = require("path");

// ─────────────────────────────────────────────
// 1. CSV 파일 읽기 & 파싱
// ─────────────────────────────────────────────
const csvPath = path.join(__dirname, "lotto_results.csv");
const raw = fs.readFileSync(csvPath, "utf-8").replace(/^\uFEFF/, ""); // BOM 제거
const lines = raw.trim().split("\n");
const header = lines[0].split(",");

const draws = []; // 각 회차의 당첨번호 6개 (정렬된 배열)
for (let i = 1; i < lines.length; i++) {
  const cols = lines[i].split(",");
  if (cols.length < 8) continue;
  const nums = [];
  for (let j = 1; j <= 6; j++) {
    nums.push(parseInt(cols[j], 10));
  }
  nums.sort((a, b) => a - b);
  draws.push(nums);
}

const totalDraws = draws.length;
console.log(`📊 총 ${totalDraws}개 회차 데이터 로드 완료\n`);

// ─────────────────────────────────────────────
// 2. 조합 빈도 계산 (2~6개 조합)
// ─────────────────────────────────────────────
function getCombinations(arr, k) {
  const results = [];
  function dfs(start, current) {
    if (current.length === k) {
      results.push([...current]);
      return;
    }
    for (let i = start; i < arr.length; i++) {
      current.push(arr[i]);
      dfs(i + 1, current);
      current.pop();
    }
  }
  dfs(0, []);
  return results;
}

// 조합 수학: C(n, k)
function comb(n, k) {
  if (k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) {
    r = (r * (n - i)) / (i + 1);
  }
  return Math.round(r);
}

// 각 조합 크기별 빈도 수집
const comboResults = {}; // { size: Map<key, {nums, count}> }

for (let size = 6; size >= 2; size--) {
  console.log(`🔍 ${size}개 조합 빈도 계산 중...`);
  const freqMap = new Map();

  for (const draw of draws) {
    const combos = getCombinations(draw, size);
    for (const combo of combos) {
      const key = combo.join("-");
      if (freqMap.has(key)) {
        freqMap.get(key).count++;
      } else {
        freqMap.set(key, { nums: combo, count: 1 });
      }
    }
  }

  // count >= 2 이상만 유지 (1회만 등장한 것은 제외)
  const filtered = [];
  for (const [key, val] of freqMap) {
    if (val.count >= 2) {
      filtered.push(val);
    }
  }

  // 빈도순 내림차순 정렬
  filtered.sort((a, b) => b.count - a.count);

  comboResults[size] = filtered;
  console.log(
    `   → 2회 이상 등장 조합 수: ${filtered.length}개, 최다 등장: ${filtered.length > 0 ? filtered[0].count + "회" : "-"}`
  );
}

// ─────────────────────────────────────────────
// 3. 수학적/통계 분석
// ─────────────────────────────────────────────

// 개별 번호 빈도
const numFreq = new Array(46).fill(0); // 1~45
for (const draw of draws) {
  for (const n of draw) numFreq[n]++;
}

// 기대 출현 횟수: 각 번호가 6/45 확률로 등장
const expectedSingle = (totalDraws * 6) / 45;

// 카이제곱 검정 (개별 번호 균등 분포 검정)
let chiSquare = 0;
for (let n = 1; n <= 45; n++) {
  chiSquare += Math.pow(numFreq[n] - expectedSingle, 2) / expectedSingle;
}
// 자유도 = 44, 유의수준 0.05 임계값 ≈ 60.48
const chiCritical = 60.48;
const chiPassed = chiSquare < chiCritical;

// 각 조합 크기별 기대 출현 횟수 계산
// k개 조합이 특정 회차에 등장할 확률 = C(6,k) * C(39, 6-k) / C(45,6)  (아님)
// 정확히: 특정 k개 번호 조합이 한 회차에 모두 포함될 확률 = C(45-k, 6-k) / C(45, 6)
function expectedComboAppearances(k) {
  const prob = comb(45 - k, 6 - k) / comb(45, 6);
  return totalDraws * prob;
}

// 포아송 분포 관련 계산 (특정 조합이 n번 등장할 확률)
function poissonPMF(lambda, n) {
  // P(X=n) = e^(-λ) * λ^n / n!
  let logP = -lambda + n * Math.log(lambda);
  for (let i = 2; i <= n; i++) logP -= Math.log(i);
  return Math.exp(logP);
}

function poissonCDFComplement(lambda, n) {
  // P(X >= n) = 1 - P(X < n) = 1 - Σ P(X=k) for k=0..n-1
  let cdfSum = 0;
  for (let k = 0; k < n; k++) {
    cdfSum += poissonPMF(lambda, k);
  }
  return 1 - cdfSum;
}

// Z-score: (관측값 - 기댓값) / 표준편차
function zScore(observed, lambda) {
  return (observed - lambda) / Math.sqrt(lambda);
}

// ─────────────────────────────────────────────
// 4. CSV 파일 저장
// ─────────────────────────────────────────────
const BOM = "\uFEFF";
const outputLines = [];

// --- (A) 개별 번호 빈도 시트 ---
outputLines.push("===== 개별 번호 출현 빈도 =====");
outputLines.push(
  "번호,출현횟수,출현비율(%),기대출현횟수,편차,Z-score"
);
for (let n = 1; n <= 45; n++) {
  const ratio = ((numFreq[n] / totalDraws) * 100).toFixed(2);
  const deviation = (numFreq[n] - expectedSingle).toFixed(2);
  const z = ((numFreq[n] - expectedSingle) / Math.sqrt(expectedSingle * (1 - 6 / 45))).toFixed(4);
  outputLines.push(
    `${n},${numFreq[n]},${ratio},${expectedSingle.toFixed(2)},${deviation},${z}`
  );
}

// --- (B) 카이제곱 검정 결과 ---
outputLines.push("");
outputLines.push("===== 카이제곱 균등분포 검정 =====");
outputLines.push("검정통계량,자유도,임계값(α=0.05),결과");
outputLines.push(
  `${chiSquare.toFixed(4)},44,${chiCritical},${chiPassed ? "귀무가설 채택 (균등분포)" : "귀무가설 기각 (편향 존재)"}`
);

// --- (C) 조합별 빈도 ---
for (let size = 6; size >= 2; size--) {
  const combos = comboResults[size];
  const lambda = expectedComboAppearances(size);
  const totalPossibleCombos = comb(45, size);

  outputLines.push("");
  outputLines.push(`===== ${size}개 조합 빈도 분석 =====`);
  outputLines.push(
    `총 가능한 ${size}개 조합 수: ${totalPossibleCombos}`
  );
  outputLines.push(
    `특정 ${size}개 조합의 기대 출현 횟수 (${totalDraws}회차): ${lambda.toFixed(6)}`
  );
  outputLines.push(
    `2회 이상 등장한 조합 수: ${combos.length}`
  );

  // 상위 100개만 출력 (너무 많으면)
  const topN = Math.min(combos.length, 200);
  outputLines.push("");
  outputLines.push(
    `순위,조합,출현횟수,출현비율(%),기대출현횟수,Z-score,P(X≥관측값) 포아송`
  );

  for (let i = 0; i < topN; i++) {
    const c = combos[i];
    const ratio = ((c.count / totalDraws) * 100).toFixed(4);
    const z = zScore(c.count, lambda).toFixed(4);
    const pValue = poissonCDFComplement(lambda, c.count);
    const pStr = pValue < 0.0001 ? pValue.toExponential(4) : pValue.toFixed(6);

    outputLines.push(
      `${i + 1},\"${c.nums.join("-")}\",${c.count},${ratio},${lambda.toFixed(6)},${z},${pStr}`
    );
  }
}

// --- (D) 조합 크기별 요약 통계 ---
outputLines.push("");
outputLines.push("===== 조합 크기별 요약 통계 =====");
outputLines.push(
  "조합크기,가능한조합수,기대출현횟수,2회이상등장수,최다등장횟수,최다등장조합,평균출현횟수(2회이상),표준편차(2회이상)"
);

for (let size = 6; size >= 2; size--) {
  const combos = comboResults[size];
  const lambda = expectedComboAppearances(size);
  const totalPossibleCombos = comb(45, size);

  const maxCount = combos.length > 0 ? combos[0].count : 0;
  const maxCombo = combos.length > 0 ? combos[0].nums.join("-") : "-";

  let sumCount = 0;
  for (const c of combos) sumCount += c.count;
  const avgCount = combos.length > 0 ? sumCount / combos.length : 0;

  let variance = 0;
  for (const c of combos) variance += Math.pow(c.count - avgCount, 2);
  const stdDev = combos.length > 0 ? Math.sqrt(variance / combos.length) : 0;

  outputLines.push(
    `${size},${totalPossibleCombos},${lambda.toFixed(6)},${combos.length},${maxCount},\"${maxCombo}\",${avgCount.toFixed(4)},${stdDev.toFixed(4)}`
  );
}

// --- (E) 포아송 분포 적합도 (2개 조합 기준) ---
outputLines.push("");
outputLines.push("===== 포아송 분포 적합도 검정 (2개 조합) =====");
const lambda2 = expectedComboAppearances(2);
const totalPairs = comb(45, 2); // 990

// 실제 빈도 분포 (2개 조합 기준)
const pairFreqMap = new Map();
for (const draw of draws) {
  const combos = getCombinations(draw, 2);
  for (const combo of combos) {
    const key = combo.join("-");
    pairFreqMap.set(key, (pairFreqMap.get(key) || 0) + 1);
  }
}

// 출현 횟수별 조합 수 분포
const countDistribution = {};
for (const [, cnt] of pairFreqMap) {
  countDistribution[cnt] = (countDistribution[cnt] || 0) + 1;
}
// 0회 등장한 조합 수 추가
const appeared = pairFreqMap.size;
countDistribution[0] = totalPairs - appeared;

const maxObs = Math.max(...Object.keys(countDistribution).map(Number));

outputLines.push(
  `기대 λ = ${lambda2.toFixed(4)}`
);
outputLines.push(
  "출현횟수,실제조합수,포아송기대조합수,비율실제(%),비율기대(%)"
);

for (let k = 0; k <= Math.min(maxObs, 30); k++) {
  const actual = countDistribution[k] || 0;
  const expected = poissonPMF(lambda2, k) * totalPairs;
  const ratioActual = ((actual / totalPairs) * 100).toFixed(4);
  const ratioExpected = ((expected / totalPairs) * 100).toFixed(4);
  outputLines.push(
    `${k},${actual},${expected.toFixed(4)},${ratioActual},${ratioExpected}`
  );
}

// --- (F) 번호별 Hot/Cold 분류 ---
outputLines.push("");
outputLines.push("===== 번호별 Hot/Cold 분류 =====");

const sortedByFreq = [];
for (let n = 1; n <= 45; n++) {
  sortedByFreq.push({ num: n, freq: numFreq[n] });
}
sortedByFreq.sort((a, b) => b.freq - a.freq);

outputLines.push("분류,번호,출현횟수");
const hotThreshold = Math.ceil(45 / 3); // 상위 15개
const coldThreshold = 45 - hotThreshold; // 하위 15개

for (let i = 0; i < sortedByFreq.length; i++) {
  const label = i < hotThreshold ? "Hot" : i >= coldThreshold ? "Cold" : "Normal";
  outputLines.push(
    `${label},${sortedByFreq[i].num},${sortedByFreq[i].freq}`
  );
}

// --- (G) 최근 100회차 vs 전체 트렌드 비교 ---
outputLines.push("");
outputLines.push("===== 최근 100회차 vs 전체 트렌드 비교 =====");

const recent100 = draws.slice(-100);
const recentFreq = new Array(46).fill(0);
for (const draw of recent100) {
  for (const n of draw) recentFreq[n]++;
}

const expectedRecent = (100 * 6) / 45;

outputLines.push(
  "번호,전체출현횟수,전체비율(%),최근100회출현횟수,최근100회비율(%),트렌드"
);
for (let n = 1; n <= 45; n++) {
  const allRatio = ((numFreq[n] / totalDraws) * 100).toFixed(2);
  const recentRatio = ((recentFreq[n] / 100) * 100).toFixed(2);
  const trend =
    recentFreq[n] > expectedRecent + 2
      ? "↑ 상승"
      : recentFreq[n] < expectedRecent - 2
        ? "↓ 하락"
        : "→ 보합";
  outputLines.push(
    `${n},${numFreq[n]},${allRatio},${recentFreq[n]},${recentRatio},${trend}`
  );
}

// 파일 저장
const txtContent = BOM + outputLines.join("\n") + "\n";
const outputPath = path.join(__dirname, "lotto_analysis.txt");
fs.writeFileSync(outputPath, txtContent, "utf-8");

console.log(`\n💾 분석 결과 저장 완료: ${outputPath}`);

// ─────────────────────────────────────────────
// 5. 콘솔 요약 출력
// ─────────────────────────────────────────────
console.log("\n" + "═".repeat(50));
console.log("  📈 분석 요약");
console.log("═".repeat(50));

console.log(`\n🎯 카이제곱 검정: χ² = ${chiSquare.toFixed(2)} (임계값 ${chiCritical})`);
console.log(`   → ${chiPassed ? "✅ 균등분포 가정 채택 (번호 편향 없음)" : "⚠️ 균등분포 가정 기각 (번호 편향 존재)"}`);

console.log("\n🔥 Hot 번호 (출현 빈도 상위 15개):");
console.log(
  "   " +
    sortedByFreq
      .slice(0, 15)
      .map((x) => `${x.num}(${x.freq}회)`)
      .join(", ")
);

console.log("\n❄️  Cold 번호 (출현 빈도 하위 15개):");
console.log(
  "   " +
    sortedByFreq
      .slice(-15)
      .map((x) => `${x.num}(${x.freq}회)`)
      .join(", ")
);

for (let size = 2; size <= 6; size++) {
  const combos = comboResults[size];
  if (combos.length > 0) {
    console.log(`\n🏆 가장 많이 등장한 ${size}개 조합 (Top 5):`);
    for (let i = 0; i < Math.min(5, combos.length); i++) {
      console.log(`   ${i + 1}. [${combos[i].nums.join(", ")}] → ${combos[i].count}회`);
    }
  }
}
