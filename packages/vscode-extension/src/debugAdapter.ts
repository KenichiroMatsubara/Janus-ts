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

            this._debugSession = new JanusDebugSession(programPath);
            await this._debugSession.start();

            this.sendResponse(response);

            if (stopOnEntry) {
                this.sendEvent(new StoppedEvent('entry', JanusDebugAdapter.THREAD_ID));
            } else {
                this._debugSession.continue();
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.sendErrorResponse(response, { id: 1001, format: `Error: ${message}` });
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
        
        console.log('=== setBreakPointsRequest ===');
        console.log('Requested file:', requestedFilePath);
        console.log('Debugging file:', debuggingFilePath);
        console.log('Requested lines:', clientLines);
        
        // 現在デバッグ中のファイルと一致するかチェック（大文字小文字を無視）
        const isCurrentFile = !!(requestedFilePath && debuggingFilePath && 
            path.resolve(requestedFilePath).toLowerCase() === path.resolve(debuggingFilePath).toLowerCase());
        
        console.log('Is current file:', isCurrentFile);
        console.log('Resolved requested:', requestedFilePath ? path.resolve(requestedFilePath) : 'null');
        console.log('Resolved debugging:', debuggingFilePath ? path.resolve(debuggingFilePath) : 'null');

        // 現在のファイルのブレークポイントのみを設定
        const breakpoints: Breakpoint[] = clientLines.map(line => {
            if (isCurrentFile) {
                console.log('Setting breakpoint at line:', line);
                this._debugSession!.setBreakpoint(line);
            } else {
                console.log('Ignoring breakpoint at line:', line, '(not current file)');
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
            stackFrames.push(new StackFrame(0, state.procedure, source, state.line, 0));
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

        const scopeName = this._variableHandles.get(args.variablesReference);
        const state = this._debugSession.getExecutionState();

        if (state && scopeName) {
            const vars = scopeName === 'local' ? state.variables.local : state.variables.global;
            
            for (const [name, value] of Object.entries(vars)) {
                variables.push({
                    name: name,
                    value: Array.isArray(value) ? `[${value.join(', ')}]` : String(value),
                    variablesReference: 0
                });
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
        
        if (result.stopped) {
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
        if (!this._debugSession) {
            this.sendResponse(response);
            return;
        }

        const result = this._debugSession.stepForward();
        
        if (result.terminated) {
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
            
            if (result.terminated) {
                this.outputFinalState();
                this.sendEvent(new TerminatedEvent());
            } else {
                this.sendEvent(new StoppedEvent('step', JanusDebugAdapter.THREAD_ID));
            }

            this.sendResponse(response);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.sendErrorResponse(response, { id: 1004, format: `Step back error: ${message}` });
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
            
            if (result.stopped) {
                this.sendEvent(new StoppedEvent(result.reason || 'breakpoint', JanusDebugAdapter.THREAD_ID));
            } else if (result.terminated) {
                this.outputFinalState();
                this.sendEvent(new TerminatedEvent());
            }

            response.body = { allThreadsContinued: false };
            this.sendResponse(response);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.sendErrorResponse(response, { id: 1005, format: `Reverse continue error: ${message}` });
        }
    }

    protected stepInRequest(
        response: DebugProtocol.StepInResponse,
        args: DebugProtocol.StepInArguments
    ): void {
        // Janusには関数呼び出しがないため、Step Inは通常のステップと同じ
        this.nextRequest(response, args);
    }

    protected stepOutRequest(
        response: DebugProtocol.StepOutResponse,
        args: DebugProtocol.StepOutArguments
    ): void {
        // Janusには関数呼び出しがないため、Step Outは通常のステップと同じ
        this.nextRequest(response, args);
    }

    protected evaluateRequest(
        response: DebugProtocol.EvaluateResponse,
        args: DebugProtocol.EvaluateArguments
    ): void {
        if (!this._debugSession) {
            this.sendErrorResponse(response, { id: 1002, format: 'No session' });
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
