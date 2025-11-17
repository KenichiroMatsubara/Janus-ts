// ============================================================
// ステートレスデバッグ評価器
// 履歴なしで可逆実行を実現する、真の可逆プログラミングデバッガー
// ============================================================

import { Evaluator, EvaluatorState, Store, VarTypeInfo, Direction, Scope } from './evaluator.js';
import { Program, Stmt, Procedure, Expr } from './ast.js';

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
    direction: Direction;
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
    direction: Direction;
    isStopped: boolean;
    isPaused: boolean;
    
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

    shouldBreak(line: number, direction: Direction): boolean {
        const bp = this.breakpoints.get(line);
        if (!bp || !bp.enabled) return false;
        
        if (bp.direction === 'both') return true;
        return bp.direction === direction;
    }

    hasBreakpointInProcedure(proc: Procedure): boolean {
        for (const stmt of proc.body) {
            if (stmt.line && this.breakpoints.has(stmt.line)) {
                return true;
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
export class StatelessDebugEvaluator extends Evaluator {
    private breakpointManager = new BreakpointManager();
    private executionContextStack: ExecutionContext[] = [];
    private initialized = false;
    private isStopped = false;
    private isPaused = false;
    private pauseRequested = false;
    
    // アサーション失敗情報
    private assertionFailed = false;
    private assertionFailureInfo: AssertionFailureInfo | null = null;

    constructor(program: Program) {
        super(program);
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
                state.store.set(decl.name, new Array(Number(size)).fill(0n));
                state.varTypes.set(decl.name, 'array');
            } else if (decl.kind === 'stack') {
                state.store.set(decl.name, []);
                state.varTypes.set(decl.name, 'stack');
            }
        }

        // メインプロシージャの実行コンテキストを設定
        this.executionContextStack = [{
            procedure: mainProc,
            stmts: mainProc.body,
            currentIndex: 0
        }];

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
    stepForwardDebug(): DebugExecutionState {
        if (!this.initialized) {
            this.initialize();
        }

        if (this.isStopped) {
            return this.getExecutionState();
        }

        // アサーション失敗フラグをクリア
        if (this.assertionFailed) {
            this.assertionFailed = false;
            this.assertionFailureInfo = null;
        }

        this.isPaused = false;

        // 実行コンテキストスタックが空なら終了
        if (this.executionContextStack.length === 0) {
            this.isStopped = true;
            return this.getExecutionState();
        }

        let context = this.executionContextStack[this.executionContextStack.length - 1];

        // コンテキスト終了チェック
        while (context.currentIndex >= context.stmts.length) {
            // if文のブロック終了: exit testを評価
            if (context.ifStatement) {
                const ifStmt = context.ifStatement;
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
                        direction: this.getState().direction
                    };
                    return this.getExecutionState();
                }
                
                // if文のコンテキストをポップして親コンテキストへ
                this.executionContextStack.pop();
                
                // 親コンテキストのインデックスは既にif文開始時に進めているので、
                // ここでは進めない
                
                if (this.executionContextStack.length === 0) {
                    this.isStopped = true;
                    return this.getExecutionState();
                }
                
                context = this.executionContextStack[this.executionContextStack.length - 1];
                continue;
            }

            // local文のブロック終了: delocal検証とスコープのポップ
            if (context.localStatement) {
                const localStmt = context.localStatement;
                const state = this.getState();

                // delocal検証
                for (let i = 0; i < localStmt.exitExprs.length; i++) {
                    const exitExpr = localStmt.exitExprs[i];
                    if (exitExpr) {
                        const exitValue = this.evalExprPublic(exitExpr);
                        const exitDecl = localStmt.exitDecls[i];
                        const currentValue = state.scopeStack[state.scopeStack.length - 1].get(exitDecl.name);

                        if (currentValue !== exitValue) {
                            this.assertionFailed = true;
                            this.assertionFailureInfo = {
                                line: localStmt.line || 0,
                                message: `local文のexit検証が失敗: ${exitDecl.name}の値が期待値${exitValue}と異なります（実際: ${currentValue}）`,
                                procedure: this.getCurrentProcedure(),
                                direction: this.getState().direction
                            };
                            return this.getExecutionState();
                        }
                    }
                }

                // スコープをポップ
                state.scopeStack.pop();
                
                // local文のコンテキストをポップして親コンテキストへ
                this.executionContextStack.pop();
                
                // 親コンテキストのインデックスは既にlocal文開始時に進めているので、
                // ここでは進めない
                
                if (this.executionContextStack.length === 0) {
                    this.isStopped = true;
                    return this.getExecutionState();
                }
                
                context = this.executionContextStack[this.executionContextStack.length - 1];
                continue;
            }

            // from文のブロック終了: ループ継続判定
            if (context.fromStatement) {
                const fromStmt = context.fromStatement;

                if (context.fromPhase === 'do') {
                    // doブロック終了 → loopブロックへ
                    this.executionContextStack.pop();
                    const newContext: ExecutionContext = {
                        procedure: null,
                        stmts: fromStmt.loopBlock,
                        currentIndex: 0,
                        fromStatement: fromStmt,
                        fromPhase: 'loop'
                    };
                    this.executionContextStack.push(newContext);

                    if (this.checkBreakpoint('forward')) {
                        this.isPaused = true;
                    }
                    return this.getExecutionState();
                } else if (context.fromPhase === 'loop') {
                    // loopブロック終了 → until testを評価
                    const exitTestResult = this.evalExprPublic(fromStmt.exitTest);

                    if (exitTestResult === 0n) {
                        // ループ継続: loopブロックの先頭に戻る
                        context.currentIndex = 0;
                        if (this.checkBreakpoint('forward')) {
                            this.isPaused = true;
                        }
                        return this.getExecutionState();
                    } else {
                        // ループ終了: コンテキストをポップ
                        this.executionContextStack.pop();

                        if (this.executionContextStack.length > 0) {
                            const parentContext = this.executionContextStack[this.executionContextStack.length - 1];
                            parentContext.currentIndex++;
                        }

                        if (this.executionContextStack.length === 0) {
                            this.isStopped = true;
                            return this.getExecutionState();
                        }

                        context = this.executionContextStack[this.executionContextStack.length - 1];
                        continue;
                    }
                }
            }

            // コンテキスト終了: スタックをポップ
            this.executionContextStack.pop();

            if (context.procedure) {
                this.cleanupProcedureCall(context);
            }

            if (this.executionContextStack.length > 0) {
                // 親コンテキストのインデックスを進める
                const parentContext = this.executionContextStack[this.executionContextStack.length - 1];
                parentContext.currentIndex++;
            }

            if (this.executionContextStack.length === 0) {
                this.isStopped = true;
                return this.getExecutionState();
            }

            // ブレークポイントチェック
            if (this.checkBreakpoint('forward')) {
                this.isPaused = true;
                return this.getExecutionState();
            }

            context = this.executionContextStack[this.executionContextStack.length - 1];
        }

        // 次の文を実行
        const stmt = context.stmts[context.currentIndex];

        // call文: プロシージャ呼び出し
        if (stmt.kind === 'call') {
            const program = this.getProgram();
            const callStmt = stmt as any;
            const proc = program.procedures.find(p => p.name === callStmt.name);

            if (proc && proc.body.length > 0) {
                const hasBreakpoint = this.breakpointManager.hasBreakpointInProcedure(proc);

                if (hasBreakpoint) {
                    // ブレークポイントがある場合はステップイン
                    this.setupProcedureCall(proc, callStmt.args);
                    context.currentIndex++;

                    const newContext: ExecutionContext = {
                        procedure: proc,
                        stmts: proc.body,
                        currentIndex: 0,
                        args: callStmt.args
                    };
                    this.executionContextStack.push(newContext);

                    if (this.checkBreakpoint('forward')) {
                        this.isPaused = true;
                    }
                    return this.getExecutionState();
                } else {
                    // ブレークポイントがない場合は通常実行
                    this.evalStmtPublic(stmt);
                    context.currentIndex++;
                }
            } else {
                this.evalStmtPublic(stmt);
                context.currentIndex++;
            }
        }
        // uncall文: プロシージャの逆呼び出し
        else if (stmt.kind === 'uncall') {
            const program = this.getProgram();
            const uncallStmt = stmt as any;
            const proc = program.procedures.find(p => p.name === uncallStmt.name);

            if (proc && proc.body.length > 0) {
                const hasBreakpoint = this.breakpointManager.hasBreakpointInProcedure(proc);

                if (hasBreakpoint) {
                    this.setupProcedureCall(proc, uncallStmt.args);
                    context.currentIndex++;

                    this.executionContextStack.push({
                        procedure: proc,
                        stmts: proc.body,
                        currentIndex: proc.body.length - 1,
                        args: uncallStmt.args
                    });

                    if (this.checkBreakpoint('forward')) {
                        this.isPaused = true;
                    }
                    return this.getExecutionState();
                } else {
                    this.evalStmtPublic(stmt);
                    context.currentIndex++;
                }
            } else {
                this.evalStmtPublic(stmt);
                context.currentIndex++;
            }
        }
        // if文: entry testで分岐
        else if (stmt.kind === 'if') {
            const ifStmt = stmt as any;
            const testResult = this.evalExprPublic(ifStmt.entryTest);
            const thenBranchTaken = testResult !== 0n;
            const blockToExecute = thenBranchTaken ? ifStmt.thenBlock : ifStmt.elseBlock;

            context.currentIndex++;
            const newContext: ExecutionContext = {
                procedure: null,
                stmts: blockToExecute,
                currentIndex: 0,
                ifStatement: ifStmt,
                thenBranchTaken: thenBranchTaken
            };
            this.executionContextStack.push(newContext);

            if (blockToExecute.length > 0 && this.checkBreakpoint('forward')) {
                this.isPaused = true;
            }
            return this.getExecutionState();
        }
        // local文: 新しいスコープを作成
        else if (stmt.kind === 'local') {
            const localStmt = stmt as any;

            context.currentIndex++;

            const newContext: ExecutionContext = {
                procedure: null,
                stmts: localStmt.body,
                currentIndex: 0,
                localStatement: localStmt
            };
            this.executionContextStack.push(newContext);

            // 新しいスコープを作成
            const state = this.getState();
            const newScope = new Map<string, bigint | bigint[]>();
            state.scopeStack.push(newScope);

            // 変数を初期化
            localStmt.decls.forEach((decl: any, i: number) => {
                if (decl.kind === 'int') {
                    const initValue = localStmt.initExprs[i] ? this.evalExprPublic(localStmt.initExprs[i]) : 0n;
                    newScope.set(decl.name, initValue);
                } else if (decl.kind === 'array') {
                    const arraySize = typeof decl.size === 'bigint' ? decl.size : this.evalExprPublic(decl.size);
                    newScope.set(decl.name, new Array(Number(arraySize)).fill(0n));
                } else if (decl.kind === 'stack') {
                    newScope.set(decl.name, []);
                }
            });

            if (localStmt.body.length > 0 && this.checkBreakpoint('forward')) {
                this.isPaused = true;
            }
            return this.getExecutionState();
        }
        // from文: entry testでループ開始判定
        else if (stmt.kind === 'from') {
            const fromStmt = stmt as any;
            const entryTestResult = this.evalExprPublic(fromStmt.entryTest);

            if (entryTestResult !== 0n) {
                const newContext: ExecutionContext = {
                    procedure: null,
                    stmts: fromStmt.doBlock,
                    currentIndex: 0,
                    fromStatement: fromStmt,
                    fromPhase: 'do'
                };
                this.executionContextStack.push(newContext);
            } else {
                context.currentIndex++;
            }

            if (entryTestResult !== 0n && fromStmt.doBlock.length > 0 && this.checkBreakpoint('forward')) {
                this.isPaused = true;
            }
            return this.getExecutionState();
        }
        // 通常の文: そのまま実行
        else {
            this.evalStmtPublic(stmt);
            context.currentIndex++;
        }

        // ブレークポイント判定
        if (context.currentIndex < context.stmts.length && this.checkBreakpoint('forward')) {
            this.isPaused = true;
        }

        return this.getExecutionState();
    }

    // ===== 逆方向ステップ実行 =====

    /**
     * 1ステップ逆方向に実行
     * 
     * 可逆プログラミングの原理：
     * - 各文の逆演算を実行
     * - local文の逆は delocal から始まる
     * - if文の逆は exit testで分岐を決定
     * - from文の逆は until testから始まる
     */
    stepBackwardDebug(): DebugExecutionState {
        if (!this.initialized) {
            throw new Error('プログラムがまだ初期化されていません');
        }

        // アサーション失敗フラグをクリア
        if (this.assertionFailed) {
            this.assertionFailed = false;
            this.assertionFailureInfo = null;
        }

        // 実行コンテキストスタックが空なら終了
        if (this.executionContextStack.length === 0) {
            this.isStopped = false;
            return this.getExecutionState();
        }

        let context = this.executionContextStack[this.executionContextStack.length - 1];

        // コンテキストの先頭にいる場合
        if (context.currentIndex <= 0) {
            // if文のブロック開始: entry testを逆評価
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
                        direction: this.getState().direction
                    };
                    return this.getExecutionState();
                }
            }

            // local文のブロック開始: local検証とスコープのポップ
            if (context.localStatement) {
                const localStmt = context.localStatement;
                const state = this.getState();

                // local検証 (逆方向なので初期値をチェック)
                for (let i = 0; i < localStmt.initExprs.length; i++) {
                    const initExpr = localStmt.initExprs[i];
                    if (initExpr) {
                        const initValue = this.evalExprPublic(initExpr);
                        const initDecl = localStmt.decls[i];
                        const currentValue = state.scopeStack[state.scopeStack.length - 1].get(initDecl.name);

                        if (currentValue !== initValue) {
                            this.assertionFailed = true;
                            this.assertionFailureInfo = {
                                line: localStmt.line || 0,
                                message: `local文の初期値検証が失敗（逆実行）: ${initDecl.name}の値が期待値${initValue}と異なります（実際: ${currentValue}）`,
                                procedure: this.getCurrentProcedure(),
                                direction: this.getState().direction
                            };
                            return this.getExecutionState();
                        }
                    }
                }

                // スコープをポップ
                state.scopeStack.pop();
            }

            // from文のブロック開始
            if (context.fromStatement) {
                const fromStmt = context.fromStatement;

                if (context.fromPhase === 'loop') {
                    // loopブロックの先頭 → doブロックの末尾へ
                    this.executionContextStack.pop();
                    const newContext: ExecutionContext = {
                        procedure: null,
                        stmts: fromStmt.doBlock,
                        currentIndex: fromStmt.doBlock.length,
                        fromStatement: fromStmt,
                        fromPhase: 'do'
                    };
                    this.executionContextStack.push(newContext);

                    if (this.checkBreakpoint('backward')) {
                        this.isPaused = true;
                    }
                    return this.getExecutionState();
                } else if (context.fromPhase === 'do') {
                    // doブロックの先頭: entry testを逆評価
                    const entryTestResult = this.evalExprPublic(fromStmt.entryTest);

                    if (entryTestResult === 0n) {
                        // entry testが偽: ループに入らなかったはず
                        this.assertionFailed = true;
                        this.assertionFailureInfo = {
                            line: fromStmt.line || 0,
                            message: 'from文のentry test逆評価が失敗: ループに入ったはずだが、entry testが偽です',
                            procedure: this.getCurrentProcedure(),
                            direction: this.getState().direction
                        };
                        return this.getExecutionState();
                    }

                    // ループから出る
                    this.executionContextStack.pop();

                    if (this.executionContextStack.length > 0) {
                        const parentContext = this.executionContextStack[this.executionContextStack.length - 1];
                        // 親コンテキストのインデックスは既にfrom文の次を指しているので、戻す
                        parentContext.currentIndex--;
                    }

                    if (this.executionContextStack.length === 0) {
                        this.isStopped = false;
                        return this.getExecutionState();
                    }

                    if (this.checkBreakpoint('backward')) {
                        this.isPaused = true;
                    }
                    return this.getExecutionState();
                }
            }

            // コンテキストの先頭: スタックをポップ
            this.executionContextStack.pop();

            if (context.procedure) {
                this.cleanupProcedureCall(context);
            }

            if (this.executionContextStack.length > 0) {
                const parentContext = this.executionContextStack[this.executionContextStack.length - 1];
                parentContext.currentIndex--;
            }

            if (this.executionContextStack.length === 0) {
                this.isStopped = false;
                return this.getExecutionState();
            }

            if (this.checkBreakpoint('backward')) {
                this.isPaused = true;
            }
            return this.getExecutionState();
        }

        // 前の文を逆実行
        context.currentIndex--;
        const stmt = context.stmts[context.currentIndex];

        // 文の種類によって逆実行
        if (stmt.kind === 'call') {
            // callの逆はuncallと同じ
            const program = this.getProgram();
            const callStmt = stmt as any;
            const proc = program.procedures.find(p => p.name === callStmt.name);

            if (proc && proc.body.length > 0) {
                const hasBreakpoint = this.breakpointManager.hasBreakpointInProcedure(proc);

                if (hasBreakpoint) {
                    this.setupProcedureCall(proc, callStmt.args);

                    this.executionContextStack.push({
                        procedure: proc,
                        stmts: proc.body,
                        currentIndex: proc.body.length,
                        args: callStmt.args
                    });

                    if (this.checkBreakpoint('backward')) {
                        this.isPaused = true;
                    }
                    return this.getExecutionState();
                } else {
                    // 逆実行（uncallと同等）
                    const state = this.getState();
                    const oldDirection = state.direction;
                    state.direction = 'backward';
                    this.evalStmtPublic({ ...stmt, kind: 'uncall' } as any);
                    state.direction = oldDirection;
                }
            }
        }
        else if (stmt.kind === 'uncall') {
            // uncallの逆はcallと同じ
            const program = this.getProgram();
            const uncallStmt = stmt as any;
            const proc = program.procedures.find(p => p.name === uncallStmt.name);

            if (proc && proc.body.length > 0) {
                const hasBreakpoint = this.breakpointManager.hasBreakpointInProcedure(proc);

                if (hasBreakpoint) {
                    this.setupProcedureCall(proc, uncallStmt.args);

                    this.executionContextStack.push({
                        procedure: proc,
                        stmts: proc.body,
                        currentIndex: 0,
                        args: uncallStmt.args
                    });

                    if (this.checkBreakpoint('backward')) {
                        this.isPaused = true;
                    }
                    return this.getExecutionState();
                } else {
                    // 逆実行（callと同等）
                    const state = this.getState();
                    const oldDirection = state.direction;
                    state.direction = 'backward';
                    this.evalStmtPublic({ ...stmt, kind: 'call' } as any);
                    state.direction = oldDirection;
                }
            }
        }
        else if (stmt.kind === 'if') {
            // if文の逆: exit testで分岐を決定してブロックの末尾から開始
            const ifStmt = stmt as any;
            const exitTestResult = this.evalExprPublic(ifStmt.exitTest);
            const thenBranchTaken = exitTestResult !== 0n;
            const blockToExecute = thenBranchTaken ? ifStmt.thenBlock : ifStmt.elseBlock;

            const newContext: ExecutionContext = {
                procedure: null,
                stmts: blockToExecute,
                currentIndex: blockToExecute.length,
                ifStatement: ifStmt,
                thenBranchTaken: thenBranchTaken
            };
            this.executionContextStack.push(newContext);

            if (this.checkBreakpoint('backward')) {
                this.isPaused = true;
            }
            return this.getExecutionState();
        }
        else if (stmt.kind === 'local') {
            // local文の逆: delocalから始まる（ブロックの末尾から）
            const localStmt = stmt as any;

            const newContext: ExecutionContext = {
                procedure: null,
                stmts: localStmt.body,
                currentIndex: localStmt.body.length,
                localStatement: localStmt
            };
            this.executionContextStack.push(newContext);

            // 新しいスコープを作成（exit値で初期化）
            const state = this.getState();
            const newScope = new Map<string, bigint | bigint[]>();
            state.scopeStack.push(newScope);

            localStmt.decls.forEach((decl: any, i: number) => {
                if (decl.kind === 'int') {
                    const exitValue = localStmt.exitExprs[i] ? this.evalExprPublic(localStmt.exitExprs[i]) : 0n;
                    newScope.set(decl.name, exitValue);
                } else if (decl.kind === 'array') {
                    const arraySize = typeof decl.size === 'bigint' ? decl.size : this.evalExprPublic(decl.size);
                    newScope.set(decl.name, new Array(Number(arraySize)).fill(0n));
                } else if (decl.kind === 'stack') {
                    newScope.set(decl.name, []);
                }
            });

            if (this.checkBreakpoint('backward')) {
                this.isPaused = true;
            }
            return this.getExecutionState();
        }
        else if (stmt.kind === 'from') {
            // from文の逆: untilから始まる
            const fromStmt = stmt as any;
            const exitTestResult = this.evalExprPublic(fromStmt.exitTest);

            if (exitTestResult !== 0n) {
                // ループから出たところ: loopブロックの末尾から開始
                const newContext: ExecutionContext = {
                    procedure: null,
                    stmts: fromStmt.loopBlock,
                    currentIndex: fromStmt.loopBlock.length,
                    fromStatement: fromStmt,
                    fromPhase: 'loop'
                };
                this.executionContextStack.push(newContext);

                if (this.checkBreakpoint('backward')) {
                    this.isPaused = true;
                }
                return this.getExecutionState();
            } else {
                // ループに入らなかった
                // 何もしない
            }
        }
        else {
            // 通常の文: 逆実行
            const state = this.getState();
            const oldDirection = state.direction;
            state.direction = 'backward';
            this.evalStmtPublic(stmt);
            state.direction = oldDirection;
        }

        // ブレークポイント判定
        if (this.checkBreakpoint('backward')) {
            this.isPaused = true;
        }

        return this.getExecutionState();
    }

    // ===== Continue実行 =====

    continueExecution(): DebugExecutionState {
        if (!this.initialized) {
            this.initialize();
        }

        if (this.isStopped) {
            return this.getExecutionState();
        }

        this.isPaused = false;
        this.pauseRequested = false;

        // アサーション失敗フラグをクリア
        if (this.assertionFailed) {
            this.assertionFailed = false;
            this.assertionFailureInfo = null;
        }

        while (!this.isStopped && !this.isPaused && !this.pauseRequested) {
            this.stepForwardDebug();
        }

        if (this.pauseRequested) {
            this.isPaused = true;
            this.pauseRequested = false;
        }

        return this.getExecutionState();
    }

    reverseContinue(): DebugExecutionState {
        if (!this.initialized) {
            throw new Error('プログラムがまだ初期化されていません');
        }

        this.isPaused = false;
        this.pauseRequested = false;

        while (this.executionContextStack.length > 0 && !this.isPaused && !this.pauseRequested) {
            this.stepBackwardDebug();
        }

        if (this.pauseRequested) {
            this.isPaused = true;
            this.pauseRequested = false;
        }

        return this.getExecutionState();
    }

    // ===== Step In/Out =====

    stepInDebug(): DebugExecutionState {
        if (!this.initialized) {
            this.initialize();
        }

        if (this.isStopped) {
            return this.getExecutionState();
        }

        this.isPaused = false;

        // Step Inは常にプロシージャに入る
        return this.stepForwardDebug();
    }

    stepOutDebug(): DebugExecutionState {
        if (!this.initialized) {
            throw new Error('プログラムがまだ初期化されていません');
        }

        if (this.isStopped) {
            return this.getExecutionState();
        }

        this.isPaused = false;

        const initialDepth = this.executionContextStack.length;

        while (!this.isStopped && this.executionContextStack.length >= initialDepth) {
            this.stepForwardDebug();
        }

        return this.getExecutionState();
    }

    // ===== ヘルパーメソッド =====

    private checkBreakpoint(direction: Direction): boolean {
        const line = this.getCurrentLine();
        return this.breakpointManager.shouldBreak(line, direction);
    }

    getExecutionState(): DebugExecutionState {
        const state = this.getState();
        const context = this.executionContextStack[this.executionContextStack.length - 1];

        // スコープ情報を構築
        const scopes = state.scopeStack.map((scope, index) => {
            const variables = new Map<string, { value: bigint | bigint[], type: VarTypeInfo }>();
            scope.forEach((value, name) => {
                const type = state.varTypes.get(name) || 'int';
                variables.set(name, { value, type });
            });
            return { depth: index + 1, variables };
        });

        // コールスタックを構築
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
            direction: state.direction,
            isStopped: this.isStopped,
            isPaused: this.isPaused,
            globalStore: new Map(state.store),
            scopes,
            callStack
        };
    }

    getCurrentLine(): number {
        if (this.executionContextStack.length === 0) return 0;
        
        const context = this.executionContextStack[this.executionContextStack.length - 1];
        if (context.currentIndex >= context.stmts.length) {
            return 0;
        }
        
        const stmt = context.stmts[context.currentIndex];
        return stmt?.line || 0;
    }

    getCurrentProcedure(): string {
        for (let i = this.executionContextStack.length - 1; i >= 0; i--) {
            const context = this.executionContextStack[i];
            if (context.procedure) {
                return context.procedure.name;
            }
        }
        return 'main';
    }

    getCurrentStatement(): Stmt | null {
        if (this.executionContextStack.length === 0) return null;
        
        const context = this.executionContextStack[this.executionContextStack.length - 1];
        if (context.currentIndex >= context.stmts.length) return null;
        
        return context.stmts[context.currentIndex];
    }

    getAssertionFailureInfo(): AssertionFailureInfo | null {
        return this.assertionFailureInfo;
    }

    getVariable(name: string): { value: bigint | bigint[], type: VarTypeInfo } | null {
        const state = this.getState();
        
        // スコープスタックを内側から外側へ検索
        for (let i = state.scopeStack.length - 1; i >= 0; i--) {
            const scope = state.scopeStack[i];
            if (scope.has(name)) {
                const value = scope.get(name)!;
                const type = state.varTypes.get(name) || 'int';
                return { value, type };
            }
        }
        
        // グローバルストアを検索
        if (state.store.has(name)) {
            const value = state.store.get(name)!;
            const type = state.varTypes.get(name) || 'int';
            return { value, type };
        }
        
        return null;
    }

    printStore(): string {
        return this.getState().printStore();
    }

    // ===== 内部メソッド（親クラスのprotectedメソッドにアクセス） =====

    private evalStmtPublic(stmt: Stmt): void {
        this.evalStmt(stmt);
    }

    private evalExprPublic(expr: any): bigint {
        return this.evalExpr(expr);
    }

    private setupProcedureCall(proc: Procedure, args: any[]): void {
        const state = this.getState();

        const argValues = args.map((arg: any) => {
            if (arg.kind === 'variable') {
                const value = this.getVar(arg.name);
                if (value === undefined) {
                    throw new Error(`未定義の変数: ${arg.name}`);
                }
                return value;
            } else if (arg.kind === 'array-access') {
                const arrayValue = this.getVar(arg.name);
                if (!Array.isArray(arrayValue)) {
                    throw new Error(`${arg.name} は配列ではありません`);
                }
                const index = this.evalExprPublic(arg.index);
                return arrayValue[Number(index)] || 0n;
            } else {
                return this.evalExprPublic(arg);
            }
        });

        const newScope = new Map<string, bigint | bigint[]>();
        state.scopeStack.push(newScope);

        proc.params.forEach((param: any, idx: number) => {
            newScope.set(param.name, argValues[idx]);
        });

        proc.localVars.forEach((localVar: any) => {
            if (localVar.kind === 'int') {
                newScope.set(localVar.name, 0n);
            } else if (localVar.kind === 'array') {
                const size = typeof localVar.size === 'bigint' ? localVar.size : this.evalExprPublic(localVar.size);
                newScope.set(localVar.name, new Array(Number(size)).fill(0n));
            } else if (localVar.kind === 'stack') {
                newScope.set(localVar.name, []);
            }
        });
    }

    private cleanupProcedureCall(context: ExecutionContext): void {
        if (!context.procedure || !context.args) return;

        const state = this.getState();
        const proc = context.procedure;

        const currentScope = state.scopeStack[state.scopeStack.length - 1];

        context.args.forEach((arg: any, idx: number) => {
            if (arg.kind === 'variable' || arg.kind === 'array-access') {
                const param = proc.params[idx];
                const paramValue = currentScope.get(param.name);
                
                if (paramValue === undefined) {
                    throw new Error(`パラメータ ${param.name} が見つかりません`);
                }
                
                if (arg.kind === 'variable') {
                    this.setVar(arg.name, paramValue);
                } else if (arg.kind === 'array-access') {
                    const arrayValue = this.getVar(arg.name);
                    if (!Array.isArray(arrayValue)) {
                        throw new Error(`${arg.name} は配列ではありません`);
                    }
                    const index = this.evalExprPublic(arg.index);
                    arrayValue[Number(index)] = paramValue as bigint;
                }
            }
        });

        state.scopeStack.pop();
    }
}
