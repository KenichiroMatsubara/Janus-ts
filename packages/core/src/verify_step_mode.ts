import { DebugEvaluator, StepMode } from './debug-evaluator';
import { DirectionEnum } from './evaluator';
import { parseJanus } from './parser';
import * as fs from 'fs';
import * as path from 'path';

function runTest() {
    // When compiled to dist, __dirname is packages/core/dist.
    // Tests are in packages/core/tests.
    const jaPath = path.join(__dirname, '../tests/step_mode.ja');
    const source = fs.readFileSync(jaPath, 'utf-8');
    const program = parseJanus(source);

    console.log('--- Step Over Test ---');
    const evaluatorOver = new DebugEvaluator(program);
    evaluatorOver.step(StepMode.StepOver, DirectionEnum.Forward); // step sub()
    let stateOver = evaluatorOver.getExecutionState();
    console.log(`Step 1 (Over): Line ${stateOver.currentLine}`);

    // Line 7 is "local b = 20". "sub()" is line 6.
    // If we StepOver sub(), we should be at line 7 (or next instruction).
    // sub() line is 6. Next is 7.

    console.log('--- Step In Test ---');
    const evaluatorIn = new DebugEvaluator(program);
    evaluatorIn.step(StepMode.StepIn, DirectionEnum.Forward); // step sub()
    let stateIn = evaluatorIn.getExecutionState();
    console.log(`Step 1 (In): Line ${stateIn.currentLine}`);

    // Inside sub(), first line is 2 "local a = 10".
}

runTest();
