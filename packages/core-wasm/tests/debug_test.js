const fs = require('fs');
const path = require('path');
const wasmModule = require('../pkg/janus_core_wasm.js');

const source = `procedure main()
    int a
    a += 10
    a += 20
    show(a)
    local int b = 5
        b += a
        show(b)
    delocal int b = 35
`;

console.log('=== DebugEvaluator Test ===');

try {
    const debugger_ = wasmModule.DebugEvaluator.new(source);
    console.log('Debugger initialized.');

    // Set Breakpoint at line 6 (local int b = 5)
    // Note: Line numbers depend on parser. Assuming 1-based.
    // Lines:
    // 1: procedure
    // 2: int a
    // 3: a += 10
    // 4: a += 20
    // 5: show(a)
    // 6: local int b = 5
    // 7:     b += a
    // 8:     show(b)
    // 9: delocal int b = 35

    debugger_.set_breakpoint(6);
    console.log('Breakpoint set at line 6.');

    console.log('Running until breakpoint...');
    // We expect it to stop at line 6. 
    // Wait, "loop until STOPPED or PAUSED".

    let status = 'RUNNING';
    let steps = 0;
    while (status !== 'STOPPED' && status !== 'PAUSED') {
        steps++;
        status = debugger_.step('stepIn', 'forward');
        console.log(`Step ${steps}: Status=${status}`);
        if (steps > 20) {
            console.log("Forced break (runaway?)");
            break;
        }
    }

    if (status === 'PAUSED') {
        console.log('Paused at breakpoint correctly!');
        console.log(`Store:\n${debugger_.get_store_dump()}`);
    } else {
        console.log('Warning: Did not pause at breakpoint?');
    }

    console.log('Resuming...');
    status = 'RUNNING';
    while (status !== 'STOPPED') {
        status = debugger_.step('stepIn', 'forward');
        // console.log(`Step... Status: ${status}`);
    }
    console.log('Execution finished.');
    console.log(`Final Output: ${debugger_.get_output_buffer()}`);

} catch (e) {
    console.error('Error:', e);
}
