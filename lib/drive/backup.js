const { google } = require('googleapis');
const PDFDocument = require('pdfkit');
const { getDriveClient, getOrCreateFolder } = require('./googleDriveService');

/**
 * Generate PDF buffer for category and month report
 * @param {Object} category - { id, name }
 * @param {string} month - 'YYYY-MM'
 * @param {Array} transactions - Array of transaction objects for this category and month
 */
function generateCategoryMonthPdfBuffer(category, month, transactions) {
    return new Promise((resolve, reject) => {
        try {
            const doc = new PDFDocument({ margin: 50, size: 'A4' });
            const chunks = [];

            doc.on('data', chunk => chunks.push(chunk));
            doc.on('end', () => resolve(Buffer.concat(chunks)));
            doc.on('error', err => reject(err));

            // Header
            doc.fontSize(20).text('KAS RW 08 - SINDUREJAN', { align: 'center' });
            doc.fontSize(14).text('LAPORAN KEUANGAN PER KATEGORI & BULAN', { align: 'center' });
            doc.moveDown();

            doc.fontSize(11);
            doc.text(`Kategori: ${category.name}`);
            doc.text(`Periode Bulan: ${month}`);
            doc.text(`Tanggal Cetak: ${new Date().toLocaleDateString('id-ID')}`);
            doc.moveDown();

            // Table headers
            const tableTop = doc.y;
            doc.font('Helvetica-Bold');
            doc.text('Tanggal', 50, tableTop, { width: 80 });
            doc.text('Tipe', 140, tableTop, { width: 60 });
            doc.text('Deskripsi', 210, tableTop, { width: 220 });
            doc.text('Jumlah (Rp)', 440, tableTop, { width: 100, align: 'right' });

            doc.moveTo(50, tableTop + 15).lineTo(540, tableTop + 15).stroke();
            doc.font('Helvetica');

            let y = tableTop + 25;
            let totalIncome = 0;
            let totalExpense = 0;

            if (transactions && transactions.length > 0) {
                transactions.forEach(tx => {
                    if (y > 700) {
                        doc.addPage();
                        y = 50;
                    }
                    const amountNum = parseFloat(tx.amount) || 0;
                    if (tx.type === 'income') totalIncome += amountNum;
                    else totalExpense += amountNum;

                    const formattedAmount = amountNum.toLocaleString('id-ID');
                    const txDate = tx.transaction_date || '';
                    const txType = tx.type === 'income' ? 'Pemasukan' : 'Pengeluaran';
                    const txDesc = tx.description || '-';

                    doc.text(txDate, 50, y, { width: 80 });
                    doc.text(txType, 140, y, { width: 60 });
                    doc.text(txDesc, 210, y, { width: 220, lineBreak: true });
                    doc.text(formattedAmount, 440, y, { width: 100, align: 'right' });

                    y += 20;
                });
            } else {
                doc.text('Tidak ada transaksi pada periode ini.', 50, y);
                y += 20;
            }

            doc.moveTo(50, y + 5).lineTo(540, y + 5).stroke();
            y += 15;

            doc.font('Helvetica-Bold');
            doc.text(`Total Pemasukan: Rp ${totalIncome.toLocaleString('id-ID')}`, 50, y);
            y += 18;
            doc.text(`Total Pengeluaran: Rp ${totalExpense.toLocaleString('id-ID')}`, 50, y);
            y += 18;
            doc.text(`Saldo Bersih: Rp ${(totalIncome - totalExpense).toLocaleString('id-ID')}`, 50, y);

            doc.end();
        } catch (err) {
            reject(err);
        }
    });
}

/**
 * Upsert PDF Report to Google Drive
 * If file already exists for the category and month in the PDF folder, update it. Otherwise create new.
 * @param {Object} category - { id, name }
 * @param {string} month - 'YYYY-MM'
 * @param {Array} transactions - Transactions list
 */
async function syncCategoryMonthReportPdf(category, month, transactions) {
    try {
        const drive = await getDriveClient();
        const mainFolderId = await getOrCreateFolder(drive, 'KAS RW 08 - SINDUREJAN');
        const pdfFolderId = await getOrCreateFolder(drive, '02 - ARSIP LAPORAN PDF', mainFolderId);

        // Filename format: Laporan_KAS_RW08_[Kategori]_[YYYY-MM].pdf
        const sanitizedCategoryName = category.name.replace(/[^a-zA-Z0-9-_]/g, '_');
        const fileName = `Laporan_KAS_RW08_${sanitizedCategoryName}_${month}.pdf`;

        const pdfBuffer = await generateCategoryMonthPdfBuffer(category, month, transactions);

        // Check if file already exists in pdfFolderId
        const query = `name = '${fileName}' and '${pdfFolderId}' in parents and trashed = false`;
        const listRes = await drive.files.list({
            q: query,
            fields: 'files(id, name)',
            spaces: 'drive',
        });

        const { Readable } = require('stream');
        const stream = new Readable();
        stream.push(pdfBuffer);
        stream.push(null);

        const media = {
            mimeType: 'application/pdf',
            body: stream,
        };

        let fileId;
        if (listRes.data.files && listRes.data.files.length > 0) {
            // Update existing file
            fileId = listRes.data.files[0].id;
            await drive.files.update({
                fileId: fileId,
                media: media,
            });
            console.log(`[Google Drive] Updated existing PDF report: ${fileName} (${fileId})`);
        } else {
            // Create new file
            const fileMetadata = {
                name: fileName,
                parents: [pdfFolderId],
            };
            const createRes = await drive.files.create({
                resource: fileMetadata,
                media: media,
                fields: 'id',
            });
            fileId = createRes.data.id;
            console.log(`[Google Drive] Created new PDF report: ${fileName} (${fileId})`);
        }

        return { fileId, fileName };
    } catch (error) {
        console.error('[Google Drive] Error syncing PDF report:', error.message);
        // Do not throw if drive sync fails due to missing credentials in non-drive environments, or throw if needed.
        // Let's log and return null so standard DB transaction doesn't break if Google Drive isn't configured yet.
        return null;
    }
}

module.exports = {
    generateCategoryMonthPdfBuffer,
    syncCategoryMonthReportPdf
};
