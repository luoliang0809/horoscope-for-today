const STORAGE_KEYS = {
  settings: "fortune-h5-settings-v2",
  drawRecord: "fortune-h5-draw-record-v2",
};

const DAILY_DRAW_LIMIT = 3;

const DEFAULT_SETTINGS = {
  musicEnabled: false,
  vibrateEnabled: true,
  volume: 0.7,
};

const THEME_STYLES = {
  daily: "linear-gradient(135deg, #ffe676, #ffb6d1)",
  horse: "linear-gradient(135deg, #ffad66, #ff7d8d 52%, #7bb7ff)",
  worker: "linear-gradient(135deg, #ffdb7a, #ffa8bf)",
  dialect: "linear-gradient(135deg, #8be7cf, #c8f0a3)",
};

const state = {
  pool: [],
  themes: [],
  activeTheme: null,
  currentFortune: null,
  settings: loadSettings(),
  audioContext: null,
};

const elements = {
  screens: document.querySelectorAll(".screen"),
  themeGrid: document.querySelector("#themeGrid"),
  themeCount: document.querySelector("#themeCount"),
  drawButton: document.querySelector("#drawButton"),
  redrawButton: document.querySelector("#redrawButton"),
  saveButton: document.querySelector("#saveButton"),
  remainingCount: document.querySelector("#remainingCount"),
  resultLevel: document.querySelector("#resultLevel"),
  resultLevelTitle: document.querySelector("#resultLevelTitle"),
  resultPoem: document.querySelector("#resultPoem"),
  resultJiyu: document.querySelector("#resultJiyu"),
  dimensionGrid: document.querySelector("#dimensionGrid"),
  tagRow: document.querySelector("#tagRow"),
  drawMachine: document.querySelector("#drawMachine"),
  drawLevelPreview: document.querySelector("#drawLevelPreview"),
  loadingFill: document.querySelector("#loadingFill"),
  audioToggle: document.querySelector("#audioToggle"),
  audioLabel: document.querySelector("#audioLabel"),
  settingsBtn: document.querySelector("#settingsBtn"),
  settingsModal: document.querySelector("#settingsModal"),
  closeSettingsBtn: document.querySelector("#closeSettingsBtn"),
  musicSwitch: document.querySelector("#musicSwitch"),
  vibrateSwitch: document.querySelector("#vibrateSwitch"),
  volumeRange: document.querySelector("#volumeRange"),
  resetLockButton: document.querySelector("#resetLockButton"),
  shareSheet: document.querySelector("#shareSheet"),
  shareCardImage: document.querySelector("#shareCardImage"),
  closeShareBtn: document.querySelector("#closeShareBtn"),
  shareBackdrop: document.querySelector("#shareBackdrop"),
  countdownText: document.querySelector("#countdownText"),
  viewTodayButton: document.querySelector("#viewTodayButton"),
  backHomeButton: document.querySelector("#backHomeButton"),
};

async function init() {
  bindEvents();
  hydrateSettingsUI();
  await loadFortunes();
  refreshDailyState();
  startCountdownTicker();
}

function bindEvents() {
  elements.drawButton.addEventListener("click", () => handleDraw(false));
  elements.redrawButton.addEventListener("click", () => handleDraw(false));
  elements.saveButton.addEventListener("click", handleSaveCard);
  elements.audioToggle.addEventListener("click", toggleMusic);
  elements.settingsBtn.addEventListener("click", () => toggleSettings(true));
  elements.closeSettingsBtn.addEventListener("click", () => toggleSettings(false));
  elements.settingsModal.addEventListener("click", (event) => {
    if (event.target.dataset.closeModal) toggleSettings(false);
  });
  elements.musicSwitch.addEventListener("change", onSettingsChange);
  elements.vibrateSwitch.addEventListener("change", onSettingsChange);
  elements.volumeRange.addEventListener("input", onSettingsChange);
  elements.resetLockButton.addEventListener("click", resetTodayRecord);
  elements.closeShareBtn.addEventListener("click", closeShareSheet);
  elements.shareBackdrop.addEventListener("click", closeShareSheet);
  elements.viewTodayButton.addEventListener("click", () => {
    const todayRecord = getTodayRecord();
    if (!todayRecord?.latestFortune) return;
    state.currentFortune = todayRecord.latestFortune;
    renderResult(state.currentFortune);
    switchScreen("result");
  });
  elements.backHomeButton.addEventListener("click", () => switchScreen("home"));
}

async function loadFortunes() {
  try {
    const response = await fetch("./data/fortune_pool.json", { cache: "no-store" });
    const pool = await response.json();
    state.pool = Array.isArray(pool) ? pool : [];
    state.themes = buildThemes(state.pool);
    state.activeTheme = state.themes[0]?.key ?? null;
    renderThemes();
  } catch (error) {
    console.error("Failed to load fortune data:", error);
    elements.drawButton.disabled = true;
    elements.themeGrid.innerHTML =
      '<div class="theme-load-error">签文库加载失败。请通过静态服务器访问页面，或检查 data/fortune_pool.json 是否存在。</div>';
  }
}

function buildThemes(pool) {
  const map = new Map();
  for (const item of pool) {
    if (!map.has(item.theme)) {
      map.set(item.theme, {
        key: item.theme,
        name: item.theme_name || item.theme,
        desc: item.theme_desc || "抽一支看看今天的你",
      });
    }
  }
  return [...map.values()];
}

function renderThemes() {
  elements.themeCount.textContent = `${state.themes.length} 个主题`;
  elements.themeGrid.innerHTML = "";
  for (const theme of state.themes) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `theme-chip${theme.key === state.activeTheme ? " active" : ""}`;
    button.style.setProperty("--theme-bg", THEME_STYLES[theme.key] || THEME_STYLES.daily);
    button.innerHTML = `<strong>${theme.name}</strong><span>${theme.desc}</span>`;
    button.addEventListener("click", () => {
      state.activeTheme = theme.key;
      renderThemes();
      trackEvent("theme_select", { theme: theme.key });
    });
    elements.themeGrid.appendChild(button);
  }
}

function handleDraw(forceRedraw) {
  const todayRecord = getTodayRecord();
  const drawCount = safeNumber(todayRecord?.count, 0);

  if (drawCount >= DAILY_DRAW_LIMIT && !forceRedraw) {
    state.currentFortune = todayRecord?.latestFortune || null;
    if (state.currentFortune) {
      renderResult(state.currentFortune);
    }
    switchScreen("locked");
    return;
  }

  const fortune = pickFortuneByTheme(state.activeTheme);
  if (!fortune) return;

  state.currentFortune = fortune;
  elements.drawLevelPreview.textContent = fortune.level;
  switchScreen("animation");
  playDrawEffect();
  runVibration();
  runAnimationSequence(fortune, forceRedraw);
  trackEvent("draw_start", { theme: state.activeTheme, redraw: forceRedraw });
}

function pickFortuneByTheme(theme) {
  const list = state.pool.filter((item) => item.theme === theme);
  if (!list.length) return null;
  const index = Math.floor(Math.random() * list.length);
  return structuredClone(list[index]);
}

function runAnimationSequence(fortune, forceRedraw) {
  elements.loadingFill.style.width = "0%";
  elements.drawMachine.classList.add("shaking");

  requestAnimationFrame(() => {
    elements.loadingFill.style.width = "100%";
  });

  window.setTimeout(() => {
    elements.drawMachine.classList.remove("shaking");
    if (!forceRedraw) {
      persistTodayRecord(fortune);
    }
    refreshDailyState();
    renderResult(fortune);
    switchScreen("result");
    trackEvent("draw_finish", { theme: fortune.theme, level: fortune.level });
  }, 1700);
}

function renderResult(fortune) {
  elements.resultLevel.textContent = fortune.level;
  elements.resultLevelTitle.textContent = fortune.level_title;
  elements.resultPoem.innerHTML = fortune.poem.map((line) => `<div>${line}</div>`).join("");
  elements.resultJiyu.textContent = fortune.jiyu;
  renderDimensions(fortune.dimensions);
  renderTags(fortune.tags);
}

function renderDimensions(dimensions) {
  elements.dimensionGrid.innerHTML = "";
  Object.values(dimensions).forEach((dimension) => {
    const card = document.createElement("article");
    card.className = "dimension-card";
    card.innerHTML = `
      <h4>${dimension.title}</h4>
      <div class="stars">${renderStars(dimension.score)}</div>
      <p>${dimension.desc}</p>
    `;
    elements.dimensionGrid.appendChild(card);
  });
}

function renderTags(tags) {
  elements.tagRow.innerHTML = "";
  tags.forEach((tag) => {
    const pill = document.createElement("span");
    pill.className = "tag-pill";
    pill.textContent = `#${tag}`;
    elements.tagRow.appendChild(pill);
  });
}

function renderStars(score) {
  const full = Math.max(0, Math.min(5, Number(score) || 0));
  return "★".repeat(full) + "☆".repeat(5 - full);
}

function switchScreen(screenName) {
  elements.screens.forEach((screen) => {
    screen.classList.toggle("active", screen.dataset.screen === screenName);
  });
}

function refreshDailyState() {
  const todayRecord = getTodayRecord();
  const remaining = Math.max(0, DAILY_DRAW_LIMIT - safeNumber(todayRecord?.count, 0));
  elements.remainingCount.textContent = `${remaining} 次`;
}

function persistTodayRecord(fortune) {
  const todayRecord = getTodayRecord();
  const record = {
    date: getTodayKey(),
    count: safeNumber(todayRecord?.count, 0) + 1,
    latestFortune: fortune,
    fortunes: [...(todayRecord?.fortunes || []), fortune],
    drawnAt: Date.now(),
  };
  localStorage.setItem(STORAGE_KEYS.drawRecord, JSON.stringify(record));
}

function getTodayRecord() {
  const raw = localStorage.getItem(STORAGE_KEYS.drawRecord);
  if (!raw) return null;
  try {
    const record = JSON.parse(raw);
    if (record?.date !== getTodayKey()) return null;
    if (record.latestFortune && Array.isArray(record.fortunes)) {
      return record;
    }
    if (record.fortune) {
      return {
        date: record.date,
        count: 1,
        latestFortune: record.fortune,
        fortunes: [record.fortune],
        drawnAt: record.drawnAt || Date.now(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function resetTodayRecord() {
  localStorage.removeItem(STORAGE_KEYS.drawRecord);
  refreshDailyState();
  switchScreen("home");
  toggleSettings(false);
  trackEvent("debug_reset", {});
}

function getTodayKey() {
  const now = new Date();
  const year = now.getFullYear();
  const month = `${now.getMonth() + 1}`.padStart(2, "0");
  const day = `${now.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function startCountdownTicker() {
  updateCountdown();
  window.setInterval(updateCountdown, 1000);
}

function updateCountdown() {
  const now = new Date();
  const tomorrow = new Date();
  tomorrow.setHours(24, 0, 0, 0);
  const diff = Math.max(0, tomorrow.getTime() - now.getTime());
  const hours = `${Math.floor(diff / 3600000)}`.padStart(2, "0");
  const minutes = `${Math.floor((diff % 3600000) / 60000)}`.padStart(2, "0");
  const seconds = `${Math.floor((diff % 60000) / 1000)}`.padStart(2, "0");
  elements.countdownText.textContent = `${hours}:${minutes}:${seconds}`;
}

function toggleSettings(visible) {
  elements.settingsModal.classList.toggle("hidden", !visible);
  elements.settingsModal.setAttribute("aria-hidden", String(!visible));
}

function closeShareSheet() {
  elements.shareSheet.classList.add("hidden");
}

function onSettingsChange() {
  state.settings = {
    musicEnabled: elements.musicSwitch.checked,
    vibrateEnabled: elements.vibrateSwitch.checked,
    volume: Number(elements.volumeRange.value) / 100,
  };
  saveSettings();
  updateAudioUI();
}

function hydrateSettingsUI() {
  elements.musicSwitch.checked = state.settings.musicEnabled;
  elements.vibrateSwitch.checked = state.settings.vibrateEnabled;
  elements.volumeRange.value = String(Math.round(state.settings.volume * 100));
  updateAudioUI();
}

function updateAudioUI() {
  elements.audioLabel.textContent = state.settings.musicEnabled ? "音效开" : "静音";
}

function loadSettings() {
  const raw = localStorage.getItem(STORAGE_KEYS.settings);
  if (!raw) return { ...DEFAULT_SETTINGS };
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings() {
  localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(state.settings));
}

function toggleMusic() {
  state.settings.musicEnabled = !state.settings.musicEnabled;
  hydrateSettingsUI();
  saveSettings();
}

function runVibration() {
  if (!state.settings.vibrateEnabled || !("vibrate" in navigator)) return;
  navigator.vibrate(200);
}

function playDrawEffect() {
  if (!state.settings.musicEnabled) return;
  try {
    if (!state.audioContext) {
      state.audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
    const context = state.audioContext;
    const now = context.currentTime;
    [0, 0.08, 0.16].forEach((offset, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "triangle";
      oscillator.frequency.value = 880 - index * 120;
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.12 * state.settings.volume, now + offset + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.18);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(now + offset);
      oscillator.stop(now + offset + 0.22);
    });
  } catch {
    // Ignore audio failures on unsupported browsers.
  }
}

async function handleSaveCard() {
  if (!state.currentFortune) return;
  const url = await buildShareCard(state.currentFortune);
  elements.shareCardImage.src = url;
  elements.shareSheet.classList.remove("hidden");
  trackEvent("save_card", { theme: state.currentFortune.theme, level: state.currentFortune.level });
}

async function buildShareCard(fortune) {
  const canvas = document.createElement("canvas");
  const width = 1080;
  const height = 1920;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, "#ff8fbd");
  gradient.addColorStop(0.5, "#ffd86d");
  gradient.addColorStop(1, "#fff5ea");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  drawConfetti(ctx, width, height);

  ctx.fillStyle = "rgba(255,255,255,0.88)";
  roundRect(ctx, 70, 220, 940, 1320, 42, true);

  ctx.fillStyle = "#A61B20";
  ctx.font = "700 42px 'Microsoft YaHei', sans-serif";
  ctx.fillText("我的今日运势", 110, 290);

  ctx.fillStyle = "#ffde57";
  ctx.strokeStyle = "#1f1718";
  ctx.lineWidth = 10;
  roundRect(ctx, 110, 330, 500, 150, 24, true);
  ctx.stroke();
  ctx.fillStyle = "#1f1718";
  ctx.font = "900 90px 'Microsoft YaHei', sans-serif";
  ctx.fillText(fortune.level, 170, 432);

  ctx.font = "700 42px 'Microsoft YaHei', sans-serif";
  ctx.fillStyle = "#1f1718";
  ctx.fillText(fortune.level_title, 650, 415);

  ctx.strokeStyle = "rgba(166, 27, 32, 0.28)";
  ctx.lineWidth = 6;
  roundRect(ctx, 110, 520, 860, 280, 28, false);
  ctx.stroke();

  ctx.fillStyle = "#1f1718";
  ctx.font = "700 52px 'Microsoft YaHei', sans-serif";
  drawMultiline(ctx, fortune.poem, 540, 600, 72);

  const cards = Object.values(fortune.dimensions);
  const cardWidth = 400;
  const cardHeight = 170;
  cards.slice(0, 6).forEach((item, index) => {
    const row = Math.floor(index / 2);
    const col = index % 2;
    const x = 110 + col * 430;
    const y = 860 + row * 190;
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    roundRect(ctx, x, y, cardWidth, cardHeight, 22, true);
    ctx.fillStyle = "#1f1718";
    ctx.font = "700 30px 'Microsoft YaHei', sans-serif";
    ctx.fillText(item.title, x + 24, y + 42);
    ctx.fillStyle = "#f4b221";
    ctx.font = "700 28px 'Microsoft YaHei', sans-serif";
    ctx.fillText(renderStars(item.score), x + 24, y + 84);
    ctx.fillStyle = "rgba(36,23,24,0.75)";
    ctx.font = "500 24px 'Microsoft YaHei', sans-serif";
    drawTextBlock(ctx, item.desc, x + 24, y + 122, 22, 340);
  });

  ctx.fillStyle = "rgba(111, 210, 183, 0.26)";
  roundRect(ctx, 110, 1450, 860, 100, 18, true);
  ctx.fillStyle = "#2c5e43";
  ctx.font = "700 30px 'Microsoft YaHei', sans-serif";
  ctx.fillText(`吉语：${fortune.jiyu}`, 140, 1510, 790);

  fortune.tags.forEach((tag, index) => {
    const x = 110 + index * 200;
    ctx.fillStyle = index % 2 === 0 ? "#ffe36a" : "#ffd0e1";
    roundRect(ctx, x, 1588, 170, 64, 32, true);
    ctx.fillStyle = "#1f1718";
    ctx.font = "700 28px 'Microsoft YaHei', sans-serif";
    ctx.fillText(`#${tag}`, x + 32, 1630);
  });

  ctx.fillStyle = "#ffffff";
  roundRect(ctx, 70, 1580, 220, 220, 24, true);
  ctx.strokeStyle = "#1f1718";
  ctx.lineWidth = 5;
  ctx.strokeRect(112, 1622, 136, 136);
  ctx.font = "700 24px 'Microsoft YaHei', sans-serif";
  ctx.fillStyle = "#1f1718";
  ctx.fillText("二维码", 132, 1710);
  ctx.font = "500 24px 'Microsoft YaHei', sans-serif";
  ctx.fillText("部署入口预留", 112, 1750);

  ctx.font = "700 34px 'Microsoft YaHei', sans-serif";
  ctx.fillStyle = "#1f1718";
  ctx.fillText("长按保存", 340, 1670);
  ctx.font = "500 26px 'Microsoft YaHei', sans-serif";
  drawTextBlock(ctx, "分享给朋友，一起看看今天谁更有好运气。", 340, 1720, 24, 560);

  ctx.fillStyle = "rgba(36,23,24,0.7)";
  ctx.font = "500 22px 'Microsoft YaHei', sans-serif";
  ctx.fillText("人文地理数字馆 · 特制  |  仅供娱乐与非商业化传播", 210, 1860);

  return canvas.toDataURL("image/png");
}

function drawConfetti(ctx, width, height) {
  const colors = ["#ff97be", "#ffd64f", "#8fe8d1", "#a882ff"];
  for (let index = 0; index < 26; index += 1) {
    ctx.save();
    const x = Math.random() * width;
    const y = Math.random() * height;
    ctx.translate(x, y);
    ctx.rotate(Math.random() * Math.PI);
    ctx.fillStyle = colors[index % colors.length];
    ctx.fillRect(-12, -4, 24, 8);
    ctx.restore();
  }
}

function drawMultiline(ctx, lines, centerX, startY, lineHeight) {
  lines.forEach((line, index) => {
    const metrics = ctx.measureText(line);
    ctx.fillText(line, centerX - metrics.width / 2, startY + index * lineHeight);
  });
}

function drawTextBlock(ctx, text, x, y, lineHeight, maxWidth) {
  const chars = [...text];
  let line = "";
  let currentY = y;
  chars.forEach((char) => {
    const testLine = line + char;
    if (ctx.measureText(testLine).width > maxWidth && line) {
      ctx.fillText(line, x, currentY);
      line = char;
      currentY += lineHeight + 8;
    } else {
      line = testLine;
    }
  });
  if (line) ctx.fillText(line, x, currentY);
}

function roundRect(ctx, x, y, width, height, radius, fill) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
  if (fill) ctx.fill();
}

function trackEvent(name, payload) {
  if (typeof window.trackEvent === "function") {
    window.trackEvent(name, payload);
  }
}

function safeNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

init();
