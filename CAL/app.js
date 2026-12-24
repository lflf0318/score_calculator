"use strict";

/* ==========================================================================
 * 설정 상수 (추후 값 변경 시 이곳만 수정하고 sw.js의 CACHE_VERSION을 올리세요)
 * ========================================================================== */
const CONFIG = Object.freeze({
  DEFAULT_TARGET_SCORE: 80000000, // 기본 목표 점수 (8,000만 점)
  DEFAULT_LEVEL_BONUS: 55.0,      // 기본 레벨 보너스 (%)
  MIN_LEVEL_BONUS: 0.0,           // 최소 레벨 보너스 (%)
  MAX_LEVEL_BONUS: 56.0,          // 최대 레벨 보너스 (%)
  LEVEL_BONUS_STEP: 0.1,          // 레벨 보너스 증감 단위 (%)
  BOOST_RATE: 15,                 // 추가점수 부스트 비율 (%)
  MAX_TARGET_DIGITS: 12,          // 최대 입력 자릿수 (999,999,999,999)
  STORAGE_KEY: "game-score-calc.v1",
  QUICK_TARGETS: Object.freeze([
    Object.freeze({ label: "5천만", value: 50000000 }),
    Object.freeze({ label: "8천만", value: 80000000 }),
    Object.freeze({ label: "1억", value: 100000000 }),
    Object.freeze({ label: "1.2억", value: 120000000 }),
  ]),
});

/* ==========================================================================
 * BigInt 기반 유리수 정밀 계산 엔진
 * ========================================================================== */
function getDecimalPlaces(value) {
  const str = String(value);
  if (str.includes("e") || str.includes("E")) {
    const [mantissa, expPart] = str.split(/[eE]/);
    const exp = Number(expPart);
    const fracLen = (mantissa.split(".")[1] || "").length;
    return Math.max(0, fracLen - exp);
  }
  const dotIdx = str.indexOf(".");
  return dotIdx === -1 ? 0 : str.length - dotIdx - 1;
}

function pow10BigInt(exp) {
  return 10n ** BigInt(exp);
}

/**
 * 숫자 또는 소수 문자열을 정확한 BigInt 유리수(num / den)로 변환합니다.
 */
function parseDecimalToRational(value) {
  let raw = String(value).trim();
  if (!raw || raw === "-" || raw === ".") {
    return { num: 0n, den: 1n };
  }

  let sign = 1n;
  if (raw.startsWith("-")) {
    sign = -1n;
    raw = raw.slice(1);
  } else if (raw.startsWith("+")) {
    raw = raw.slice(1);
  }

  if (raw.includes("e") || raw.includes("E")) {
    const [mantissa, expPart] = raw.split(/[eE]/);
    const exp = parseInt(expPart, 10);
    const [intPart = "0", fracPart = ""] = mantissa.split(".");
    const digits = (intPart + fracPart).replace(/^0+/, "") || "0";
    const netScale = fracPart.length - exp;
    if (netScale >= 0) {
      return { num: sign * BigInt(digits), den: pow10BigInt(netScale) };
    }
    return { num: sign * BigInt(digits) * pow10BigInt(-netScale), den: 1n };
  }

  const [intPart = "0", fracPart = ""] = raw.split(".");
  const cleanInt = intPart.replace(/\D/g, "") || "0";
  const cleanFrac = fracPart.replace(/\D/g, "");
  const combined = (cleanInt + cleanFrac).replace(/^0+/, "") || "0";
  return {
    num: sign * BigInt(combined),
    den: pow10BigInt(cleanFrac.length),
  };
}

/**
 * 퍼센트 값(r%)을 정산 배율(1 + r / 100) 유리수로 변환합니다.
 */
function percentToMultiplier(percentValue) {
  const r = parseDecimalToRational(percentValue);
  const den = r.den * 100n;
  return { num: den + r.num, den };
}

/**
 * 비음수 유리수 num / den 의 올림(CEIL) 값을 BigInt로 반환합니다.
 */
function ceilDivBigInt(num, den) {
  if (den <= 0n) {
    throw new RangeError("분모는 양수여야 합니다.");
  }
  if (num <= 0n) {
    return 0n;
  }
  return (num + den - 1n) / den;
}

/**
 * 목표 점수 역산 및 정산 검증 수치를 BigInt로 정확히 계산합니다.
 * @param {string|bigint|number} targetInput
 * @param {number|string} levelBonusPercent
 * @param {boolean} boostEnabled
 */
function calculateScores(targetInput, levelBonusPercent, boostEnabled) {
  const sanitizedTarget = sanitizeTargetDigits(targetInput);
  const targetScore = BigInt(sanitizedTarget);
  const levelBonusFormatted = formatBonusValue(clampAndQuantizeBonus(levelBonusPercent));

  const levelMult = percentToMultiplier(levelBonusFormatted);
  const boostMult = boostEnabled
    ? percentToMultiplier(CONFIG.BOOST_RATE)
    : { num: 1n, den: 1n };

  // 역산: ceil(목표 점수 ÷ (부스트 배율 × 레벨 보너스 배율))
  const combinedNum = boostMult.num * levelMult.num;
  const combinedDen = boostMult.den * levelMult.den;
  const requiredScore = ceilDivBigInt(targetScore * combinedDen, combinedNum);

  if (boostEnabled) {
    const firstSettled = ceilDivBigInt(requiredScore * boostMult.num, boostMult.den);
    const finalSettled = ceilDivBigInt(firstSettled * levelMult.num, levelMult.den);
    return {
      targetScore,
      requiredScore,
      boostEnabled: true,
      levelBonus: levelBonusFormatted,
      firstSettled,
      finalSettled,
      levelMult,
      boostMult,
    };
  }

  const finalSettled = ceilDivBigInt(requiredScore * levelMult.num, levelMult.den);
  return {
    targetScore,
    requiredScore,
    boostEnabled: false,
    levelBonus: levelBonusFormatted,
    firstSettled: null,
    finalSettled,
    levelMult,
    boostMult,
  };
}

/* ==========================================================================
 * 포맷 및 입력 정규화 유틸리티
 * ========================================================================== */
const STEP_DECIMALS = getDecimalPlaces(CONFIG.LEVEL_BONUS_STEP);
const STEP_SCALE = 10 ** STEP_DECIMALS;
const MIN_BONUS_UNITS = Math.round(CONFIG.MIN_LEVEL_BONUS * STEP_SCALE);
const MAX_BONUS_UNITS = Math.round(CONFIG.MAX_LEVEL_BONUS * STEP_SCALE);
const STEP_UNITS = Math.max(1, Math.round(CONFIG.LEVEL_BONUS_STEP * STEP_SCALE));

function sanitizeTargetDigits(raw) {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (!digits) return "0";
  const normalized = digits.replace(/^0+/, "") || "0";
  return normalized.slice(0, CONFIG.MAX_TARGET_DIGITS);
}

function clampAndQuantizeBonus(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    return CONFIG.DEFAULT_LEVEL_BONUS;
  }
  const units = Math.round(num * STEP_SCALE);
  const clampedUnits = Math.max(MIN_BONUS_UNITS, Math.min(MAX_BONUS_UNITS, units));
  const snappedUnits =
    MIN_BONUS_UNITS +
    Math.round((clampedUnits - MIN_BONUS_UNITS) / STEP_UNITS) * STEP_UNITS;
  const finalUnits = Math.max(MIN_BONUS_UNITS, Math.min(MAX_BONUS_UNITS, snappedUnits));
  return finalUnits / STEP_SCALE;
}

function formatBonusValue(num) {
  return clampAndQuantizeBonus(num).toFixed(STEP_DECIMALS);
}

function formatBigInt(value) {
  const str = BigInt(value).toString();
  return str.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/* ==========================================================================
 * 상태 관리 및 localStorage 저장/복원
 * ========================================================================== */
function loadState() {
  const defaults = {
    targetDigits: sanitizeTargetDigits(CONFIG.DEFAULT_TARGET_SCORE),
    levelBonus: clampAndQuantizeBonus(CONFIG.DEFAULT_LEVEL_BONUS),
    boostEnabled: false,
  };

  try {
    const raw = window.localStorage.getItem(CONFIG.STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return defaults;

    return {
      targetDigits:
        typeof parsed.targetScore === "string" || typeof parsed.targetScore === "number"
          ? sanitizeTargetDigits(parsed.targetScore)
          : defaults.targetDigits,
      levelBonus:
        parsed.levelBonus !== undefined && parsed.levelBonus !== null && parsed.levelBonus !== ""
          ? clampAndQuantizeBonus(parsed.levelBonus)
          : defaults.levelBonus,
      boostEnabled: parsed.boostEnabled === true,
    };
  } catch {
    return defaults;
  }
}

function saveState(currentState) {
  try {
    window.localStorage.setItem(
      CONFIG.STORAGE_KEY,
      JSON.stringify({
        targetScore: currentState.targetDigits,
        levelBonus: Number(formatBonusValue(currentState.levelBonus)),
        boostEnabled: currentState.boostEnabled === true,
      })
    );
  } catch {
    // 저장 공간 차단 환경에서는 무시하고 정상 동작 유지
  }
}

/* ==========================================================================
 * UI 초기화 및 렌더링
 * ========================================================================== */
const state = loadState();
let lastRequiredScoreStr = "0";
let copyResetTimer = null;
let statusResetTimer = null;
let isEditingBonusInput = false;

const els = {
  statusPill: document.getElementById("statusPill"),
  statusText: document.getElementById("statusText"),
  formulaExpression: document.getElementById("formulaExpression"),
  targetDisplayWrap: document.getElementById("targetDisplayWrap"),
  targetDisplay: document.getElementById("targetDisplay"),
  resultDisplayWrap: document.getElementById("resultDisplayWrap"),
  requiredDisplay: document.getElementById("requiredDisplay"),
  copyFeedback: document.getElementById("copyFeedback"),
  settlementArea: document.getElementById("settlementArea"),
  presetRow: document.getElementById("presetRow"),
  boostToggle: document.getElementById("boostToggle"),
  boostStateText: document.getElementById("boostStateText"),
  levelBonusInput: document.getElementById("levelBonusInput"),
  levelBonusSlider: document.getElementById("levelBonusSlider"),
  sliderMinLabel: document.getElementById("sliderMinLabel"),
  sliderMaxLabel: document.getElementById("sliderMaxLabel"),
  copyButton: document.getElementById("copyButton"),
  copyBtnLabel: document.getElementById("copyBtnLabel"),
  keypad: document.querySelector(".keypad"),
  boostToggleLabel: document.getElementById("boostToggleLabel"),
};

function initConfigDrivenUI() {
  // 설정 상수 기반 라벨 및 범위 동기화
  els.boostToggleLabel.textContent = `추가점수 +${CONFIG.BOOST_RATE}% 부스트`;
  els.levelBonusSlider.min = String(CONFIG.MIN_LEVEL_BONUS);
  els.levelBonusSlider.max = String(CONFIG.MAX_LEVEL_BONUS);
  els.levelBonusSlider.step = String(CONFIG.LEVEL_BONUS_STEP);
  els.sliderMinLabel.textContent = `${CONFIG.MIN_LEVEL_BONUS.toFixed(STEP_DECIMALS)}%`;
  els.sliderMaxLabel.textContent = `${CONFIG.MAX_LEVEL_BONUS.toFixed(STEP_DECIMALS)}%`;

  // 빠른 목표 점수 버튼 생성
  els.presetRow.textContent = "";
  for (const preset of CONFIG.QUICK_TARGETS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "preset-btn";
    btn.dataset.target = sanitizeTargetDigits(preset.value);
    btn.textContent = preset.label;
    btn.setAttribute("aria-label", `목표 점수 ${formatBigInt(preset.value)}으로 설정`);
    btn.addEventListener("click", () => {
      setTargetDigits(btn.dataset.target);
    });
    els.presetRow.appendChild(btn);
  }
}

function fitTextToContainer(textEl, containerEl, maxPx, minPx) {
  if (!textEl || !containerEl) return;
  const availableWidth = containerEl.clientWidth - 2;
  if (availableWidth <= 0) return;

  textEl.style.fontSize = `${maxPx}px`;
  let currentWidth = textEl.scrollWidth;
  if (currentWidth <= availableWidth) return;

  const scaled = Math.floor((maxPx * availableWidth) / currentWidth);
  let size = Math.max(minPx, Math.min(maxPx, scaled));
  textEl.style.fontSize = `${size}px`;

  // 픽셀 반올림으로 미세하게 넘칠 경우 1px씩 축소
  while (size > minPx && textEl.scrollWidth > availableWidth) {
    size -= 1;
    textEl.style.fontSize = `${size}px`;
  }
}

function updateSliderFill(bonusValue) {
  const span = CONFIG.MAX_LEVEL_BONUS - CONFIG.MIN_LEVEL_BONUS;
  const ratio = span > 0 ? ((bonusValue - CONFIG.MIN_LEVEL_BONUS) / span) * 100 : 0;
  const clamped = Math.max(0, Math.min(100, ratio));
  els.levelBonusSlider.style.setProperty("--slider-progress", `${clamped.toFixed(2)}%`);
}

function renderSettlementArea(result) {
  // 기존 노드 완전 제거 (OFF 상태에서 부스트 관련 노드/문구가 DOM에 남지 않도록 보장)
  els.settlementArea.textContent = "";

  if (!result.boostEnabled) {
    const row = document.createElement("div");
    row.className = "settlement-single";

    const label = document.createElement("span");
    label.className = "settlement-label-text";
    label.textContent = `최종 정산 (레벨 +${result.levelBonus}%)`;

    const value = document.createElement("span");
    value.className = "settlement-value";
    value.textContent = formatBigInt(result.finalSettled);

    row.append(label, value);
    els.settlementArea.appendChild(row);
    return;
  }

  // 부스트 ON일 때만 1차 정산 → 최종 정산 과정을 렌더링
  const flow = document.createElement("div");
  flow.className = "settlement-flow";

  const step1 = document.createElement("div");
  step1.className = "settlement-step";

  const step1Label = document.createElement("span");
  step1Label.className = "settlement-step-label";
  step1Label.textContent = `1차 정산 (부스트 +${CONFIG.BOOST_RATE}%)`;

  const step1Value = document.createElement("span");
  step1Value.className = "settlement-value";
  step1Value.textContent = formatBigInt(result.firstSettled);
  step1.append(step1Label, step1Value);

  const step2 = document.createElement("div");
  step2.className = "settlement-step settlement-step-final";

  const step2Label = document.createElement("span");
  step2Label.className = "settlement-step-label";

  const arrow = document.createElement("span");
  arrow.className = "settlement-arrow";
  arrow.setAttribute("aria-hidden", "true");
  arrow.textContent = "→";

  const step2Text = document.createElement("span");
  step2Text.className = "settlement-label-text";
  step2Text.textContent = `최종 정산 (레벨 +${result.levelBonus}%)`;
  step2Label.append(arrow, step2Text);

  const step2Value = document.createElement("span");
  step2Value.className = "settlement-value";
  step2Value.textContent = formatBigInt(result.finalSettled);
  step2.append(step2Label, step2Value);

  flow.append(step1, step2);
  els.settlementArea.appendChild(flow);
}

function render() {
  const result = calculateScores(
    state.targetDigits,
    state.levelBonus,
    state.boostEnabled
  );
  lastRequiredScoreStr = result.requiredScore.toString();

  // 디스플레이 텍스트 업데이트
  els.targetDisplay.textContent = formatBigInt(result.targetScore);
  els.requiredDisplay.textContent = formatBigInt(result.requiredScore);

  // 상단 수식 요약 (OFF일 때는 부스트 언급 없음)
  if (result.boostEnabled) {
    els.formulaExpression.textContent = `부스트 +${CONFIG.BOOST_RATE}% · 레벨 +${result.levelBonus}%`;
  } else {
    els.formulaExpression.textContent = `레벨 +${result.levelBonus}%`;
  }

  // 토글 상태 반영
  els.boostToggle.checked = state.boostEnabled;
  els.boostToggle.setAttribute("aria-checked", String(state.boostEnabled));
  els.boostStateText.textContent = state.boostEnabled ? "ON" : "OFF";
  els.boostStateText.classList.toggle("is-on", state.boostEnabled);

  // 슬라이더 & 숫자 입력 동기화
  const formattedBonus = formatBonusValue(state.levelBonus);
  els.levelBonusSlider.value = formattedBonus;
  updateSliderFill(Number(formattedBonus));
  if (!isEditingBonusInput) {
    els.levelBonusInput.value = formattedBonus;
  }

  // 빠른 목표 버튼 강조
  for (const btn of els.presetRow.querySelectorAll(".preset-btn")) {
    btn.classList.toggle("is-active", btn.dataset.target === state.targetDigits);
  }

  // 정산 검증 영역 조건부 렌더링
  renderSettlementArea(result);

  // 디스플레이 폰트 자동 축소 (줄바꿈/넘침 방지)
  fitTextToContainer(els.targetDisplay, els.targetDisplayWrap, 24, 15);
  fitTextToContainer(els.requiredDisplay, els.resultDisplayWrap, 46, 22);
}

/* ==========================================================================
 * 입력 조작 및 클립보드 복사
 * ========================================================================== */
function setTargetDigits(nextDigits) {
  const sanitized = sanitizeTargetDigits(nextDigits);
  if (sanitized === state.targetDigits) return;
  state.targetDigits = sanitized;
  saveState(state);
  render();
}

function appendTargetChars(chars) {
  const combined = state.targetDigits === "0" ? chars : state.targetDigits + chars;
  const normalized = combined.replace(/^0+/, "") || "0";
  if (normalized.length > CONFIG.MAX_TARGET_DIGITS) {
    showTransientFeedback(`최대 ${CONFIG.MAX_TARGET_DIGITS}자리`);
    return;
  }
  setTargetDigits(normalized);
}

function backspaceTarget() {
  if (state.targetDigits.length <= 1) {
    setTargetDigits("0");
    return;
  }
  setTargetDigits(state.targetDigits.slice(0, -1));
}

function clearTarget() {
  setTargetDigits("0");
}

function setLevelBonus(nextBonus) {
  state.levelBonus = clampAndQuantizeBonus(nextBonus);
  saveState(state);
  render();
}

function setBoostEnabled(enabled) {
  state.boostEnabled = Boolean(enabled);
  saveState(state);
  render();
}

function showTransientFeedback(message, isSuccess = false) {
  if (copyResetTimer) {
    clearTimeout(copyResetTimer);
  }
  els.copyFeedback.textContent = message;
  els.copyFeedback.style.color = isSuccess ? "var(--success)" : "var(--text-secondary)";
  els.copyFeedback.classList.add("is-visible");
  copyResetTimer = window.setTimeout(() => {
    els.copyFeedback.classList.remove("is-visible");
  }, 1800);
}

async function copyRequiredScore() {
  const textToCopy = lastRequiredScoreStr;
  let copied = false;

  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(textToCopy);
      copied = true;
    } catch {
      copied = false;
    }
  }

  if (!copied) {
    const textarea = document.createElement("textarea");
    textarea.value = textToCopy;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    document.body.removeChild(textarea);
  }

  if (copied) {
    els.copyButton.classList.add("is-copied");
    els.copyBtnLabel.textContent = "완료!";
    showTransientFeedback(`복사됨 (${formatBigInt(textToCopy)})`, true);
    window.setTimeout(() => {
      els.copyButton.classList.remove("is-copied");
      els.copyBtnLabel.textContent = "복사";
    }, 1200);
  } else {
    showTransientFeedback("복사 실패");
  }
}

function pulseKeyVisual(selector) {
  const btn = els.keypad.querySelector(selector);
  if (!btn) return;
  btn.classList.add("is-pressed");
  window.setTimeout(() => btn.classList.remove("is-pressed"), 90);
}

/* ==========================================================================
 * 이벤트 바인딩
 * ========================================================================== */
function bindEvents() {
  // 키패드 클릭
  els.keypad.addEventListener("click", (event) => {
    const btn = event.target.closest("button");
    if (!btn) return;

    if (btn.dataset.digit !== undefined) {
      appendTargetChars(btn.dataset.digit);
    } else if (btn.dataset.append !== undefined) {
      appendTargetChars(btn.dataset.append);
    } else if (btn.dataset.action === "backspace") {
      backspaceTarget();
    } else if (btn.dataset.action === "clear") {
      clearTarget();
    } else if (btn.dataset.action === "copy") {
      copyRequiredScore();
    }
  });

  // 부스트 토글
  els.boostToggle.addEventListener("change", () => {
    setBoostEnabled(els.boostToggle.checked);
  });

  // 레벨 보너스 슬라이더
  els.levelBonusSlider.addEventListener("input", () => {
    isEditingBonusInput = false;
    setLevelBonus(els.levelBonusSlider.value);
  });

  // 레벨 보너스 숫자 직접 입력
  els.levelBonusInput.addEventListener("focus", () => {
    isEditingBonusInput = true;
    els.levelBonusInput.select();
  });

  els.levelBonusInput.addEventListener("input", () => {
    const raw = els.levelBonusInput.value.replace(/[^0-9.]/g, "");
    const firstDot = raw.indexOf(".");
    const sanitized =
      firstDot === -1
        ? raw
        : raw.slice(0, firstDot + 1) + raw.slice(firstDot + 1).replace(/\./g, "");

    if (sanitized !== els.levelBonusInput.value) {
      els.levelBonusInput.value = sanitized;
    }

    if (sanitized !== "" && sanitized !== ".") {
      const parsed = Number(sanitized);
      if (Number.isFinite(parsed)) {
        state.levelBonus = clampAndQuantizeBonus(parsed);
        saveState(state);
        render();
      }
    }
  });

  els.levelBonusInput.addEventListener("blur", () => {
    isEditingBonusInput = false;
    const raw = els.levelBonusInput.value.trim();
    if (raw === "" || raw === ".") {
      setLevelBonus(0);
      return;
    }
    setLevelBonus(raw);
  });

  els.levelBonusInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      els.levelBonusInput.blur();
    } else if (event.key === "Escape") {
      event.preventDefault();
      isEditingBonusInput = false;
      els.levelBonusInput.value = formatBonusValue(state.levelBonus);
      els.levelBonusInput.blur();
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const delta = event.key === "ArrowUp" ? CONFIG.LEVEL_BONUS_STEP : -CONFIG.LEVEL_BONUS_STEP;
      isEditingBonusInput = false;
      setLevelBonus(state.levelBonus + delta);
    }
  });

  // PC 키보드 입력 지원
  document.addEventListener("keydown", (event) => {
    const target = event.target;
    const isInputFocused =
      target === els.levelBonusInput ||
      target === els.levelBonusSlider ||
      (target instanceof HTMLElement &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA"));

    if (isInputFocused) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (/^[0-9]$/.test(event.key)) {
      event.preventDefault();
      appendTargetChars(event.key);
      pulseKeyVisual(`[data-digit="${event.key}"]`);
    } else if (event.key === "Backspace") {
      event.preventDefault();
      backspaceTarget();
      pulseKeyVisual(`[data-action="backspace"]`);
    } else if (event.key === "Escape" || event.key === "Delete" || event.key.toLowerCase() === "c") {
      event.preventDefault();
      clearTarget();
      pulseKeyVisual(`[data-action="clear"]`);
    } else if (event.key === "Enter" && !(target instanceof HTMLButtonElement)) {
      event.preventDefault();
      pulseKeyVisual(`[data-action="copy"]`);
      copyRequiredScore();
    }
  });

  // 붙여넣기 지원 (숫자 외 문자 제거)
  document.addEventListener("paste", (event) => {
    if (event.target === els.levelBonusInput) return;
    const text = event.clipboardData?.getData("text") || "";
    const digits = text.replace(/\D/g, "");
    if (!digits) return;
    event.preventDefault();
    setTargetDigits(digits);
    showTransientFeedback("붙여넣기 적용됨");
  });

  // 리사이즈 시 디스플레이 숫자 자동 크기 재계산
  window.addEventListener("resize", () => {
    fitTextToContainer(els.targetDisplay, els.targetDisplayWrap, 24, 15);
    fitTextToContainer(els.requiredDisplay, els.resultDisplayWrap, 46, 22);
  });

  // 온라인/오프라인 상태 반영
  window.addEventListener("online", updateConnectionStatus);
  window.addEventListener("offline", updateConnectionStatus);
}

/* ==========================================================================
 * 서비스 워커 등록 및 상태 표시
 * ========================================================================== */
function setStatusBadge(label, modeClass) {
  if (statusResetTimer) {
    clearTimeout(statusResetTimer);
    statusResetTimer = null;
  }
  els.statusText.textContent = label;
  els.statusPill.classList.remove("is-ready", "is-offline");
  if (modeClass) {
    els.statusPill.classList.add(modeClass);
  }
}

function updateConnectionStatus() {
  if (!navigator.onLine) {
    setStatusBadge("오프라인", "is-offline");
    return;
  }
  if (navigator.serviceWorker?.controller) {
    setStatusBadge("오프라인 준비", "is-ready");
    return;
  }
  setStatusBadge("준비", "");
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    updateConnectionStatus();
    return;
  }

  // file:// 환경에서는 서비스 워커 등록 생략
  if (window.location.protocol !== "https:" && window.location.protocol !== "http:") {
    setStatusBadge("로컬 파일", "");
    return;
  }

  window.addEventListener("load", async () => {
    try {
      const registration = await navigator.serviceWorker.register("./sw.js", {
        scope: "./",
      });
      await navigator.serviceWorker.ready;
      updateConnectionStatus();

      registration.addEventListener("updatefound", () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener("statechange", () => {
          if (installing.state === "installed" && navigator.serviceWorker.controller) {
            setStatusBadge("새 버전 적용됨", "is-ready");
          }
        });
      });
    } catch {
      updateConnectionStatus();
    }
  });

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    updateConnectionStatus();
  });
}

/* ==========================================================================
 * 부트스트랩 (콘솔/테스트 검증용 읽기 전용 API 노출)
 * ========================================================================== */
initConfigDrivenUI();
bindEvents();
render();
updateConnectionStatus();
registerServiceWorker();

window.ScoreCalcEngine = Object.freeze({
  CONFIG,
  calculateScores,
  formatBigInt,
  ceilDivBigInt,
});
