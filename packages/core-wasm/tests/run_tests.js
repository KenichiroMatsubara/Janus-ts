/**
 * Test runner for Janus Core Wasm
 * Runs the same test files as the TypeScript version and compares results
 */


const fs = require('fs');
const path = require('path');

// Load the Wasm module
const wasmModule = require('../pkg/janus_core_wasm.js');

const testDir = path.join(__dirname, '../../core/tests/successes');
const resultDir = path.join(__dirname, '../../core/tests/results');

// Map test files to result files
const resultMapping = {
    'run_length_encoding_stack_version.ja': 'run_length_endoding_stack.txt',
    'square_root.ja': 'sqare_root.txt',
    // Default mapping: filename.ja -> filename.txt
};

async function runTests() {
    console.log('=== Janus Core Wasm Test Runner ===\n');

    const files = fs.readdirSync(testDir).filter(f => f.endsWith('.ja'));
    let passed = 0;
    let failed = 0;

    for (const file of files) {
        const filePath = path.join(testDir, file);
        const source = fs.readFileSync(filePath, 'utf-8');

        // Determine expected result mapping
        let resultFile = resultMapping[file];
        if (!resultFile) {
            resultFile = file.replace('.ja', '.txt');
        }

        const resultPath = path.join(resultDir, resultFile);

        process.stdout.write(`Testing: ${file} ... `);

        // Skip if source file is 'swap.ja' as it has no result file
        if (file === 'swap.ja') {
            try {
                wasmModule.run(source);
                console.log('\x1b[32m✓ PASS (No result check)\x1b[0m');
                passed++;
            } catch (e) {
                console.log(`\x1b[31m✗ FAIL\x1b[0m`);
                console.log(`    Error: ${e}`);
                failed++;
            }
            continue;
        }

        if (!fs.existsSync(resultPath)) {
            console.log(`\x1b[33mSKIP (No result file found: ${resultFile})\x1b[0m`);
            continue;
        }

        const expectedOutput = fs.readFileSync(resultPath, 'utf-8').replace(/\r\n/g, '\n').trim();

        try {
            const resultRaw = wasmModule.run(source);
            // Assuming the result describes the store state, we need to ensure formatting matches
            const result = resultRaw.replace(/\r\n/g, '\n').trim();

            // The expected results sometimes contain only the 'show' output, sometimes only the store dump,
            // and sometimes both. The Wasm implementation produces both (concatenated).
            // Therefore, we check if the actual result *contains* the expected result.
            if (result.includes(expectedOutput)) {
                console.log('\x1b[32m✓ PASS\x1b[0m');
                passed++;
            } else {
                console.log(`\x1b[31m✗ FAIL (Output mismatch)\x1b[0m`);
                console.log('    Expected to contain:');
                console.log(expectedOutput.split('\n').map(l => '      ' + l).join('\n'));
                console.log('    Actual:');
                console.log(result.split('\n').map(l => '      ' + l).join('\n'));
                failed++;
            }
        } catch (e) {
            console.log(`\x1b[31m✗ FAIL (Execution error)\x1b[0m`);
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

