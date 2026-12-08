(() => {
  let audioContext;
  let masterGain;
  let ambienceGain;
  let enabled = false;
  let squelchBuffer = null;
  let squelchBufferPromise = null;

  function loadSquelchBuffer() {
    if (!squelchBufferPromise) {
      squelchBufferPromise = fetch("audio/universfield-wet-squelch-impact-352302.mp3", {
        priority: "high",
      }).then((response) => {
        if (!response.ok) throw new Error(`Could not load squelch audio (${response.status}).`);
        return response.arrayBuffer();
      }).then((data) => audioContext.decodeAudioData(data)).then((buffer) => {
        squelchBuffer = buffer;
        return buffer;
      });
    }
    return squelchBufferPromise;
  }

  function initializeAudio() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return false;

    if (audioContext) return true;

    audioContext = new AudioContextClass();
    masterGain = audioContext.createGain();
    masterGain.gain.value = 0.55;
    masterGain.connect(audioContext.destination);

    const filter = audioContext.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 170;
    filter.connect(masterGain);

    ambienceGain = audioContext.createGain();
    ambienceGain.gain.value = 0;
    ambienceGain.connect(filter);

    const bass = audioContext.createOscillator();
    bass.type = "triangle";
    bass.frequency.value = 55;
    bass.connect(ambienceGain);
    bass.start();

    const undertone = audioContext.createOscillator();
    undertone.type = "sine";
    undertone.frequency.value = 82.4;
    undertone.connect(ambienceGain);
    undertone.start();

    const filterLfo = audioContext.createOscillator();
    const filterDepth = audioContext.createGain();
    filterLfo.frequency.value = 0.08;
    filterDepth.gain.value = 55;
    filterLfo.connect(filterDepth);
    filterDepth.connect(filter.frequency);
    filterLfo.start();

    void loadSquelchBuffer().catch((error) => {
      console.error("Could not load the squelch sound:", error);
    });

    return true;
  }

  function playTone(frequency, duration, waveform) {
    if (!enabled || !audioContext) return;

    const now = audioContext.currentTime;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = waveform;
    oscillator.frequency.setValueAtTime(frequency, now);
    oscillator.frequency.exponentialRampToValueAtTime(frequency * 0.72, now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(gain);
    gain.connect(masterGain);
    oscillator.start(now);
    oscillator.stop(now + duration);
  }

  async function enable() {
    if (!initializeAudio()) return false;
    await audioContext.resume();

    if (!enabled) {
      enabled = true;
      ambienceGain.gain.setTargetAtTime(0.035, audioContext.currentTime, 0.8);
    }

    return true;
  }

  function disable() {
    if (!enabled || !audioContext) return;

    enabled = false;
    ambienceGain.gain.setTargetAtTime(0, audioContext.currentTime, 0.12);
  }

  function playSquelch(length, volume) {
    if (!enabled || !audioContext || !squelchBuffer) return;

    const now = audioContext.currentTime;
    const source = audioContext.createBufferSource();
    const gain = audioContext.createGain();
    source.buffer = squelchBuffer;
    gain.gain.setValueAtTime(volume, now);
    source.connect(gain);
    gain.connect(masterGain);
    source.start(now, 0, squelchBuffer.duration * length);
  }

  window.menuAudio = {
    enable,
    disable,
    isEnabled: () => enabled,
    playNavigation: () => playTone(520, 0.045, "square"),
    playSelect: () => playTone(300, 0.09, "triangle"),
    playFootstep: () => playSquelch(0.35, 0.05),
    playDemonHit: () => playSquelch(0.8, 0.8),
  };
})();
