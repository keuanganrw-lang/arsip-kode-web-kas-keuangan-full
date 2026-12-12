import { supabasePromise, supabase } from './supabaseClient.js';

// State aplikasi
let allTransactions = [];
let allCategories = [];

// DOM Elements
const connectionDot = document.getElementById('connection-status-dot');
const connectionText = document.getElementById('connection-status-text');
const errorBanner = document.getElementById('error-banner');
const errorMessage = document.getElementById('error-message');

const totalSaldoEl = document.getElementById('total-saldo');
const totalIncomeEl = document.getElementById('total-income');
const totalExpenseEl = document.getElementById('total-expense');

const filterTypeEl = document.getElementById('filter-type');
const filterCategoryEl = document.getElementById('filter-category');
const filterPeriodEl = document.getElementById('filter-period');
const searchDescEl = document.getElementById('search-desc');
const resetFiltersBtn = document.getElementById('reset-filters');

const transactionTbody = document.getElementById('transaction-tbody');
const transactionCountEl = document.getElementById('transaction-count');

// Helper format Rupiah
function formatRupiah(amount) {
    return new Intl.NumberFormat('id-ID', {
        style: 'currency',
        currency: 'IDR',
        minimumFractionDigits: 0,
        maximumFractionDigits: 0
    }).format(amount);
}

// Helper format Tanggal
function formatDate(dateString) {
    if (!dateString) return '-';
    const options = { year: 'numeric', month: 'long', day: 'numeric' };
    try {
        return new Date(dateString).toLocaleDateString('id-ID', options);
    } catch (e) {
        return dateString;
    }
}

// Update status koneksi UI
function setConnectionStatus(status, message = '') {
    connectionDot.className = 'status-dot';
    if (status === 'connected') {
        connectionDot.classList.add('connected');
        connectionText.textContent = 'Terhubung ke Database';
        errorBanner.classList.add('hidden');
    } else if (status === 'error') {
        connectionDot.classList.add('error');
        connectionText.textContent = 'Koneksi Gagal';
        errorBanner.classList.remove('hidden');
        if (message) {
            errorMessage.textContent = message;
        }
    } else {
        connectionText.textContent = 'Menghubungkan...';
    }
}

// Inisialisasi data kategori untuk dropdown filter
async function loadCategories() {
    try {
        const { data, error } = await supabase
            .from('categories')
            .select('*')
            .order('name', { ascending: true });

        if (error) throw error;

        allCategories = data || [];
        
        // Populate dropdown kategori
        filterCategoryEl.innerHTML = '<option value="">Semua Kategori</option>';
        allCategories.forEach(cat => {
            const option = document.createElement('option');
            option.value = cat.id;
            option.textContent = cat.name;
            filterCategoryEl.appendChild(option);
        });
    } catch (err) {
        console.error('Gagal memuat kategori:', err.message);
        throw new Error('Gagal memuat data kategori: ' + err.message);
    }
}

// Muat data transaksi dari Supabase
async function loadTransactions() {
    try {
        const { data, error } = await supabase
            .from('transactions')
            .select(`
                id,
                amount,
                type,
                description,
                transaction_date,
                category_id,
                categories (
                    id,
                    name
                )
            `)
            .order('transaction_date', { ascending: false })
            .order('created_at', { ascending: false });

        if (error) throw error;

        allTransactions = data || [];
        setConnectionStatus('connected');
        renderDashboard();
    } catch (err) {
        console.error('Gagal memuat transaksi:', err.message);
        setConnectionStatus('error', 'Tidak dapat mengambil data transaksi: ' + err.message);
        transactionTbody.innerHTML = `
            <tr>
                <td colspan="5" class="text-center empty-row" style="color: var(--danger);">
                    <i class="fa-solid fa-triangle-exclamation"></i> Gagal memuat data dari database. Silakan coba beberapa saat lagi.
                </td>
            </tr>
        `;
    }
}

// Hitung ringkasan saldo, pemasukan, dan pengeluaran (berdasarkan data yang sedang difilter atau keseluruhan)
function updateSummary(transactionsToCalc) {
    let totalIncome = 0;
    let totalExpense = 0;

    transactionsToCalc.forEach(tx => {
        const amount = Number(tx.amount) || 0;
        if (tx.type === 'income') {
            totalIncome += amount;
        } else if (tx.type === 'expense') {
            totalExpense += amount;
        }
    });

    const saldo = totalIncome - totalExpense;

    totalSaldoEl.textContent = formatRupiah(saldo);
    totalIncomeEl.textContent = formatRupiah(totalIncome);
    totalExpenseEl.textContent = formatRupiah(totalExpense);
}

// Filter transaksi berdasarkan kriteria user
function getFilteredTransactions() {
    const selectedType = filterTypeEl.value;
    const selectedCategory = filterCategoryEl.value;
    const selectedPeriod = filterPeriodEl.value; // Format: YYYY-MM
    const searchText = searchDescEl.value.toLowerCase().trim();

    return allTransactions.filter(tx => {
        // Filter Jenis
        if (selectedType && tx.type !== selectedType) {
            return false;
        }

        // Filter Kategori
        if (selectedCategory && tx.category_id !== selectedCategory) {
            return false;
        }

        // Filter Periode (Bulan & Tahun)
        if (selectedPeriod && tx.transaction_date) {
            const txPeriod = tx.transaction_date.substring(0, 7); // YYYY-MM
            if (txPeriod !== selectedPeriod) {
                return false;
            }
        }

        // Filter Keterangan / Deskripsi
        if (searchText) {
            const desc = (tx.description || '').toLowerCase();
            const catName = (tx.categories?.name || '').toLowerCase();
            if (!desc.includes(searchText) && !catName.includes(searchText)) {
                return false;
            }
        }

        return true;
    });
}

// Render tabel dan ringkasan
function renderDashboard() {
    const filtered = getFilteredTransactions();

    // Update Ringkasan statistik (bisa disesuaikan apakah ringkasan mengikuti filter atau selalu total keseluruhan. Sesuai standar, ringkasan mengikuti data yang tampil/difilter, atau keseluruhan. Mari buat ringkasan mengikuti filter agar dinamis & informatif!)
    updateSummary(filtered);

    // Update Counter
    transactionCountEl.textContent = `Menampilkan ${filtered.length} dari ${allTransactions.length} transaksi`;

    // Render Tabel
    if (filtered.length === 0) {
        transactionTbody.innerHTML = `
            <tr>
                <td colspan="5" class="text-center empty-row">
                    <i class="fa-solid fa-folder-open"></i> Tidak ada data transaksi yang sesuai dengan filter.
                </td>
            </tr>
        `;
        return;
    }

    let html = '';
    filtered.forEach(tx => {
        const isIncome = tx.type === 'income';
        const badgeClass = isIncome ? 'badge-income' : 'badge-expense';
        const badgeText = isIncome ? 'Pemasukan' : 'Pengeluaran';
        const amountClass = isIncome ? 'amount-income' : 'amount-expense';
        const amountPrefix = isIncome ? '+ ' : '- ';
        const categoryName = tx.categories?.name || 'Tanpa Kategori';
        const description = tx.description || '-';

        html += `
            <tr>
                <td>${formatDate(tx.transaction_date)}</td>
                <td><strong>${escapeHtml(description)}</strong></td>
                <td>${escapeHtml(categoryName)}</td>
                <td><span class="badge ${badgeClass}">${badgeText}</span></td>
                <td class="text-right ${amountClass}">${amountPrefix}${formatRupiah(tx.amount)}</td>
            </tr>
        `;
    });

    transactionTbody.innerHTML = html;
}

// Helper XSS prevention
function escapeHtml(str) {
    if (!str) return '';
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

// Event Listeners untuk Filter
filterTypeEl.addEventListener('change', renderDashboard);
filterCategoryEl.addEventListener('change', renderDashboard);
filterPeriodEl.addEventListener('change', renderDashboard);
searchDescEl.addEventListener('input', renderDashboard);

resetFiltersBtn.addEventListener('click', () => {
    filterTypeEl.value = '';
    filterCategoryEl.value = '';
    filterPeriodEl.value = '';
    searchDescEl.value = '';
    renderDashboard();
});

// Inisialisasi Utama
async function initApp() {
    try {
        setConnectionStatus('connecting');
        
        // Tunggu inisialisasi supabasePromise sesuai instruksi
        const client = await supabasePromise;

        if (!client) {
            throw new Error('Gagal menginisialisasi klien Supabase. Periksa pengaturan environment/config server.');
        }

        // Muat kategori dan transaksi secara paralel
        await Promise.all([
            loadCategories(),
            loadTransactions()
        ]);

    } catch (err) {
        console.error('Inisialisasi aplikasi gagal:', err.message);
        setConnectionStatus('error', err.message);
        transactionTbody.innerHTML = `
            <tr>
                <td colspan="5" class="text-center empty-row" style="color: var(--danger);">
                    <i class="fa-solid fa-triangle-exclamation"></i> Gagal terhubung ke database Supabase. (${err.message})
                </td>
            </tr>
        `;
    }
}

// Jalankan aplikasi saat DOM siap
document.addEventListener('DOMContentLoaded', initApp);
