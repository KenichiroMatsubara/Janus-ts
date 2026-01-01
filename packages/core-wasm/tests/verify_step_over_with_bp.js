const fs = require('fs');
const path = require('path');
const { DebugEvaluator } = require('../pkg/janus_core_wasm');

function runTest() {
    console.log("=== Verifying StepOver Behavior WITH Breakpoint ===");

    const sourcePath = path.resolve(__dirname, '../../core/tests/debug_call_test.ja');
    const source = fs.readFileSync(sourcePath, 'utf8');

    let evaluator;
    try {
        evaluator = DebugEvaluator.new(source);
        console.log("Evaluator initialized.");
    } catch (e) {
        console.error("Failed to initialize:", e);
        process.exit(1);
    }

    // Function to get current line
    function getLine(state) {
        return state.current_line;
    }

    // Step Forward until line 13
    let state;
    let steps = 0;
    while (steps < 100) {
        try {
            state = evaluator.step(0, 0); // StepIn
        } catch (e) {
            console.error("Step failed:", e);
            process.exit(1);
        }

        if (state.current_line === 13) {
            console.log("Reached Line 13 (call add). Prepared to StepOver.");
            break;
        }
        steps++;
    }

    if (state.current_line !== 13) {
        console.error("Failed to reach line 13");
        process.exit(1);
    }

    // Set Breakpoint at Line 3 (inside inc)
    // inc is called by add. call add -> call inc -> inc body line 3.
    console.log("Setting breakpoint at Line 3 (inside `inc`)...");
    evaluator.set_breakpoint(3);

    // Perform StepOver (Mode=1, Dir=0)
    console.log("Executing StepOver...");
    try {
        state = evaluator.step(1, 0);
    } catch (e) {
        console.error("StepOver failed:", e);
        process.exit(1);
    }

    console.log(`After StepOver: Line ${state.current_line} (${state.current_procedure}) Paused: ${state.is_paused}`);

    // Verification
    // Expectation: Paused at Line 3 (inside inc)
    // Note: 'add' calls 'inc'. 'inc' is at Line 2. Body at Line 3.
    // Rust logic: StepOver call add -> Should StepIn (because BP inside) -> Pushes 'add' context.
    // But 'StepOver loop' continues?
    // Wait, if it performed StepIn, it pushed 'add' context and returned RUNNING.
    // The loop in step_forward continues until stack depth returns.
    // StepOver loop calls step_instruction_forward again (inside 'add').
    // Inside 'add' (Line 6: call inc(a)).
    // Inside 'add', step_instruction encounters 'call inc'.
    // 'inc' has BP at line 3. So has_breakpoint_in_procedure('inc') is TRUE.
    // So it pushes 'inc' context.
    // Then loop continues.
    // Inside 'inc' (Line 2/3).
    // step_instruction encounters 'val += 1' (Line 3).
    // It executes (or before execute?), checks BP.
    // check_breakpoint returns PAUSED.
    // Loop terminates.

    // So we should end up at Line 3.

    if (state.current_line === 3 && state.is_paused) {
        console.log("SUCCESS: Paused at Breakpoint (Line 3) inside StepOver.");
    } else {
        console.error(`FAILURE: Expected to pause at Line 3. Got Line ${state.current_line}, Paused: ${state.is_paused}`);
        process.exit(1);
    }
}

runTest();
