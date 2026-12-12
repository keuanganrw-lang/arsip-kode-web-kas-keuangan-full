const { verifySignedState, generateSignedState, handleCallback } = require('../../lib/drive/googleDriveService');

function runSecurityTests() {
    console.log('Memulai unit test keamanan OAuth state & HMAC...');
    let passed = 0;
    let failed = 0;

    function assert(condition, testName) {
        if (condition) {
            console.log(`[PASS] ${testName}`);
            passed++;
        } else {
            console.error(`[FAIL] ${testName}`);
            failed++;
        }
    }

    // Test 1: Validasi state sah
    const validState = generateSignedState();
    assert(verifySignedState(validState) === true, 'Validasi state sah harus bernilai true');

    // Test 2: Validasi state salah / dimanipulasi
    const tamperedState = validState.slice(0, -5) + 'xxxxx';
    assert(verifySignedState(tamperedState) === false, 'Validasi state dimanipulasi harus bernilai false');

    // Test 3: Validasi state kosong / invalid format
    assert(verifySignedState('') === false, 'State kosong harus bernilai false');
    assert(verifySignedState('invalid.format') === false, 'State format salah harus bernilai false');

    // Test 4: Uji callback tanpa cookie (Mock req/res)
    const mockReqNoCookie = {
        url: '/api/drive/callback?code=fakecode&state=' + validState,
        headers: { host: 'localhost:3000', cookie: '' }
    };
    let statusCode = 200;
    let responseBody = '';
    const mockRes = {
        setHeader: () => {},
        statusCode: 200,
        end: (body) => { responseBody = body; }
    };
    mockRes.statusCode = 200;

    // Jalankan handleCallback tanpa cookie
    handleCallback(mockReqNoCookie, mockRes).then(() => {
        assert(mockRes.statusCode === 400, 'Callback tanpa cookie state harus ditolak dengan status 400');
        
        console.log(`\nHasil Pengujian Keamanan: ${passed} Lulus, ${failed} Gagal.`);
        if (failed > 0) {
            process.exit(1);
        } else {
            process.exit(0);
        }
    }).catch(err => {
        console.error('Error saat pengujian:', err);
        process.exit(1);
    });
}

if (require.main === module) {
    runSecurityTests();
}
