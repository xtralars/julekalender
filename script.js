import confetti from 'https://cdn.jsdelivr.net/npm/canvas-confetti@1.9.3/+esm';

// --- Settings ---
const YEAR = 2026;
const DATA_URL = `data/days-${YEAR}.json`;     // built from content/ by build.py
const KEYS_URL = `data/releases-${YEAR}.json`; // day keys, published on GitHub by release.py
const TOTAL_DAYS = 24;
const HINT1_AFTER = 5;   // wrong guesses before hint 1 is offered
const HINT2_AFTER = 10;  // wrong guesses before hint 2 is offered
const DOOR_COLORS = ['red', 'green', 'blue'];

const $ = (id) => document.getElementById(id);

// --- Dates ---
// When testing locally, add ?dato=2026-12-05 to the URL to pretend it is that date.
// Only works on localhost, so players can't use it to open future doors.
function getNow() {
    const isLocal = ['localhost', '127.0.0.1', ''].includes(location.hostname);
    const override = isLocal && new URLSearchParams(location.search).get('dato');
    const m = override && override.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? new Date(+m[1], +m[2] - 1, +m[3], 12) : new Date();
}

// unlocked: how many doors can be opened. today: today's door (or null).
// date: days before this number are over, and their answer can be shown.
function getSeason(now) {
    const month = now.getMonth();
    const year = now.getFullYear();
    if (month === 11) {
        const date = now.getDate();
        return { year, unlocked: Math.min(date, TOTAL_DAYS), today: date <= TOTAL_DAYS ? date : null, date };
    }
    if (month === 0) return { year: year - 1, unlocked: TOTAL_DAYS, today: null, date: 99 };
    return { year, unlocked: 0, today: null, date: 0 };
}

const now = getNow();
const season = getSeason(now);
const isPastDay = (day) => day < season.date;

// --- Progress (saved in this browser) ---
const progressKey = `musikkjulekalender-${season.year}`;
const progress = (() => {
    try { return JSON.parse(localStorage.getItem(progressKey)) || {}; } catch { return {}; }
})();

function dayProgress(day) {
    progress[day] ??= { solved: false, wrong: 0, hintsOpened: [false, false] };
    return progress[day];
}

function saveProgress() {
    try { localStorage.setItem(progressKey, JSON.stringify(progress)); } catch { /* private mode etc. */ }
}

// --- Answer checking ---
// Ignores case, punctuation, accents and extra spaces: "Merry Xmas, Everybody!" == "merry xmas everybody"
// Must match normalize() in build.py.
function normalize(text) {
    return String(text)
        .toLowerCase()
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

// --- Crypto (must match build.py) ---
// Everything about a day is locked with that day's "open" key, published when the door opens.
// Inside, the answer is never stored as text: a guess is run through PBKDF2, and if the first half
// matches a fingerprint ("check"), the second half decrypts the answer and video. The same
// answer/video is also locked with the day's "fasit" key, published when the day is over.
const encoder = new TextEncoder();
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const sameBytes = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// XOR with an HMAC-SHA256 counter-mode keystream (encrypts and decrypts)
async function xorStream(keyBytes, nonce, data) {
    const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const out = new Uint8Array(data.length);
    const blocks = Math.ceil(data.length / 32);
    const BATCH = 2048;
    for (let start = 0; start < blocks; start += BATCH) {
        const count = Math.min(BATCH, blocks - start);
        const streams = await Promise.all(Array.from({ length: count }, (_, k) => {
            const counter = new Uint8Array(nonce.length + 4);
            counter.set(nonce);
            new DataView(counter.buffer).setUint32(nonce.length, start + k);
            return crypto.subtle.sign('HMAC', key, counter);
        }));
        streams.forEach((buffer, k) => {
            const stream = new Uint8Array(buffer);
            const offset = (start + k) * 32;
            const end = Math.min(32, data.length - offset);
            for (let i = 0; i < end; i++) out[offset + i] = data[offset + i] ^ stream[i];
        });
    }
    return out;
}

async function decryptJson(keyBytes, nonce, cipher) {
    return JSON.parse(new TextDecoder().decode(await xorStream(keyBytes, nonce, cipher)));
}

async function deriveBits(guess, salt, iterations) {
    const base = await crypto.subtle.importKey('raw', encoder.encode(guess), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, 512);
    return new Uint8Array(bits);
}

// Returns { answer, reveal } if the guess is right, otherwise null.
async function tryGuess(dayData, guess) {
    const salt = fromB64(dayData.salt);
    const bits = await deriveBits(normalize(guess), salt, iterations);
    const check = bits.slice(0, 32);
    const entry = dayData.answers.find((a) => sameBytes(fromB64(a.check), check));
    return entry ? decryptJson(bits.slice(32), salt, fromB64(entry.data)) : null;
}

// --- Data files ---
let quizDataPromise = null;
function loadQuizData() {
    quizDataPromise ??= fetch(DATA_URL, { cache: 'no-cache' }).then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
    });
    return quizDataPromise;
}

// Fetched fresh every time a door opens, so new keys show up without reloading the page
function loadKeys() {
    return fetch(KEYS_URL, { cache: 'no-cache' })
        .then((res) => (res.ok ? res.json() : {}))
        .catch(() => ({}));
}

const openedDays = {}; // day -> decrypted day data

// Returns { status: 'ok' | 'missing' | 'waiting', data, openKey, fasitKey }
async function getDay(day) {
    const [quiz, keys] = await Promise.all([loadQuizData(), loadKeys()]);
    iterations = quiz.iterations;
    const entry = quiz.days?.[day];
    if (!entry) return { status: 'missing' };
    if (!keys.open?.[day]) return { status: 'waiting' };
    const openKey = fromB64(keys.open[day]);
    openedDays[day] ??= await decryptJson(openKey, fromB64(entry.nonce), fromB64(entry.locked));
    const fasitKey = keys.fasit?.[day] ? fromB64(keys.fasit[day]) : null;
    return { status: 'ok', data: openedDays[day], openKey, fasitKey };
}

// --- State ---
let currentDay = null;
let current = null;      // decrypted data for the open door
let currentKeys = null;  // { openKey, fasitKey }
let currentFasit = null; // { answer, reveal } once «Vis fasit» is used
let iterations = 0;
let loadToken = 0;
let checking = false;
let audioUrl = null;

// --- Calendar grid ---
function renderDoors() {
    const list = $('doors');
    list.innerHTML = '';
    for (let day = 1; day <= TOTAL_DAYS; day++) {
        const locked = day > season.unlocked;
        const solved = !!progress[day]?.solved;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.day = day;
        btn.className = `door door--${DOOR_COLORS[(day + Math.floor((day - 1) / 6)) % 3]}`;
        btn.classList.toggle('locked', locked);
        btn.classList.toggle('solved', solved);
        btn.classList.toggle('today', day === season.today);
        btn.classList.toggle('active', day === currentDay);
        btn.disabled = locked;
        btn.setAttribute('aria-label', `Luke ${day}${locked ? ', låst' : solved ? ', løst' : ''}`);
        btn.setAttribute('aria-haspopup', 'dialog');
        btn.innerHTML = `<span class="door-num">${day}</span>${solved ? '<span class="door-star" aria-hidden="true">★</span>' : ''}`;
        btn.addEventListener('click', () => openDay(day));

        const li = document.createElement('li');
        li.append(btn);
        list.append(li);
    }
    renderStatus();
}

function renderStatus() {
    const line = $('statusLine');
    const solvedCount = Object.values(progress).filter((p) => p.solved).length;
    if (season.unlocked === 0) {
        const opens = new Date(season.year, 11, 1);
        const days = Math.ceil((opens - now) / 86400000);
        line.textContent = days > 1
            ? `Kalenderen åpner 1. desember – om ${days} dager.`
            : 'Kalenderen åpner i morgen!';
    } else if (season.today) {
        line.textContent = `Luke ${season.today} er åpen i dag. Du har løst ${solvedCount} av ${season.unlocked}.`;
    } else {
        line.textContent = `Alle lukene er åpne. Du har løst ${solvedCount} av ${TOTAL_DAYS}.`;
    }
}

// --- Popup ---
function showOverlay() {
    const overlay = $('quizOverlay');
    if (overlay.classList.contains('hidden')) {
        overlay.classList.remove('hidden');
        document.body.classList.add('modal-open');
    }
    $('quiz').scrollTop = 0;
    $('quiz').focus({ preventScroll: true });
}

function closeDay() {
    if (currentDay === null) return;
    loadToken++;
    const day = currentDay;
    currentDay = null;
    current = null;
    currentKeys = null;
    currentFasit = null;
    clearAudio();
    renderReveal(null); // stops a playing video
    $('quizOverlay').classList.add('hidden');
    document.body.classList.remove('modal-open');
    history.replaceState(null, '', location.pathname + location.search);
    renderDoors();
    document.querySelector(`.door[data-day="${day}"]`)?.focus();
}

function trapFocus(event) {
    const focusable = [...$('quiz').querySelectorAll('button, input, audio, iframe, a[href]')]
        .filter((el) => !el.disabled && el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === $('quiz'))) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
    }
}

// --- Audio (stored encrypted; decrypted in the browser and played from memory) ---
function clearAudio() {
    const audio = $('song');
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    audio.classList.add('hidden');
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audioUrl = null;
}

async function loadAudio(dayData, openKey, token) {
    if (!dayData.audio) return;
    const res = await fetch(dayData.audio);
    if (!res.ok) throw new Error(`Audio HTTP ${res.status}`);
    const cipher = new Uint8Array(await res.arrayBuffer());
    const plain = await xorStream(openKey, fromB64(dayData.audioNonce), cipher);
    if (token !== loadToken) return;
    audioUrl = URL.createObjectURL(new Blob([plain], { type: 'audio/mp4' }));
    const audio = $('song');
    audio.src = audioUrl;
    audio.classList.remove('hidden');
}

// --- Open a day ---
async function openDay(day) {
    if (day > season.unlocked) return;
    const token = ++loadToken;
    currentDay = day;
    current = null;
    currentKeys = null;
    currentFasit = null;
    history.replaceState(null, '', `#luke-${day}`);
    renderDoors();

    $('opgHead').textContent = `Luke ${day}`;
    $('opgText').textContent = 'Laster …';
    setMessage('');
    $('guessInput').value = '';
    $('guessForm').classList.add('hidden');
    $('fasitBtn').classList.add('hidden');
    clearAudio();
    setFormEnabled(false);
    renderHints();
    renderReveal(null);
    $('solvedBadge').classList.add('hidden');
    showOverlay();

    try {
        const result = await getDay(day);
        if (token !== loadToken) return;

        if (result.status === 'missing') {
            $('opgText').textContent = 'Denne luka er ikke klar ennå. Kom tilbake litt senere!';
            return;
        }
        if (result.status === 'waiting') {
            $('opgText').textContent = 'Luka låses opp like over midnatt. Prøv igjen om noen minutter!';
            return;
        }

        current = result.data;
        currentKeys = { openKey: result.openKey, fasitKey: result.fasitKey };
        $('opgText').textContent = current.quizText || '';

        const p = progress[day];
        if (p?.revealed && !p.solved && currentKeys.fasitKey) {
            currentFasit = await decryptJson(currentKeys.fasitKey, fromB64(current.salt), fromB64(current.fasit));
            if (token !== loadToken) return;
        }
        refreshQuiz({ showStatusMessage: true });

        await loadAudio(current, currentKeys.openKey, token);
    } catch (error) {
        if (token !== loadToken) return;
        console.error('Error loading day', day, error);
        if (!window.crypto?.subtle) {
            $('oldBrowser').classList.remove('hidden');
            $('opgText').textContent = 'Nettleseren din kan ikke åpne luka. Se meldingen øverst på siden.';
        } else if (!current) {
            $('opgText').textContent = 'Kunne ikke laste luka. Prøv å laste siden på nytt.';
        } else {
            setMessage('Kunne ikke laste lydfilen. Prøv å laste siden på nytt.', 'error');
        }
    }
}

function setFormEnabled(enabled) {
    $('guessInput').disabled = !enabled;
    $('submitGuess').disabled = !enabled;
}

// Sync form, buttons, hints, badge and reveal with saved progress for the current day
function refreshQuiz({ showStatusMessage = false } = {}) {
    if (!current) return;
    const p = dayProgress(currentDay);
    const showingFasit = !p.solved && !!currentFasit;
    const past = isPastDay(currentDay);
    const canShowFasit = past && !p.solved && !showingFasit && !!currentKeys?.fasitKey;

    $('guessForm').classList.toggle('hidden', showingFasit);
    setFormEnabled(!p.solved && !showingFasit);
    $('fasitBtn').classList.toggle('hidden', !canShowFasit);
    $('solvedBadge').classList.toggle('hidden', !p.solved);
    renderHints();

    if (p.solved && p.payload) {
        renderReveal(p.payload.reveal);
        if (showStatusMessage) setMessage(`Du har løst denne! Svaret var «${p.payload.answer}».`, 'success');
    } else if (showingFasit) {
        renderReveal(currentFasit.reveal);
        if (showStatusMessage) setMessage(`Fasit: «${currentFasit.answer}»`, 'info');
    } else if (past && showStatusMessage) {
        setMessage(canShowFasit
            ? 'Denne luka er over. Gjett i vei, eller se fasiten.'
            : 'Fasiten for denne luka kommer like over midnatt – du kan fortsatt gjette!', 'info');
    }
}

async function showFasit() {
    if (!current || !currentKeys?.fasitKey) return;
    const day = currentDay;
    try {
        const fasit = await decryptJson(currentKeys.fasitKey, fromB64(current.salt), fromB64(current.fasit));
        if (day !== currentDay) return;
        currentFasit = fasit;
        dayProgress(day).revealed = true;
        saveProgress();
        refreshQuiz({ showStatusMessage: true });
    } catch (error) {
        console.error('Error showing fasit', error);
        setMessage('Kunne ikke vise fasiten. Prøv igjen.', 'error');
    }
}

function renderHints() {
    const p = currentDay && current ? dayProgress(currentDay) : null;
    const showingFasit = !!(p && !p.solved && currentFasit);
    [[1, HINT1_AFTER], [2, HINT2_AFTER]].forEach(([n, threshold], i) => {
        const btn = $(`hintBtn${n}`);
        const text = $(`hintText${n}`);
        const hint = current?.hints?.[i];
        const available = !!(p && hint && !showingFasit && (p.wrong >= threshold || p.solved));
        const opened = available && p.hintsOpened[i];
        btn.classList.toggle('hidden', !available || opened);
        text.classList.toggle('hidden', !opened);
        text.textContent = opened ? `Hint ${n}: ${hint}` : '';
    });
}

function openHint(index) {
    if (!current) return;
    dayProgress(currentDay).hintsOpened[index] = true;
    saveProgress();
    renderHints();
}

function setMessage(text, kind = '') {
    const el = $('message');
    el.textContent = text;
    el.className = `message ${kind}`;
}

// --- Guessing ---
async function checkGuess(event) {
    event.preventDefault();
    if (!current || checking) return;

    const input = $('guessInput');
    const guess = input.value.trim();
    if (!guess) return;

    const day = currentDay;
    const dayData = current;
    checking = true;
    setFormEnabled(false);
    setMessage('Sjekker …');

    let payload = null;
    try {
        payload = await tryGuess(dayData, guess);
    } catch (error) {
        console.error('Error checking guess', error);
        if (!window.crypto?.subtle) {
            $('oldBrowser').classList.remove('hidden');
            setMessage('Nettleseren din kan ikke sjekke svar. Se meldingen øverst på siden.', 'error');
        } else {
            setMessage('Noe gikk galt. Prøv igjen.', 'error');
        }
        checking = false;
        setFormEnabled(true);
        return;
    }
    checking = false;
    if (day !== currentDay) return; // user closed or switched door while checking

    const p = dayProgress(day);
    if (payload) {
        p.solved = true;
        p.payload = payload;
        saveProgress();
        setMessage(`Gratulerer! «${payload.answer}» er riktig! 🎉`, 'success');
        celebrate();
        refreshQuiz();
        renderDoors();
    } else {
        p.wrong++;
        saveProgress();
        let text = `«${guess}» er feil. Prøv igjen!`;
        if (p.wrong === HINT1_AFTER && dayData.hints?.[0]) text += ' Nå kan du ta et hint.';
        if (p.wrong === HINT2_AFTER && dayData.hints?.[1]) text += ' Nå kan du ta et hint til.';
        setMessage(text, 'error');
        renderHints();
        setFormEnabled(true);
        input.value = '';
        input.focus();
    }
}

// --- Reveal video ---
function youtubeId(url) {
    const m = String(url).match(/(?:youtu\.be\/|[?&]v=|embed\/|shorts\/)([\w-]{11})/);
    return m ? m[1] : null;
}

function renderReveal(link) {
    const box = $('revealAnswer');
    box.innerHTML = '';
    if (!link) {
        box.classList.add('hidden');
        return;
    }
    const id = youtubeId(link);
    if (id) {
        const iframe = document.createElement('iframe');
        iframe.src = `https://www.youtube-nocookie.com/embed/${id}`;
        iframe.title = 'Musikkvideo';
        iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
        iframe.allowFullscreen = true;
        box.append(iframe);
    } else {
        const a = document.createElement('a');
        a.href = link;
        a.target = '_blank';
        a.rel = 'noopener';
        a.textContent = 'Hør låta her';
        box.append(a);
    }
    box.classList.remove('hidden');
}

// --- Effects ---
function celebrate() {
    const colors = ['#f0c35a', '#c63a3a', '#2e7d5b', '#fbf3e4'];
    const opts = { particleCount: 90, spread: 70, startVelocity: 45, colors, zIndex: 200, disableForReducedMotion: true };
    confetti({ ...opts, angle: 60, origin: { x: 0, y: 0.7 } });
    confetti({ ...opts, angle: 120, origin: { x: 1, y: 0.7 } });
}

function makeSnow(count = 45) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const container = $('snow');
    for (let i = 0; i < count; i++) {
        const flake = document.createElement('span');
        flake.className = 'flake';
        const size = 2 + Math.random() * 4;
        flake.style.width = flake.style.height = `${size}px`;
        flake.style.left = `${Math.random() * 100}%`;
        flake.style.opacity = (0.35 + Math.random() * 0.5).toFixed(2);
        flake.style.animationDuration = `${9 + Math.random() * 12}s`;
        flake.style.animationDelay = `${-Math.random() * 20}s`;
        flake.style.setProperty('--drift', `${-30 + Math.random() * 60}px`);
        container.append(flake);
    }
}

// --- Start ---
$('guessForm').addEventListener('submit', checkGuess);
$('hintBtn1').addEventListener('click', () => openHint(0));
$('hintBtn2').addEventListener('click', () => openHint(1));
$('fasitBtn').addEventListener('click', showFasit);
$('closeQuiz').addEventListener('click', closeDay);
$('quizOverlay').addEventListener('click', (event) => {
    if (event.target === event.currentTarget) closeDay(); // click on the dark background
});
document.addEventListener('keydown', (event) => {
    if ($('quizOverlay').classList.contains('hidden')) return;
    if (event.key === 'Escape') closeDay();
    else if (event.key === 'Tab') trapFocus(event);
});

makeSnow();
renderDoors();

// A link like .../#luke-3 opens that door directly
const fromHash = Number((location.hash.match(/^#luke-(\d+)$/) || [])[1]);
if (fromHash >= 1 && fromHash <= season.unlocked) openDay(fromHash);
