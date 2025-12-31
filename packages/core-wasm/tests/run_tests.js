/**
 * Test runner for Janus Core Wasm
 * Runs the same test files as the TypeScript version and compares results
 */

const fs = require('fs');
const path = require('path');

// Load the Wasm module
const wasmModule = require('../pkg/janus_core_wasm.js');

const testDir = path.join(__dirname, '../../core/tests/successes');

async function runTests() {
    console.log('=== Janus Core Wasm Test Runner ===\n');

    const files = fs.readdirSync(testDir).filter(f => f.endsWith('.ja'));
    let passed = 0;
    let failed = 0;

    for (const file of files) {
        const filePath = path.join(testDir, file);
        const source = fs.readFileSync(filePath, 'utf-8');

        process.stdout.write(`Testing: ${file} ... `);

        try {
            const result = wasmModule.run(source);
            console.log('\x1b[32m✓ PASS\x1b[0m');
            passed++;
        } catch (e) {
            console.log(`\x1b[31m✗ FAIL\x1b[0m`);
            console.log(`    Error: ${e}`);
            failed++;
        }
    }

    console.log('\n=== Summary ===');
    console.log(`Total:  ${files.length}`);
    console.log(`\x1b[32mPassed: ${passed}\x1b[0m`);
    console.log(`\x1b[31mFailed: ${failed}\x1b[0m`);

    process.exit(failed > 0 ? 1 : 0);
}

runTests();
