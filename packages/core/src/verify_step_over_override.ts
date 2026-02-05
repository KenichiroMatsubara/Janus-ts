
import { parseJanus } from './parser';
import { DebugEvaluator, StepMode } from './debug-evaluator';
import { DirectionEnum } from './evaluator';

const source = `
procedure target_proc(int v)
    v += 10 // Breakpoint here (Line 3)

procedure main()
    int x
    int y
    
    // Case 1: IF True -> Call target_proc
    // Should Step Into because of breakpoint inside target_proc
    x += 5
    if x > 3
    then
        call target_proc(x)
    else
        call target_proc(y) // Not reached
    fi x > 3

    // Case 2: IF False -> Call target_proc (skipped)
    // Should NOT stop even if breakpoint is inside target_proc
    if x < 0
    then
        call target_proc(y)
    else
        x -= 1
    fi x < 0
`;

// Parsing lines estimation:
// 1: procedure target_proc
// 2:     v += 10
// ...
// 12: if x > 3
// 13: then
// 14:     call target_proc(x) -> Should pause here first (the fix), then StepOver should trigger StepInto
// ...
// 22: if x < 0
// 23: then
// 24:     call target_proc(y) -> Should be skipped entirely

const program = parseJanus(source);
const debuggerInstance = new DebugEvaluator(program);

// Find target_proc and its statement line
const targetProc = program.procedures.find(p => p.name === 'target_proc');
if (targetProc && targetProc.body.length > 0) {
    const firstStmtLine = targetProc.body[0].line;
    if (firstStmtLine) {
        console.log(`Found target_proc. Body[0] line: ${firstStmtLine}`);
        debuggerInstance.setBreakpoint(firstStmtLine);
    } else {
        console.error("target_proc body[0] has no line number");
    }
} else {
    console.error("Could not find target_proc or its body is empty");
}

console.log("Starting Verification: Step Over Override");
debuggerInstance.initialize();
let state = debuggerInstance.getExecutionState();

/*
 Expected Flow:
 1. Start main
 2. Step... reach 'if x > 3' (Line 12)
 3. StepOver -> 'then' (Line 13)
 4. StepOver -> 'call target_proc(x)' (Line 14)  <-- THIS PAUSE IS KEY (The fix)
 5. StepOver -> Should enter target_proc and stop at Line 2 (Breakpoint)
 6. Continue...
 7. Reach 'if x < 0' (Line 22)
 8. StepOver -> 'else' or 'x -= 1' (Skip Line 24)
*/

let stepCount = 0;
while (!state.isStopped && stepCount < 50) {
    stepCount++;
    // Always use StepOver to test the Override behavior
    state = debuggerInstance.step(StepMode.StepOver, DirectionEnum.Forward);

    console.log(`Step ${stepCount}: Line ${state.currentLine} (${state.currentProcedure})`);

    if (state.currentLine === 2 && state.currentProcedure === 'target_proc') {
        console.log("SUCCESS: Entered target_proc despite StepOver (Breakpoint Override)");
    }

    if (state.currentLine === 24) {
        console.error("FAILURE: Stopped at Line 24 (Should be unreachable)");
    }
}
