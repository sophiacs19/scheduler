// Mood tracking & Emotions Wrapped.
// Kept separate from script.js: it only colors the date blocks that renderCalendar() draws
// (via decorateMoods), and adds its own bar and popups.

// Keys must match EMOTIONS in api/index.py
const EMOTIONS = [
    { key: 'happy', emoji: '😄', label: 'Happy', color: '#FFE0A3' },
    { key: 'calm', emoji: '😌', label: 'Calm', color: '#C8E6C9' },
    { key: 'okay', emoji: '😐', label: 'Okay', color: '#E0E0E0' },
    { key: 'sad', emoji: '😢', label: 'Sad', color: '#BBDEFB' },
    { key: 'anxious', emoji: '😰', label: 'Anxious', color: '#E1BEE7' },
    { key: 'angry', emoji: '😠', label: 'Angry', color: '#FFCDD2' },
    { key: 'tired', emoji: '😴', label: 'Tired', color: '#D7CCC8' },
];
const emotionByKey = Object.fromEntries(EMOTIONS.map(e => [e.key, e]));

// moods: { 'YYYY-MM-DD': 'happy', ... } loaded from the database
let moods = {};

function moodPad(n) { return String(n).padStart(2, '0'); }
function moodDateKey(year, month, day) { return `${year}-${moodPad(month + 1)}-${moodPad(day)}`; }
function moodMonthKey(year, month) { return `${year}-${moodPad(month + 1)}`; }
function moodMonthName(year, month) {
    return `${new Date(year, month).toLocaleString('default', { month: 'long' })} ${year}`;
}

const moodNow = new Date();
const todayMoodKey = moodDateKey(moodNow.getFullYear(), moodNow.getMonth(), moodNow.getDate());

function moodsForMonth(year, month) {
    const prefix = moodMonthKey(year, month) + '-';
    return Object.fromEntries(Object.entries(moods).filter(([d]) => d.startsWith(prefix)));
}

// Called at the end of renderCalendar() in script.js: colors each date block by its mood.
function decorateMoods(date) {
    const blocks = document.querySelectorAll('#dates .date-block');
    blocks.forEach((block, i) => {
        block.querySelector('.mood-emoji')?.remove();
        const mood = emotionByKey[moods[moodDateKey(date.getFullYear(), date.getMonth(), i + 1)]];
        block.style.backgroundColor = mood ? mood.color : '';
        if (mood) {
            const emo = document.createElement('span');
            emo.className = 'mood-emoji';
            emo.textContent = mood.emoji;
            emo.title = mood.label;
            block.appendChild(emo);
        }
    });
}

// ---------- Page elements (built here so calendar.html stays the same) ----------
const moodBar = document.createElement('div');
moodBar.className = 'mood-bar';
moodBar.innerHTML = `
    <span id="mood-status"></span>
    <button id="open-mood" class="mood-link">How do I feel today?</button>
    <button id="open-wrapped" class="mood-button">✨ Emotions Wrapped</button>
    <span class="mood-legend" id="mood-legend"></span>`;
document.querySelector('.calendar header').after(moodBar);

const moodModal = document.createElement('div');
moodModal.className = 'mood-modal';
moodModal.innerHTML = `
    <div class="mood-modal-content">
        <h2>How do I feel today?</h2>
        <div class="emoji-options" id="emoji-options"></div>
        <button id="mood-later" class="mood-link">Maybe later</button>
    </div>`;
document.body.appendChild(moodModal);

const wrappedModal = document.createElement('div');
wrappedModal.className = 'mood-modal';
wrappedModal.innerHTML = `
    <div class="mood-modal-content wrapped-content">
        <h2 id="wrapped-title">✨ Emotions Wrapped</h2>
        <div class="wrapped-strip" id="wrapped-strip"></div>
        <p class="wrapped-summary" id="wrapped-summary"></p>
        <p class="wrapped-encouragement" id="wrapped-encouragement"></p>
        <button id="wrapped-close" class="mood-button">Close</button>
    </div>`;
document.body.appendChild(wrappedModal);

const emojiOptions = document.getElementById('emoji-options');
const moodLegend = document.getElementById('mood-legend');
EMOTIONS.forEach(e => {
    const btn = document.createElement('button');
    btn.className = 'emoji-option';
    btn.style.backgroundColor = e.color;
    btn.innerHTML = `<span class="emoji">${e.emoji}</span><span>${e.label}</span>`;
    btn.addEventListener('click', () => setTodayMood(e.key));
    emojiOptions.appendChild(btn);

    const item = document.createElement('span');
    item.innerHTML = `<i class="mood-swatch" style="background:${e.color}"></i>${e.emoji} ${e.label}`;
    moodLegend.appendChild(item);
});

function showModal(modal, show) { modal.style.display = show ? 'flex' : 'none'; }

// ---------- Daily check-in ----------
function updateMoodStatus() {
    const e = emotionByKey[moods[todayMoodKey]];
    document.getElementById('mood-status').textContent = e ? `Today you feel ${e.emoji} ${e.label}` : '';
    document.getElementById('open-mood').textContent = e ? 'Change' : 'How do I feel today?';
}

async function setTodayMood(key) {
    moods[todayMoodKey] = key;
    showModal(moodModal, false);
    updateMoodStatus();
    decorateMoods(currentDate);
    try {
        const res = await fetch('/moods/set', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ date: todayMoodKey, emotion: key }),
        });
        if (!res.ok) throw new Error(res.statusText);
    } catch (err) {
        console.error('Failed to save mood:', err);
        alert("Sorry, today's mood couldn't be saved. Please try again.");
    }
}

function maybeAskMood() {
    if (!moods[todayMoodKey] && localStorage.getItem('moodPromptDismissed') !== todayMoodKey) {
        showModal(moodModal, true);
    }
}

document.getElementById('open-mood').addEventListener('click', () => showModal(moodModal, true));
document.getElementById('mood-later').addEventListener('click', () => {
    localStorage.setItem('moodPromptDismissed', todayMoodKey);
    showModal(moodModal, false);
});
moodModal.addEventListener('click', e => { if (e.target === moodModal) showModal(moodModal, false); });

// ---------- Emotions Wrapped ----------
// Cache: { 'YYYY-MM': { sig, summary, encouragement } } so Gemini is only called when that month's moods change
let wrappedCache = JSON.parse(localStorage.getItem('emotionsWrappedV2') || '{}');
let onWrappedClosed = null;

async function showWrapped(year, month, onClose) {
    onWrappedClosed = onClose || null;
    const mKey = moodMonthKey(year, month);
    const monthMoods = moodsForMonth(year, month);
    const entries = Object.entries(monthMoods).sort();
    const isCurrent = year === moodNow.getFullYear() && month === moodNow.getMonth();

    document.getElementById('wrapped-title').textContent =
        `✨ ${moodMonthName(year, month)} Emotions Wrapped${isCurrent ? ' (so far)' : ''}`;
    const strip = document.getElementById('wrapped-strip');
    const summaryEl = document.getElementById('wrapped-summary');
    const encEl = document.getElementById('wrapped-encouragement');
    strip.innerHTML = '';
    entries.forEach(([, key]) => {
        const seg = document.createElement('div');
        seg.style.flex = '1';
        seg.style.backgroundColor = emotionByKey[key]?.color || '#eee';
        strip.appendChild(seg);
    });
    showModal(wrappedModal, true);

    if (entries.length === 0) {
        summaryEl.textContent = 'No moods logged this month yet.';
        encEl.textContent = 'Check in each day and your Wrapped will fill up with color!';
        return;
    }

    const sig = JSON.stringify(entries);
    const cached = wrappedCache[mKey];
    if (cached && cached.sig === sig) {
        summaryEl.textContent = cached.summary;
        encEl.textContent = cached.encouragement;
        return;
    }

    summaryEl.textContent = 'Looking back on your month…';
    encEl.textContent = '';
    try {
        const res = await fetch('/emotionsWrapped', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ month: moodMonthName(year, month), moods: monthMoods }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || res.statusText);
        summaryEl.textContent = data.summary;
        encEl.textContent = data.encouragement;
        if (data.source === 'gemini') {
            wrappedCache[mKey] = { sig, summary: data.summary, encouragement: data.encouragement };
            localStorage.setItem('emotionsWrappedV2', JSON.stringify(wrappedCache));
        }
    } catch (err) {
        console.error('Emotions Wrapped failed:', err);
        summaryEl.textContent = `You checked in ${entries.length} days this month.`;
        encEl.textContent = 'Every check-in counts. Be gentle with yourself!';
    }
}

function closeWrapped() {
    showModal(wrappedModal, false);
    const cb = onWrappedClosed;
    onWrappedClosed = null;
    if (cb) cb();
}
document.getElementById('wrapped-close').addEventListener('click', closeWrapped);
wrappedModal.addEventListener('click', e => { if (e.target === wrappedModal) closeWrapped(); });
document.getElementById('open-wrapped').addEventListener('click', () => {
    showWrapped(currentDate.getFullYear(), currentDate.getMonth());
});

// ---------- Startup: load moods, then show last month's Wrapped once (at a new month) or ask today's mood ----------
async function initMoods() {
    try {
        const res = await fetch('/moods/all');
        if (!res.ok) throw new Error(res.statusText);
        (await res.json()).forEach(([date, emotion]) => { moods[date] = emotion; });
    } catch (err) {
        console.error('Failed to load moods:', err);
    }
    updateMoodStatus();
    decorateMoods(currentDate);

    const prev = new Date(moodNow.getFullYear(), moodNow.getMonth() - 1, 1);
    const prevKey = moodMonthKey(prev.getFullYear(), prev.getMonth());
    const prevHasMoods = Object.keys(moodsForMonth(prev.getFullYear(), prev.getMonth())).length > 0;
    if (prevHasMoods && localStorage.getItem('wrappedShownFor') !== prevKey) {
        localStorage.setItem('wrappedShownFor', prevKey);
        showWrapped(prev.getFullYear(), prev.getMonth(), maybeAskMood);
    } else {
        maybeAskMood();
    }
}

initMoods();
