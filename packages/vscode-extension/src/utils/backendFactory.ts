import * as vscode from 'vscode';
import { parseJanus as parseJanusTS, Evaluator as EvaluatorTS } from '@janus-ts/core';
import { parse as parseWasm, run as runWasm } from 'janus-core-wasm';

export type Backend = 'typescript' | 'wasm';

export function getBackend(): Backend {
    const config = vscode.workspace.getConfiguration('janus');
    return config.get<string>('debugger.backend', 'typescript') as Backend;
}

export function parseSource(source: string, backend?: Backend): any {
    const b = backend ?? getBackend();
    if (b === 'wasm') {
        // Wasm parse returns JSON string of AST
        const jsonStr = parseWasm(source);
        return JSON.parse(jsonStr);
    } else {
        return parseJanusTS(source);
    }
}

export function runSource(source: string, backend?: Backend): string {
    const b = backend ?? getBackend();
    if (b === 'wasm') {
        return runWasm(source);
    } else {
        const program = parseJanusTS(source);
        const evaluator = new EvaluatorTS(program);
        evaluator.runProgram();
        return evaluator.printStore();
    }
}
