const fs = require('fs');

function replaceOnce(file, oldText, newText, label) {
    let content = fs.readFileSync(file, 'utf8');
    const count = content.split(oldText).length - 1;
    if (count !== 1) {
        throw new Error(`${label}: ditemukan ${count} kecocokan, seharusnya 1. File tidak diubah untuk bagian ini.`);
    }
    content = content.replace(oldText, newText);
    fs.writeFileSync(file, content, 'utf8');
    console.log('OK:', label);
}

// 1. Admin: pindahkan panel PDF ke paling bawah formulir
{
    const file = 'public/admin.html';
    let content = fs.readFileSync(file, 'utf8');

    const oldText = 'infoMessage.parentNode.insertBefore(infoPdfPanel, infoMessage);';
    if (!content.includes(oldText)) throw new Error('Posisi panel PDF admin tidak ditemukan.');

    content = content.replace(oldText, 'infoForm.appendChild(infoPdfPanel);');
    fs.writeFileSync(file, content, 'utf8');
    console.log('OK: Lampiran PDF admin dipindahkan ke bagian paling bawah formulir.');
}

// 2. Publik: hapus tautan lama yang berada sebelum isi pengumuman,
// lalu tambahkan dua tombol di bagian paling bawah kartu.
{
    const file = 'public/announcements.js';
    let content = fs.readFileSync(file, 'utf8');

    const oldBlock = `    // Lampiran PDF privat yang disajikan melalui endpoint server.
    if (row.pdf_drive_file_id && row[COL.status] === 'published') {
        const attachment = el('a', 'info-pdf-link', 'Lihat Lampiran PDF');
        attachment.href = '/api/drive/announcement?announcement_id=' + encodeURIComponent(row[COL.id]);
        attachment.target = '_blank';
        attachment.rel = 'noopener noreferrer';
        attachment.setAttribute('aria-label', 'Buka lampiran PDF pengumuman');
        card.append(attachment);
    }

`;

    if (!content.includes(oldBlock)) {
        throw new Error('Blok lampiran publik lama tidak ditemukan. Tidak dilakukan perubahan otomatis pada file ini.');
    }

    content = content.replace(oldBlock, '');

    const marker = '    return card;';
    const first = content.indexOf(marker);
    if (first < 0) throw new Error('return card tidak ditemukan.');

    const newBlock = `    // Lampiran PDF berada di bagian paling bawah kartu pengumuman.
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

`;

    content = content.replace(marker, newBlock + marker);
    fs.writeFileSync(file, content, 'utf8');
    console.log('OK: Dua tombol PDF ditambahkan di bagian paling bawah kartu publik.');
}

// 3. API: tambahkan izin Google Drive Anyone with the link - Viewer
{
    const file = 'api/drive/announcement.js';
    let content = fs.readFileSync(file, 'utf8');

    const helperMarker = 'async function getAnnouncement(supabase, id) {';
    const helper = `async function ensurePublicViewerPermission(drive, fileId) {
    const listed = await drive.permissions.list({
        fileId,
        fields: 'permissions(id,type,role)'
    });

    const permissions = listed.data.permissions || [];
    const alreadyPublic = permissions.some(permission =>
        permission.type === 'anyone' && permission.role === 'reader'
    );

    if (!alreadyPublic) {
        await drive.permissions.create({
            fileId,
            requestBody: {
                type: 'anyone',
                role: 'reader'
            },
            fields: 'id'
        });
    }
}

`;

    if (!content.includes(helperMarker)) throw new Error('Lokasi helper API tidak ditemukan.');
    if (!content.includes('async function ensurePublicViewerPermission')) {
        content = content.replace(helperMarker, helper + helperMarker);
    }

    // Izin publik diberikan saat upload baru, sebelum metadata disimpan.
    const updateMarker = `    try {
        const { error } = await supabase
            .from('announcements')`;

    const updateReplacement = `    try {
        await ensurePublicViewerPermission(drive, newFileId);

        const { error } = await supabase
            .from('announcements')`;

    if (!content.includes(updateMarker)) {
        throw new Error('Bagian penyimpanan metadata upload tidak ditemukan.');
    }
    content = content.replace(updateMarker, updateReplacement);

    // Lampiran lama yang sudah ada juga otomatis diberi izin saat dibuka publik.
    const permissionMarker = `    const result = await drive.files.get(
        { fileId: row.pdf_drive_file_id, alt: 'media' },`;

    const permissionReplacement = `    // Pastikan lampiran lama juga dapat dibuka langsung melalui Google Drive.
    await ensurePublicViewerPermission(drive, row.pdf_drive_file_id);

    const result = await drive.files.get(
        { fileId: row.pdf_drive_file_id, alt: 'media' },`;

    if (!content.includes(permissionMarker)) {
        throw new Error('Lokasi streaming PDF tidak ditemukan.');
    }
    content = content.replace(permissionMarker, permissionReplacement);

    // Pilih inline untuk lihat PDF melalui endpoint, attachment untuk download.
    const headerOld = `    res.setHeader('Content-Disposition', \`inline; filename="\${filename}"\`);`;
    const headerNew = `    const requestUrl = new URL(req.url, \`http://\${req.headers.host}\`);
    const forceDownload = requestUrl.searchParams.get('download') === '1';
    res.setHeader(
        'Content-Disposition',
        \`\${forceDownload ? 'attachment' : 'inline'}; filename="\${filename}"\`
    );`;

    if (!content.includes(headerOld)) {
        throw new Error('Header Content-Disposition tidak ditemukan.');
    }
    content = content.replace(headerOld, headerNew);

    fs.writeFileSync(file, content, 'utf8');
    console.log('OK: API Google Drive mendukung akses Viewer dan download.');
}

// 4. CSS: rapikan dua tombol lampiran
{
    const file = 'public/theme.css';
    let content = fs.readFileSync(file, 'utf8');

    const css = `

/* Lampiran PDF Papan Informasi */
.info-pdf-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin-top: 16px;
    padding-top: 14px;
    border-top: 1px solid var(--border-color, #e5e7eb);
}

.info-pdf-actions .info-pdf-link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 9px 14px;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 600;
    text-decoration: none;
    cursor: pointer;
}

.info-pdf-download {
    background: #b91c1c;
    color: #fff !important;
}

.info-pdf-drive {
    background: #f1f5f9;
    color: #1e293b !important;
    border: 1px solid #cbd5e1;
}

.info-pdf-actions .info-pdf-link:hover {
    opacity: .85;
}

.info-pdf-admin {
    width: 100%;
    margin-top: 16px;
}

@media (max-width: 480px) {
    .info-pdf-actions {
        flex-direction: column;
        align-items: stretch;
    }

    .info-pdf-actions .info-pdf-link {
        width: 100%;
        box-sizing: border-box;
    }
}
`;

    if (!content.includes('/* Lampiran PDF Papan Informasi */')) {
        content += css;
        fs.writeFileSync(file, content, 'utf8');
    }
    console.log('OK: CSS lampiran PDF ditambahkan.');
}

console.log('\\nSemua patch berhasil diterapkan.');
