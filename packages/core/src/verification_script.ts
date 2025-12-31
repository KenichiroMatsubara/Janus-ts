
import { parseJanus } from './parser';
import { DebugEvaluator, StepMode } from './debug-evaluator';
import { Evaluator, DirectionEnum } from './evaluator';
import * as fs from 'fs';
import * as path from 'path';

async function verify() {
    const testFile = path.resolve(__dirname, '../tests/debug_call_test.ja');
    console.log(`Testing: ${testFile}`);
    const source = fs.readFileSync(testFile, 'utf-8');
    const program = parseJanus(source);

    const evaluator = new DebugEvaluator(program);
    evaluator.initialize();

    // No breakpoints - Step Over test

    console.log('--- Forward Execution (Step-In expected) ---');
    let steps = 0;
    while (!evaluator.getExecutionState().isStopped && steps < 100) {
        const state = evaluator.getExecutionState();
        if (state.currentLine === 16) break; // End of file (approx)

        evaluator.step(StepMode.StepOver, DirectionEnum.Forward);
        const nextState = evaluator.getExecutionState();
        const x = evaluator.getVariable('x');
        const y = evaluator.getVariable('y');
        console.log(`Step ${steps}: Line ${nextState.currentLine} [${nextState.direction === DirectionEnum.Forward ? 'F' : 'B'}] x=${x?.value}, y=${y?.value}`);

        // Stop if we hit line 15 (show)
        if (nextState.currentLine === 15) {
            console.log("Reached line 15. Stopping forward.");
            break;
        }
        steps++;
    }

    console.log('--- Backward Execution ---');
    steps = 0;
    while (!evaluator.getExecutionState().isStopped && steps < 100) {
        evaluator.step(StepMode.StepOver, DirectionEnum.Backward);
        const state = evaluator.getExecutionState();
        const x = evaluator.getVariable('x');
        const y = evaluator.getVariable('y');

        // Log direction explicitly
        const val = evaluator.getVariable('val');
        const a = evaluator.getVariable('a');
        const b = evaluator.getVariable('b');
        const dirStr = state.direction === DirectionEnum.Forward ? 'Forward' : 'Backward';
        const contextInfo = state.currentLine === 0 ? 'END' : '';
        console.log(`BackStep ${steps}: Line ${state.currentLine} [${dirStr}] x=${x?.value}, y=${y?.value}, Proc=${state.currentProcedure} ${contextInfo}`);
        steps++;
    }
}

verify().catch(e => console.error(e));
