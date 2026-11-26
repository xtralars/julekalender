import confetti from 'https://cdn.jsdelivr.net/npm/canvas-confetti@1.9.3/+esm';

// --- Settings ---
const YEAR = 2026;
const DATA_URL = `data/days-${YEAR}.json`;         // built from content/ by build.py
const RELEASES_URL = `data/releases-${YEAR}.json`; // answer keys for past days, published daily by release.py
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
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

// Answers are never in the data as plain text. Each day has a random salt and,
// per accepted answer, a fingerprint ("check") plus the encrypted answer/reveal ("data").
// The guess is run through PBKDF2; if the first half matches a fingerprint, the
// second half is the key that decrypts the payload. Must match build.py.
// The same payload is also encrypted under a per-day release key ("release"),
// which release.py publishes once the day is over.
const encoder = new TextEncoder();
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const sameBytes = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

async function deriveBits(guess, salt, iterations) {
    const base = await crypto.subtle.importKey('raw', encoder.encode(guess), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, 512);
    return new Uint8Array(bits);
}

async function decryptPayload(keyBytes, nonce, cipher) {
    const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const out = new Uint8Array(cipher.length);
    for (let block = 0; block * 32 < cipher.length; block++) {
        const counter = new Uint8Array(nonce.length + 4);
        counter.set(nonce);
        new DataView(counter.buffer).setUint32(nonce.length, block);
        const stream = new Uint8Array(await crypto.subtle.sign('HMAC', key, counter));
        for (let i = 0; i < 32 && block * 32 + i < cipher.length; i++) {
            out[block * 32 + i] = cipher[block * 32 + i] ^ stream[i];
        }
    }
    return JSON.parse(new TextDecoder().decode(out));
}

// Returns { answer, reveal } if the guess is right, otherwise null.
async function tryGuess(dayData, guess, iterations) {
    const salt = fromB64(dayData.salt);
    const bits = await deriveBits(normalize(guess), salt, iterations);
    const check = bits.slice(0, 32);
    const entry = dayData.answers.find((a) => sameBytes(fromB64(a.check), check));
    return entry ? decryptPayload(bits.slice(32), salt, fromB64(entry.data)) : null;
}

// Returns { answer, reveal } for a finished day once its key is published, otherwise null.
async function getFasit(day, dayData) {
    const { keys = {} } = await loadReleases();
    if (!keys[day] || !dayData.release) return null;
    return decryptPayload(fromB64(keys[day]), fromB64(dayData.salt), fromB64(dayData.release));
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

let releasesPromise = null;
function loadReleases() {
    releasesPromise ??= fetch(RELEASES_URL, { cache: 'no-cache' })
        .then((res) => (res.ok ? res.json() : {}))
        .catch(() => ({}));
    return releasesPromise;
}

// --- State ---
let currentDay = null;
let current = null;      // public data for the open door
let currentFasit = null; // { answer, reveal } when showing a finished day's answer
let iterations = 0;
let loadToken = 0;
let checking = false;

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
let openerDay = null;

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
    openerDay = currentDay;
    currentDay = null;
    current = null;
    currentFasit = null;
    $('song').pause();
    renderReveal(null); // stops a playing video
    $('quizOverlay').classList.add('hidden');
    document.body.classList.remove('modal-open');
    history.replaceState(null, '', location.pathname + location.search);
    renderDoors();
    document.querySelector(`.door[data-day="${openerDay}"]`)?.focus();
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

// --- Open a day ---
async function openDay(day) {
    if (day > season.unlocked) return;
    const token = ++loadToken;
    currentDay = day;
    current = null;
    currentFasit = null;
    history.replaceState(null, '', `#luke-${day}`);
    renderDoors();

    $('opgHead').textContent = `Luke ${day}`;
    $('opgText').textContent = 'Laster …';
    setMessage('');
    $('guessInput').value = '';
    $('guessForm').classList.remove('hidden');
    const audio = $('song');
    audio.pause();
    audio.removeAttribute('src');
    audio.classList.add('hidden');
    setFormEnabled(false);
    renderHints();
    renderReveal(null);
    $('solvedBadge').classList.add('hidden');
    showOverlay();

    try {
        const data = await loadQuizData();
        if (token !== loadToken) return;
        iterations = data.iterations;
        const dayData = data.days?.[day];

        if (!dayData) {
            $('opgText').textContent = 'Denne luka er ikke klar ennå. Kom tilbake litt senere!';
            $('guessForm').classList.add('hidden');
            return;
        }

        if (isPastDay(day) && !progress[day]?.solved) {
            const fasit = await getFasit(day, dayData).catch((error) => {
                console.error('Error decrypting fasit', error);
                return null;
            });
            if (token !== loadToken) return;
            currentFasit = fasit;
        }

        current = dayData;
        $('opgText').textContent = dayData.quizText || '';
        if (dayData.audio) {
            audio.src = dayData.audio;
            audio.classList.remove('hidden');
        }
        refreshQuiz({ showStatusMessage: true });
    } catch (error) {
        if (token !== loadToken) return;
        console.error('Error loading day', day, error);
        $('opgText').textContent = 'Kunne ikke laste luka. Prøv å laste siden på nytt.';
    }
}

function setFormEnabled(enabled) {
    $('guessInput').disabled = !enabled;
    $('submitGuess').disabled = !enabled;
}

// Sync form, hints, badge and reveal with saved progress for the current day
function refreshQuiz({ showStatusMessage = false } = {}) {
    if (!current) return;
    const p = dayProgress(currentDay);
    const fasit = !p.solved ? currentFasit : null;
    const finished = p.solved || !!fasit;

    $('guessForm').classList.toggle('hidden', !!fasit);
    setFormEnabled(!finished);
    $('solvedBadge').classList.toggle('hidden', !p.solved);
    renderHints();

    if (p.solved && p.payload) {
        renderReveal(p.payload.reveal);
        if (showStatusMessage) setMessage(`Du har løst denne! Svaret var «${p.payload.answer}».`, 'success');
    } else if (fasit) {
        renderReveal(fasit.reveal);
        if (showStatusMessage) setMessage(`Fasit: «${fasit.answer}»`, 'info');
    } else if (isPastDay(currentDay) && showStatusMessage) {
        setMessage('Fasiten for denne luka kommer like over midnatt – du kan fortsatt gjette!', 'info');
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
        payload = await tryGuess(dayData, guess, iterations);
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
