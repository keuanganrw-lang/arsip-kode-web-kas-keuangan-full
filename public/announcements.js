// Modul bersama Papan Informasi Warga (dipakai index.html dan admin.html).
// Semua teks dari database dimasukkan lewat textContent, tidak pernah innerHTML.

export const TABLE = 'announcements';

// Nama kolom di tabel public.announcements. Jika skema berbeda, cukup ubah di sini.
export const COL = {
    id: 'id',
    title: 'title',
    category: 'category',
    content: 'content',
    date: 'event_date',
    start: 'start_time',
    end: 'end_time',
    place: 'location',
    status: 'status',
    created: 'created_at',
    published: 'published_at' // opsional: jika tidak ada, dipakai created_at
};

export const CATEGORIES = ['Informasi Warga', 'Kegiatan Warga', 'Keagamaan', 'Kerja Bakti', 'Rapat Warga', 'Pengumuman', 'Lainnya'];
export const MAX_TITLE = 150;
export const MAX_CONTENT = 3000;

export function formatDate(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || '');
    if (!m) return '';
    // Dibuat sebagai tanggal lokal agar tidak bergeser karena zona waktu
    return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export function formatTime(value) {
    const m = /^(\d{2}):(\d{2})/.exec(value || '');
    return m ? `${m[1]}.${m[2]}` : '';
}

export function formatSchedule(row) {
    const date = formatDate(row[COL.date]);
    const start = formatTime(row[COL.start]);
    const end = formatTime(row[COL.end]);
    let time = '';
    if (start && end) time = `${start} – ${end}`;
    else if (start) time = `${start} – Sampai Selesai`;
    else if (end) time = `Selesai ${end}`; // bukan rentang
    return [date, time && `Pukul ${time}`].filter(Boolean).join(', ');
}

const publishedTime = row => row[COL.published] || row[COL.created];

export async function fetchAnnouncements(client, { publishedOnly = false } = {}) {
    let query = client.from(TABLE).select('*');
    if (publishedOnly) query = query.eq(COL.status, 'published');
    const { data, error } = await query.order(COL.created, { ascending: false });
    if (error) throw error;
    return (data || []).sort((a, b) => new Date(publishedTime(b)) - new Date(publishedTime(a)));
}

// Format 24 jam. Menerima 19:30, 19.30, atau 1930. '' jika kosong, null jika tidak valid.
export function normalizeTime(value) {
    const text = (value || '').trim();
    if (!text) return '';
    const m = /^([01]?\d|2[0-3])[:.]?([0-5]\d)$/.exec(text);
    return m ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
}

// Mengembalikan { payload } atau { error }
export function buildPayload({ title, category, content, date, start, end, place, hasPlace }) {
    title = (title || '').trim();
    content = (content || '').trim();
    if (!title) return { error: 'Judul wajib diisi.' };
    if (title.length > MAX_TITLE) return { error: `Judul maksimal ${MAX_TITLE} karakter.` };
    if (!CATEGORIES.includes(category)) return { error: 'Pilih kategori.' };
    if (!content) return { error: 'Isi informasi wajib diisi.' };
    if (content.length > MAX_CONTENT) return { error: `Isi maksimal ${MAX_CONTENT} karakter.` };
    start = normalizeTime(start);
    end = normalizeTime(end);
    if (start === null || end === null) return { error: 'Jam harus format 24 jam (00:00–23:59), contoh 19:30.' };
    place = (place || '').trim();
    if (end && !start) return { error: 'Isi jam mulai jika jam selesai diisi.' };
    return {
        payload: {
            [COL.title]: title,
            [COL.category]: category,
            [COL.content]: content,
            [COL.date]: date || null,
            [COL.start]: start || null,
            [COL.end]: end || null,
            [COL.status]: 'published',
            // Kolom tempat hanya dikirim jika diisi atau memang sudah ada (untuk dikosongkan)
            ...((place || hasPlace) && { [COL.place]: place || null })
        }
    };
}

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

// Isi dianggap panjang jika melebihi batas karakter atau baris (dipakai untuk Baca Selengkapnya).
const LONG_CHARS = 140;
const LONG_LINES = 3;
const isLong = text => text.length > LONG_CHARS || text.split('\n').length > LONG_LINES;

export function createCard(row, { showStatus = false, collapsible = false } = {}) {
    const card = el('article', 'info-card');
    const meta = el('div', 'info-meta');
    meta.append(el('span', 'info-category', row[COL.category] || 'Lainnya'));
    // Data draft lama ditandai di admin karena belum tampil di halaman publik
    if (showStatus && row[COL.status] !== 'published') {
        meta.append(el('span', 'info-status', 'Draft lama (belum tampil)'));
    }
    card.append(meta, el('h3', 'info-title', row[COL.title] || ''));

    const schedule = formatSchedule(row);
    if (schedule) {
        const line = el('p', 'info-schedule');
        const icon = el('i', 'fa-regular fa-calendar');
        icon.setAttribute('aria-hidden', 'true');
        line.append(icon, el('span', '', schedule));
        card.append(line);
    }
    const place = (row[COL.place] || '').trim();
    if (place) {
        const line = el('p', 'info-schedule');
        const icon = el('i', 'fa-solid fa-location-dot');
        icon.setAttribute('aria-hidden', 'true');
        line.append(icon, el('span', '', `Tempat: ${place}`));
        card.append(line);
    }

    const contentText = row[COL.content] || '';
    const content = el('p', 'info-content', contentText);
    card.append(content);
    // Hanya halaman publik: isi panjang diringkas, dibuka lewat tombol
    if (collapsible && isLong(contentText)) {
        content.classList.add('is-clamped');
        const toggle = el('button', 'info-more', 'Baca Selengkapnya');
        toggle.type = 'button';
        toggle.setAttribute('aria-expanded', 'false');
        toggle.addEventListener('click', () => {
            const open = content.classList.toggle('is-clamped') === false;
            toggle.textContent = open ? 'Tutup' : 'Baca Selengkapnya';
            toggle.setAttribute('aria-expanded', String(open));
        });
        card.append(toggle);
    }

    const when = new Date(publishedTime(row));
    if (!Number.isNaN(when.getTime())) {
        const label = showStatus && row[COL.status] !== 'published' ? 'Dibuat' : 'Dipublikasikan';
        const text = when.toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
        card.append(el('p', 'info-time', `${label} ${text}`));
    }
    // Lampiran PDF berada di bagian paling bawah kartu pengumuman.
    if (row.pdf_drive_file_id && row[COL.status] === 'published') {
        const attachmentArea = el('div', 'info-pdf-actions');

        const downloadLink = el('a', 'info-pdf-link info-pdf-download', 'Download PDF');
        downloadLink.href = '/api/drive/announcement?announcement_id='
            + encodeURIComponent(row[COL.id]) + '&download=1';
        downloadLink.setAttribute('aria-label', 'Download lampiran PDF');
        
        const driveLink = el('a', 'info-pdf-link info-pdf-drive', 'Lihat di Google Drive');
        driveLink.href = 'https://drive.google.com/file/d/'
            + encodeURIComponent(row.pdf_drive_file_id) + '/view';
        driveLink.target = '_blank';
        driveLink.rel = 'noopener noreferrer';
        driveLink.setAttribute('aria-label', 'Lihat isi PDF di Google Drive');

        attachmentArea.append(downloadLink, driveLink);
        card.append(attachmentArea);
    }

    return card;
}
