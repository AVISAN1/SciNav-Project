// Сохранённые источники
const menu = document.querySelector('#sources-menu');
const summary = menu.querySelector('summary');
const list = document.querySelector('#sources-list');
const count = document.querySelector('#sources-count');
const empty = document.querySelector('#sources-empty');
const exportButton = document.querySelector('#sources-export');
const storageKey = 'scinav-saved-sources';
const sourceByCard = new WeakMap();

let saved = [];
try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (Array.isArray(stored)) saved = stored;
} catch {
    // Список работает до перезагрузки, если браузер отключил хранилище.
}

function rememberSource(card, source) {
    sourceByCard.set(card, source);
}

function sourceKey(source) {
    return source.doi
        ? 'doi:' + source.doi.toLowerCase()
        : 'title:' + source.title.trim().toLowerCase();
}

function updateSaved() {
    try {
        localStorage.setItem(storageKey, JSON.stringify(saved));
    } catch {
        // Продолжаем работать со списком в памяти.
    }
    renderSaved();
}

function renderSaved() {
    count.textContent = '(' + saved.length + ')';
    empty.hidden = saved.length > 0;
    exportButton.disabled = saved.length === 0;
    list.replaceChildren();

    for (const source of saved) {
        const row = document.createElement('li');
        row.textContent = source.title + (source.author ? ' — ' + source.author : '');

        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Удалить';
        remove.addEventListener('click', () => {
            saved = saved.filter(item => sourceKey(item) !== sourceKey(source));
            updateSaved();
        });

        row.append(remove);
        list.append(row);
    }
}

function downloadText(sources) {
    const text = sources.map((source, i) => [
        (i + 1) + '. ' + source.title,
        source.author ? 'Авторы: ' + source.author : '',
        source.doi ? 'https://doi.org/' + source.doi : ''
    ].filter(Boolean).join('\r\n')).join('\r\n\r\n');

    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'scinav-sources.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

document.querySelector('.Cards').addEventListener('click', event => {
    const button = event.target.closest('button.add, button.Export');
    if (!button) return;

    const card = button.closest('.Card');
    const source = sourceByCard.get(card) ?? {
        title: card.querySelector('.Card-title').textContent.trim(),
        author: card.querySelector('.Author').textContent.trim(),
        doi: ''
    };

    if (button.classList.contains('Export')) {
        downloadText([source]);
        return;
    }

    const exists = saved.some(item => sourceKey(item) === sourceKey(source));
    if (!exists) {
        saved.push(source);
        updateSaved();
    }

    button.textContent = exists ? 'Уже в списке' : 'Добавлено';
    setTimeout(() => { button.textContent = 'Добавить в таблицу'; }, 1500);
});

exportButton.addEventListener('click', () => {
    if (saved.length) downloadText(saved);
});

menu.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.open) {
        menu.open = false;
        summary.focus();
    }
});

renderSaved();

// Поиск, оценка и фильтры
const container = document.querySelector('.Cards');
const template = document.getElementById('card-template');
const searchForm = document.getElementById('search-form');
const searchInput = document.getElementById('search-input');
const searchStatus = document.getElementById('search-status');
const filters = [...document.querySelectorAll('.Filters button')];
const modes = ['all', 'popular', 'recent', 'date', 'score'];
const stopWords = new Set(['и', 'или', 'а', 'но', 'в', 'на', 'по', 'с', 'из', 'для', 'о', 'об', 'к', 'the', 'a', 'of', 'and', 'in', 'on', 'for']);

let currentSearch;
let activeMode = 'all';
let results = [];
let hasResults = false;

function words(text) {
    return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function topicsFrom(query) {
    return [...new Set(words(query).filter(word => !stopWords.has(word)))];
}

// Оценка сохраняет исходную идею проекта: доля слов запроса в заголовке.
function getScore(queryWords, title) {
    const titleWords = new Set(words(title));
    return queryWords.length
        ? Math.round(queryWords.filter(word => titleWords.has(word)).length / queryWords.length * 100)
        : null;
}

function dateNumber([year = 0, month = 1, day = 1]) {
    return year * 10000 + month * 100 + day;
}

function localMatches(sources, queryWords) {
    return sources.filter(source => {
        const searchable = new Set(words([source.title, source.author, ...source.keywords].join(' ')));
        return queryWords.every(word => searchable.has(word));
    });
}

function fromCrossref(item) {
    const people = [item.author, item.editor, item.translator, item.chair, item.contributor]
        .find(group => group?.length) ?? [];
    return {
        title: item.title?.[0]?.trim(),
        author: people.map(person =>
            person.name || [person.given, person.family].filter(Boolean).join(' ')
        ).filter(Boolean).join(', '),
        doi: item.DOI?.trim() ?? '',
        published: item.published?.['date-parts']?.[0] ?? item.issued?.['date-parts']?.[0] ?? [],
        citations: item['is-referenced-by-count'] ?? null,
        keywords: []
    };
}

function addCard(source, score) {
    const card = template.content.firstElementChild.cloneNode(true);
    const title = card.querySelector('.Card-title a');
    title.textContent = source.title;
    if (source.doi) title.href = 'https://doi.org/' + source.doi;
    card.querySelector('.Author').textContent = [
        source.author || 'Автор не указан', source.published[0]
    ].filter(Boolean).join(' · ');
    const scoreLabel = card.querySelector('.Score');
    scoreLabel.textContent = score === null ? '' : score + '%';
    scoreLabel.title = 'Совпадение слов запроса с заголовком';
    rememberSource(card, source);
    return card;
}

function showResults(sources, queryWords) {
    const used = new Set();
    results = [];

    for (const source of sources) {
        if (!source.title) continue;
        const key = sourceKey(source);
        if (used.has(key)) continue;
        used.add(key);
        const score = getScore(queryWords, source.title);
        results.push({
            element: addCard(source, score),
            score,
            date: dateNumber(source.published),
            citations: source.citations
        });
    }

    hasResults = true;
    applyFilters();
}

function applyFilters() {
    if (!hasResults) return;
    let visible = [...results];

    if (activeMode === 'popular') {
        visible.sort((a, b) => (b.citations ?? -1) - (a.citations ?? -1) || b.date - a.date);
    }
    if (activeMode === 'date') visible.sort((a, b) => b.date - a.date);
    if (activeMode === 'score') visible.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    if (activeMode === 'recent') {
        const now = new Date();
        const today = dateNumber([now.getFullYear(), now.getMonth() + 1, now.getDate()]);
        now.setFullYear(now.getFullYear() - 1);
        const since = dateNumber([now.getFullYear(), now.getMonth() + 1, now.getDate()]);
        visible = visible.filter(card => card.date >= since && card.date <= today);
        visible.sort((a, b) => b.date - a.date);
    }

    if (!visible.length) {
        const message = document.createElement('p');
        message.className = 'Empty-results';
        message.setAttribute('role', 'status');
        message.textContent = activeMode === 'recent' && results.length
            ? 'Нет публикаций за последние 12 месяцев.'
            : 'Публикации не найдены. Попробуйте другой запрос.';
        container.replaceChildren(message);
        return;
    }

    container.replaceChildren(...visible.map(result => result.element));
}

for (const [index, button] of filters.entries()) {
    button.setAttribute('aria-pressed', String(index === 0));
    button.addEventListener('click', () => {
        activeMode = modes[index];
        for (const option of filters) {
            option.setAttribute('aria-pressed', String(option === button));
        }
        applyFilters();
    });
}

async function fetchJSON(url, options) {
    const response = await fetch(url, options);
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return response.json();
}

// Общий запрос к локальному файлу используется и при сбое Crossref.
const collection = fetchJSON('./data/data.json').then(data => {
    if (!Array.isArray(data)) throw new Error('Некорректный формат подборки');
    return data;
}).catch(() => null);

async function search(query) {
    currentSearch?.abort();
    const request = new AbortController();
    currentSearch = request;
    hasResults = false;
    container.replaceChildren();
    searchStatus.textContent = query ? 'Ищем публикации…' : 'Загружаем стартовую подборку…';

    if (!query) {
        const sources = await collection;
        if (request.signal.aborted) return;
        if (!sources) {
            searchStatus.textContent = 'Не удалось загрузить стартовую подборку. Можно искать через Crossref.';
            return;
        }
        searchStatus.textContent = 'Стартовая подборка';
        showResults(sources, []);
        return;
    }

    const queryWords = topicsFrom(query);
    try {
        const url = new URL('https://api.crossref.org/works');
        url.search = new URLSearchParams({query, rows: '5'});
        const response = await fetchJSON(url, {
            signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)])
        });
        if (request.signal.aborted) return;
        searchStatus.textContent = 'Результаты Crossref';
        showResults(response.message.items.map(fromCrossref), queryWords);
    } catch {
        if (request.signal.aborted) return;
        const sources = await collection;
        if (request.signal.aborted) return;
        if (!sources) {
            searchStatus.textContent = 'Не удалось загрузить публикации. Попробуйте выполнить поиск ещё раз.';
            return;
        }
        searchStatus.textContent = 'Crossref недоступен. Показаны результаты из локальной подборки.';
        showResults(localMatches(sources, queryWords.length ? queryWords : words(query)), queryWords);
    }
}

searchForm.addEventListener('submit', event => {
    event.preventDefault();
    search(searchInput.value.trim());
});

search('');
