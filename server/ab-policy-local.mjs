// Unleash가 없을 때 dispatcher가 A/B 정책의 켜짐·대상 그룹(세그먼트)·적용 기간을 스스로 판단하는 규칙(2026-11-11).
// Unleash가 있으면 이 판단은 Unleash(SDK)가 한다. 웹은 Unleash 없이 동작할 때만 정책 요약(`policy`)을 `ab`에 실어 보낸다.
// 값의 모양과 비교 기준은 웹의 A/B 정책(src/domain/abTest.ts)과 같다.

const OPERATORS = new Set(["IN", "NOT_IN", "NUM_EQ", "NUM_LT", "NUM_LTE", "NUM_GT", "NUM_GTE"]);
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_CONDITIONS = 20;
const FIELD_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const VALUE_MAX = 200;

// 입력을 검증해 {conditions, validFrom, validTo}로 돌려준다. 잘못되면 메시지를 담은 Error.
export function normalizePolicy(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error('"policy" must be an object');
  const unknown = Object.keys(raw).find((key) => !["conditions", "validFrom", "validTo"].includes(key));
  if (unknown) throw new Error(`Unknown field "${unknown}" in policy`);
  const conditionsRaw = raw.conditions ?? [];
  if (!Array.isArray(conditionsRaw) || conditionsRaw.length > MAX_CONDITIONS) {
    throw new Error(`"policy.conditions" must be an array of at most ${MAX_CONDITIONS} items`);
  }
  const conditions = conditionsRaw.map((condition) => {
    if (!condition || typeof condition !== "object") throw new Error("Each policy condition must be an object");
    const { field, operator, value } = condition;
    if (typeof field !== "string" || !FIELD_PATTERN.test(field)) throw new Error('"field" of a policy condition is invalid');
    if (!OPERATORS.has(operator)) throw new Error(`"operator" of a policy condition must be one of ${[...OPERATORS].join(", ")}`);
    if (typeof value !== "string" || value.length > VALUE_MAX) throw new Error('"value" of a policy condition must be a short string');
    return { field, operator, value };
  });
  const dates = {};
  for (const key of ["validFrom", "validTo"]) {
    const date = raw[key];
    if (date === undefined || date === null || date === "") {
      dates[key] = "";
    } else if (typeof date === "string" && DATE_PATTERN.test(date)) {
      dates[key] = date;
    } else {
      throw new Error(`"policy.${key}" must be YYYY-MM-DD`);
    }
  }
  return { conditions, validFrom: dates.validFrom, validTo: dates.validTo };
}

const listOf = (value) => String(value).split(",").map((item) => item.trim()).filter(Boolean);

// 조건 하나가 맞는지. 화면에 값이 없는 항목(properties에 없음)은 맞지 않는 것으로 본다.
function conditionMatches(condition, properties) {
  const actual = properties?.[condition.field];
  if (actual === undefined || actual === null) return false;
  const text = String(actual).trim();
  switch (condition.operator) {
    case "IN":
      return listOf(condition.value).includes(text);
    case "NOT_IN":
      return !listOf(condition.value).includes(text);
    default: {
      const left = Number(text);
      const right = Number(condition.value);
      if (!Number.isFinite(left) || !Number.isFinite(right)) return false;
      if (condition.operator === "NUM_EQ") return left === right;
      if (condition.operator === "NUM_LT") return left < right;
      if (condition.operator === "NUM_LTE") return left <= right;
      if (condition.operator === "NUM_GT") return left > right;
      return left >= right; // NUM_GTE
    }
  }
}

// 적용 기간은 한국 시간 날짜 기준이고 마지막 날은 그날 끝까지 포함한다(웹이 Unleash에 쓰는 기준과 같다).
const startOf = (date) => Date.parse(`${date}T00:00:00+09:00`);
const endOf = (date) => Date.parse(`${date}T00:00:00+09:00`) + 24 * 60 * 60 * 1000;

// 정책이 지금 이 화면에 적용되는지. {active, reason}: reason은 적용되지 않을 때의 이유(`out-of-period`, `segment-mismatch`).
export function evaluatePolicy(policy, properties, now = Date.now()) {
  if (policy.validFrom && now < startOf(policy.validFrom)) return { active: false, reason: "out-of-period" };
  if (policy.validTo && now >= endOf(policy.validTo)) return { active: false, reason: "out-of-period" };
  for (const condition of policy.conditions) {
    if (!conditionMatches(condition, properties)) return { active: false, reason: "segment-mismatch" };
  }
  return { active: true, reason: null };
}
