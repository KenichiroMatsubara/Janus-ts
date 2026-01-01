
import * as fs from 'fs';
import * as path from 'path';

// Import from the built Wasm package (Node.js version)
// Adjust path if necessary. We are in packages/core/src/
// Wasm pkg is in packages/core-wasm/pkg-node/
const wasmPath = path.resolve(__dirname, '../../core-wasm/pkg/janus_core_wasm.js');
const wasm = require(wasmPath);

const { DebugEvaluator } = wasm;

async function verify() {
    const testFile = path.resolve(__dirname, '../tests/debug_call_test.ja');
    console.log(`Testing: ${testFile}`);
    if (!fs.existsSync(testFile)) {
        console.error("Test file not found!");
        return;
    }
    const source = fs.readFileSync(testFile, 'utf-8');

    console.log("Instantiating DebugEvaluator...");
    const evaluator = DebugEvaluator.new(source);

    // Initialize? (Wasm DebugEvaluator::step calls initialize if not initialized)
    // There is no explicit initialize() method exported based on my check?
    // Wait, DebugEvaluator::new() sets initialized: false.
    // DebugEvaluator::step() calls initialize().
    // So we just call step.

    console.log('--- Forward Execution (Step-In expected) ---');
    let steps = 0;
    while (steps < 100) {
        // StepOver=1, Forward=0
        const state = evaluator.step(1, 0);

        if (typeof state === 'string') {
            console.error("Error state:", state);
            break;
        }

        /* ExecutionStateView structure (from code):
            pub current_line: u32,
            pub current_procedure: String,
            pub current_stmt_index: u32,
            pub direction: u8, // 0=Forward, 1=Backward
            pub is_stopped: bool,
            pub is_paused: bool,
            ...
        */

        if (state.is_stopped) {
            console.log("Stopped.");
            break;
        }

        console.log(`Step ${steps}: Line ${state.current_line} [${state.direction === 0 ? 'F' : 'B'}] Proc=${state.current_procedure}`);

        // Check variables?
        // evaluator.get_store_dump() -> string
        // console.log(evaluator.get_store_dump());

        if (state.current_line === 16) break; // Approx end
        if (state.current_line === 15) {
            console.log("Reached line 15. Stopping forward.");
            break;
        }

        steps++;
    }

    console.log('--- Backward Execution ---');
    steps = 0;
    while (steps < 100) {
        // StepOver=1, Backward=1
        const state = evaluator.step(1, 1);

        if (state.is_stopped) {
            console.log("Stopped (Backward).");
            break;
        }

        const dirStr = state.direction === 0 ? 'Forward' : 'Backward';
        console.log(`BackStep ${steps}: Line ${state.current_line} [${dirStr}] Proc=${state.current_procedure}`);
        steps++;
    }
}

verify().catch(e => console.error(e));
