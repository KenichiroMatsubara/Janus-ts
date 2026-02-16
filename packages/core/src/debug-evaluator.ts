// ============================================================
// ステートレスデバッグ評価器
// 履歴なしで可逆実行を実現する、真の可逆プログラミングデバッガー
// ============================================================

import { Evaluator, EvaluatorState, Store, VarTypeInfo, DirectionEnum, Scope } from './evaluator';
import { Program, Stmt, Procedure, Expr, Lval } from './ast';
import { Logger } from './logger';

/**
 * ブレークポイント情報
 */
export interface BreakpointInfo {
    id: string;
    line: number;
    direction: 'forward' | 'backward' | 'both';
    enabled: boolean;
    hitCount?: number;
}

/**
 * アサーション失敗情報
 */
export interface AssertionFailureInfo {
    line: number;
    message: string;
    procedure: string;
    direction: DirectionEnum;
}

export enum StepMode {
    StepIn = 0,
    StepOver = 1,
    StepOut = 2
}

/**
 * 実行コンテキスト (プロシージャまたはブロックの実行状態)
 */
interface ExecutionContext {
    procedure: Procedure | null;  // プロシージャ (nullならmainまたはブロック)
    stmts: Stmt[];                // 実行する文のリスト
    currentIndex: number;         // 現在実行中の文のインデックス

    // プロシージャ呼び出し用
    args?: Expr[];
    savedParams?: Map<string, bigint | bigint[]>;

    // 制御構文用
    ifStatement?: any;            // if文の情報 (exit test評価用)
    thenBranchTaken?: boolean;    // thenブランチを通ったか
    localStatement?: any;         // local文の情報 (delocal検証用)
    fromStatement?: any;          // from文の情報 (ループ制御用)
    fromPhase?: 'do' | 'loop';    // from文のフェーズ

    // インデックス進行方向: 'forward' = i++, 'backward' = i--
    indexDirection?: 'forward' | 'backward';

    // 関数に入った時点の実行方向（方向変更時のクリーンアップ制御用）
    entryDirection?: 'forward' | 'backward';

    // 入場時の引数値（方向変更時の復元用）
    savedArgValues?: Map<string, bigint | bigint[]>;

    // 制御構造の終端行を追跡（loop、until、fi、delocalなど）
    pseudoLine?: number;          // 現在の疑似行番号
}

/**
 * 呼び出しスタックエントリ
 */
export interface CallStackEntry {
    procedure: string;
    line: number;
}

/**
 * デバッグ実行状態
 */
export interface DebugExecutionState {
    // 実行位置
    currentLine: number;
    currentProcedure: string;
    currentStmtIndex: number;

    // 実行状態
    direction: DirectionEnum;
    isStopped: boolean;
    isPaused: boolean;
    assertionFailed?: boolean;

    // 変数の状態
    globalStore: Map<string, bigint | bigint[]>;
    scopes: Array<{
        depth: number;
        variables: Map<string, { value: bigint | bigint[], type: VarTypeInfo }>;
    }>;

    // 呼び出しスタック
    callStack: CallStackEntry[];
}

/**
 * ブレークポイントマネージャー
 */
class BreakpointManager {
    private breakpoints: Map<number, BreakpointInfo> = new Map();
    private idCounter = 0;

    setBreakpoint(line: number, direction: 'forward' | 'backward' | 'both' = 'both'): BreakpointInfo {
        const existing = this.breakpoints.get(line);
        if (existing) {
            existing.direction = direction;
            existing.enabled = true;
            return existing;
        }

        const bp: BreakpointInfo = {
            id: `bp_${this.idCounter++}`,
            line,
            direction,
            enabled: true,
            hitCount: 0
        };
        this.breakpoints.set(line, bp);
        return bp;
    }

    removeBreakpoint(line: number): boolean {
        return this.breakpoints.delete(line);
    }

    clearAll(): void {
        this.breakpoints.clear();
    }

    list(): BreakpointInfo[] {
        return Array.from(this.breakpoints.values());
    }

    shouldBreak(line: number, direction: DirectionEnum): boolean {
        const bp = this.breakpoints.get(line);
        if (!bp || !bp.enabled) return false;

        if (bp.direction === 'both') return true;
        const dirStr = direction === DirectionEnum.Forward ? 'forward' : 'backward';
        return bp.direction === dirStr;
    }

    hasBreakpointInProcedure(proc: Procedure): boolean {
        return this.hasBreakpointInStatements(proc.body);
    }

    private hasBreakpointInStatements(stmts: Stmt[]): boolean {
        for (const stmt of stmts) {
            if (stmt.line && this.breakpoints.has(stmt.line)) {
                return true;
            }
            if (stmt.kind === 'if') {
                const ifStmt = stmt as any;
                if (this.hasBreakpointInStatements(ifStmt.thenBlock) ||
                    this.hasBreakpointInStatements(ifStmt.elseBlock)) {
                    return true;
                }
            } else if (stmt.kind === 'from') {
                const fromStmt = stmt as any;
                if (this.hasBreakpointInStatements(fromStmt.doBlock) ||
                    this.hasBreakpointInStatements(fromStmt.loopBlock)) {
                    return true;
                }
            } else if (stmt.kind === 'local') {
                const localStmt = stmt as any;
                if (this.hasBreakpointInStatements(localStmt.body)) {
                    return true;
                }
            }
        }
        return false;
    }
}

/**
 * ステートレスデバッグ評価器
 * 
 * 可逆プログラミング言語の本質：
 * - 履歴を保持せずに逆実行可能
 * - 現在の状態（変数値とプログラムカウンタ）のみで双方向実行
 * - アサーションは実行方向によらない不変条件
 */
export class DebugEvaluator extends Evaluator {
    private breakpointManager = new BreakpointManager();
    private executionContextStack: ExecutionContext[] = [];
    private initialized = false;
    private isStopped = false;
    private isPaused = false;
    private pauseRequested = false;

    // アサーション失敗情報
    private assertionFailed = false;
    private assertionFailureInfo: AssertionFailureInfo | null = null;

    private logger: Logger;

    constructor(program: Program, logger?: Logger) {
        super(program);
        this.logger = logger || new Logger();
    }

    private log(...args: any[]): void {
        const message = args.map(arg =>
            typeof arg === 'object' ? JSON.stringify(arg) : String(arg)
        ).join(' ');
        this.logger.log(message);
    }

    // ===== 初期化 =====

    initialize(): void {
        if (this.initialized) return;

        const program = this.getProgram();
        const mainProc = program.main;

        // グローバル変数の初期化
        const state = this.getState();
        for (const decl of mainProc.localVars) {
            if (decl.kind === 'int') {
                state.store.set(decl.name, 0n);
                state.varTypes.set(decl.name, 'int');
            } else if (decl.kind === 'array') {
                const size = typeof decl.size === 'bigint' ? decl.size : this.evalExprPublic(decl.size);
                const arr = new Array(Number(size)).fill(0n);
                if (decl.initial) {
                    if (decl.initial.length > Number(size)) {
                        throw new Error(`配列 ${decl.name} の初期化子がサイズを超えています`);
                    }
                    for (let i = 0; i < decl.initial.length; i++) {
                        arr[i] = decl.initial[i];
                    }
                }
                state.store.set(decl.name, arr);
                state.varTypes.set(decl.name, 'array');
            } else if (decl.kind === 'stack') {
                state.store.set(decl.name, []);
                state.varTypes.set(decl.name, 'stack');
            }
        }

        // メインコンテキストを作成
        const mainContext: ExecutionContext = {
            procedure: null,
            stmts: mainProc.body,
            currentIndex: 0
        };
        this.executionContextStack.push(mainContext);
        this.initialized = true;
        this.isStopped = false;
        this.isPaused = false;

    }

    // ===== ブレークポイント API =====

    setBreakpoint(line: number, direction?: 'forward' | 'backward' | 'both'): BreakpointInfo {
        return this.breakpointManager.setBreakpoint(line, direction || 'both');
    }

    removeBreakpoint(line: number): boolean {
        return this.breakpointManager.removeBreakpoint(line);
    }

    clearAllBreakpoints(): void {
        this.breakpointManager.clearAll();
    }

    listBreakpoints(): BreakpointInfo[] {
        return this.breakpointManager.list();
    }

    requestPause(): void {
        this.pauseRequested = true;
    }

    stopExecution(): void {
        this.isStopped = true;
        this.isPaused = false;
    }

    // ===== 順方向ステップ実行 =====

    /**
     * 1ステップ順方向に実行
     * 
     * 可逆プログラミングの原理：
     * - 各文は自然に順実行できる
     * - local文は新しいスコープを作成
     * - if文はentry testで分岐
     * - from文はentry testでループ開始判定
     */
    public step(mode: StepMode, direction: DirectionEnum): DebugExecutionState {
        if (!this.initialized) {
            this.initialize();
        }

        if (this.isStopped) {
            return this.getExecutionStateWithLog();
        }

        // アサーション失敗フラグをクリア
        if (this.assertionFailed) {
            this.assertionFailed = false;
            this.assertionFailureInfo = null;
        }

        this.isPaused = false;

        if (direction === DirectionEnum.Forward) {
            return this._stepForward(mode);
        } else {
            return this._stepBackward(mode);
        }
    }

    /**
     * 前方へのステップ実行 (内部用)
     */
    private _stepForward(stepMode: StepMode = StepMode.StepOver): DebugExecutionState {
        // 実行コンテキストスタックが空なら終了

        // 実行コンテキストスタックが空なら終了
        if (this.executionContextStack.length === 0) {
            this.isStopped = true;
            return this.getExecutionStateWithLog();
        }

        let context = this.executionContextStack[this.executionContextStack.length - 1];

        // 文実行ループ：ブロック終了するまで、または停止条件まで実行
        while (true) {
            // ブロック先頭（pseudoLine）から最初の文への遷移
            // pseudoLineが設定されており、かつブロック内に文がある場合
            // 最初の文を実行する前に一度停止することで、ブロックの最初の行でデバッガーが止まるようにする
            if ((!context.indexDirection || context.indexDirection === 'forward') &&
                context.pseudoLine !== undefined &&
                context.currentIndex < context.stmts.length) {

                context.pseudoLine = undefined;

                if (this.checkBreakpoint(DirectionEnum.Forward)) {
                    this.isPaused = true;
                }

                return this.getExecutionStateWithLog();
            }

            // コンテキスト終了チェック
            while (context.indexDirection !== 'backward' && context.currentIndex >= context.stmts.length) {
                // if文のブロック終了: exit testを評価
                if (context.ifStatement) {
                    const ifStmt = context.ifStatement;

                    // fi行で停止できるようpseudoLineを設定してからexit testを評価
                    if (context.pseudoLine === undefined) {
                        context.pseudoLine = ifStmt.fiLine;
                        if (this.checkBreakpoint(DirectionEnum.Forward)) {
                            this.isPaused = true;
                        }
                        return this.getExecutionStateWithLog();
                    }

                    const exitTestResult = this.evalExprPublic(ifStmt.exitTest);
                    const thenBranchTaken = context.thenBranchTaken ?? true;
                    const exitTestPassed = thenBranchTaken ? (exitTestResult !== 0n) : (exitTestResult === 0n);

                    if (!exitTestPassed) {
                        const branchName = thenBranchTaken ? 'then' : 'else';
                        const expected = thenBranchTaken ? '真' : '偽';
                        this.assertionFailed = true;
                        this.assertionFailureInfo = {
                            line: ifStmt.line || 0,
                            message: `if文のexit testが失敗: ${branchName}ブランチを通ったが、exit testが${expected}ではありません`,
                            procedure: this.getCurrentProcedure(),
                            direction: DirectionEnum.Forward
                        };
                        return this.getExecutionStateWithLog();
                    }

                    // if文のコンテキストをポップして親コンテキストへ
                    this.executionContextStack.pop();

                    // 親コンテキストのインデックスは既にif文開始時に進めているので、
                    // ここでは進めない

                    if (this.executionContextStack.length === 0) {
                        this.isStopped = true;
                        return this.getExecutionStateWithLog();
                    }

                    context = this.executionContextStack[this.executionContextStack.length - 1];
                    continue;
                }

                // local文のブロック終了: delocal検証とスコープのポップ
                if (context.localStatement) {
                    const localStmt = context.localStatement;
                    const state = this.getState();

                    // delocal行で停止できるようpseudoLineを設定してからdelocal検証を実行
                    if (context.pseudoLine === undefined) {
                        context.pseudoLine = localStmt.delocalLine;
                        if (this.checkBreakpoint(DirectionEnum.Forward)) {
                            this.isPaused = true;
                        }
                        return this.getExecutionStateWithLog();
                    }

                    // delocal検証
                    for (let i = 0; i < localStmt.exitExprs.length; i++) {
                        const exitExpr = localStmt.exitExprs[i];
                        // exitExpr is mandatory now
                        const exitValue = this.evalExprPublic(exitExpr);
                        const exitDecl = localStmt.exitDecls[i];
                        const currentValue = state.scopeStack[state.scopeStack.length - 1].get(exitDecl.name);

                        if (currentValue !== exitValue) {
                            this.assertionFailed = true;
                            this.assertionFailureInfo = {
                                line: localStmt.line || 0,
                                message: `local文のexit検証が失敗: ${exitDecl.name}の値が期待値${exitValue}と異なります（実際: ${currentValue}）`,
                                procedure: this.getCurrentProcedure(),
                                direction: DirectionEnum.Forward
                            };
                            return this.getExecutionStateWithLog();
                        }
                    }

                    // ローカル変数の型情報を削除
                    localStmt.decls.forEach((decl: any) => {
                        state.varTypes.delete(decl.name);
                    });

                    // スコープをポップ
                    state.scopeStack.pop();

                    // local文のコンテキストをポップして親コンテキストへ
                    this.executionContextStack.pop();

                    // 親コンテキストのインデックスは既にlocal文開始時に進めているので、
                    // ここでは進めない

                    if (this.executionContextStack.length === 0) {
                        this.isStopped = true;
                        return this.getExecutionStateWithLog();
                    }

                    context = this.executionContextStack[this.executionContextStack.length - 1];
                    continue;
                }

                // from文のブロック終了: ループ継続判定
                if (context.fromStatement) {
                    const fromStmt = context.fromStatement;

                    if (context.fromPhase === 'do') {
                        // doブロック終了 → until testを評価
                        context.pseudoLine = fromStmt.untilLine;

                        const exitTestResult = this.evalExprPublic(fromStmt.exitTest);
                        context.pseudoLine = undefined;

                        if (exitTestResult !== 0n) {
                            // ループ終了
                            this.executionContextStack.pop();

                            if (this.executionContextStack.length === 0) {
                                this.isStopped = true;
                                return this.getExecutionStateWithLog();
                            }

                            context = this.executionContextStack[this.executionContextStack.length - 1];
                            continue;
                        } else {
                            // ループ継続 → loopブロックへ
                            this.executionContextStack.pop();
                            const newContext: ExecutionContext = {
                                procedure: null,
                                stmts: fromStmt.loopBlock,
                                currentIndex: 0,
                                fromStatement: fromStmt,
                                fromPhase: 'loop',
                                pseudoLine: fromStmt.loopLine
                            };
                            this.executionContextStack.push(newContext);

                            if (this.checkBreakpoint(DirectionEnum.Forward)) {
                                this.isPaused = true;
                            }
                            return this.getExecutionStateWithLog();
                        }
                    } else if (context.fromPhase === 'loop') {
                        // loopブロック終了 → entry testをアサート → doブロックへ戻る
                        context.pseudoLine = fromStmt.line;

                        // entry test のアサーション（可逆性チェック）
                        const entryRecheck = this.evalExprPublic(fromStmt.entryTest);
                        if (entryRecheck !== 0n) {
                            // entry test が真になった = 可逆性違反
                            this.assertionFailed = true;
                            this.assertionFailureInfo = {
                                line: fromStmt.line || 0,
                                message: `from文のentry testアサーション失敗: ループ内でentry testが真になりました（可逆性違反）。初回エントリ時にtestが真だった場合、それ以降は常に偽でなければなりません。`,
                                procedure: this.getCurrentProcedure(),
                                direction: DirectionEnum.Forward
                            };
                            // エラーログを出力
                            console.error(`\n=== From文アサーション失敗 ===`);
                            console.error(`Line ${fromStmt.line}: entry test = ${entryRecheck} (期待値: 0)`);
                            console.error(`Entry test: ${JSON.stringify(fromStmt.entryTest)}`);
                            console.error(`\n現在の変数状態:`);
                            const state = this.getState();
                            state.store.forEach((value, key) => {
                                console.error(`  ${key} = ${value}`);
                            });
                            this.isStopped = true;  // 強制終了
                            return this.getExecutionStateWithLog();
                        }

                        // doブロックへ戻る
                        this.executionContextStack.pop();

                        const newContext: ExecutionContext = {
                            procedure: null,
                            stmts: fromStmt.doBlock,
                            currentIndex: 0,
                            fromStatement: fromStmt,
                            fromPhase: 'do',
                            pseudoLine: fromStmt.doLine
                        };
                        this.executionContextStack.push(newContext);

                        if (this.checkBreakpoint(DirectionEnum.Forward)) {
                            this.isPaused = true;
                        }
                        return this.getExecutionStateWithLog();
                    }
                }

                // コンテキスト終了: スタックをポップ
                this.executionContextStack.pop();

                if (context.procedure) {
                    this.cleanupProcedureCall(context, 'forward');
                } else if (context.localStatement) {
                    this.cleanupLocalStatement(context);
                }

                if (this.executionContextStack.length === 0) {
                    this.isStopped = true;
                    return this.getExecutionStateWithLog();
                }

                // 入場時の方向に応じて親コンテキストのインデックスを更新
                // _stepForward で関数を出る場合:
                // - Forward で入った場合: 入場時に親で currentIndex++ 済み。Forwardで出るときは何もしない。
                // - Backward で入った場合: 入場時に親は currentIndex 変更なし。Forwardで出るときは currentIndex++ 必要。
                if (context.procedure && context.entryDirection === 'backward') {
                    const parentContext = this.executionContextStack[this.executionContextStack.length - 1];
                    parentContext.currentIndex++;
                }

                // ブレークポイントチェック
                if (this.checkBreakpoint(DirectionEnum.Forward)) {
                    this.isPaused = true;
                    return this.getExecutionStateWithLog();
                }

                context = this.executionContextStack[this.executionContextStack.length - 1];
            }


            // 次の文を実行
            // 逆方向実行コンテキストの場合
            if (context.indexDirection === 'backward') {
                // まだ文が残っている場合
                if (context.currentIndex >= 0) {
                    const stmt = context.stmts[context.currentIndex];

                    // call文: プロシージャ呼び出し（逆方向）→ uncall として振る舞う
                    if (stmt.kind === 'call') {
                        const program = this.getProgram();
                        const callStmt = stmt as any;
                        const proc = program.procedures.find(p => p.name === callStmt.name);

                        if (proc && (stepMode === StepMode.StepIn || this.breakpointManager.hasBreakpointInProcedure(proc))) {
                            const savedArgValues = this.setupProcedureCall(proc, callStmt.args);

                            // 親のインデックスは完了ロジックで自動的に更新されるため、ここでは変更しない
                            context.pseudoLine = undefined;

                            // call の uncall なので、逆作用（uncall）が必要
                            // uncall の Forward 実行は、body を Backward に実行すること
                            const newContext: ExecutionContext = {
                                procedure: proc,
                                stmts: proc.body,
                                currentIndex: proc.body.length - 1,
                                args: callStmt.args,
                                indexDirection: 'backward',
                                entryDirection: 'forward',
                                savedArgValues: savedArgValues
                            };
                            this.executionContextStack.push(newContext);

                            if (this.checkBreakpoint(DirectionEnum.Forward)) {
                                this.isPaused = true;
                                return this.getExecutionStateWithLog(DirectionEnum.Backward);
                            }
                            return this.getExecutionStateWithLog(DirectionEnum.Backward);
                        }
                    }
                    // uncall文: 逆呼び出し（逆方向）→ call として振る舞う
                    else if (stmt.kind === 'uncall') {
                        const program = this.getProgram();
                        const uncallStmt = stmt as any;
                        const proc = program.procedures.find(p => p.name === uncallStmt.name);

                        if (proc && (stepMode === StepMode.StepIn || this.breakpointManager.hasBreakpointInProcedure(proc))) {
                            const savedArgValues = this.setupProcedureCall(proc, uncallStmt.args);

                            // 親のインデックスは完了ロジックで自動的に更新されるため、ここでは変更しない
                            context.pseudoLine = undefined;

                            // uncall の uncall なので、順作用（call）が必要
                            // call の Forward 実行は、body を Forward に実行すること
                            const newContext: ExecutionContext = {
                                procedure: proc,
                                stmts: proc.body,
                                currentIndex: 0,
                                args: uncallStmt.args,
                                indexDirection: 'forward', // Forward execution
                                entryDirection: 'forward',
                                savedArgValues: savedArgValues
                            };
                            this.executionContextStack.push(newContext);

                            if (this.checkBreakpoint(DirectionEnum.Forward)) {
                                this.isPaused = true;
                                return this.getExecutionStateWithLog(DirectionEnum.Backward);
                            }
                            return this.getExecutionStateWithLog(DirectionEnum.Backward);
                        }
                    }

                    // 逆方向で文を実行（ステートレス）
                    try {
                        this.evalStmtPublic(stmt, DirectionEnum.Backward);
                    } catch (e: any) {
                        this.handleAssertionError(e, stmt);
                        return this.getExecutionStateWithLog(DirectionEnum.Backward);
                    }

                    // インデックスを減算（逆方向）
                    context.currentIndex--;

                    // ブレークポイント判定
                    if (this.checkBreakpoint(DirectionEnum.Backward)) {
                        this.isPaused = true;
                        return this.getExecutionStateWithLog(DirectionEnum.Backward);
                    }

                    // まだ文が残っている場合は次の文へ
                    if (context.currentIndex >= 0) {
                        return this.getExecutionStateWithLog();
                    }
                    // ブロック終了: continue してコンテキストポップ処理へ
                    continue;
                }
                // 逆方向実行でブロック完了（currentIndex < 0）
                else {
                    // コンテキストをポップ
                    this.executionContextStack.pop();

                    if (context.procedure) {
                        this.cleanupProcedureCall(context, 'forward');
                    }

                    // 親コンテキストのインデックスを進める
                    if (this.executionContextStack.length > 0) {
                        const parentContext = this.executionContextStack[this.executionContextStack.length - 1];
                        if (parentContext.indexDirection === 'backward') {
                            parentContext.currentIndex--;
                        } else {
                            parentContext.currentIndex++;
                        }
                    } else {
                        this.isStopped = true;
                    }

                    return this.getExecutionStateWithLog();
                }
            }


            const stmt = context.stmts[context.currentIndex];

            // call文: プロシージャ呼び出し
            if (stmt.kind === 'call') {
                const program = this.getProgram();
                const callStmt = stmt as any;
                const proc = program.procedures.find(p => p.name === callStmt.name);
                if (!proc) {
                    throw new Error(`手続き ${callStmt.name} が見つかりません`);
                }

                if (proc.body.length > 0) {
                    const hasBreakpoint = this.breakpointManager.hasBreakpointInProcedure(proc);
                    const shouldStepIn = stepMode === StepMode.StepIn || hasBreakpoint;

                    if (shouldStepIn) {
                        const savedArgValues = this.setupProcedureCall(proc, callStmt.args);

                        context.currentIndex++;
                        context.pseudoLine = undefined;

                        // indexDirection undefined = 'forward' (default)
                        const isBackward = (context.indexDirection as string) === 'backward';

                        if (isBackward) {
                            const newContext: ExecutionContext = {
                                procedure: proc,
                                stmts: proc.body,
                                currentIndex: proc.body.length - 1,
                                args: callStmt.args,
                                indexDirection: 'backward',
                                entryDirection: 'forward',
                                savedArgValues: savedArgValues
                            };
                            this.executionContextStack.push(newContext);
                        } else {
                            const newContext: ExecutionContext = {
                                procedure: proc,
                                stmts: proc.body,
                                currentIndex: 0,
                                args: callStmt.args,
                                entryDirection: 'forward',
                                savedArgValues: savedArgValues
                            };
                            this.executionContextStack.push(newContext);
                        }

                        if (this.checkBreakpoint(DirectionEnum.Forward)) {
                            this.isPaused = true;
                        }
                        return this.getExecutionStateWithLog();
                    } else {
                        // Step Over
                        try {
                            this.evalStmtPublic(stmt, DirectionEnum.Forward);
                            context.currentIndex++;
                            return this.getExecutionStateWithLog();
                        } catch (e: any) {
                            this.handleAssertionError(e, stmt);
                            return this.getExecutionStateWithLog();
                        }
                    }
                }
            }
            // uncall文: プロシージャの逆呼び出し
            else if (stmt.kind === 'uncall') {
                const program = this.getProgram();
                const uncallStmt = stmt as any;
                const proc = program.procedures.find(p => p.name === uncallStmt.name);
                if (!proc) {
                    throw new Error(`手続き ${uncallStmt.name} が見つかりません`);
                }

                // indexDirection undefined = 'forward' (default)
                const isBackward = (context.indexDirection as string) === 'backward';

                if (proc.body.length > 0) {
                    const hasBreakpoint = this.breakpointManager.hasBreakpointInProcedure(proc);
                    const shouldStepIn = stepMode === StepMode.StepIn || hasBreakpoint;

                    if (shouldStepIn) {
                        const savedArgValues = this.setupProcedureCall(proc, uncallStmt.args);

                        // context.currentIndex++; // 逆方向実行コンテキストの終了時に自動的にインクリメントされるため削除

                        if (isBackward) {
                            const newContext: ExecutionContext = {
                                procedure: proc,
                                stmts: proc.body,
                                currentIndex: 0,
                                args: uncallStmt.args,
                                entryDirection: 'forward',
                                savedArgValues: savedArgValues
                            };
                            this.executionContextStack.push(newContext);
                        } else {
                            const newContext: ExecutionContext = {
                                procedure: proc,
                                stmts: proc.body,
                                currentIndex: proc.body.length - 1,
                                args: uncallStmt.args,
                                indexDirection: 'backward',
                                entryDirection: 'forward',
                                savedArgValues: savedArgValues
                            };
                            this.executionContextStack.push(newContext);
                        }

                        if (this.checkBreakpoint(DirectionEnum.Forward)) {
                            this.isPaused = true;
                        }
                        return this.getExecutionStateWithLog();
                    } else {
                        try {
                            const executionDirection = isBackward ? DirectionEnum.Backward : DirectionEnum.Forward;
                            this.evalStmtPublic(stmt, executionDirection);

                            context.currentIndex++;
                            context.pseudoLine = undefined;
                            return this.getExecutionStateWithLog();
                        } catch (e: any) {
                            this.handleAssertionError(e, stmt);
                            return this.getExecutionStateWithLog();
                        }
                    }
                } else {
                    try {
                        this.evalStmtPublic(stmt, DirectionEnum.Forward);
                        context.currentIndex++;
                        return this.getExecutionStateWithLog();
                    } catch (e: any) {
                        this.handleAssertionError(e, stmt);
                        return this.getExecutionStateWithLog();
                    }
                }
            }
            // if文: entry testで分岐
            else if (stmt.kind === 'if') {
                const ifStmt = stmt as any;
                const testResult = this.evalExprPublic(ifStmt.entryTest);
                const thenBranchTaken = testResult !== 0n;
                const blockToExecute = thenBranchTaken ? ifStmt.thenBlock : ifStmt.elseBlock;

                context.currentIndex++;
                context.pseudoLine = undefined;
                const newContext: ExecutionContext = {
                    procedure: null,
                    stmts: blockToExecute,
                    currentIndex: 0,
                    ifStatement: ifStmt,
                    thenBranchTaken: thenBranchTaken,
                    pseudoLine: thenBranchTaken ? ifStmt.thenLine : ifStmt.elseLine
                };
                this.executionContextStack.push(newContext);

                if (blockToExecute.length > 0 && this.checkBreakpoint(DirectionEnum.Forward)) {
                    this.isPaused = true;
                }
                return this.getExecutionStateWithLog();
            }
            // local文: 新しいスコープを作成
            else if (stmt.kind === 'local') {
                const localStmt = stmt as any;

                context.currentIndex++;
                context.pseudoLine = undefined;

                const newContext: ExecutionContext = {
                    procedure: null,
                    stmts: localStmt.body,
                    currentIndex: 0,
                    localStatement: localStmt,
                    pseudoLine: localStmt.line
                };
                this.executionContextStack.push(newContext);

                const state = this.getState();
                const newScope = new Map<string, bigint | bigint[]>();
                state.scopeStack.push(newScope);

                localStmt.decls.forEach((decl: any, i: number) => {
                    if (decl.kind === 'int') {
                        const initValue = localStmt.initExprs[i] ? this.evalExprPublic(localStmt.initExprs[i]) : 0n;
                        newScope.set(decl.name, initValue);
                        state.varTypes.set(decl.name, 'int');
                    } else if (decl.kind === 'array') {
                        const arraySize = typeof decl.size === 'bigint' ? decl.size : this.evalExprPublic(decl.size);
                        // 初期値を設定
                        const arr = new Array(Number(arraySize)).fill(0n);
                        if (decl.initial) {
                            if (decl.initial.length > Number(arraySize)) {
                                throw new Error(`配列 ${decl.name} の初期化子がサイズを超えています`);
                            }
                            for (let j = 0; j < decl.initial.length; j++) {
                                arr[j] = decl.initial[j];
                            }
                        }

                        newScope.set(decl.name, arr);
                        state.varTypes.set(decl.name, 'array');
                    } else if (decl.kind === 'stack') {
                        newScope.set(decl.name, []);
                        state.varTypes.set(decl.name, 'stack');
                    }
                });

                if (localStmt.body.length > 0 && this.checkBreakpoint(DirectionEnum.Forward)) {
                    this.isPaused = true;
                }
                return this.getExecutionStateWithLog();
            }
            // from文: entry testでループ開始判定
            else if (stmt.kind === 'from') {
                const fromStmt = stmt as any;
                const entryTestResult = this.evalExprPublic(fromStmt.entryTest);

                if (entryTestResult !== 0n) {
                    context.currentIndex++;
                    context.pseudoLine = undefined;
                    const newContext: ExecutionContext = {
                        procedure: null,
                        stmts: fromStmt.doBlock,
                        currentIndex: 0,
                        fromStatement: fromStmt,
                        fromPhase: 'do',
                        pseudoLine: fromStmt.doLine
                    };
                    this.executionContextStack.push(newContext);
                } else {
                    context.currentIndex++;
                    context.pseudoLine = undefined;
                }

                if (entryTestResult !== 0n && fromStmt.doBlock.length > 0 && this.checkBreakpoint(DirectionEnum.Forward)) {
                    this.isPaused = true;
                }
                return this.getExecutionStateWithLog();
            }
            // 通常の文: そのまま実行
            else {
                context.pseudoLine = undefined;

                try {
                    this.evalStmtPublic(stmt, DirectionEnum.Forward);
                    context.currentIndex++;
                } catch (e: any) {
                    this.handleAssertionError(e, stmt);
                    return this.getExecutionStateWithLog();
                }

                if (this.checkBreakpoint(DirectionEnum.Forward)) {
                    this.isPaused = true;
                    return this.getExecutionStateWithLog();
                }

                if (context.currentIndex >= context.stmts.length) {
                    continue;
                }

                return this.getExecutionStateWithLog();
            }
        }
    }

    /**
     * 後方へのステップ実行 (内部用)
     */
    private _stepBackward(stepMode: StepMode = StepMode.StepOver): DebugExecutionState {
        if (this.executionContextStack.length === 0) {
            this.isStopped = true;
            return this.getExecutionStateWithLog(DirectionEnum.Backward);
        }

        let context = this.executionContextStack[this.executionContextStack.length - 1];

        // 終了判定
        let finished = false;
        if (context.indexDirection === 'forward') {
            // Forward execution (Uncall reversal): Check if index reached end
            if (context.currentIndex >= context.stmts.length) {
                finished = true;
            }
        } else {
            // Backward execution (Call reversal / Standard): Check if index reached start
            if (context.currentIndex <= 0) {
                // If special context (procedure/local), we process cleanups below.
                if (!context.procedure && this.executionContextStack.length === 1) {
                    this.isStopped = true;
                    return this.getExecutionStateWithLog(DirectionEnum.Backward);
                }
                finished = true;
            }
        }

        if (finished) {
            if (context.ifStatement) {
                const ifStmt = context.ifStatement;
                const entryTestResult = this.evalExprPublic(ifStmt.entryTest);
                const thenBranchTaken = context.thenBranchTaken ?? true;
                const entryTestPassed = thenBranchTaken ? (entryTestResult !== 0n) : (entryTestResult === 0n);

                if (!entryTestPassed) {
                    const branchName = thenBranchTaken ? 'then' : 'else';
                    const expected = thenBranchTaken ? '真' : '偽';
                    this.assertionFailed = true;
                    this.assertionFailureInfo = {
                        line: ifStmt.line || 0,
                        message: `if文のentry test逆評価が失敗: ${branchName}ブランチを通ったはずだが、entry testが${expected}ではありません`,
                        procedure: this.getCurrentProcedure(),
                        direction: DirectionEnum.Backward
                    };
                    return this.getExecutionStateWithLog(DirectionEnum.Backward);
                }
            }

            if (context.localStatement) {
                const localStmt = context.localStatement;
                const state = this.getState();

                for (let i = 0; i < localStmt.initExprs.length; i++) {
                    const initExpr = localStmt.initExprs[i];
                    // initExpr is mandatory
                    const initValue = this.evalExprPublic(initExpr);
                    const initDecl = localStmt.decls[i];
                    const currentValue = state.scopeStack[state.scopeStack.length - 1].get(initDecl.name);

                    if (currentValue !== initValue) {
                        this.assertionFailed = true;
                        this.assertionFailureInfo = {
                            line: localStmt.line || 0,
                            message: `local文の初期値検証が失敗（逆実行）: ${initDecl.name}の値が期待値${initValue}と異なります（実際: ${currentValue}）`,
                            procedure: this.getCurrentProcedure(),
                            direction: DirectionEnum.Backward
                        };
                        return this.getExecutionStateWithLog(DirectionEnum.Backward);
                    }
                }

                state.scopeStack.pop();
            }

            if (context.fromStatement) {
                const fromStmt = context.fromStatement;

                if (context.fromPhase === 'loop') {
                    this.executionContextStack.pop();
                    const newContext: ExecutionContext = {
                        procedure: null,
                        stmts: fromStmt.doBlock,
                        currentIndex: fromStmt.doBlock.length,
                        fromStatement: fromStmt,
                        fromPhase: 'do',
                        indexDirection: context.indexDirection
                    };
                    this.executionContextStack.push(newContext);

                    if (this.checkBreakpoint(DirectionEnum.Backward)) {
                        this.isPaused = true;
                    }
                    return this.getExecutionStateWithLog(DirectionEnum.Backward);
                } else if (context.fromPhase === 'do') {
                    const fromStmt = context.fromStatement;
                    const entryTestResult = this.evalExprPublic(fromStmt.entryTest);

                    if (entryTestResult !== 0n) {
                        this.executionContextStack.pop();

                        if (this.executionContextStack.length === 0) {
                            this.isStopped = true;
                            return this.getExecutionStateWithLog(DirectionEnum.Backward);
                        }

                        if (this.checkBreakpoint(DirectionEnum.Backward)) {
                            this.isPaused = true;
                        }
                        return this.getExecutionStateWithLog(DirectionEnum.Backward);
                    } else {
                        context.fromPhase = 'loop';
                        context.currentIndex = fromStmt.loopBlock.length;
                        context.stmts = fromStmt.loopBlock;

                        if (this.checkBreakpoint(DirectionEnum.Backward)) {
                            this.isPaused = true;
                        }
                        return this.getExecutionStateWithLog(DirectionEnum.Backward);
                    }
                }
            }

            this.executionContextStack.pop();

            if (context.procedure) {
                this.cleanupProcedureCall(context, 'backward');
            } else if (context.localStatement) {
                this.cleanupLocalStatement(context);
            }

            if (this.executionContextStack.length > 0 && context.procedure) {
                const parentContext = this.executionContextStack[this.executionContextStack.length - 1];
                // _stepBackward で関数を出る場合:
                // - Forward で入った場合: 入場時に親で currentIndex++ 済み。
                //   Backwardで出るときは currentIndex-- して入場時の ++ を打ち消す。
                //   これにより次の逆方向ステップでcall文より前の文が実行される。
                // - Backward で入った場合: 入場時に親は currentIndex 変更なし。
                //   Backwardで出るときも何もしない。
                if (context.entryDirection === 'forward') {
                    parentContext.currentIndex--;
                }
            }

            if (this.executionContextStack.length === 0) {
                this.isStopped = true;
                return this.getExecutionStateWithLog(DirectionEnum.Backward);
            }

            if (this.checkBreakpoint(DirectionEnum.Backward)) {
                this.isPaused = true;
            }
            return this.getExecutionStateWithLog(DirectionEnum.Backward);
        }

        // --- ステップ実行 ---

        let stmt: Stmt;

        if (context.indexDirection === 'forward') {
            // Forward: Execute(i) then i++
            stmt = context.stmts[context.currentIndex];
        } else {
            // Backward: i-- then Execute(i)
            context.currentIndex--;
            stmt = context.stmts[context.currentIndex];
        }

        // 実行
        if (stmt.kind === 'call') {
            const program = this.getProgram();
            const callStmt = stmt as any;
            const proc = program.procedures.find(p => p.name === callStmt.name);

            if (proc && proc.body.length > 0) {
                const hasBreakpoint = this.breakpointManager.hasBreakpointInProcedure(proc);

                if (stepMode === StepMode.StepIn || hasBreakpoint) {
                    const savedArgValues = this.setupProcedureCall(proc, callStmt.args);

                    // 親コンテキストがForward実行中なら、ネストされたcallもForward
                    // 親コンテキストがBackward実行中なら、callのundoはBackward
                    const parentIsForward = context.indexDirection === 'forward';
                    const newContext: ExecutionContext = {
                        procedure: proc,
                        stmts: proc.body,
                        currentIndex: parentIsForward ? 0 : proc.body.length,
                        args: callStmt.args,
                        indexDirection: parentIsForward ? 'forward' : 'backward',
                        entryDirection: 'backward',
                        savedArgValues: savedArgValues
                    };
                    this.executionContextStack.push(newContext);

                    if (this.checkBreakpoint(DirectionEnum.Backward)) {
                        this.isPaused = true;
                    }
                    return this.getExecutionStateWithLog(DirectionEnum.Backward);
                } else {
                    // Step Over: 親の方向に応じた実行
                    const executionDir = context.indexDirection === 'forward' ? DirectionEnum.Forward : DirectionEnum.Backward;
                    this.evalStmtPublic(stmt, executionDir);
                }
            }
        }
        else if (stmt.kind === 'uncall') {
            const program = this.getProgram();
            const uncallStmt = stmt as any;
            const proc = program.procedures.find(p => p.name === uncallStmt.name);

            if (proc && proc.body.length > 0) {
                const hasBreakpoint = this.breakpointManager.hasBreakpointInProcedure(proc);

                if (stepMode === StepMode.StepIn || hasBreakpoint) {
                    const savedArgValues = this.setupProcedureCall(proc, uncallStmt.args);

                    // uncallはcallの反転なので、親のisForwardExecutionを反転
                    const parentIsForward = (context.indexDirection ?? 'backward') === 'forward';
                    const uncallIsForward = !parentIsForward;
                    const newContext: ExecutionContext = {
                        procedure: proc,
                        stmts: proc.body,
                        currentIndex: uncallIsForward ? 0 : proc.body.length,
                        args: uncallStmt.args,
                        indexDirection: uncallIsForward ? 'forward' : 'backward',
                        entryDirection: 'backward',
                        savedArgValues: savedArgValues
                    };
                    this.executionContextStack.push(newContext);

                    if (this.checkBreakpoint(DirectionEnum.Backward)) {
                        this.isPaused = true;
                    }
                    return this.getExecutionStateWithLog(DirectionEnum.Backward);
                } else {
                    // Step Over: 親の方向に応じた実行（uncallなので反転して渡す）
                    const executionDir = context.indexDirection === 'forward' ? DirectionEnum.Forward : DirectionEnum.Backward;
                    this.evalStmtPublic(stmt, executionDir);
                }
            }
        }
        else if (stmt.kind === 'if') {
            const ifStmt = stmt as any;
            const exitTestResult = this.evalExprPublic(ifStmt.exitTest);
            const thenBranchTaken = exitTestResult !== 0n;
            const blockToExecute = thenBranchTaken ? ifStmt.thenBlock : ifStmt.elseBlock;

            const newContext: ExecutionContext = {
                procedure: null,
                stmts: blockToExecute,
                currentIndex: context.indexDirection === 'forward' ? 0 : blockToExecute.length,
                ifStatement: ifStmt,
                thenBranchTaken: thenBranchTaken,
                pseudoLine: thenBranchTaken ? ifStmt.thenLine : ifStmt.elseLine,
                indexDirection: context.indexDirection
            };
            this.executionContextStack.push(newContext);

            if (this.checkBreakpoint(DirectionEnum.Backward)) {
                this.isPaused = true;
            }
            return this.getExecutionStateWithLog(DirectionEnum.Backward);
        }
        else if (stmt.kind === 'local') {
            const localStmt = stmt as any;
            const newContext: ExecutionContext = {
                procedure: null,
                stmts: localStmt.body,
                currentIndex: context.indexDirection === 'forward' ? 0 : localStmt.body.length,
                localStatement: localStmt,
                indexDirection: context.indexDirection
            };
            this.executionContextStack.push(newContext);

            const state = this.getState();
            const newScope = new Map<string, bigint | bigint[]>();
            state.scopeStack.push(newScope);

            localStmt.decls.forEach((decl: any, i: number) => {
                if (decl.kind === 'int') {
                    const exitValue = localStmt.exitExprs[i] ? this.evalExprPublic(localStmt.exitExprs[i]) : 0n;
                    newScope.set(decl.name, exitValue);
                } else if (decl.kind === 'array') {
                    const arraySize = typeof decl.size === 'bigint' ? decl.size : this.evalExprPublic(decl.size);
                    // 初期値を設定
                    const arr = new Array(Number(arraySize)).fill(0n);
                    // NOTE: Backwards execution of local (delocal step) usually assumes arrays are zeroed or specific exit condition.
                    // But if exitDecls has initializers logic? (The AST structure for exitDecls is same VarDecl type)
                    // Just filling 0n is standard behavior for arrays at exit unless specified.
                    // We stick with 0n for now as per original code, unless user specifies otherwise.
                    // Actually, if we look at forward logic, we support decl.initial.
                    // If we look at backward logic for int, we use exitExprs. 
                    // Arrays don't have exitExprs in the same parallel way in this code block (localStmt.exitExprs is parallel to decls).
                    // Wait, exitExprs corresponds to decls indices?
                    // localStmt.exitExprs[i] corresponds to decls[i].
                    // If decls[i] is array, does exitExprs[i] exist?
                    // Array size is in decl.size.
                    newScope.set(decl.name, arr);
                } else if (decl.kind === 'stack') {
                    newScope.set(decl.name, []);
                }
            });

            if (this.checkBreakpoint(DirectionEnum.Backward)) {
                this.isPaused = true;
            }
            return this.getExecutionStateWithLog(DirectionEnum.Backward);
        }
        else if (stmt.kind === 'from') {
            // NOP
        }
        else {
            // 実行方向を決定して直接渡す（ステートレス）
            const executionDirection = context.indexDirection === 'forward'
                ? DirectionEnum.Forward
                : DirectionEnum.Backward;

            this.evalStmtPublic(stmt, executionDirection);
        }

        // Forwardの場合、実行後に進める
        if (context.indexDirection === 'forward') {
            context.currentIndex++;
        }

        if (this.checkBreakpoint(DirectionEnum.Backward)) {
            this.isPaused = true;
        }

        return this.getExecutionStateWithLog(DirectionEnum.Backward);
    }


    public continueExecution(): DebugExecutionState {
        if (!this.initialized) {
            this.initialize();
        }

        if (this.isStopped) {
            return this.getExecutionStateWithLog();
        }

        this.isPaused = false;
        this.pauseRequested = false;

        if (this.assertionFailed) {
            this.assertionFailed = false;
            this.assertionFailureInfo = null;
        }

        while (!this.isStopped && !this.isPaused && !this.pauseRequested) {
            this._stepForward(StepMode.StepOver);
        }

        if (this.pauseRequested) {
            this.isPaused = true;
            this.pauseRequested = false;
        }

        return this.getExecutionStateWithLog();
    }

    public reverseContinue(): DebugExecutionState {
        if (!this.initialized) {
            throw new Error('プログラムがまだ初期化されていません');
        }

        this.isPaused = false;
        this.pauseRequested = false;

        while (this.executionContextStack.length > 0 && !this.isPaused && !this.pauseRequested) {
            this._stepBackward(StepMode.StepOver);
        }

        if (this.pauseRequested) {
            this.isPaused = true;
            this.pauseRequested = false;
        }

        return this.getExecutionStateWithLog();
    }

    public stepInDebug(): DebugExecutionState {
        if (!this.initialized) {
            this.initialize();
        }

        if (this.isStopped) {
            return this.getExecutionStateWithLog();
        }

        this.isPaused = false;
        // 常に前方へのステップインとして処理
        return this.step(StepMode.StepIn, DirectionEnum.Forward);
    }

    public stepOutDebug(): DebugExecutionState {
        if (!this.initialized) {
            throw new Error('プログラムがまだ初期化されていません');
        }

        if (this.isStopped) {
            return this.getExecutionStateWithLog();
        }

        this.isPaused = false;
        const initialDepth = this.executionContextStack.length;

        while (!this.isStopped && this.executionContextStack.length >= initialDepth) {
            this._stepForward(StepMode.StepOut); // StepOut mode effectively behaves as step over repeatedly? No, we step forward until stack depth decreases.
            // Currently stepForwardDebug doesn't handle StepOut mode specifically, so passing it is fine (it defaults to Over behavior unless it's call).
            // Actually context.length check handles the loop.
        }

        return this.getExecutionStateWithLog();
    }

    // ===== ヘルパーメソッド =====

    private handleAssertionError(e: any, stmt: Stmt): void {
        if (e.message && (e.message.includes('アサーション') || e.message.includes('assertion'))) {
            this.assertionFailed = true;
            this.assertionFailureInfo = {
                line: stmt.line || 0,
                message: e.message,
                procedure: this.getCurrentProcedure(),
                direction: DirectionEnum.Backward
            };
        } else {
            throw e;
        }
    }

    private checkBreakpoint(direction: DirectionEnum): boolean {
        const line = this.getCurrentLine();
        return this.breakpointManager.shouldBreak(line, direction);
    }

    public getExecutionState(): DebugExecutionState {
        const state = this.getState();
        const context = this.executionContextStack[this.executionContextStack.length - 1];

        const scopes = state.scopeStack.map((scope, index) => {
            const variables = new Map<string, { value: bigint | bigint[], type: VarTypeInfo }>();
            scope.forEach((value, name) => {
                const type = state.varTypes.get(name) || 'int';
                variables.set(name, { value, type });
            });
            return { depth: index + 1, variables };
        });

        const callStack: CallStackEntry[] = [];
        for (let i = this.executionContextStack.length - 1; i >= 0; i--) {
            const ctx = this.executionContextStack[i];
            if (ctx.procedure) {
                const stmt = ctx.stmts[ctx.currentIndex];
                callStack.push({
                    procedure: ctx.procedure.name,
                    line: stmt?.line || 0
                });
            }
        }

        return {
            currentLine: this.getCurrentLine(),
            currentProcedure: this.getCurrentProcedure(),
            currentStmtIndex: context?.currentIndex || 0,
            direction: DirectionEnum.Backward,
            isStopped: this.isStopped,
            isPaused: this.isPaused,
            assertionFailed: this.assertionFailed,
            globalStore: new Map(state.store),
            scopes,
            callStack
        };
    }

    public getCurrentLine(): number {
        if (this.executionContextStack.length === 0) return 0;

        const context = this.executionContextStack[this.executionContextStack.length - 1];

        if (context.currentIndex < context.stmts.length) {
            const stmt = context.stmts[context.currentIndex];
            return stmt?.line || 0;
        }

        if (context.pseudoLine !== undefined) {
            return context.pseudoLine;
        }

        if (context.ifStatement) {
            return context.ifStatement.fiLine || 0;
        }

        if (context.localStatement) {
            return context.localStatement.delocalLine || 0;
        }

        if (context.fromStatement) {
            const fromStmt = context.fromStatement;
            if (context.fromPhase === 'do') {
                return fromStmt.untilLine || 0;
            } else if (context.fromPhase === 'loop') {
                return fromStmt.line || 0;
            }
        }

        return 0;
    }

    private getExecutionStateWithLog(overrideDirection?: DirectionEnum): DebugExecutionState {
        const state = this.getExecutionState();
        const displayDirection = overrideDirection || state.direction;

        this.logger.log('--- Step Info ---');
        this.logger.log(`Pos: ${state.currentProcedure}:${state.currentLine} [${displayDirection}]`);

        // ローカル変数の出力
        if (state.scopes.length > 0) {
            this.logger.log('Local Variables:');
            for (let i = state.scopes.length - 1; i >= 0; i--) {
                const scope = state.scopes[i];
                this.logger.log(`  Scope level ${scope.depth}:`);
                scope.variables.forEach((v, name) => {
                    this.logger.log(`    ${name} = ${v.value}`);
                });
            }
        }

        // グローバル変数の出力
        if (state.globalStore.size > 0) {
            this.logger.log('Global Variables:');
            state.globalStore.forEach((value, name) => {
                this.logger.log(`  ${name} = ${value}`);
            });
        }
        this.logger.log('-----------------');

        return state;
    }

    public getCurrentProcedure(): string {
        for (let i = this.executionContextStack.length - 1; i >= 0; i--) {
            const context = this.executionContextStack[i];
            if (context.procedure) {
                return context.procedure.name;
            }
        }
        return 'main';
    }

    public getCurrentStatement(): Stmt | null {
        if (this.executionContextStack.length === 0) return null;

        const context = this.executionContextStack[this.executionContextStack.length - 1];
        if (context.currentIndex >= context.stmts.length) return null;

        return context.stmts[context.currentIndex];
    }

    public getAssertionFailureInfo(): AssertionFailureInfo | null {
        return this.assertionFailureInfo;
    }

    public getVariable(name: string): { value: bigint | bigint[], type: VarTypeInfo } | null {
        const state = this.getState();

        for (let i = state.scopeStack.length - 1; i >= 0; i--) {
            const scope = state.scopeStack[i];
            if (scope.has(name)) {
                const value = scope.get(name)!;
                const type = state.varTypes.get(name) || 'int';
                return { value, type };
            }
        }

        if (state.store.has(name)) {
            const value = state.store.get(name)!;
            const type = state.varTypes.get(name) || 'int';
            return { value, type };
        }

        return null;
    }

    public printStore(): string {
        return this.getState().printStore();
    }

    // ===== 内部メソッド（親クラスのprotectedメソッドにアクセス） =====

    private evalStmtPublic(stmt: Stmt, direction?: DirectionEnum): void {
        this.evalStmt(stmt, direction ?? DirectionEnum.Forward);
    }

    private evalExprPublic(expr: any): bigint {
        return this.evalExpr(expr);
    }

    private setupProcedureCall(proc: Procedure, args: Lval[]): Map<string, bigint | bigint[]> {
        const state = this.getState();

        // 引数の値を評価して保存
        const savedArgValues = new Map<string, bigint | bigint[]>();
        const argValues = args.map((arg, idx) => {
            if (arg.kind === 'var') {
                const value = this.getVar(arg.name);
                if (value === undefined) {
                    throw new Error(`未定義の変数: ${arg.name}`);
                }
                savedArgValues.set(arg.name, value);
                return value;
            } else if (arg.kind === 'array') {
                const arrayValue = this.getVar(arg.name);
                if (!Array.isArray(arrayValue)) {
                    throw new Error(`${arg.name} は配列ではありません`);
                }
                const index = this.evalExprPublic(arg.index);
                const val = arrayValue[Number(index)] || 0n;
                // 配列アクセスの場合、引数名+インデックスを保存
                savedArgValues.set(`${arg.name}[${index}]`, val);
                return val;
            } else {
                // Lval should only be var or array, but for safety
                throw new Error(`不正な引数タイプです: ${(arg as any).kind}`);
            }
        });

        const newScope = new Map<string, bigint | bigint[]>();
        state.scopeStack.push(newScope);

        proc.params.forEach((param: any, idx: number) => {
            newScope.set(param.name, argValues[idx]);
            state.varTypes.set(param.name, 'int');
        });

        proc.localVars.forEach((localVar: any) => {
            if (localVar.kind === 'int') {
                newScope.set(localVar.name, 0n);
                state.varTypes.set(localVar.name, 'int');
            } else if (localVar.kind === 'array') {
                const size = typeof localVar.size === 'bigint' ? localVar.size : this.evalExprPublic(localVar.size);
                newScope.set(localVar.name, new Array(Number(size)).fill(0n));
                state.varTypes.set(localVar.name, 'array');
            } else if (localVar.kind === 'stack') {
                newScope.set(localVar.name, []);
                state.varTypes.set(localVar.name, 'stack');
            }
        });

        return savedArgValues;
    }

    private cleanupProcedureCall(context: ExecutionContext, exitDirection: 'forward' | 'backward'): void {
        if (!context.procedure || !context.args) return;

        const state = this.getState();
        const proc = context.procedure;

        // 方向変更チェック: 入場時と退場時の方向が異なる場合
        const directionChanged = context.entryDirection !== exitDirection;

        // スコープをポップする前に、現在の変数値を取得しておく（方向が同じ場合のみ使用）
        const currentScope = state.scopeStack[state.scopeStack.length - 1];
        const paramValues = new Map<string, bigint | bigint[]>();
        if (!directionChanged) {
            proc.params.forEach(param => {
                const val = currentScope.get(param.name);
                if (val !== undefined) {
                    paramValues.set(param.name, val);
                }
            });
        }

        // 型情報をクリーンアップ
        proc.params.forEach((param: any) => {
            state.varTypes.delete(param.name);
        });
        proc.localVars.forEach((localVar: any) => {
            state.varTypes.delete(localVar.name);
        });

        // スコープをポップ
        state.scopeStack.pop();

        // 引数の書き戻し
        if (directionChanged && context.savedArgValues) {
            // 方向が変わった: 入場時の引数値を復元（関数呼び出しをキャンセル）
            context.args.forEach((arg: any) => {
                if (arg.kind === 'var') {
                    const savedValue = context.savedArgValues!.get(arg.name);
                    if (savedValue !== undefined) {
                        this.setVar(arg.name, savedValue);
                    }
                } else if (arg.kind === 'array') {
                    const index = this.evalExprPublic(arg.index);
                    const key = `${arg.name}[${index}]`;
                    const savedValue = context.savedArgValues!.get(key);
                    if (savedValue !== undefined) {
                        const arrayValue = this.getVar(arg.name);
                        if (Array.isArray(arrayValue)) {
                            arrayValue[Number(index)] = savedValue as bigint;
                        }
                    }
                }
            });
        } else {
            // 方向が同じ: 通常通りパラメータ値を書き戻す
            context.args.forEach((arg: any, idx: number) => {
                if (arg.kind === 'var' || arg.kind === 'array') {
                    const param = proc.params[idx];
                    const paramValue = paramValues.get(param.name);

                    if (paramValue === undefined) {
                        throw new Error(`パラメータ ${param.name} の値が見つかりません`);
                    }

                    if (arg.kind === 'var') {
                        this.setVar(arg.name, paramValue);
                    } else if (arg.kind === 'array') {
                        const arrayValue = this.getVar(arg.name);
                        if (!Array.isArray(arrayValue)) {
                            throw new Error(`${arg.name} は配列ではありません`);
                        }
                        const index = this.evalExprPublic(arg.index);
                        arrayValue[Number(index)] = paramValue as bigint;
                    }
                }
            });
        }
    }

    private cleanupLocalStatement(context: ExecutionContext): void {
        if (!context.localStatement) return;

        const state = this.getState();
        const localStmt = context.localStatement;

        // 型情報をクリーンアップ
        localStmt.decls.forEach((decl: any) => {
            state.varTypes.delete(decl.name);
        });

        // スコープをポップ
        state.scopeStack.pop();
    }
}
