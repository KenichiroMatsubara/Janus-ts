import * as vscode from 'vscode';
import {
    LoggingDebugSession,
    InitializedEvent,
    TerminatedEvent,
    StoppedEvent,
    OutputEvent,
    Thread,
    StackFrame,
    Scope,
    Source,
    Handles,
    Breakpoint
} from '@vscode/debugadapter';
import { DebugProtocol } from '@vscode/debugprotocol';
import { JanusDebugSession } from './debugSession';
import * as path from 'path';

/**
 * エラーコード定義
 */
const enum ErrorCode {
    LAUNCH_ERROR = 1001,
    NO_SESSION = 1002,
    EVAL_ERROR = 1003,
    STEP_BACK_ERROR = 1004,
    REVERSE_CONTINUE_ERROR = 1005
}

/**
 * 変数値をデバッガ表示用にフォーマット
 */
function formatVariableValue(value: bigint | bigint[]): string {
    return Array.isArray(value) ? `[${value.join(', ')}]` : String(value);
}

export class JanusDebugAdapterDescriptorFactory implements vscode.DebugAdapterDescriptorFactory {
    createDebugAdapterDescriptor(
        session: vscode.DebugSession,
        executable: vscode.DebugAdapterExecutable | undefined
    ): vscode.ProviderResult<vscode.DebugAdapterDescriptor> {
        return new vscode.DebugAdapterInlineImplementation(new JanusDebugAdapter());
    }
}

export class JanusDebugAdapter extends LoggingDebugSession {
    private static THREAD_ID = 1;
    private _debugSession: JanusDebugSession | null = null;
    private _variableHandles = new Handles<string>();

    public constructor() {
        super();
        this.setDebuggerLinesStartAt1(true);
        this.setDebuggerColumnsStartAt1(false);
    }

    private outputFinalState(): void {
        if (!this._debugSession) return;
        const finalState = this._debugSession.getFinalState();
        if (finalState) {
            this.sendEvent(new OutputEvent(`\n=== Program Execution Completed ===\n${finalState}\n`, 'console'));
        }
    }

    protected initializeRequest(
        response: DebugProtocol.InitializeResponse,
        args: DebugProtocol.InitializeRequestArguments
    ): void {
        response.body = response.body || {};
        response.body.supportsConfigurationDoneRequest = true;
        response.body.supportsEvaluateForHovers = true;
        response.body.supportsTerminateRequest = true;
        response.body.supportsStepBack = true;
        (response.body as any).supportsStepIn = true;
        (response.body as any).supportsStepOut = true;
        (response.body as any).supportsPauseRequest = true;

        this.sendResponse(response);
        this.sendEvent(new InitializedEvent());
    }

    protected configurationDoneRequest(
        response: DebugProtocol.ConfigurationDoneResponse,
        args: DebugProtocol.ConfigurationDoneArguments
    ): void {
        super.configurationDoneRequest(response, args);
        // super already sends the response, no need to send again
    }

    protected async launchRequest(
        response: DebugProtocol.LaunchResponse,
        args: any
    ): Promise<void> {
        try {
            const programPath = args.program;
            const stopOnEntry = args.stopOnEntry !== false;

            // ユーザー設定からバックエンド情報を取得
            const config = vscode.workspace.getConfiguration('janus');
            const backend = config.get<string>('debugger.backend', 'typescript');

            this._debugSession = new JanusDebugSession(
                programPath,
                backend as 'typescript' | 'wasm'
            );
            await this._debugSession.start();

            this.sendResponse(response);

            if (stopOnEntry) {
                this.sendEvent(new StoppedEvent('entry', JanusDebugAdapter.THREAD_ID));
            } else {
                this._debugSession.continue();
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.sendErrorResponse(response, { id: ErrorCode.LAUNCH_ERROR, format: `Error: ${message}` });
        }
    }

    protected setBreakPointsRequest(
        response: DebugProtocol.SetBreakpointsResponse,
        args: DebugProtocol.SetBreakpointsArguments
    ): void {
        if (!this._debugSession) {
            response.body = { breakpoints: [] };
            this.sendResponse(response);
            return;
        }

        const clientLines = args.lines || [];
        const requestedFilePath = args.source?.path;
        const debuggingFilePath = this._debugSession.getProgramPath();

        // 現在デバッグ中のファイルと一致するかチェック（大文字小文字を無視）
        const isCurrentFile = !!(requestedFilePath && debuggingFilePath &&
            path.resolve(requestedFilePath).toLowerCase() === path.resolve(debuggingFilePath).toLowerCase());

        // 現在のファイルのブレークポイントの場合、一度クリアしてから再設定
        if (isCurrentFile) {
            this._debugSession.clearBreakpoints();
        }

        // 現在のファイルのブレークポイントのみを設定
        const breakpoints: Breakpoint[] = clientLines.map(line => {
            if (isCurrentFile) {
                this._debugSession!.setBreakpoint(line);
            }
            return new Breakpoint(isCurrentFile, line);
        });

        response.body = { breakpoints: breakpoints };
        this.sendResponse(response);
    }

    protected threadsRequest(response: DebugProtocol.ThreadsResponse): void {
        response.body = { threads: [new Thread(JanusDebugAdapter.THREAD_ID, 'main')] };
        this.sendResponse(response);
    }

    protected stackTraceRequest(
        response: DebugProtocol.StackTraceResponse,
        args: DebugProtocol.StackTraceArguments
    ): void {
        if (!this._debugSession) {
            response.body = { stackFrames: [], totalFrames: 0 };
            this.sendResponse(response);
            return;
        }

        const state = this._debugSession.getExecutionState();
        const stackFrames: StackFrame[] = [];

        if (state) {
            const source = new Source(
                path.basename(this._debugSession.getProgramPath()),
                this._debugSession.getProgramPath()
            );

            // 現在のフレーム（最上位）
            stackFrames.push(new StackFrame(
                0,
                state.procedure,
                source,
                state.line,
                0
            ));

            // コールスタックの残りのフレーム
            if (state.callStack && state.callStack.length > 0) {
                for (let i = 0; i < state.callStack.length; i++) {
                    const frame = state.callStack[i];
                    stackFrames.push(new StackFrame(
                        i + 1,
                        frame.procedure,
                        source,
                        frame.line,
                        0
                    ));
                }
            }
        }

        response.body = { stackFrames: stackFrames, totalFrames: stackFrames.length };
        this.sendResponse(response);
    }

    protected scopesRequest(
        response: DebugProtocol.ScopesResponse,
        args: DebugProtocol.ScopesArguments
    ): void {
        const scopes: Scope[] = [
            new Scope('Local', this._variableHandles.create('local'), false),
            new Scope('Global', this._variableHandles.create('global'), true)
        ];
        response.body = { scopes: scopes };
        this.sendResponse(response);
    }

    protected variablesRequest(
        response: DebugProtocol.VariablesResponse,
        args: DebugProtocol.VariablesArguments
    ): void {
        const variables: DebugProtocol.Variable[] = [];

        if (!this._debugSession) {
            response.body = { variables: variables };
            this.sendResponse(response);
            return;
        }

        const ref = this._variableHandles.get(args.variablesReference);
        const state = this._debugSession.getExecutionState();

        if (state && ref) {
            // スコープ名の場合（'local' または 'global'）
            if (ref === 'local' || ref === 'global') {
                const vars = ref === 'local' ? state.variables.local : state.variables.global;

                for (const [name, value] of Object.entries(vars)) {
                    if (Array.isArray(value)) {
                        // 配列の場合は展開可能にする
                        variables.push({
                            name: name,
                            value: `Array(${value.length})`,
                            variablesReference: this._variableHandles.create(`${ref}.${name}`),
                            indexedVariables: value.length
                        });
                    } else {
                        // 単純な値の場合
                        variables.push({
                            name: name,
                            value: String(value),
                            variablesReference: 0
                        });
                    }
                }
            } else {
                // 配列要素の展開（'local.arr' や 'global.matrix' など）
                const parts = ref.split('.');
                const scopeName = parts[0] as 'local' | 'global';
                const varName = parts[1];

                const vars = scopeName === 'local' ? state.variables.local : state.variables.global;
                const arrayValue = vars[varName];

                if (Array.isArray(arrayValue)) {
                    arrayValue.forEach((element, index) => {
                        variables.push({
                            name: `[${index}]`,
                            value: String(element),
                            variablesReference: 0
                        });
                    });
                }
            }
        }

        response.body = { variables: variables };
        this.sendResponse(response);
    }

    protected continueRequest(
        response: DebugProtocol.ContinueResponse,
        args: DebugProtocol.ContinueArguments
    ): void {
        if (!this._debugSession) {
            this.sendResponse(response);
            return;
        }

        const result = this._debugSession.continue();

        if (result.assertionFailed) {
            // アサーション失敗メッセージを出力
            this.sendEvent(new OutputEvent(
                `\n❌ アサーション失敗 (行 ${result.assertionLine}): ${result.assertionMessage}\n`,
                'stderr'
            ));
            this.sendEvent(new StoppedEvent('exception', JanusDebugAdapter.THREAD_ID, result.assertionMessage));
        } else if (result.stopped) {
            this.sendEvent(new StoppedEvent(result.reason || 'breakpoint', JanusDebugAdapter.THREAD_ID));
        } else if (result.terminated) {
            this.outputFinalState();
            this.sendEvent(new TerminatedEvent());
        }

        response.body = { allThreadsContinued: true };
        this.sendResponse(response);
    }

    protected nextRequest(
        response: DebugProtocol.NextResponse,
        args: DebugProtocol.NextArguments
    ): void {
        if (this._debugSession) {
            this._debugSession.logger.log('[Adapter] nextRequest() 呼び出し');
        }
        if (!this._debugSession) {
            this.sendResponse(response);
            return;
        }

        const result = this._debugSession.stepForward();
        this._debugSession.logger.log('[Adapter] stepForward() の結果:', result);

        if (result.assertionFailed) {
            this._debugSession.logger.log('[Adapter] ❌ アサーション失敗を検出 - 例外イベント送信');
            // アサーション失敗メッセージを出力
            this.sendEvent(new OutputEvent(
                `\n❌ アサーション失敗 (行 ${result.assertionLine}): ${result.assertionMessage}\n`,
                'stderr'
            ));
            this.sendEvent(new StoppedEvent('exception', JanusDebugAdapter.THREAD_ID, result.assertionMessage));
        } else if (result.terminated) {
            this.outputFinalState();
            this.sendEvent(new TerminatedEvent());
        } else {
            this.sendEvent(new StoppedEvent('step', JanusDebugAdapter.THREAD_ID));
        }

        this.sendResponse(response);
    }

    protected stepBackRequest(
        response: DebugProtocol.StepBackResponse,
        args: DebugProtocol.StepBackArguments
    ): void {
        if (!this._debugSession) {
            this.sendResponse(response);
            return;
        }

        try {
            const result = this._debugSession.stepBackward();

            if (result.assertionFailed) {
                // アサーション失敗メッセージを出力
                this.sendEvent(new OutputEvent(
                    `\n❌ アサーション失敗 (行 ${result.assertionLine}): ${result.assertionMessage}\n`,
                    'stderr'
                ));
                this.sendEvent(new StoppedEvent('exception', JanusDebugAdapter.THREAD_ID, result.assertionMessage));
            } else if (result.terminated) {
                this.outputFinalState();
                this.sendEvent(new TerminatedEvent());
            } else {
                this.sendEvent(new StoppedEvent('step', JanusDebugAdapter.THREAD_ID));
            }

            this.sendResponse(response);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.sendErrorResponse(response, { id: ErrorCode.REVERSE_CONTINUE_ERROR, format: `Error: ${message}` });
        }
    }

    protected reverseContinueRequest(
        response: DebugProtocol.ReverseContinueResponse,
        args: DebugProtocol.ReverseContinueArguments
    ): void {
        if (!this._debugSession) {
            this.sendResponse(response);
            return;
        }

        try {
            const result = this._debugSession.reverseContinue();

            if (result.assertionFailed) {
                // アサーション失敗メッセージを出力
                this.sendEvent(new OutputEvent(
                    `\n❌ アサーション失敗 (行 ${result.assertionLine}): ${result.assertionMessage}\n`,
                    'stderr'
                ));
                this.sendEvent(new StoppedEvent('exception', JanusDebugAdapter.THREAD_ID, result.assertionMessage));
            } else if (result.stopped) {
                this.sendEvent(new StoppedEvent(result.reason || 'breakpoint', JanusDebugAdapter.THREAD_ID));
            } else if (result.terminated) {
                this.outputFinalState();
                this.sendEvent(new TerminatedEvent());
            }

            response.body = { allThreadsContinued: false };
            this.sendResponse(response);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.sendErrorResponse(response, { id: ErrorCode.STEP_BACK_ERROR, format: `Error: ${message}` });
        }
    }

    protected stepInRequest(
        response: DebugProtocol.StepInResponse,
        args: DebugProtocol.StepInArguments
    ): void {
        if (!this._debugSession) {
            this.sendResponse(response);
            return;
        }

        // Step In: プロシージャ呼び出しがあれば中に入る、なければ通常のステップ
        const result = this._debugSession.stepIn();

        if (result.assertionFailed) {
            // アサーション失敗メッセージを出力
            this.sendEvent(new OutputEvent(
                `\n❌ アサーション失敗 (行 ${result.assertionLine}): ${result.assertionMessage}\n`,
                'stderr'
            ));
            this.sendEvent(new StoppedEvent('exception', JanusDebugAdapter.THREAD_ID, result.assertionMessage));
        } else if (result.stopped) {
            this.sendEvent(new StoppedEvent(result.reason || 'step', JanusDebugAdapter.THREAD_ID));
        } else if (result.terminated) {
            this.outputFinalState();
            this.sendEvent(new TerminatedEvent());
        }

        this.sendResponse(response);
    }

    protected stepOutRequest(
        response: DebugProtocol.StepOutResponse,
        args: DebugProtocol.StepOutArguments
    ): void {
        if (!this._debugSession) {
            this.sendResponse(response);
            return;
        }

        // Step Out: 現在のプロシージャから抜けるまで実行
        const result = this._debugSession.stepOut();

        if (result.assertionFailed) {
            // アサーション失敗メッセージを出力
            this.sendEvent(new OutputEvent(
                `\n❌ アサーション失敗 (行 ${result.assertionLine}): ${result.assertionMessage}\n`,
                'stderr'
            ));
            this.sendEvent(new StoppedEvent('exception', JanusDebugAdapter.THREAD_ID, result.assertionMessage));
        } else if (result.stopped) {
            this.sendEvent(new StoppedEvent(result.reason || 'step', JanusDebugAdapter.THREAD_ID));
        } else if (result.terminated) {
            this.outputFinalState();
            this.sendEvent(new TerminatedEvent());
        }

        this.sendResponse(response);
    }

    protected pauseRequest(
        response: DebugProtocol.PauseResponse,
        args: DebugProtocol.PauseArguments
    ): void {
        if (!this._debugSession) {
            this.sendResponse(response);
            return;
        }

        // Pause: Continue実行中に一時停止をリクエスト
        this._debugSession.pause();

        // 次のステップで停止イベントが送られる
        this.sendResponse(response);
    }

    protected evaluateRequest(
        response: DebugProtocol.EvaluateResponse,
        args: DebugProtocol.EvaluateArguments
    ): void {
        if (!this._debugSession) {
            this.sendErrorResponse(response, { id: ErrorCode.NO_SESSION, format: 'No session' });
            return;
        }

        try {
            const value = this._debugSession.evaluateExpression(args.expression);
            response.body = { result: String(value), variablesReference: 0 };
            this.sendResponse(response);
        } catch (error) {
            this.sendErrorResponse(response, { id: 1003, format: 'Eval error' });
        }
    }

    protected terminateRequest(
        response: DebugProtocol.TerminateResponse,
        args: DebugProtocol.TerminateArguments
    ): void {
        if (this._debugSession) {
            this._debugSession.terminate();
        }
        this.sendEvent(new TerminatedEvent());
        this.sendResponse(response);
    }

    protected disconnectRequest(
        response: DebugProtocol.DisconnectResponse,
        args: DebugProtocol.DisconnectArguments
    ): void {
        if (this._debugSession) {
            this._debugSession.terminate();
        }
        this.sendResponse(response);
    }
}
