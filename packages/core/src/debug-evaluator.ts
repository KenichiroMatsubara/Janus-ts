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

    /**
     * デバッグセッションを強制終了
     */
    stopExecution(): void {
        console.log('\n=== デバッグセッション強制終了 ===');
        this.isStopped = true;
        this.isPaused = false;
        
        // 現在の変数状態を出力
        console.log('\n現在の変数状態:');
        const state = this.getState();
        state.store.forEach((value, key) => {
            console.log(`  ${key} = ${value}`);
        });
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
            return this.getExecutionStateWithLog();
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
            return this.getExecutionStateWithLog();
        }

        let context = this.executionContextStack[this.executionContextStack.length - 1];

        // 文実行ループ：ブロック終了するまで、または停止条件まで実行
        while (true) {
            // コンテキスト終了チェック
            while (context.currentIndex >= context.stmts.length) {
            console.log(`[stepForward] ブロック終了: context=${this.executionContextStack.length - 1}, currentIndex=${context.currentIndex}, stmts.length=${context.stmts.length}, ifStatement=${!!context.ifStatement}, localStatement=${!!context.localStatement}, fromStatement=${!!context.fromStatement}`);
            // if文のブロック終了: exit testを評価
            if (context.ifStatement) {
                const ifStmt = context.ifStatement;
                
                // fi行で停止できるようpseudoLineを設定してからexit testを評価
                if (context.pseudoLine === undefined) {
                    context.pseudoLine = ifStmt.fiLine;
                    if (this.checkBreakpoint('forward')) {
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
                        direction: this.getState().direction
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
                    if (this.checkBreakpoint('forward')) {
                        this.isPaused = true;
                    }
                    return this.getExecutionStateWithLog();
                }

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
                            return this.getExecutionStateWithLog();
                        }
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
                        
                        if (this.checkBreakpoint('forward')) {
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
                            direction: this.getState().direction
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
                    
                    if (this.checkBreakpoint('forward')) {
                        this.isPaused = true;
                    }
                    return this.getExecutionStateWithLog();
                }
            }

            // コンテキスト終了: スタックをポップ
            console.log(`[stepForward] コンテキストポップ: 残りスタック=${this.executionContextStack.length - 1}, procedure=${context.procedure?.name || 'null'}`);
            this.executionContextStack.pop();

            if (context.procedure) {
                this.cleanupProcedureCall(context);
            }

            if (this.executionContextStack.length === 0) {
                console.log(`[stepForward] プログラム終了: スタックが空になりました`);
                this.isStopped = true;
                return this.getExecutionStateWithLog();
            }

            // ブレークポイントチェック
            if (this.checkBreakpoint('forward')) {
                this.isPaused = true;
                return this.getExecutionStateWithLog();
            }

                context = this.executionContextStack[this.executionContextStack.length - 1];
            }

            // 次の文を実行
            const stmt = context.stmts[context.currentIndex];        // call文: プロシージャ呼び出し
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
                    context.pseudoLine = undefined;  // 親コンテキストの pseudoLine をクリア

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
                    return this.getExecutionStateWithLog();
                } else {
                    // ブレークポイントがない場合は通常実行
                    this.evalStmtPublic(stmt);
                    context.currentIndex++;
                    context.pseudoLine = undefined;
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
                    return this.getExecutionStateWithLog();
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
            context.pseudoLine = undefined;  // 親コンテキストの pseudoLine をクリア
            const newContext: ExecutionContext = {
                procedure: null,
                stmts: blockToExecute,
                currentIndex: 0,
                ifStatement: ifStmt,
                thenBranchTaken: thenBranchTaken,
                pseudoLine: thenBranchTaken ? ifStmt.thenLine : ifStmt.elseLine  // then/else行で停止
            };
            this.executionContextStack.push(newContext);

            if (blockToExecute.length > 0 && this.checkBreakpoint('forward')) {
                this.isPaused = true;
            }
            return this.getExecutionStateWithLog();
        }
        // local文: 新しいスコープを作成
        else if (stmt.kind === 'local') {
            const localStmt = stmt as any;

            context.currentIndex++;
            context.pseudoLine = undefined;  // 親コンテキストの pseudoLine をクリア

            const newContext: ExecutionContext = {
                procedure: null,
                stmts: localStmt.body,
                currentIndex: 0,
                localStatement: localStmt,
                pseudoLine: localStmt.line  // local行で停止（変数初期化後）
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
                    state.varTypes.set(decl.name, 'int');
                } else if (decl.kind === 'array') {
                    const arraySize = typeof decl.size === 'bigint' ? decl.size : this.evalExprPublic(decl.size);
                    newScope.set(decl.name, new Array(Number(arraySize)).fill(0n));
                    state.varTypes.set(decl.name, 'array');
                } else if (decl.kind === 'stack') {
                    newScope.set(decl.name, []);
                    state.varTypes.set(decl.name, 'stack');
                }
            });

            if (localStmt.body.length > 0 && this.checkBreakpoint('forward')) {
                this.isPaused = true;
            }
            return this.getExecutionStateWithLog();
        }
        // from文: entry testでループ開始判定
        else if (stmt.kind === 'from') {
            const fromStmt = stmt as any;
            const entryTestResult = this.evalExprPublic(fromStmt.entryTest);

            if (entryTestResult !== 0n) {
                context.currentIndex++;  // if文と同じように、コンテキストをプッシュする前に増やす
                context.pseudoLine = undefined;  // 親コンテキストの pseudoLine をクリア
                const newContext: ExecutionContext = {
                    procedure: null,
                    stmts: fromStmt.doBlock,
                    currentIndex: 0,
                    fromStatement: fromStmt,
                    fromPhase: 'do',
                    pseudoLine: fromStmt.doLine  // do行で停止
                };
                this.executionContextStack.push(newContext);
            } else {
                context.currentIndex++;
                context.pseudoLine = undefined;
            }

            if (entryTestResult !== 0n && fromStmt.doBlock.length > 0 && this.checkBreakpoint('forward')) {
                this.isPaused = true;
            }
            return this.getExecutionStateWithLog();
        }
            // 通常の文: そのまま実行
            else {
                // pseudoLineをクリア（文を実行する前に）
                context.pseudoLine = undefined;
                
                this.evalStmtPublic(stmt);
                context.currentIndex++;
                
                // ブレークポイント判定
                if (this.checkBreakpoint('forward')) {
                    this.isPaused = true;
                    return this.getExecutionStateWithLog();
                }

                // ブロック終了時はループバックして処理（Line 0回避）
                if (context.currentIndex >= context.stmts.length) {
                    continue;
                }

                return this.getExecutionStateWithLog();
            }
        }  // while(true) の終わり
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
            this.isStopped = true;  // 実行終了
            return this.getExecutionStateWithLog();
        }

        let context = this.executionContextStack[this.executionContextStack.length - 1];
        
        // プログラムの先頭での逆実行を防止
        if (context.currentIndex <= 0 && !context.procedure && 
            this.executionContextStack.length === 1) {
            console.log('\n=== プログラムの先頭に到達しました ===');
            console.log('これ以上逆実行できません。');
            this.isStopped = true;
            return this.getExecutionStateWithLog();
        }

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
                    return this.getExecutionStateWithLog();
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
                            return this.getExecutionStateWithLog();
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
                    return this.getExecutionStateWithLog();
                } else if (context.fromPhase === 'do') {
                    // doブロックの先頭に到達: entry testをチェック
                    const fromStmt = context.fromStatement;
                    const entryTestResult = this.evalExprPublic(fromStmt.entryTest);

                    if (entryTestResult !== 0n) {
                        // entry testが真: ループから抜ける
                        this.executionContextStack.pop();

                        if (this.executionContextStack.length === 0) {
                            this.isStopped = true;
                            return this.getExecutionStateWithLog();
                        }

                        if (this.checkBreakpoint('backward')) {
                            this.isPaused = true;
                        }
                        return this.getExecutionStateWithLog();
                    } else {
                        // entry testが偽: loopブロックに移動
                        context.fromPhase = 'loop';
                        context.currentIndex = fromStmt.loopBlock.length;
                        context.stmts = fromStmt.loopBlock;

                        if (this.checkBreakpoint('backward')) {
                            this.isPaused = true;
                        }
                        return this.getExecutionStateWithLog();
                    }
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
                this.isStopped = true;  // 実行終了
                return this.getExecutionStateWithLog();
            }

            if (this.checkBreakpoint('backward')) {
                this.isPaused = true;
            }
            return this.getExecutionStateWithLog();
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
                    return this.getExecutionStateWithLog();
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
                    return this.getExecutionStateWithLog();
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
            return this.getExecutionStateWithLog();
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
            return this.getExecutionStateWithLog();
        }
        else if (stmt.kind === 'from') {
            // from文の逆: entry testは既にチェック済み（doブロックから抜ける時）
            // ここでは何もしない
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

        return this.getExecutionStateWithLog();
    }

    // ===== Continue実行 =====

    continueExecution(): DebugExecutionState {
        if (!this.initialized) {
            this.initialize();
        }

        if (this.isStopped) {
            return this.getExecutionStateWithLog();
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

        return this.getExecutionStateWithLog();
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

        return this.getExecutionStateWithLog();
    }

    // ===== Step In/Out =====

    stepInDebug(): DebugExecutionState {
        if (!this.initialized) {
            this.initialize();
        }

        if (this.isStopped) {
            return this.getExecutionStateWithLog();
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
            return this.getExecutionStateWithLog();
        }

        this.isPaused = false;

        const initialDepth = this.executionContextStack.length;

        while (!this.isStopped && this.executionContextStack.length >= initialDepth) {
            this.stepForwardDebug();
        }

        return this.getExecutionStateWithLog();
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
                console.log(`[getExecutionState] scope[${index}]: ${name} = ${value} (type=${type})`);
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
        
        // 通常の文がある場合は、その行番号を優先
        if (context.currentIndex < context.stmts.length) {
            const stmt = context.stmts[context.currentIndex];
            const line = stmt?.line || 0;
            return line;
        }
        
        // ブロック終了時: 制御構造の終端行（loop、until、fi、delocalなど）
        if (context.pseudoLine !== undefined) {
            return context.pseudoLine;
        }
        
        // if文のブロック終了時の行番号を決定
        if (context.ifStatement) {
            const ifStmt = context.ifStatement;
            // if文のブロック終了 → fi行（exit test評価前）
            return ifStmt.fiLine || 0;
        }
        
        // local文のブロック終了時の行番号を決定
        if (context.localStatement) {
            const localStmt = context.localStatement;
            // local文のブロック終了 → delocal行（exit検証前）
            return localStmt.delocalLine || 0;
        }
        
        // from文のブロック終了時の行番号を決定
        if (context.fromStatement) {
            const fromStmt = context.fromStatement;
            if (context.fromPhase === 'do') {
                // doブロック終了 → until行
                return fromStmt.untilLine || 0;
            } else if (context.fromPhase === 'loop') {
                // loopブロック終了 → from行（entry test再チェック）
                return fromStmt.line || 0;
            }
        }
        
        // プログラム終了など、どの制御構造にも該当しない場合
        console.log(`[getCurrentLine] Line 0 returned: context=${this.executionContextStack.length - 1}, currentIndex=${context.currentIndex}, stmts.length=${context.stmts.length}, pseudoLine=${context.pseudoLine}, ifStatement=${!!context.ifStatement}, localStatement=${!!context.localStatement}, fromStatement=${!!context.fromStatement}`);
        return 0;
    }

    /**
     * 実行状態を取得し、Line 0 の場合のみログ出力する
     */
    private getExecutionStateWithLog(): DebugExecutionState {
        const state = this.getExecutionState();
        console.log(`[getExecutionState] currentLine=${state.currentLine}, isStopped=${state.isStopped}, scopeStack.length=${this.getState().scopeStack.length}`);
        return state;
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

        // プロシージャの変数の型情報を削除
        proc.params.forEach((param: any) => {
            state.varTypes.delete(param.name);
        });
        proc.localVars.forEach((localVar: any) => {
            state.varTypes.delete(localVar.name);
        });

        state.scopeStack.pop();
    }
}
