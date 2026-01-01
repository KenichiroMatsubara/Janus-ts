import {
    DebugEvaluator as WasmEvaluator
} from 'janus-core-wasm';
import {
    DebugExecutionState,
    DirectionEnum,
    StepMode,
    VarTypeInfo,
    AssertionFailureInfo
} from '@janus-ts/core';
import { Program } from '@janus-ts/core';
import { Logger } from '@janus-ts/core';

/**
 * Adapter to bridge Wasm DebugEvaluator to TypeScript DebugEvaluator interface.
 */
export class WasmDebugAdapter {
    private _wasmEvaluator: WasmEvaluator;
    private _logger: Logger;
    private _program: Program;
    private _currentState: DebugExecutionState;

    constructor(program: Program, logger: Logger, source: string) {
        this._program = program;
        this._logger = logger;
        // Instantiate Wasm Evaluator
        this._wasmEvaluator = WasmEvaluator.new(source);

        // Initial state stub
        this._currentState = this._createEmptyState();
    }

    initialize(): void {
        // Must cast to any because TS definition might be missing initialize/get_execution_state methods
        // if they are not properly generated in d.ts
        if (typeof (this._wasmEvaluator as any).initialize === 'function') {
            (this._wasmEvaluator as any).initialize();
        }
        this._syncState();
    }

    setBreakpoint(line: number): void {
        this._wasmEvaluator.set_breakpoint(line);
    }

    clearAllBreakpoints(): void {
        this._logger.log('Warning: clearAllBreakpoints not implemented in Wasm adapter.');
    }

    step(mode: StepMode, direction: DirectionEnum): DebugExecutionState {
        // Wasm step() returns ExecutionStateView directly
        const wasmState = this._wasmEvaluator.step(mode, direction);
        this._syncStateFromWasmState(wasmState);
        this._logStepInfo(direction);
        return this._currentState;
    }

    stepInDebug(): DebugExecutionState {
        return this.step(StepMode.StepIn, DirectionEnum.Forward);
    }

    stepOutDebug(): DebugExecutionState {
        return this.step(StepMode.StepOut, DirectionEnum.Forward);
    }

    continueExecution(): DebugExecutionState {
        let wasmState: any;
        do {
            wasmState = this._wasmEvaluator.step(StepMode.StepOver, DirectionEnum.Forward);
        } while (!wasmState.is_stopped && !wasmState.is_paused);

        this._syncStateFromWasmState(wasmState);
        return this._currentState;
    }

    reverseContinue(): DebugExecutionState {
        let wasmState: any;
        do {
            wasmState = this._wasmEvaluator.step(StepMode.StepOver, DirectionEnum.Backward);
        } while (!wasmState.is_stopped && !wasmState.is_paused);

        this._syncStateFromWasmState(wasmState);
        return this._currentState;
    }

    requestPause(): void {
        // Not implemented
    }

    stopExecution(): void {
        this._wasmEvaluator.free();
    }

    getExecutionState(): DebugExecutionState {
        return this._currentState;
    }

    getVariable(name: string): any {
        // Start from local scopes
        if (this._currentState.scopes.length > 0) {
            for (const scope of this._currentState.scopes) {
                if (scope.variables.has(name)) {
                    return scope.variables.get(name);
                }
            }
        }
        // Global
        if (this._currentState.globalStore.has(name)) {
            return { value: this._currentState.globalStore.get(name) };
        }
        return undefined;
    }

    printStore(): string {
        return this._wasmEvaluator.get_store_dump();
    }

    getAssertionFailureInfo(): AssertionFailureInfo | undefined {
        return undefined;
    }

    private _syncStateFromWasmState(wasmState: any) {
        // Convert Wasm ExecutionStateView to TS DebugExecutionState
        const globalStore = new Map<string, bigint | bigint[]>();
        for (const v of wasmState.global_store || []) {
            globalStore.set(v.name, this._parseValue(v.value));
        }

        const scopes = (wasmState.scopes || []).map((s: any, idx: number) => ({
            depth: s.depth,
            variables: new Map(
                s.variables.map((v: any) => [v.name, { value: this._parseValue(v.value), type: "Unknown" }])
            )
        }));

        this._currentState = {
            currentLine: wasmState.current_line,
            currentProcedure: wasmState.current_procedure,
            currentStmtIndex: wasmState.current_stmt_index,
            direction: wasmState.direction === 0 ? DirectionEnum.Forward : DirectionEnum.Backward,
            isStopped: wasmState.is_stopped,
            isPaused: wasmState.is_paused,
            globalStore: globalStore,
            scopes: scopes,
            callStack: (wasmState.call_stack || []).map((c: any) => ({
                procedure: c.procedure,
                line: c.line
            }))
        };
    }

    private _parseValue(valueStr: string): bigint | bigint[] {
        // Parse value string from Rust format
        if (valueStr.startsWith('[') && valueStr.endsWith(']')) {
            // Array format from Display: [1, 2, 3]
            const content = valueStr.substring(1, valueStr.length - 1);
            if (content.trim() === '') return [];
            return content.split(',').map(s => BigInt(s.trim()));
        } else if (valueStr.startsWith('<') && valueStr.endsWith(']')) {
            // Stack format: <1, 2]
            const content = valueStr.substring(1, valueStr.length - 1);
            if (content.trim() === '') return [];
            return content.split(',').map(s => BigInt(s.trim()));
        } else if (valueStr === 'nil') {
            return [];
        } else {
            try {
                return BigInt(valueStr);
            } catch {
                return BigInt(0);
            }
        }
    }

    private _createEmptyState(): DebugExecutionState {
        return {
            currentLine: 0,
            currentProcedure: "main",
            currentStmtIndex: 0,
            direction: DirectionEnum.Forward,
            isStopped: false,
            isPaused: false,
            globalStore: new Map(),
            scopes: [],
            callStack: []
        };
    }

    private _syncState() {
        // Initial sync - call step without moving to get initial state
        const wasmState = this._wasmEvaluator.step(StepMode.StepOver, DirectionEnum.Forward);
        this._syncStateFromWasmState(wasmState);
    }

    private _logStepInfo(direction: DirectionEnum): void {
        const state = this._currentState;
        const dirStr = direction === DirectionEnum.Forward ? 'Forward' : 'Backward';

        this._logger.log('--- Step Info ---');
        this._logger.log(`Pos: ${state.currentProcedure}:${state.currentLine} [${dirStr}]`);

        // Local variables
        if (state.scopes.length > 0) {
            this._logger.log('Local Variables:');
            for (let i = state.scopes.length - 1; i >= 0; i--) {
                const scope = state.scopes[i];
                this._logger.log(`  Scope level ${scope.depth}:`);
                scope.variables.forEach((v: any, name: string) => {
                    this._logger.log(`    ${name} = ${v.value}`);
                });
            }
        }

        // Global variables
        if (state.globalStore.size > 0) {
            this._logger.log('Global Variables:');
            state.globalStore.forEach((value: any, name: string) => {
                this._logger.log(`  ${name} = ${value}`);
            });
        }
        this._logger.log('-----------------');
    }
}
