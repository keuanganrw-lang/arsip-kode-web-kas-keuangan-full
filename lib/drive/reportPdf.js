// Renderer PDF Laporan Keuangan: 1 bulan + 1 tahun + 1 kategori = 1 PDF.
// Murni (tanpa akses jaringan/DB) agar mudah diuji. Memakai PDFKit yang sudah ada di package.json.

const PDFDocument = require('pdfkit');

const MONTH_NAMES = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli',
    'Agustus', 'September', 'Oktober', 'November', 'Desember'];

const MAX_DESC_CHARS = 2000;

// ---------- helper format ----------

// Nominal dihitung dalam sen (integer) agar penjumlahan tidak terkena error floating point.
function toCents(value) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

function formatRupiahFromCents(cents) {
    const negative = cents < 0;
    const abs = Math.abs(cents);
    const whole = Math.floor(abs / 100);
    const frac = abs % 100;
    let s = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    if (frac !== 0) s += ',' + String(frac).padStart(2, '0');
    return (negative ? '-' : '') + 'Rp' + s;
}

function formatDateId(isoDate) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDate || ''));
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(isoDate || '-');
}

// Tanggal & jam cetak dalam WIB (Asia/Jakarta), tidak bergantung zona waktu server.
function formatPrintedAtWib(date) {
    const parts = new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit', month: 'long', year: 'numeric',
        hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(date);
    const get = (t) => (parts.find(p => p.type === t) || {}).value || '';
    return `${get('day')} ${get('month')} ${get('year')} ${get('hour')}.${get('minute')} WIB`;
}

function summarize(transactions) {
    let incomeCents = 0;
    let expenseCents = 0;
    for (const tx of transactions) {
        const c = toCents(tx.amount);
        if (tx.type === 'income') incomeCents += c;
        else if (tx.type === 'expense') expenseCents += c;
    }
    return { incomeCents, expenseCents, balanceCents: incomeCents - expenseCents };
}

// Nama file konsisten: Laporan_[NamaKategori]_[Bulan]_[Tahun].pdf
function buildReportFileName(categoryName, month, year) {
    const clean = String(categoryName || 'Tanpa_Kategori')
        .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^A-Za-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'Kategori';
    return `Laporan_${clean}_${MONTH_NAMES[month - 1]}_${year}.pdf`;
}

// ---------- renderer ----------

/**
 * @param {{categoryName:string, month:number, year:number, transactions:Array, printedAt?:Date}} p
 * @returns {Promise<{buffer:Buffer, totals:object, pageCount:number}>}
 */
function renderReportPdf({ categoryName, month, year, transactions, printedAt }) {
    return new Promise((resolve, reject) => {
        try {
            const periodLabel = `${MONTH_NAMES[month - 1]} ${year}`;
            const reportName = `Laporan ${categoryName} - ${periodLabel}`;
            const totals = summarize(transactions);

            const doc = new PDFDocument({
                size: 'A4',
                layout: 'landscape',
                margins: { top: 36, bottom: 50, left: 36, right: 36 },
                bufferPages: true,
                info: {
                    Title: `Laporan Keuangan ${categoryName} ${periodLabel}`,
                    Author: 'KAS RW 08 SINDUREJAN-PATANGPULUHAN',
                    Subject: 'Laporan Keuangan'
                }
            });
            const chunks = [];
            doc.on('data', c => chunks.push(c));
            doc.on('error', reject);

            const L = doc.page.margins.left;
            const T = doc.page.margins.top;
            const pageW = doc.page.width;
            const pageH = doc.page.height;
            const contentW = pageW - L - doc.page.margins.right;
            const maxY = pageH - doc.page.margins.bottom;

            const PAD_X = 6;
            const PAD_Y = 4;
            const FS = 9;
            const colTgl = 80;
            const colIn = 120;
            const colOut = 120;
            const colKet = contentW - colTgl - colIn - colOut;
            const xTgl = L;
            const xKet = xTgl + colTgl;
            const xIn = xKet + colKet;
            const xOut = xIn + colIn;
            const HEADER_FILL = '#D9E1F2';
            const LINE = '#404040';

            function cell(x, y, w, h, fill) {
                doc.save();
                doc.lineWidth(0.6).strokeColor(LINE);
                if (fill) doc.rect(x, y, w, h).fillAndStroke(fill, LINE);
                else doc.rect(x, y, w, h).stroke();
                doc.restore();
            }

            function drawTableHeader(y) {
                const h = 22;
                doc.font('Helvetica-Bold').fontSize(FS).fillColor('#000');
                [[xTgl, colTgl, 'Tanggal', 'center'], [xKet, colKet, 'Keterangan', 'center'],
                 [xIn, colIn, 'Pemasukan', 'center'], [xOut, colOut, 'Pengeluaran', 'center']]
                    .forEach(([x, w, label, align]) => {
                        cell(x, y, w, h, HEADER_FILL);
                        doc.fillColor('#000').text(label, x + PAD_X, y + 7, { width: w - 2 * PAD_X, align, lineBreak: false });
                    });
                return y + h;
            }

            // ----- kop laporan (halaman pertama) -----
            let y = T;
            doc.font('Helvetica-Bold').fontSize(15).fillColor('#000')
                .text('KAS RW 08 SINDUREJAN\u2013PATANGPULUHAN', L, y, { width: contentW, align: 'center' });
            y = doc.y + 2;
            doc.font('Helvetica-Bold').fontSize(12)
                .text('LAPORAN KEUANGAN', L, y, { width: contentW, align: 'center' });
            y = doc.y + 8;
            doc.moveTo(L, y).lineTo(L + contentW, y).lineWidth(1.2).strokeColor('#000').stroke();
            y += 8;

            const meta = [
                ['Periode', periodLabel],
                ['Kategori', categoryName],
                ['Dicetak', formatPrintedAtWib(printedAt || new Date())]
            ];
            doc.fontSize(10);
            for (const [k, v] of meta) {
                doc.font('Helvetica-Bold').text(k, L, y, { width: 60, lineBreak: false });
                doc.font('Helvetica').text(': ' + v, L + 60, y, { width: contentW - 60 });
                y = doc.y + 2;
            }
            y += 8;

            // ----- tabel -----
            y = drawTableHeader(y);
            doc.font('Helvetica').fontSize(FS);

            if (transactions.length === 0) {
                const h = 26;
                cell(L, y, contentW, h);
                doc.font('Helvetica-Oblique').fillColor('#000')
                    .text('Tidak ada data transaksi', L, y + 8, { width: contentW, align: 'center', lineBreak: false });
                y += h;
            } else {
                for (const tx of transactions) {
                    let desc = String(tx.description == null || tx.description === '' ? '-' : tx.description);
                    if (desc.length > MAX_DESC_CHARS) desc = desc.slice(0, MAX_DESC_CHARS) + '\u2026';

                    doc.font('Helvetica').fontSize(FS);
                    const descH = doc.heightOfString(desc, { width: colKet - 2 * PAD_X });
                    const rowH = Math.max(descH, FS * 1.2) + 2 * PAD_Y;

                    if (y + rowH > maxY) {
                        doc.addPage();
                        y = drawTableHeader(T);
                        doc.font('Helvetica').fontSize(FS);
                    }

                    const isIncome = tx.type === 'income';
                    const cents = toCents(tx.amount);
                    cell(xTgl, y, colTgl, rowH);
                    cell(xKet, y, colKet, rowH);
                    cell(xIn, y, colIn, rowH);
                    cell(xOut, y, colOut, rowH);

                    doc.fillColor('#000');
                    doc.text(formatDateId(tx.transaction_date), xTgl + PAD_X, y + PAD_Y,
                        { width: colTgl - 2 * PAD_X, align: 'center', lineBreak: false });
                    doc.text(desc, xKet + PAD_X, y + PAD_Y, { width: colKet - 2 * PAD_X, align: 'left' });
                    doc.text(isIncome ? formatRupiahFromCents(cents) : '', xIn + PAD_X, y + PAD_Y,
                        { width: colIn - 2 * PAD_X, align: 'right', lineBreak: false });
                    doc.text(!isIncome ? formatRupiahFromCents(cents) : '', xOut + PAD_X, y + PAD_Y,
                        { width: colOut - 2 * PAD_X, align: 'right', lineBreak: false });
                    y += rowH;
                }
            }

            // ----- rekap akhir (selalu satu blok, tidak terpotong antar halaman) -----
            const sumRowH = 20;
            const sumBlockH = sumRowH * 3 + 12;
            if (y + sumBlockH > maxY) {
                doc.addPage();
                y = T;
            }
            y += 12;
            const labelW = colTgl + colKet;
            const valueW = colIn + colOut;
            const rows = [
                ['Total Pemasukan', formatRupiahFromCents(totals.incomeCents), false],
                ['Total Pengeluaran', formatRupiahFromCents(totals.expenseCents), false],
                ['Saldo Akhir (Pemasukan - Pengeluaran)', formatRupiahFromCents(totals.balanceCents), true]
            ];
            for (const [label, value, strong] of rows) {
                cell(L, y, labelW, sumRowH, strong ? HEADER_FILL : null);
                cell(xIn, y, valueW, sumRowH, strong ? HEADER_FILL : null);
                doc.font(strong ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).fillColor('#000');
                doc.text(label, L + PAD_X, y + 6, { width: labelW - 2 * PAD_X, align: 'right', lineBreak: false });
                doc.text(value, xIn + PAD_X, y + 6, { width: valueW - 2 * PAD_X, align: 'right', lineBreak: false });
                y += sumRowH;
            }

            // ----- footer semua halaman: nama laporan + nomor halaman -----
            const range = doc.bufferedPageRange();
            for (let i = 0; i < range.count; i++) {
                doc.switchToPage(range.start + i);
                const prevBottom = doc.page.margins.bottom;
                doc.page.margins.bottom = 0; // cegah PDFKit menambah halaman baru saat menulis footer
                const fy = pageH - 32;
                doc.moveTo(L, fy - 6).lineTo(L + contentW, fy - 6).lineWidth(0.5).strokeColor('#808080').stroke();
                doc.font('Helvetica').fontSize(8).fillColor('#404040');
                doc.text(reportName, L, fy, { width: contentW * 0.75, align: 'left', lineBreak: false });
                doc.text(`Halaman ${i + 1} dari ${range.count}`, L + contentW * 0.75, fy,
                    { width: contentW * 0.25, align: 'right', lineBreak: false });
                doc.page.margins.bottom = prevBottom;
            }

            doc.on('end', () => resolve({ buffer: Buffer.concat(chunks), totals, pageCount: range.count }));
            doc.end();
        } catch (err) {
            reject(err);
        }
    });
}

module.exports = {
    MONTH_NAMES,
    toCents,
    formatRupiahFromCents,
    formatDateId,
    formatPrintedAtWib,
    summarize,
    buildReportFileName,
    renderReportPdf
};
