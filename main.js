const menuButtons = [...document.querySelectorAll(".menu-button")];
const content = document.querySelector("#menu-content");
const audioButton = document.querySelector("#audio-toggle");
const menu = document.querySelector(".menu");
const gameView = document.querySelector("#game-view");
const movementStick = document.querySelector("#movement-stick");
const movementStickThumb = movementStick.querySelector(".movement-stick__thumb");
const pauseMenu = document.querySelector("#pause-menu");
const resumeButton = document.querySelector("#resume-button");
const jumpButton = document.querySelector("#jump-button");
const fireButton = document.querySelector("#fire-button");
const weaponSwitchButton = document.querySelector("#weapon-switch-button");
const sceneCanvas = document.querySelector("#scene-canvas");
const weaponStatus = document.querySelector("#weapon-status");
const loadingOverlay = document.querySelector("#loading-overlay");
const loadingProgress = document.querySelector("#game-loading-progress");
const loadingStatus = document.querySelector("#loading-status");
const loadingCount = document.querySelector("#loading-count");

const screens = {
  start: {
    title: "Ready, Marine?",
    body: "Choose your next move.",
  },
  options: {
    title: "Options",
    body: "",
  },
  advanced: {
    title: "Advanced Quality",
    body: "",
  },
  credits: {
    title: "Credits",
    body: "A small WebGL2 experiment. Built for the love of fast, fiery arenas.",
  },
};

let selectedIndex = 0;
let difficultyIndex = 1;
const difficulties = ["EASY", "NORMAL", "HARD"];
const qualityPresetNames = ["LOW", "MEDIUM", "HIGH", "ULTRA"];
const qualityPresets = {
  LOW: {
    specular: false,
    parallax: false,
    pointLights: false,
    ambientLights: true,
    parallaxSteps: 4,
    specularStrength: 0,
  },
  MEDIUM: {
    specular: true,
    parallax: false,
    pointLights: true,
    ambientLights: true,
    parallaxSteps: 8,
    specularStrength: 0.24,
  },
  HIGH: {
    specular: true,
    parallax: true,
    pointLights: true,
    ambientLights: true,
    parallaxSteps: 12,
    specularStrength: 0.3,
  },
  ULTRA: {
    specular: true,
    parallax: true,
    pointLights: true,
    ambientLights: true,
    parallaxSteps: 16,
    specularStrength: 0.42,
  },
};
let selectedQualityPreset = "HIGH";
let qualitySettings = { ...qualityPresets[selectedQualityPreset] };
const heldKeys = new Set();
const turnSpeed = 1.8;
const moveSpeed = 8;
const sprintMultiplier = 1.65;
let controlFrame = null;
let previousFrameTime = 0;
let joystickPointerId = null;
let joystickForward = 0;
let joystickStrafe = 0;
let jumpQueued = false;
let selectedWeaponIndex = 0;
let lastWeaponWheelTime = Number.NEGATIVE_INFINITY;
let gameLaunchId = 0;

const weaponNames = ["BOLT-ACTION RIFLE", "MAGIAZ GUN"];
const weaponDamage = [2, 1];

function updateWeaponStatus() {
  weaponStatus.textContent = `WEAPON ${selectedWeaponIndex + 1}: ${weaponNames[selectedWeaponIndex]}`;
}

function selectWeapon(index) {
  if (gameView.hidden || !pauseMenu.hidden || !loadingOverlay.hidden) return;
  selectedWeaponIndex = index;
  window.roomScene.selectWeapon(index);
  updateWeaponStatus();
}

function switchWeapon() {
  selectWeapon((selectedWeaponIndex + 1) % weaponNames.length);
}

function fireWeapon() {
  if (!gameView.hidden && pauseMenu.hidden && loadingOverlay.hidden) {
    window.roomScene.shoot(weaponDamage[selectedWeaponIndex]);
  }
}

function resetJoystick() {
  joystickPointerId = null;
  joystickForward = 0;
  joystickStrafe = 0;
  movementStickThumb.style.setProperty("--stick-x", "0px");
  movementStickThumb.style.setProperty("--stick-y", "0px");
}

function updateJoystick(event) {
  const bounds = movementStick.getBoundingClientRect();
  const radius = (bounds.width - movementStickThumb.offsetWidth) / 2;
  const deltaX = event.clientX - (bounds.left + bounds.width / 2);
  const deltaY = event.clientY - (bounds.top + bounds.height / 2);
  const distance = Math.hypot(deltaX, deltaY);
  const scale = distance > radius ? radius / distance : 1;
  const x = deltaX * scale;
  const y = deltaY * scale;
  const deadZone = 0.12;

  movementStickThumb.style.setProperty("--stick-x", `${x}px`);
  movementStickThumb.style.setProperty("--stick-y", `${y}px`);
  joystickStrafe = Math.abs(x / radius) < deadZone ? 0 : x / radius;
  joystickForward = Math.abs(y / radius) < deadZone ? 0 : -y / radius;
}

movementStick.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  joystickPointerId = event.pointerId;
  movementStick.setPointerCapture(event.pointerId);
  updateJoystick(event);
});

movementStick.addEventListener("pointermove", (event) => {
  if (event.pointerId === joystickPointerId) updateJoystick(event);
});

function endJoystickPointer(event) {
  if (event.pointerId !== joystickPointerId) return;
  resetJoystick();
}

movementStick.addEventListener("pointerup", endJoystickPointer);
movementStick.addEventListener("pointercancel", endJoystickPointer);
function queueJump() {
  if (!gameView.hidden && pauseMenu.hidden && loadingOverlay.hidden) jumpQueued = true;
}

jumpButton.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  event.preventDefault();
  queueJump();
});

jumpButton.addEventListener("click", (event) => {
  if (event.detail === 0) queueJump();
});

weaponSwitchButton.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  event.preventDefault();
  switchWeapon();
});

weaponSwitchButton.addEventListener("click", (event) => {
  if (event.detail === 0) switchWeapon();
});

fireButton.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  event.preventDefault();
  fireWeapon();
});

fireButton.addEventListener("click", (event) => {
  if (event.detail === 0) fireWeapon();
});

sceneCanvas.addEventListener("click", (event) => {
  if (event.button === 0 && event.detail > 0 && event.pointerType !== "touch") fireWeapon();
});

gameView.addEventListener("wheel", (event) => {
  if (gameView.hidden || !pauseMenu.hidden || event.deltaY === 0) return;
  event.preventDefault();
  if (event.timeStamp - lastWeaponWheelTime < 180) return;
  lastWeaponWheelTime = event.timeStamp;
  const direction = event.deltaY > 0 ? 1 : -1;
  selectWeapon((selectedWeaponIndex + direction + weaponNames.length) % weaponNames.length);
}, { passive: false });

function updateGameControls(time) {
  if (gameView.hidden) {
    controlFrame = null;
    return;
  }

  const deltaTime = previousFrameTime
    ? Math.min((time - previousFrameTime) / 1000, 0.05)
    : 0;
  previousFrameTime = time;

  let yaw = (heldKeys.has("arrowright") ? 1 : 0) - (heldKeys.has("arrowleft") ? 1 : 0);
  let pitch = (heldKeys.has("arrowup") ? 1 : 0) - (heldKeys.has("arrowdown") ? 1 : 0);
  let forward = (heldKeys.has("w") ? 1 : 0) - (heldKeys.has("s") ? 1 : 0) + joystickForward;
  let strafe = (heldKeys.has("d") ? 1 : 0) - (heldKeys.has("a") ? 1 : 0) + joystickStrafe;
  const movementLength = Math.hypot(forward, strafe);

  if (movementLength > 1) {
    forward /= movementLength;
    strafe /= movementLength;
  }

  yaw *= turnSpeed * deltaTime;
  pitch *= turnSpeed * deltaTime;
  const currentMoveSpeed = heldKeys.has("shift") ? moveSpeed * sprintMultiplier : moveSpeed;
  forward *= currentMoveSpeed * deltaTime;
  strafe *= currentMoveSpeed * deltaTime;

  const shouldJump = jumpQueued;
  jumpQueued = false;
  window.roomScene.control(yaw, pitch, forward, strafe, deltaTime, shouldJump);
  controlFrame = requestAnimationFrame(updateGameControls);
}

function selectMenuItem(index) {
  const previousIndex = selectedIndex;
  selectedIndex = (index + menuButtons.length) % menuButtons.length;

  menuButtons.forEach((button, buttonIndex) => {
    button.setAttribute("aria-current", String(buttonIndex === selectedIndex));
  });

  if (selectedIndex !== previousIndex) {
    window.menuAudio.playNavigation();
  }
}

function showScreen(screenName) {
  const screen = screens[screenName];
  if (!screen) return;

  content.innerHTML = `<h2>${screen.title}</h2>`;
  if (screenName === "options") {
    const presetOptions = qualityPresetNames.map((preset) => (
      `<option value="${preset}"${selectedQualityPreset === preset ? " selected" : ""}>${preset}</option>`
    )).join("");
    const customOption = selectedQualityPreset === "CUSTOM"
      ? '<option value="CUSTOM" selected>CUSTOM</option>'
      : "";
    content.insertAdjacentHTML("beforeend", `
      <label class="quality-control" for="quality-preset">
        QUALITY PRESET
        <select id="quality-preset">${customOption}${presetOptions}</select>
      </label>
      <button class="option-button" type="button" data-action="advanced">ADVANCED QUALITY</button>
      <p class="difficulty-control">Difficulty: <button class="back-button" type="button" data-action="difficulty">${difficulties[difficultyIndex]}</button></p>
      <button class="back-button" type="button" data-action="back">BACK</button>
    `);
    return;
  }

  if (screenName === "advanced") {
    const settings = [
      ["specular", "SPECULAR LIGHTING"],
      ["parallax", "PARALLAX BUMP MAPPING"],
      ["pointLights", "POINT LIGHTS"],
      ["ambientLights", "AMBIENT LIGHTS"],
    ];
    const toggles = settings.map(([key, label]) => {
      const state = qualitySettings[key];
      return `<button class="quality-toggle" type="button" data-setting="${key}" aria-pressed="${state}">${label}: ${state ? "ON" : "OFF"}</button>`;
    }).join("");
    content.insertAdjacentHTML("beforeend", `
      <p class="quality-preset-status">PRESET: ${selectedQualityPreset}</p>
      <div class="quality-toggles">${toggles}</div>
      <button class="back-button" type="button" data-action="back-options">BACK</button>
    `);
    return;
  }

  content.insertAdjacentHTML("beforeend", `<p>${screen.body}</p>`);
  if (screenName !== "start") {
    content.insertAdjacentHTML(
      "beforeend",
      '<button class="back-button" type="button" data-action="back">BACK</button>',
    );
  }
}

function applyQualityPreset(preset) {
  if (!Object.hasOwn(qualityPresets, preset)) {
    throw new RangeError(`Unknown quality preset: ${preset}`);
  }
  selectedQualityPreset = preset;
  qualitySettings = { ...qualityPresets[preset] };
  window.roomScene.setQualitySettings(qualitySettings);
}

function toggleQualitySetting(setting) {
  if (!Object.hasOwn(qualitySettings, setting) || typeof qualitySettings[setting] !== "boolean") {
    throw new Error(`Unknown quality setting: ${setting}`);
  }
  qualitySettings = { ...qualitySettings, [setting]: !qualitySettings[setting] };
  selectedQualityPreset = "CUSTOM";
  window.roomScene.setQualitySettings(qualitySettings);
  const toggle = [...content.querySelectorAll("[data-setting]")]
    .find((button) => button.dataset.setting === setting);
  if (!toggle) throw new Error(`Quality toggle "${setting}" is not present in the advanced menu.`);
  toggle.setAttribute("aria-pressed", String(qualitySettings[setting]));
  toggle.textContent = `${toggle.textContent.split(":")[0]}: ${qualitySettings[setting] ? "ON" : "OFF"}`;
  const presetStatus = content.querySelector(".quality-preset-status");
  if (!presetStatus) throw new Error("The advanced menu is missing its preset status.");
  presetStatus.textContent = "PRESET: CUSTOM";
}

async function startGame() {
  const launchId = ++gameLaunchId;
  menu.hidden = true;
  gameView.hidden = false;
  gameView.classList.remove("is-paused");
  pauseMenu.hidden = true;
  loadingOverlay.hidden = false;
  loadingProgress.value = 0;
  loadingCount.textContent = "0 / 9 ASSETS";
  loadingStatus.textContent = "Loading textures and models...";
  previousFrameTime = 0;
  jumpQueued = false;
  const loadingPromise = window.roomScene.loadAssets((loaded, total) => {
    if (launchId !== gameLaunchId) return;
    loadingProgress.max = total;
    loadingProgress.value = loaded;
    loadingCount.textContent = `${loaded} / ${total} ASSETS`;
  });

  await new Promise((resolve) => requestAnimationFrame(() => window.setTimeout(resolve, 0)));
  const result = await loadingPromise;
  if (launchId !== gameLaunchId) return;
  loadingStatus.textContent = result.failed
    ? `READY WITH ${result.failed} ASSET ERROR${result.failed === 1 ? "" : "S"}`
    : "ARENA READY";
  window.roomScene.reset();
  loadingOverlay.hidden = true;
  controlFrame = requestAnimationFrame(updateGameControls);
  sceneCanvas.focus();
}

function returnToMenu() {
  gameLaunchId += 1;
  if (controlFrame !== null) cancelAnimationFrame(controlFrame);
  controlFrame = null;
  previousFrameTime = 0;
  heldKeys.clear();
  jumpQueued = false;
  resetJoystick();
  pauseMenu.hidden = true;
  gameView.classList.remove("is-paused");
  gameView.hidden = true;
  loadingOverlay.hidden = true;
  menu.hidden = false;
  window.roomScene.preloadAssets();
  showScreen("start");
  menuButtons[0].focus();
}

function pauseGame() {
  if (controlFrame !== null) cancelAnimationFrame(controlFrame);
  controlFrame = null;
  previousFrameTime = 0;
  heldKeys.clear();
  jumpQueued = false;
  resetJoystick();
  gameView.classList.add("is-paused");
  pauseMenu.hidden = false;
  resumeButton.focus();
}

function resumeGame() {
  pauseMenu.hidden = true;
  gameView.classList.remove("is-paused");
  previousFrameTime = 0;
  controlFrame = requestAnimationFrame(updateGameControls);
  sceneCanvas.focus();
}

function togglePause() {
  if (pauseMenu.hidden) {
    pauseGame();
  } else {
    resumeGame();
  }
}

menuButtons.forEach((button, index) => {
  button.addEventListener("focus", () => selectMenuItem(index));
  button.addEventListener("click", () => {
    selectMenuItem(index);
    window.menuAudio.playSelect();
    if (button.dataset.screen === "start") {
      startGame();
    } else {
      showScreen(button.dataset.screen);
    }
  });
});

resumeButton.addEventListener("click", resumeGame);

audioButton.addEventListener("click", () => {
  if (window.menuAudio.isEnabled()) {
    window.menuAudio.disable();
    updateAudioButton(false, "AUDIO: OFF");
    return;
  }

  void enableAudioByDefault();
});

content.addEventListener("click", (event) => {
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (action === "back") {
    window.menuAudio.playSelect();
    showScreen("start");
    menuButtons[selectedIndex].focus();
  } else if (action === "back-options") {
    window.menuAudio.playSelect();
    showScreen("options");
    content.querySelector('[data-action="advanced"]').focus();
  } else if (action === "advanced") {
    window.menuAudio.playSelect();
    showScreen("advanced");
    content.querySelector("[data-setting]").focus();
  }
  if (action === "difficulty") {
    difficultyIndex = (difficultyIndex + 1) % difficulties.length;
    event.target.textContent = difficulties[difficultyIndex];
    window.menuAudio.playSelect();
  }

  const setting = event.target.closest("[data-setting]")?.dataset.setting;
  if (setting) {
    toggleQualitySetting(setting);
    window.menuAudio.playSelect();
  }
});

content.addEventListener("change", (event) => {
  if (event.target.matches("#quality-preset")) {
    applyQualityPreset(event.target.value);
    window.menuAudio.playSelect();
  }
});

document.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if (!gameView.hidden && key === "q") {
    if (!event.repeat) returnToMenu();
    event.preventDefault();
    return;
  }
  if (!gameView.hidden && !loadingOverlay.hidden) return;
  if (!gameView.hidden && ["p", "escape"].includes(key)) {
    if (!event.repeat) togglePause();
    event.preventDefault();
    return;
  }
  if (!gameView.hidden) {
    if (!pauseMenu.hidden) return;
    if (key === "e") {
      event.preventDefault();
      if (!event.repeat) fireWeapon();
      return;
    }
    const weaponIndex = {
      Digit1: 0,
      Numpad1: 0,
      Digit2: 1,
      Numpad2: 1,
    }[event.code] ?? (key === "1" ? 0 : key === "2" ? 1 : undefined);
    if (weaponIndex !== undefined) {
      event.preventDefault();
      if (!event.repeat) selectWeapon(weaponIndex);
      return;
    }
    if (event.key === " ") {
      event.preventDefault();
      if (!event.repeat) jumpQueued = true;
      return;
    }
    if (["arrowleft", "arrowright", "arrowup", "arrowdown", "w", "a", "s", "d", "shift"].includes(key)) {
      event.preventDefault();
      heldKeys.add(key);
    }
    return;
  }

  if (content.contains(event.target)) {
    if (event.key === "Escape") {
      showScreen(content.querySelector('[data-action="back-options"]') ? "options" : "start");
      menuButtons[selectedIndex].focus();
    }
    return;
  }

  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const direction = event.key === "ArrowDown" ? 1 : -1;
    selectMenuItem(selectedIndex + direction);
    menuButtons[selectedIndex].focus();
  } else if (event.key === "Enter" && !event.target.matches("button")) {
    menuButtons[selectedIndex].click();
  } else if (event.key === "Escape") {
    showScreen("start");
    menuButtons[selectedIndex].focus();
  }
});

document.addEventListener("keyup", (event) => {
  heldKeys.delete(event.key.toLowerCase());
});

window.addEventListener("blur", () => {
  heldKeys.clear();
  jumpQueued = false;
  resetJoystick();
});

function updateAudioButton(enabled, label) {
  audioButton.textContent = label;
  audioButton.setAttribute("aria-pressed", String(enabled));
}

async function enableAudioByDefault() {
  try {
    const enabled = await window.menuAudio.enable();
    const isEnabled = enabled || window.menuAudio.isEnabled();
    updateAudioButton(isEnabled, isEnabled ? "AUDIO: ON" : "AUDIO UNAVAILABLE");
    return isEnabled;
  } catch (error) {
    if (window.menuAudio.isEnabled()) {
      updateAudioButton(true, "AUDIO: ON");
      return true;
    }
    if (error.name === "NotAllowedError") {
      updateAudioButton(false, "AUDIO: TAP TO ENABLE");
      return false;
    }
    updateAudioButton(false, "AUDIO ERROR");
    console.error("Could not enable default audio:", error);
    return false;
  }
}

window.roomScene.setQualitySettings(qualitySettings);
void enableAudioByDefault();
window.roomScene.preloadAssets();

window.addEventListener("pointerdown", (event) => {
  if (audioButton.contains(event.target) || window.menuAudio.isEnabled()) return;
  void enableAudioByDefault();
}, { once: true, capture: true });

window.addEventListener("keydown", () => {
  if (!window.menuAudio.isEnabled()) void enableAudioByDefault();
}, { once: true, capture: true });
