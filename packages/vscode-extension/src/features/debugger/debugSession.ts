import { readFileSync } from 'fs';
import { parseJanus, DebugEvaluator, Program } from '@janus-ts/core';

export interface ExecutionState {
    line: number;
    procedure: string;
    variables: {
        local: Record<string, bigint | bigint[]>;
        global: Record<string, bigint | bigint[]>;
    };
    callStack: Array<{ procedure: string; line: number }>;
    terminated: boolean;
}

export interface StepResult {
    stopped: boolean;
    terminated: boolean;
    reason?: string;
}

export class JanusDebugSession {
    private _programPath: string;
    private _program: Program | null = null;
    private _evaluator: DebugEvaluator | null = null;
    private _isRunning = false;

    constructor(programPath: string) {
        this._programPath = programPath;
    }

    async start(): Promise<void> {
        try {
            const source = readFileSync(this._programPath, 'utf-8');
            this._program = parseJanus(source);
            this._evaluator = new DebugEvaluator(this._program);
            this._evaluator.initialize();
            this._isRunning = true;
        } catch (error) {
            throw error;
        }
    }

    setBreakpoint(line: number): void {
        if (this._evaluator) {
            this._evaluator.setBreakpoint(line);
        }
    }

    clearBreakpoints(): void {
        if (this._evaluator) {
            this._evaluator.clearAllBreakpoints();
        }
    }

    stepForward(): StepResult {
        if (!this._evaluator || !this._isRunning) {
            return { stopped: true, terminated: true };
        }
        const state = this._evaluator.stepForwardDebug();
        if (state.isStopped) {
            this._isRunning = false;
            return { stopped: false, terminated: true };
        }
        return { stopped: true, terminated: false, reason: state.isPaused ? 'breakpoint' : 'step' };
    }

    stepBackward(): StepResult {
        if (!this._evaluator || !this._isRunning) {
            return { stopped: true, terminated: true };
        }
        const state = this._evaluator.stepBackwardDebug();
        if (state.isStopped) {
            this._isRunning = false;
            return { stopped: false, terminated: true };
        }
        return { stopped: true, terminated: false, reason: state.isPaused ? 'breakpoint' : 'step' };
    }

    stepIn(): StepResult {
        if (!this._evaluator || !this._isRunning) {
            return { stopped: true, terminated: true };
        }
        // Step Inは常にプロシージャに入る（スマートステップインとは異なる）
        const state = this._evaluator.stepInDebug();
        if (state.isStopped) {
            this._isRunning = false;
            return { stopped: false, terminated: true };
        }
        return { stopped: true, terminated: false, reason: state.isPaused ? 'breakpoint' : 'step' };
    }

    stepOut(): StepResult {
        if (!this._evaluator || !this._isRunning) {
            return { stopped: true, terminated: true };
        }
        // 現在のプロシージャから抜けるまで実行
        const state = this._evaluator.stepOutDebug();
        if (state.isStopped) {
            this._isRunning = false;
            return { stopped: false, terminated: true };
        }
        return { stopped: true, terminated: false, reason: state.isPaused ? 'breakpoint' : 'step' };
    }

    continue(): StepResult {
        if (!this._evaluator || !this._isRunning) {
            return { stopped: true, terminated: true };
        }
        const state = this._evaluator.continueExecution();
        if (state.isStopped) {
            this._isRunning = false;
            return { stopped: false, terminated: true };
        }
        return { stopped: true, terminated: false, reason: state.isPaused ? 'breakpoint' : 'pause' };
    }

    reverseContinue(): StepResult {
        if (!this._evaluator || !this._isRunning) {
            return { stopped: true, terminated: true };
        }
        const state = this._evaluator.reverseContinue();
        if (state.isStopped) {
            this._isRunning = false;
            return { stopped: false, terminated: true };
        }
        return { stopped: true, terminated: false, reason: state.isPaused ? 'breakpoint' : 'pause' };
    }

    pause(): void {
        if (this._evaluator) {
            this._evaluator.requestPause();
        }
    }

    getExecutionState(): ExecutionState | null {
        if (!this._evaluator || !this._program) return null;
        const state = this._evaluator.getExecutionState();
        const localVars: Record<string, bigint | bigint[]> = {};
        const globalVars: Record<string, bigint | bigint[]> = {};
        
        // グローバル変数を取得
        state.globalStore.forEach((value, name) => { globalVars[name] = value; });
        
        // ローカル変数を取得（最も新しいスコープ = スタックのトップ）
        if (state.scopes.length > 1) {
            // scopes[0]はGlobal、scopes[1以降]がLocal
            // 最後のスコープ（現在のプロシージャのスコープ）を取得
            const currentLocalScope = state.scopes[state.scopes.length - 1];
            currentLocalScope.variables.forEach((sv, name) => { 
                localVars[name] = sv.value; 
            });
        }
        
        return {
            line: state.currentLine,
            procedure: state.currentProcedure,
            variables: { local: localVars, global: globalVars },
            callStack: state.callStack,
            terminated: state.isStopped
        };
    }

    evaluateExpression(expression: string): bigint | bigint[] | null {
        if (!this._evaluator) return null;
        const variable = this._evaluator.getVariable(expression);
        return variable ? variable.value : null;
    }

    getProgramPath(): string {
        return this._programPath;
    }

    terminate(): void {
        this._isRunning = false;
        this._evaluator = null;
        this._program = null;
    }

    getFinalState(): string {
        if (!this._evaluator) return '';
        return this._evaluator.printStore();
    }
}
