const { getDriveClient, getOrCreateFolder } = require('../../lib/drive/googleDriveService');
const { Readable } = require('stream');

async function testDriveOperations() {
    console.log('Memulai pengujian Google Drive API...');
    let fileId = null;
    let allStagesPassed = false;
    
    try {
        const drive = await getDriveClient();
        
        // 1. Cek akun
        const about = await drive.about.get({ fields: 'user' });
        console.log('[OK] Terhubung ke akun Gmail pemilik Drive.');

        // 2. Buat / Dapatkan folder
        const mainFolderId = await getOrCreateFolder(drive, 'KAS RW 08 - SINDUREJAN');
        const notaFolderId = await getOrCreateFolder(drive, '01 - BUKTI NOTA', mainFolderId);
        const pdfFolderId = await getOrCreateFolder(drive, '02 - ARSIP LAPORAN PDF', mainFolderId);
        console.log('[OK] Struktur folder Google Drive berhasil diverifikasi/dibuat.');

        // 3. Uji Upload File Dummy khusus pengujian (nama file spesifik)
        const fileMetadata = {
            name: 'test-upload-koneksi-safety-cleanup.txt',
            parents: [notaFolderId]
        };
        const media = {
            mimeType: 'text/plain',
            body: Readable.from(['Pengujian koneksi aman Google Drive Kas RW 08.'])
        };

        const uploadRes = await drive.files.create({
            resource: fileMetadata,
            media: media,
            fields: 'id, name'
        });
        fileId = uploadRes.data.id;
        console.log('[OK] File uji berhasil diunggah.');

        allStagesPassed = true;
    } catch (error) {
        console.error('[GAGAL] Pengujian Google Drive gagal:', error.message);
        allStagesPassed = false;
    } finally {
        // 4. Pembersihan (Cleanup) file uji di blok finally
        if (fileId) {
            try {
                const drive = await getDriveClient();
                await drive.files.delete({ fileId: fileId });
                console.log('[OK] File uji khusus berhasil dibersihkan (dihapus).');
            } catch (cleanupError) {
                console.error('[GAGAL KRITIS] Gagal membersihkan file uji:', cleanupError.message);
                allStagesPassed = false; // Jika cleanup gagal, tandai pengujian gagal
            }
        } else if (allStagesPassed) {
            // Jika tahap lain sukses tapi fileId tidak ada (anomali)
            allStagesPassed = false;
        }
    }

    if (!allStagesPassed) {
        console.error('[GAGAL] Terdapat tahapan pengujian atau pembersihan yang tidak tuntas.');
        process.exit(1);
    } else {
        console.log('[SUKSES] Seluruh tahapan pengujian dan pembersihan berhasil.');
        process.exit(0);
    }
}

if (require.main === module) {
    testDriveOperations();
}
