const fs = require('fs');
const path = require('path');
const { DebugEvaluator } = require('../pkg/janus_core_wasm');

function runTest() {
    console.log("=== Verifying StepOver Behavior ===");

    const sourcePath = path.resolve(__dirname, '../../core/tests/debug_call_test.ja');
    const source = fs.readFileSync(sourcePath, 'utf8');

    const evaluator = DebugEvaluator.new(source);
    console.log("Evaluator initialized.");

    // Function to get current line
    function getLine(state) {
        return state.current_line;
    }

    // Step Forward until line 13
    let state;
    let steps = 0;
    // Max steps safety
    while (steps < 100) {
        // Use StepIn(0) for normal stepping to catch every line (Rust: 0=StepIn)
        // arg1: mode (0=StepIn), arg2: dir (0=Forward)
        try {
            state = evaluator.step(0, 0);
        } catch (e) {
            console.error("Step failed:", e);
            process.exit(1);
        }

        console.log(`Step ${steps}: Line ${state.current_line} (${state.current_procedure})`);

        if (state.current_line === 13) {
            console.log("Reached Line 13 (call add). Prepared to StepOver.");
            break;
        }
        if (state.is_stopped) {
            console.error("Stopped unexpectedly before line 13");
            process.exit(1);
        }
        steps++;
    }

    if (state.current_line !== 13) {
        console.error("Failed to reach line 13");
        process.exit(1);
    }

    // Perform StepOver (Mode=1, Dir=0)
    console.log("Executing StepOver...");
    try {
        state = evaluator.step(1, 0);
    } catch (e) {
        console.error("StepOver failed:", e);
        process.exit(1);
    }

    console.log(`After StepOver: Line ${state.current_line} (${state.current_procedure})`);

    // Verification
    if (state.current_line === 14) {
        console.log("SUCCESS: StepOver moved to Line 14.");
    } else if (state.current_line === 6) {
        console.error("FAILURE: StepOver stepped into procedure (Line 6).");
        process.exit(1);
    } else {
        console.error(`FAILURE: StepOver moved to unexpected line ${state.current_line}.`);
        process.exit(1);
    }
}

runTest();
