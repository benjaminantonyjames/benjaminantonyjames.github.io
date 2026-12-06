function formatTime(seconds) {
  const whole = Math.floor(seconds);
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
}

// The host can return the whole MP3 for a byte-range request. A local blob
// lets the browser seek anywhere in that recording, including on mobile.
let activeAudio = null;

function setUpPlayer(audio) {
  const row = audio.closest('.recording');
  const title = audio.getAttribute('aria-label');
  const source = audio.src;
  const transport = row.querySelector('.transport');
  const button = row.querySelector('.toggle');
  const slider = row.querySelector('input[type="range"]');
  const elapsed = row.querySelector('.elapsed');
  const duration = row.querySelector('.duration');
  const error = row.querySelector('.playback-error');
  const status = document.createElement('span');
  status.className = 'player-status';
  status.setAttribute('role', 'status');
  row.append(status);

  let loading = null;
  let pendingSeek = null;
  let dragging = false;

  function showPosition() {
    const position = pendingSeek ?? audio.currentTime;
    const total = Number(slider.max);
    slider.value = position;
    slider.setAttribute('aria-valuetext', formatTime(position) + ' of ' + formatTime(total));
    transport.style.setProperty('--played', Math.min(100, position / total * 100) + '%');
    elapsed.textContent = formatTime(position) + ' / ';
    duration.textContent = formatTime(total);
  }

  function showPlayback() {
    const playing = activeAudio === audio;
    row.classList.toggle('playing', playing);
    button.setAttribute('aria-label', (playing ? 'Pause ' : 'Play ') + title);
    if (!playing) status.textContent = '';
  }

  async function loadRecording() {
    const response = await fetch(source);
    if (!response.ok) throw new Error('Could not load recording');
    const file = await response.blob();
    audio.preload = 'auto';
    audio.src = URL.createObjectURL(file);
    audio.load();
  }

  function prepare() {
    if (!loading) {
      loading = loadRecording().catch(failure => {
        loading = null;
        throw failure;
      });
    }
    return loading;
  }

  function stop() {
    if (activeAudio === audio) activeAudio = null;
    audio.pause();
    showPlayback();
  }

  function applySeek() {
    if (pendingSeek === null || dragging || audio.readyState < 1) return;
    audio.currentTime = Math.min(pendingSeek, Number(slider.max));
    pendingSeek = null;
    showPosition();
  }

  async function play() {
    if (activeAudio && activeAudio !== audio) {
      activeAudio.dispatchEvent(new Event('stoprecording'));
    }
    activeAudio = audio;
    error.hidden = true;
    showPlayback();
    try {
      if (!audio.src.startsWith('blob:')) {
        status.textContent = 'Loading track...';
        await prepare();
      }
      if (activeAudio !== audio) return;
      if (audio.error) audio.load();
      applySeek();
      await audio.play();
      if (activeAudio === audio) status.textContent = '';
    } catch (failure) {
      if (activeAudio !== audio || failure.name === 'AbortError') return;
      stop();
      if (failure.name === 'NotAllowedError') {
        status.textContent = 'Track ready. Tap play to listen.';
      } else {
        error.hidden = false;
      }
    }
  }

  button.addEventListener('click', () => {
    if (activeAudio === audio) stop();
    else play();
  });

  // Start fetching only when the listener approaches a player.
  function warmUp() {
    prepare().catch(() => {}); // A deliberate play retries and reports failures.
  }
  transport.addEventListener('pointerenter', warmUp, {once: true});
  transport.addEventListener('focusin', warmUp, {once: true});

  function positionAt(event) {
    const bounds = slider.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    pendingSeek = fraction * Number(slider.max);
    showPosition();
  }

  slider.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    slider.focus({preventScroll: true});
    slider.setPointerCapture(event.pointerId);
    dragging = true;
    positionAt(event);
  });
  slider.addEventListener('pointermove', event => {
    if (dragging && slider.hasPointerCapture(event.pointerId)) positionAt(event);
  });
  slider.addEventListener('pointerup', event => {
    if (!dragging || !slider.hasPointerCapture(event.pointerId)) return;
    positionAt(event);
    dragging = false;
    play();
  });
  slider.addEventListener('lostpointercapture', () => {
    if (!dragging) return;
    dragging = false;
    pendingSeek = null;
    showPosition();
  });
  // Keyboard and assistive technology use the range control directly.
  slider.addEventListener('input', () => {
    if (dragging) return;
    pendingSeek = Number(slider.value);
    showPosition();
    play();
  });

  audio.addEventListener('loadedmetadata', () => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) slider.max = audio.duration;
    applySeek();
    showPosition();
  });
  audio.addEventListener('timeupdate', showPosition);
  audio.addEventListener('stoprecording', stop);
  audio.addEventListener('pause', () => {
    if (audio.paused && activeAudio === audio) stop();
  });
  audio.addEventListener('play', () => {
    if (audio.paused) return;
    if (activeAudio && activeAudio !== audio) activeAudio.dispatchEvent(new Event('stoprecording'));
    activeAudio = audio;
    showPlayback();
  });
  audio.addEventListener('ended', () => {
    stop();
    audio.currentTime = 0;
    showPosition();
  });
  audio.addEventListener('error', () => {
    stop();
    error.hidden = false;
  });
  showPosition();
  audio.controls = false;
  transport.hidden = false;
}
document.querySelectorAll('.recording audio').forEach(setUpPlayer);

const copyDiscord = document.querySelector('#copy-discord');
const discordName = document.querySelector('#discord-name');
const copyStatus = document.querySelector('#copy-status');
let resetCopy;
copyDiscord.hidden = false;
copyDiscord.addEventListener('click', async () => {
  clearTimeout(resetCopy);
  try {
    await navigator.clipboard.writeText(discordName.textContent);
    copyDiscord.textContent = 'Copied';
    copyStatus.textContent = 'Discord username copied.';
  } catch {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(discordName);
    selection.removeAllRanges();
    selection.addRange(range);
    copyStatus.textContent = 'Username selected. Use Copy to save it.';
  }
  resetCopy = setTimeout(() => {
    copyDiscord.textContent = 'Copy';
    copyStatus.textContent = '';
  }, 3500);
});

const trackFilter = document.querySelector('#track-filter');
const tracks = [...document.querySelectorAll('.track')];
trackFilter.addEventListener('change', () => {
  let count = 0;
  for (const track of tracks) {
    track.hidden = trackFilter.value !== 'all' && track.dataset.type !== trackFilter.value;
    if (track.hidden) track.querySelector('audio')?.dispatchEvent(new Event('stoprecording'));
    else count++;
  }
  document.querySelector('#track-results').textContent = count + (count === 1 ? ' track shown' : ' tracks shown');
});

const navigation = [...document.querySelectorAll('.site-nav a')];
const sections = navigation.map(link => document.querySelector(link.hash));
let pendingFrame = false;
function updateNavigation() {
  const marker = window.innerHeight * .36;
  let current = sections[0];
  for (const section of sections) {
    if (section.getBoundingClientRect().top <= marker) current = section;
  }
  if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1) {
    current = sections[sections.length - 1];
  }
  for (const link of navigation) {
    if (link.hash === '#' + current.id) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
  pendingFrame = false;
}
window.addEventListener('scroll', () => {
  if (!pendingFrame) {
    pendingFrame = true;
    requestAnimationFrame(updateNavigation);
  }
}, {passive:true});
updateNavigation();
