import { readFileSync } from 'fs';
import * as path from 'path';
import { parseJanus, Program } from '@janus-ts/core';
import { DebugEvaluator, Logger, StepMode, DirectionEnum } from '@janus-ts/core';
import { WasmDebugAdapter } from './WasmDebugAdapter';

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
    assertionFailed?: boolean;
    assertionMessage?: string;
    assertionLine?: number;
}

export class JanusDebugSession {
    private _programPath: string;
    private _program: Program | null = null;
    private _evaluator: DebugEvaluator | WasmDebugAdapter | null = null;
    private _isRunning = false;
    private _logger: Logger;
    private _backend: 'typescript' | 'wasm';

    constructor(programPath: string, backend: 'typescript' | 'wasm' = 'typescript') {
        this._programPath = programPath;
        this._backend = backend;
        const projectRoot = this.findProjectRoot(path.dirname(programPath));
        const logDir = path.join(projectRoot, 'logs');
        this._logger = new Logger(logDir);
    }

    private findProjectRoot(currentDir: string): string {
        if (currentDir === path.parse(currentDir).root) {
            return path.dirname(this._programPath);
        }
        if (require('fs').existsSync(path.join(currentDir, '.git'))) {
            return currentDir;
        }
        return this.findProjectRoot(path.dirname(currentDir));
    }

    public get logger(): Logger {
        return this._logger;
    }

    async start(): Promise<void> {
        this._logger.log('='.repeat(80));
        this._logger.log('🔧 デバッグセッション開始');
        this._logger.log('📁 実行ファイル:', this._programPath);
        this._logger.log('⚙️ バックエンド:', this._backend);
        this._logger.log('='.repeat(80));

        try {
            const source = readFileSync(this._programPath, 'utf-8');
            this._logger.log('📄 ファイル内容:');
            this._logger.log('---');
            this._logger.log(source);
            this._logger.log('---');

            this._program = parseJanus(source);

            if (this._backend === 'wasm') {
                this._logger.log('🚀 Wasmバッ​​クエンドを初期化中...');
                const adapter = new WasmDebugAdapter(this._program, this._logger, source);
                adapter.initialize();
                this._evaluator = adapter;
            } else {
                this._logger.log('🚀 TypeScriptバックエンドを初期化中...');
                this._evaluator = new DebugEvaluator(this._program, this._logger);
                this._evaluator.initialize();
            }

            this._isRunning = true;

            this._logger.log('✅ デバッグセッション準備完了');
            this._logger.log('='.repeat(80));
        } catch (error) {
            this._logger.log('❌ デバッグセッション開始エラー:', error);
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
        const state = this._evaluator.step(StepMode.StepOver, DirectionEnum.Forward);

        // アサーション失敗チェック
        const assertionInfo = this._evaluator.getAssertionFailureInfo();
        if (assertionInfo) {
            this._logger.log('[VSCode] ❌ アサーション失敗を検出!');
            const result = {
                stopped: true,
                terminated: false,  // 失敗したが終了ではない
                reason: 'assertion failed',
                assertionFailed: true,
                assertionMessage: assertionInfo.message,
                assertionLine: assertionInfo.line
            };
            return result;
        }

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
        const state = this._evaluator.step(StepMode.StepOver, DirectionEnum.Backward);

        // アサーション失敗チェック
        const assertionInfo = this._evaluator.getAssertionFailureInfo();
        if (assertionInfo) {
            return {
                stopped: true,
                terminated: false,  // 失敗したが終了ではない
                reason: 'assertion failed',
                assertionFailed: true,
                assertionMessage: assertionInfo.message,
                assertionLine: assertionInfo.line
            };
        }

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

        // アサーション失敗チェック
        const assertionInfo = this._evaluator.getAssertionFailureInfo();
        if (assertionInfo) {
            return {
                stopped: true,
                terminated: false,  // 失敗したが終了ではない
                reason: 'assertion failed',
                assertionFailed: true,
                assertionMessage: assertionInfo.message,
                assertionLine: assertionInfo.line
            };
        }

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

        // アサーション失敗チェック
        const assertionInfo = this._evaluator.getAssertionFailureInfo();
        if (assertionInfo) {
            return {
                stopped: true,
                terminated: false,  // 失敗したが終了ではない
                reason: 'assertion failed',
                assertionFailed: true,
                assertionMessage: assertionInfo.message,
                assertionLine: assertionInfo.line
            };
        }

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

        // アサーション失敗チェック
        const assertionInfo = this._evaluator.getAssertionFailureInfo();
        if (assertionInfo) {
            return {
                stopped: true,
                terminated: false,  // 失敗したが終了ではない
                reason: 'assertion failed',
                assertionFailed: true,
                assertionMessage: assertionInfo.message,
                assertionLine: assertionInfo.line
            };
        }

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

        // アサーション失敗チェック
        const assertionInfo = this._evaluator.getAssertionFailureInfo();
        if (assertionInfo) {
            return {
                stopped: true,
                terminated: false,  // 失敗したが終了ではない
                reason: 'assertion failed',
                assertionFailed: true,
                assertionMessage: assertionInfo.message,
                assertionLine: assertionInfo.line
            };
        }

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

        // ローカル変数を取得（全てのローカルスコープから収集）
        if (state.scopes.length > 0) {
            // 全てのスコープから変数を収集（グローバル変数はglobalStoreに格納されている）
            for (let i = 0; i < state.scopes.length; i++) {
                const scope = state.scopes[i];
                scope.variables.forEach((sv, name) => {
                    localVars[name] = sv.value;
                });
            }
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

        // 強制終了時に評価器の stopExecution を呼ぶ
        if (this._evaluator) {
            this._evaluator.stopExecution();
        }

        this._evaluator = null;
        this._program = null;
    }

    getFinalState(): string {
        if (!this._evaluator) return '';
        return this._evaluator.printStore();
    }
}
