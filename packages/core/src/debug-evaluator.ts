// ============================================================
// デバッグ評価器
// Janusプログラムのステップ実行、ブレークポイント管理、状態インスペクションを提供
// ============================================================

import { Evaluator, EvaluatorState, Store, VarTypeInfo, Direction, Scope } from './evaluator.js';
import { Program, Stmt, Procedure, Expr, VarDecl } from './ast.js';

/**
 * if文ステートメント型
 */
type IfStmt = Extract<Stmt, { kind: 'if' }>;

/**
 * local文ステートメント型
 */
type LocalStmt = Extract<Stmt, { kind: 'local' }>;

/**
 * from文ステートメント型
 */
type FromStmt = Extract<Stmt, { kind: 'from' }>;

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
 * 実行履歴エントリ
 * 各ステップの状態を保持
 */
export interface ExecutionHistoryEntry {
    // 状態スナップショット
    store: Store;
    varTypes: Map<string, VarTypeInfo>;
    scopeStack: Scope[];
    
    // 実行コンテキストスタック（プロシージャ呼び出しスタック）
    executionContextStack: Array<{
        procedureName: string | null;
        currentIndex: number;
        stmtsLength: number;
    }>;
    
    // 実行コンテキスト（後方互換用）
    stmtIndex: number;
    line: number;
    procedure: string;
    direction: Direction;
    
    // 呼び出しスタック
    callStack: CallStackEntry[];
    
    // タイムスタンプ
    timestamp: number;
}

/**
 * 呼び出しスタックエントリ
 */
export interface CallStackEntry {
    procedure: string;
    line: number;
    stmtIndex: number;
}

/**
 * 実行コンテキスト(プロシージャ実行中の状態)
 */
interface ExecutionContext {
    procedure: Procedure | null; // nullの場合はmain、またはif文などのブロック
    stmts: Stmt[];
    currentIndex: number;
    args?: Expr[]; // 呼び出し時の引数（書き戻し用）
    savedParams?: Map<string, bigint | bigint[]>;
    ifStatement?: IfStmt; // if文の場合、exit testを評価するために保存
    thenBranchTaken?: boolean; // if文でthenブランチを通ったかどうか
    localStatement?: LocalStmt; // local文の場合、exit時の検証に使用
    fromStatement?: FromStmt; // from文の場合、ループ制御に使用
    fromPhase?: 'do' | 'loop'; // from文のフェーズ（doブロックかloopブロックか）
}

/**
 * スコープ情報
 */
export interface ScopeInfo {
    name: string;
    depth: number;
    type: 'global' | 'local' | 'procedure';
    variables: Map<string, StoreValue>;
}

/**
 * ストアの値
 */
export type StoreValue = {
    type: 'int' | 'array' | 'stack';
    value: bigint | bigint[];
};

/**
 * デバッグ実行状態
 */
export interface DebugExecutionState {
    // プログラムカウンタ
    currentLine: number;
    currentProcedure: string;
    currentStmtIndex: number;
    
    // 実行状態
    direction: Direction;
    isPaused: boolean;
    isStopped: boolean;
    
    // スコープ情報
    scopes: ScopeInfo[];
    
    // グローバル変数
    globalStore: Store;
    
    // 呼び出しスタック
    callStack: CallStackEntry[];
    
    // 実行可能かどうか
    canStepForward: boolean;
    canStepBackward: boolean;
}

/**
 * ブレークポイント管理クラス
 */
export class BreakpointManager {
    private breakpoints: Map<number, BreakpointInfo> = new Map();
    private nextId: number = 0;
    
    /**
     * ブレークポイントを設置
     */
    setBreakpoint(
        line: number,
        direction: 'forward' | 'backward' | 'both' = 'both'
    ): BreakpointInfo {
        const id = `bp-${this.nextId++}`;
        const bp: BreakpointInfo = {
            id,
            line,
            direction,
            enabled: true,
            hitCount: 0,
        };
        this.breakpoints.set(line, bp);
        return bp;
    }
    
    /**
     * ブレークポイントを削除
     */
    removeBreakpoint(line: number): boolean {
        return this.breakpoints.delete(line);
    }
    
    /**
     * すべてのブレークポイントをクリア
     */
    clearAll(): void {
        this.breakpoints.clear();
    }
    
    /**
     * 指定行にブレークポイントがあるかチェック
     */
    isBreakpointAt(line: number, direction: 'forward' | 'backward'): boolean {
        const bp = this.breakpoints.get(line);
        if (!bp || !bp.enabled) return false;
        
        // ヒットカウントを増やす
        if (bp.hitCount !== undefined) {
            bp.hitCount++;
        }
        
        return bp.direction === 'both' || bp.direction === direction;
    }
    
    /**
     * 指定プロシージャ内にブレークポイントがあるかチェック
     */
    hasBreakpointInProcedure(proc: Procedure): boolean {
        if (!proc.body || proc.body.length === 0) return false;
        
        for (const stmt of proc.body) {
            if (stmt.line && this.breakpoints.has(stmt.line)) {
                const bp = this.breakpoints.get(stmt.line);
                if (bp && bp.enabled) {
                    return true;
                }
            }
            // if文やfrom文などのネストした構造もチェック
            if (this.hasBreakpointInStmt(stmt)) {
                return true;
            }
        }
        return false;
    }
    
    /**
     * ステートメント内にブレークポイントがあるかチェック（再帰的）
     */
    private hasBreakpointInStmt(stmt: any): boolean {
        // if文のチェック
        if (stmt.kind === 'if') {
            // thenBlockのチェック
            if (stmt.thenBlock && Array.isArray(stmt.thenBlock)) {
                for (const s of stmt.thenBlock) {
                    if (s.line && this.breakpoints.has(s.line)) {
                        const bp = this.breakpoints.get(s.line);
                        if (bp && bp.enabled) return true;
                    }
                    if (this.hasBreakpointInStmt(s)) return true;
                }
            }
            // elseBlockのチェック
            if (stmt.elseBlock && Array.isArray(stmt.elseBlock)) {
                for (const s of stmt.elseBlock) {
                    if (s.line && this.breakpoints.has(s.line)) {
                        const bp = this.breakpoints.get(s.line);
                        if (bp && bp.enabled) return true;
                    }
                    if (this.hasBreakpointInStmt(s)) return true;
                }
            }
        }
        
        // from文のチェック
        if (stmt.kind === 'from') {
            // doBlockのチェック
            if (stmt.doBlock && Array.isArray(stmt.doBlock)) {
                for (const s of stmt.doBlock) {
                    if (s.line && this.breakpoints.has(s.line)) {
                        const bp = this.breakpoints.get(s.line);
                        if (bp && bp.enabled) return true;
                    }
                    if (this.hasBreakpointInStmt(s)) return true;
                }
            }
            // loopBlockのチェック
            if (stmt.loopBlock && Array.isArray(stmt.loopBlock)) {
                for (const s of stmt.loopBlock) {
                    if (s.line && this.breakpoints.has(s.line)) {
                        const bp = this.breakpoints.get(s.line);
                        if (bp && bp.enabled) return true;
                    }
                    if (this.hasBreakpointInStmt(s)) return true;
                }
            }
        }
        
        // local文のチェック
        if (stmt.kind === 'local' && stmt.body) {
            for (const s of stmt.body) {
                if (s.line && this.breakpoints.has(s.line)) {
                    const bp = this.breakpoints.get(s.line);
                    if (bp && bp.enabled) return true;
                }
                if (this.hasBreakpointInStmt(s)) return true;
            }
        }
        
        return false;
    }
    
    /**
     * すべてのブレークポイントを取得
     */
    list(): BreakpointInfo[] {
        return Array.from(this.breakpoints.values());
    }
    
    /**
     * 特定のブレークポイントを取得
     */
    getBreakpoint(line: number): BreakpointInfo | undefined {
        return this.breakpoints.get(line);
    }
}

/**
 * 実行履歴管理クラス
 */
export class ExecutionHistory {
    private entries: ExecutionHistoryEntry[] = [];
    private currentIndex: number = -1;
    
    /**
     * 履歴に追加
     */
    record(entry: ExecutionHistoryEntry): void {
        // 現在地点以降の履歴を削除（前に戻った後に新しく実行した場合）
        this.entries = this.entries.slice(0, this.currentIndex + 1);
        this.entries.push(entry);
        this.currentIndex++;
    }
    
    /**
     * 現在の履歴を取得
     */
    getCurrent(): ExecutionHistoryEntry | null {
        if (this.currentIndex < 0 || this.currentIndex >= this.entries.length) {
            return null;
        }
        return this.entries[this.currentIndex];
    }
    
    /**
     * 前の履歴に移動
     */
    goBack(): ExecutionHistoryEntry | null {
        if (this.currentIndex > 0) {
            this.currentIndex--;
        }
        return this.getCurrent();
    }
    
    /**
     * 次の履歴に移動
     */
    goForward(): ExecutionHistoryEntry | null {
        if (this.currentIndex < this.entries.length - 1) {
            this.currentIndex++;
        }
        return this.getCurrent();
    }
    
    /**
     * 履歴をリセット
     */
    clear(): void {
        this.entries = [];
        this.currentIndex = -1;
    }
    
    /**
     * 履歴の長さ
     */
    length(): number {
        return this.entries.length;
    }
    
    /**
     * 現在のインデックス
     */
    getCurrentIndex(): number {
        return this.currentIndex;
    }
    
    /**
     * 最後の履歴エントリを削除
     * アサーション失敗時に使用
     */
    removeLast(): void {
        if (this.entries.length > 0 && this.currentIndex === this.entries.length - 1) {
            this.entries.pop();
            this.currentIndex--;
        }
    }
    
    /**
     * すべての履歴を取得
     */
    getAll(): ExecutionHistoryEntry[] {
        return this.entries;
    }
}

/**
 * デバッグ評価器
 * 通常のEvaluatorを拡張し、デバッグ機能を追加
 */
/**
 * アサーション失敗情報
 */
export interface AssertionFailureInfo {
    line: number;
    message: string;
    procedure: string;
    direction: Direction;
}

export class DebugEvaluator extends Evaluator {
    private breakpointManager: BreakpointManager;
    private executionHistory: ExecutionHistory;
    private isPaused: boolean = false;
    private isStopped: boolean = false;
    private pauseRequested: boolean = false;
    private currentProcedureName: string = 'main';
    private initialized: boolean = false;
    private executionContextStack: ExecutionContext[] = [];
    private assertionFailed: boolean = false;
    private assertionFailureInfo: AssertionFailureInfo | null = null;
    
    constructor(program: Program) {
        super(program);
        this.breakpointManager = new BreakpointManager();
        this.executionHistory = new ExecutionHistory();
    }
    
    /**
     * デバッガーを初期化
     */
    initialize(): void {
        if (this.initialized) return;
        
        // ブレークポイントをクリア（前のセッションの影響を排除）
        this.breakpointManager.clearAll();
        
        // mainのローカル変数を初期化
        const program = this.getProgram();
        const state = this.getState();
        
        for (const decl of program.main.localVars) {
            if (decl.kind === 'int') {
                state.store.set(decl.name, 0n);
                state.varTypes.set(decl.name, 'int');
            } else if (decl.kind === 'array') {
                const arraySize = typeof decl.size === 'bigint' 
                    ? decl.size 
                    : this.evalExprPublic(decl.size);
                state.store.set(decl.name, new Array(Number(arraySize)).fill(0n));
                state.varTypes.set(decl.name, 'array');
            } else if (decl.kind === 'stack') {
                state.store.set(decl.name, []);
                state.varTypes.set(decl.name, 'stack');
            }
        }
        
        // 初期実行コンテキストを設定（main）
        this.executionContextStack = [{
            procedure: null,
            stmts: program.main.body,
            currentIndex: 0
        }];
        
        // 初期状態を履歴に記録
        this.recordHistory('forward');
        this.initialized = true;
    }
    
    // ===== ブレークポイント API =====
    
    /**
     * ブレークポイントを設置
     */
    setBreakpoint(
        line: number,
        direction?: 'forward' | 'backward' | 'both'
    ): BreakpointInfo {
        return this.breakpointManager.setBreakpoint(line, direction || 'both');
    }
    
    /**
     * ブレークポイントを削除
     */
    removeBreakpoint(line: number): boolean {
        return this.breakpointManager.removeBreakpoint(line);
    }
    
    /**
     * すべてのブレークポイントをクリア
     */
    clearAllBreakpoints(): void {
        this.breakpointManager.clearAll();
    }
    
    /**
     * すべてのブレークポイントをリスト
     */
    listBreakpoints(): BreakpointInfo[] {
        return this.breakpointManager.list();
    }
    
    /**
     * 実行の一時停止をリクエスト
     * Continue実行中に外部から呼び出される
     */
    requestPause(): void {
        this.pauseRequested = true;
    }
    
    // ===== ステップ実行 API =====
    
    /**
     * 1ステップ順方向に実行（デバッガー用）
     */
    stepForwardDebug(): DebugExecutionState {
        console.log('[DEBUG] === stepForwardDebug() 開始 ===');
        
        if (!this.initialized) {
            console.log('[DEBUG] 初期化実行');
            this.initialize();
        }
        
        if (this.isStopped) {
            console.log('[DEBUG] プログラムは既に停止しています');
            return this.getExecutionState();
        }
        
        // 一時停止状態を解除
        this.isPaused = false;
        
        // アサーション失敗フラグをクリア（次のステップに進む）
        if (this.assertionFailed) {
            console.log('[DEBUG] アサーション失敗フラグをクリア');
            this.assertionFailed = false;
            this.assertionFailureInfo = null;
        }
        
        // 実行コンテキストスタックが空なら終了
        if (this.executionContextStack.length === 0) {
            this.isStopped = true;
            return this.getExecutionState();
        }
        
        // 1ステップ実行
        let context = this.executionContextStack[this.executionContextStack.length - 1];
        
        // 現在のコンテキストで実行可能なステートメントがあるかチェック
        while (context.currentIndex >= context.stmts.length) {
            console.log('[DEBUG] 💡 コンテキスト終了チェック: currentIndex=', context.currentIndex, 'stmts.length=', context.stmts.length);
            console.log('[DEBUG] コンテキスト情報:', {
                hasIfStatement: !!context.ifStatement,
                hasLocalStatement: !!context.localStatement,
                hasFromStatement: !!context.fromStatement,
                hasProcedure: !!context.procedure
            });
            
            // if文のブロックが終了した場合、exit testを評価
            if (context.ifStatement) {
                const ifStmt = context.ifStatement;
                const exitTestResult = this.evalExprPublic(ifStmt.exitTest);
                const thenBranchTaken = context.thenBranchTaken ?? true;
                const exitTestPassed = thenBranchTaken ? (exitTestResult !== 0n) : (exitTestResult === 0n);
                
                if (!exitTestPassed) {
                    const branchName = thenBranchTaken ? 'then' : 'else';
                    const expected = thenBranchTaken ? '真' : '偽';
                    console.log('[DEBUG] ⚠️ if文のexit testアサーション失敗を検出!');
                    
                    // アサーション失敗情報を設定
                    this.assertionFailed = true;
                    this.assertionFailureInfo = {
                        line: ifStmt.line || 0,
                        message: `if文のexit testが失敗しました: ${branchName}ブランチを通ったが、exit testが${expected}ではありません`,
                        procedure: this.getCurrentProcedure(),
                        direction: this.getState().direction
                    };
                    
                    console.log('[DEBUG] アサーション失敗フラグを設定して返します');
                    return this.getExecutionState();
                }
            }
            
            // local文のブロックが終了した場合、exit時の検証とスコープのポップ
            if (context.localStatement) {
                console.log('[DEBUG] 🔍 local文のブロック終了を検出');
                const localStmt = context.localStatement;
                console.log('[DEBUG] local文の行番号:', localStmt.line);
                const state = this.getState();
                
                console.log('[DEBUG] exitExprs の数:', localStmt.exitExprs.length);
                console.log('[DEBUG] exitDecls の数:', localStmt.exitDecls.length);
                
                // delocal検証を実行
                for (let i = 0; i < localStmt.exitExprs.length; i++) {
                    const exitExpr = localStmt.exitExprs[i];
                    if (exitExpr) {
                        const exitValue = this.evalExprPublic(exitExpr);
                        const exitDecl = localStmt.exitDecls[i];
                        const currentValue = state.scopeStack[state.scopeStack.length - 1].get(exitDecl.name);
                        
                        console.log(`[DEBUG] delocal チェック [${i}]: 変数=${exitDecl.name}, 期待値=${exitValue}, 実際の値=${currentValue}`);
                        
                        if (currentValue !== exitValue) {
                            console.log('[DEBUG] ⚠️ delocalアサーション失敗を検出!');
                            
                            // アサーション失敗情報を設定
                            this.assertionFailed = true;
                            this.assertionFailureInfo = {
                                line: localStmt.line || 0,
                                message: `local文のexit検証が失敗しました: ${exitDecl.name}の値が期待値${exitValue}と異なります（実際の値: ${currentValue}）`,
                                procedure: this.getCurrentProcedure(),
                                direction: this.getState().direction
                            };
                            
                            console.log('[DEBUG] アサーション失敗フラグを設定して返します');
                            // エラーを投げずに、そのまま実行状態を返す
                            return this.getExecutionState();
                        }
                    }
                }
                
                console.log('[DEBUG] スコープをポップします');
                state.scopeStack.pop();
            }
            
            // from文のブロックが終了した場合、ループ継続判定
            if (context.fromStatement) {
                const fromStmt = context.fromStatement;
                
                if (context.fromPhase === 'do') {
                    this.executionContextStack.pop();
                    const newContext: ExecutionContext = {
                        procedure: null,
                        stmts: fromStmt.loopBlock,
                        currentIndex: 0,
                        fromStatement: fromStmt,
                        fromPhase: 'loop'
                    };
                    this.executionContextStack.push(newContext);
                    this.recordHistory('forward');
                    
                    if (fromStmt.loopBlock.length > 0 && !this.isStopped && this.checkBreakpoint('forward')) {
                        this.isPaused = true;
                    }
                    return this.getExecutionState();
                } else if (context.fromPhase === 'loop') {
                    const exitTestResult = this.evalExprPublic(fromStmt.exitTest);
                    
                    if (exitTestResult === 0n) {
                        context.currentIndex = 0;
                        this.recordHistory('forward');
                        
                        if (fromStmt.loopBlock.length > 0 && !this.isStopped && this.checkBreakpoint('forward')) {
                            this.isPaused = true;
                        }
                        return this.getExecutionState();
                    } else {
                        this.executionContextStack.pop();
                        
                        if (this.executionContextStack.length > 0) {
                            const parentContext = this.executionContextStack[this.executionContextStack.length - 1];
                            parentContext.currentIndex++;
                        }
                        
                        if (this.executionContextStack.length === 0) {
                            this.isStopped = true;
                            this.recordHistory('forward');
                            return this.getExecutionState();
                        }
                        
                        context = this.executionContextStack[this.executionContextStack.length - 1];
                        continue;
                    }
                }
            }
            
            // コンテキスト終了 - スタックをポップ
            this.executionContextStack.pop();
            
            if (context.procedure) {
                this.cleanupProcedureCall(context);
            }
            
            if (this.executionContextStack.length === 0) {
                this.isStopped = true;
                this.recordHistory('forward');
                return this.getExecutionState();
            }
            
            // 親コンテキストに戻った時点で履歴を記録
            // これによりlocal/if/from文から出た状態が履歴に残る
            this.recordHistory('forward');
            
            // ブレークポイントチェック
            if (!this.isStopped && this.checkBreakpoint('forward')) {
                this.isPaused = true;
                return this.getExecutionState();
            }
            
            context = this.executionContextStack[this.executionContextStack.length - 1];
        }
        
        // while文を抜けた時点で、contextは実行可能な状態
        // 次のstatementを実行
        const stmt = context.stmts[context.currentIndex];
        
        // call文の場合は特別処理
        if (stmt.kind === 'call') {
                const program = this.getProgram();
                const callStmt = stmt as any;
                const proc = program.procedures.find(p => p.name === callStmt.name);
                
                if (proc && proc.body.length > 0) {
                    // スマートステップイン: プロシージャにブレークポイントがあるかチェック
                    const hasBreakpoint = this.breakpointManager.hasBreakpointInProcedure(proc);
                    
                    if (hasBreakpoint) {
                        // ブレークポイントがある場合はステップインする
                        this.setupProcedureCall(proc, callStmt.args);
                        context.currentIndex++;
                        
                        const newContext = {
                            procedure: proc,
                            stmts: proc.body,
                            currentIndex: 0,
                            args: callStmt.args
                        };
                        this.executionContextStack.push(newContext);
                        this.recordHistory('forward');
                        
                        if (!this.isStopped && this.checkBreakpoint('forward')) {
                            this.isPaused = true;
                        }
                        
                        return this.getExecutionState();
                    } else {
                        // ブレークポイントがない場合は通常実行（スキップ）
                        this.evalStmtPublic(stmt);
                        context.currentIndex++;
                    }
                } else {
                    // プロシージャが空、または見つからない場合は通常実行
                    this.evalStmtPublic(stmt);
                    context.currentIndex++;
                }
            } else if (stmt.kind === 'uncall') {
                const program = this.getProgram();
                const uncallStmt = stmt as any;
                const proc = program.procedures.find(p => p.name === uncallStmt.name);
                
                if (proc && proc.body.length > 0) {
                    // スマートステップイン: プロシージャにブレークポイントがあるかチェック
                    const hasBreakpoint = this.breakpointManager.hasBreakpointInProcedure(proc);
                    
                    if (hasBreakpoint) {
                        // ブレークポイントがある場合はステップインする
                        this.setupProcedureCall(proc, uncallStmt.args);
                        context.currentIndex++;
                        
                        this.executionContextStack.push({
                            procedure: proc,
                            stmts: proc.body,
                            currentIndex: proc.body.length - 1,
                            args: uncallStmt.args
                        });
                        
                        this.recordHistory('forward');
                        if (!this.isStopped && this.checkBreakpoint('forward')) {
                            this.isPaused = true;
                        }
                        
                        return this.getExecutionState();
                    } else {
                        // ブレークポイントがない場合は通常実行（スキップ）
                        this.evalStmtPublic(stmt);
                        context.currentIndex++;
                    }
                } else {
                    this.evalStmtPublic(stmt);
                    context.currentIndex++;
                }
            } else if (stmt.kind === 'if') {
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
                this.recordHistory('forward');
                
                if (blockToExecute.length > 0 && !this.isStopped && this.checkBreakpoint('forward')) {
                    this.isPaused = true;
                }
                
                return this.getExecutionState();
            } else if (stmt.kind === 'local') {
                const localStmt = stmt as any;
                
                context.currentIndex++;
                
                const newContext: ExecutionContext = {
                    procedure: null,
                    stmts: localStmt.body,
                    currentIndex: 0,
                    localStatement: localStmt
                };
                this.executionContextStack.push(newContext);
                
                const state = this.getState();
                const newScope = new Map<string, bigint | bigint[]>();
                state.scopeStack.push(newScope);
                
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
                
                this.recordHistory('forward');
                if (localStmt.body.length > 0 && !this.isStopped && this.checkBreakpoint('forward')) {
                    this.isPaused = true;
                }
                
                return this.getExecutionState();
            } else if (stmt.kind === 'from') {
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
                
                this.recordHistory('forward');
                if (entryTestResult !== 0n && fromStmt.doBlock.length > 0 && !this.isStopped && this.checkBreakpoint('forward')) {
                    this.isPaused = true;
                }
                
                return this.getExecutionState();
            } else {
                // 通常のステートメント実行
                console.log(`[DEBUG] 通常ステートメント実行: 行${stmt.line}, 種類=${stmt.kind}`);
                this.evalStmtPublic(stmt);
                context.currentIndex++;
                console.log(`[DEBUG] currentIndex を進めました: ${context.currentIndex}`);
            }
            
            // 履歴に記録
            this.recordHistory('forward');
            console.log(`[DEBUG] 履歴に記録 (インデックス: ${this.executionHistory.getCurrentIndex()})`);
            
            // ブレークポイント判定（次のステートメントが有効な場合のみ）
            if (context.currentIndex < context.stmts.length && !this.isStopped && this.checkBreakpoint('forward')) {
                console.log('[DEBUG] ブレークポイントで停止');
                this.isPaused = true;
            }
        
        return this.getExecutionState();
    }
    
    /**
     * 1ステップ逆方向に実行（デバッガー用）
     */
    stepBackwardDebug(): DebugExecutionState {
        if (!this.initialized) {
            throw new Error('プログラムがまだ初期化されていません');
        }
        
        // アサーション失敗フラグをクリア（逆ステップで前の状態に戻る）
        if (this.assertionFailed) {
            this.assertionFailed = false;
            this.assertionFailureInfo = null;
        }
        
        // 履歴を1つ戻す
        const prevEntry = this.executionHistory.goBack();
        if (!prevEntry) {
            throw new Error('逆実行の履歴がありません');
        }
        
        // 状態を復元
        this.restoreState(prevEntry);
        
        // 停止状態を解除（履歴がある限り実行可能）
        if (this.executionHistory.getCurrentIndex() >= 0) {
            this.isStopped = false;
        }
        
        // ブレークポイント判定
        if (this.checkBreakpoint('backward')) {
            this.isPaused = true;
        }
        
        return this.getExecutionState();
    }
    
    /**
     * ブレークポイントまたはプログラム終了まで実行
     */
    continueExecution(): DebugExecutionState {
        if (!this.initialized) {
            this.initialize();
        }
        
        if (this.isStopped) {
            return this.getExecutionState();
        }
        
        this.isPaused = false;
        this.pauseRequested = false;
        
        // アサーション失敗フラグをクリア（継続実行）
        if (this.assertionFailed) {
            this.assertionFailed = false;
            this.assertionFailureInfo = null;
        }
        
        while (!this.isStopped && !this.isPaused && !this.pauseRequested) {
            this.stepForwardDebug();
        }
        
        // pauseRequestedで停止した場合
        if (this.pauseRequested) {
            this.isPaused = true;
            this.pauseRequested = false;
        }
        
        return this.getExecutionState();
    }
    
    /**
     * Step In: プロシージャ呼び出しに必ず入る
     */
    stepInDebug(): DebugExecutionState {
        if (!this.initialized) {
            this.initialize();
        }
        
        if (this.isStopped) {
            return this.getExecutionState();
        }
        
        this.isPaused = false;
        
        // 現在の文を取得
        const stmt = this.getCurrentStatement();
        
        if (stmt && (stmt.kind === 'call' || stmt.kind === 'uncall')) {
            // プロシージャ呼び出しの場合、一時的にブレークポイントチェックを無効化して
            // 必ず中に入る
            const originalCheckBreakpoint = this.checkBreakpoint.bind(this);
            this.checkBreakpoint = () => false;
            
            // 1ステップ実行してプロシージャに入る
            this.stepForwardDebug();
            
            // ブレークポイントチェックを復元
            this.checkBreakpoint = originalCheckBreakpoint;
        } else {
            // プロシージャ呼び出しでない場合は通常のステップ
            this.stepForwardDebug();
        }
        
        return this.getExecutionState();
    }
    
    /**
     * Step Out: 現在のプロシージャから抜けるまで実行
     */
    stepOutDebug(): DebugExecutionState {
        if (!this.initialized) {
            throw new Error('プログラムがまだ初期化されていません');
        }
        
        if (this.isStopped) {
            return this.getExecutionState();
        }
        
        this.isPaused = false;
        
        // 現在のコールスタック深さを記録
        const initialDepth = this.executionContextStack.length;
        
        // コールスタックが浅くなるまで実行
        while (!this.isStopped && this.executionContextStack.length >= initialDepth) {
            this.stepForwardDebug();
        }
        
        return this.getExecutionState();
    }
    
    /**
     * ブレークポイントまたは履歴の開始まで逆方向実行
     */
    reverseContinue(): DebugExecutionState {
        if (!this.initialized) {
            throw new Error('プログラムがまだ初期化されていません');
        }
        
        this.isPaused = false;
        this.pauseRequested = false;
        
        // 履歴がある限り逆方向に実行
        while (this.executionHistory.getCurrentIndex() > 0 && !this.isPaused && !this.pauseRequested) {
            this.stepBackwardDebug();
        }
        
        // pauseRequestedで停止した場合
        if (this.pauseRequested) {
            this.isPaused = true;
            this.pauseRequested = false;
        }
        
        return this.getExecutionState();
    }
    
    /**
     * 実行を一時停止
     */
    pause(): void {
        this.isPaused = true;
    }
    
    /**
     * 実行を停止（リセット）
     */
    stop(): void {
        this.isStopped = true;
    }
    
    /**
     * 実行を再開（一時停止を解除）
     */
    resume(): void {
        this.isPaused = false;
    }
    
    /**
     * アサーション失敗状態かどうか
     */
    hasAssertionFailed(): boolean {
        return this.assertionFailed;
    }
    
    /**
     * アサーション失敗情報を取得
     */
    getAssertionFailureInfo(): AssertionFailureInfo | null {
        const info = this.assertionFailureInfo;
        if (info) {
            console.log('[DEBUG] getAssertionFailureInfo() が呼ばれました:', info);
        }
        return info;
    }
    
    /**
     * アサーション失敗状態をクリア
     */
    clearAssertionFailure(): void {
        this.assertionFailed = false;
        this.assertionFailureInfo = null;
    }
    
    /**
     * エラーメッセージがアサーション失敗を示すかチェック
     */
    private isAssertionError(message: string): boolean {
        return message.includes('アサーション失敗') ||
               message.includes('assertion') ||
               message.includes('fi') ||
               message.includes('until') ||
               message.includes('delocal');
    }
    
    // ===== インスペクター API =====
    
    /**
     * 現在の実行状態を取得
     */
    getExecutionState(): DebugExecutionState {
        const currentLine = this.getCurrentLine();
        const currentProcedure = this.getCurrentProcedure();
        const scopes = this.getScopes();
        const globalStore = this.getState().store;
        const callStack = this.getCallStack();
        
        return {
            currentLine,
            currentProcedure,
            currentStmtIndex: this.getState().currentStmtIndex,
            direction: this.getState().direction,
            isPaused: this.isPaused,
            isStopped: this.isStopped,
            scopes,
            globalStore,
            callStack,
            canStepForward: !this.isStopped && this.hasMoreStatements(),
            canStepBackward: this.executionHistory.getCurrentIndex() > 0,
        };
    }
    
    /**
     * 変数の値を取得
     */
    getVariable(name: string): StoreValue | null {
        const value = this.getState().store.get(name);
        if (value === undefined) {
            // スコープスタックを検索
            for (let i = this.getState().scopeStack.length - 1; i >= 0; i--) {
                const scopeValue = this.getState().scopeStack[i].get(name);
                if (scopeValue !== undefined) {
                    const type = this.getState().varTypes.get(name) || 'int';
                    return { type, value: scopeValue };
                }
            }
            return null;
        }
        
        const type = this.getState().varTypes.get(name) || 'int';
        return { type, value };
    }
    
    /**
     * スコープ情報を取得
     */
    getScopes(): ScopeInfo[] {
        const scopes: ScopeInfo[] = [];
        const state = this.getState();
        
        // グローバルスコープ
        const globalVars = new Map<string, StoreValue>();
        state.store.forEach((value, name) => {
            globalVars.set(name, {
                type: state.varTypes.get(name) || 'int',
                value,
            });
        });
        scopes.push({
            name: 'Global',
            depth: 0,
            type: 'global',
            variables: globalVars,
        });
        
        // ローカルスコープ
        state.scopeStack.forEach((scope, index) => {
            const localVars = new Map<string, StoreValue>();
            scope.forEach((value, name) => {
                localVars.set(name, {
                    type: state.varTypes.get(name) || 'int',
                    value,
                });
            });
            scopes.push({
                name: `Local (Depth: ${index + 1})`,
                depth: index + 1,
                type: 'local',
                variables: localVars,
            });
        });
        
        return scopes;
    }
    
    /**
     * 実行履歴を取得
     */
    getHistory(): ExecutionHistoryEntry[] {
        return this.executionHistory.getAll();
    }
    
    // ===== 内部ヘルパーメソッド =====
    
    /**
     * 履歴を記録
     */
    private recordHistory(direction: Direction): void {
        const state = this.getState();
        
        // 実行コンテキストスタックのスナップショット
        const contextSnapshot = this.executionContextStack.map(ctx => ({
            procedureName: ctx.procedure ? ctx.procedure.name : null,
            currentIndex: ctx.currentIndex,
            stmtsLength: ctx.stmts.length
        }));
        
        const entry: ExecutionHistoryEntry = {
            store: new Map(state.store),
            varTypes: new Map(state.varTypes),
            scopeStack: state.scopeStack.map(scope => new Map(scope)),
            executionContextStack: contextSnapshot,
            stmtIndex: state.currentStmtIndex,
            line: this.getCurrentLine(),
            procedure: this.getCurrentProcedure(),
            direction,
            callStack: this.getCallStack(),
            timestamp: Date.now(),
        };
        
        this.executionHistory.record(entry);
    }
    
    /**
     * ブレークポイント判定
     */
    private checkBreakpoint(direction: 'forward' | 'backward'): boolean {
        const currentLine = this.getCurrentLine();
        return this.breakpointManager.isBreakpointAt(currentLine, direction);
    }
    
    /**
     * 状態を復元
     */
    private restoreState(entry: ExecutionHistoryEntry): void {
        const state = this.getState();
        state.store = new Map(entry.store);
        state.varTypes = new Map(entry.varTypes);
        state.scopeStack = entry.scopeStack.map(scope => new Map(scope));
        state.currentStmtIndex = entry.stmtIndex;
        state.direction = entry.direction;
        this.currentProcedureName = entry.procedure;
        
        // 実行コンテキストスタックを復元
        const program = this.getProgram();
        this.executionContextStack = entry.executionContextStack.map(ctx => {
            if (ctx.procedureName === null) {
                // mainコンテキスト
                return {
                    procedure: null,
                    stmts: program.main.body,
                    currentIndex: ctx.currentIndex
                };
            } else {
                // プロシージャコンテキスト
                const proc = program.procedures.find(p => p.name === ctx.procedureName);
                if (!proc) {
                    throw new Error(`プロシージャ ${ctx.procedureName} が見つかりません`);
                }
                return {
                    procedure: proc,
                    stmts: proc.body,
                    currentIndex: ctx.currentIndex
                };
            }
        });
    }
    
    /**
     * 現在の行番号を取得
     */
    private getCurrentLine(): number {
        const stmt = this.getCurrentStatement();
        if (!stmt || stmt.line === undefined || stmt.line === null) {
            // コンテキストスタックが空でない場合、最後に実行した行を返す
            if (this.executionContextStack.length > 0) {
                const context = this.executionContextStack[this.executionContextStack.length - 1];
                // 前のステートメントの行番号を試す
                if (context.currentIndex > 0 && context.currentIndex <= context.stmts.length) {
                    const prevStmt = context.stmts[context.currentIndex - 1];
                    if (prevStmt && prevStmt.line) {
                        return prevStmt.line;
                    }
                }
            }
            // どうしても取得できない場合のみ1を返す
            return 1;
        }
        return stmt.line;
    }
    
    /**
     * 現在の手続き名を取得
     */
    private getCurrentProcedure(): string {
        if (this.executionContextStack.length === 0) {
            return 'main';
        }
        
        const context = this.executionContextStack[this.executionContextStack.length - 1];
        return context.procedure ? context.procedure.name : 'main';
    }
    
    /**
     * 現在のステートメントを取得
     */
    private getCurrentStatement(): Stmt | null {
        // 実行コンテキストスタックから現在のステートメントを取得
        if (this.executionContextStack.length === 0) {
            return null;
        }
        
        const context = this.executionContextStack[this.executionContextStack.length - 1];
        
        if (context.currentIndex < context.stmts.length) {
            return context.stmts[context.currentIndex];
        }
        
        return null;
    }
    
    /**
     * 呼び出しスタックを取得
     */
    private getCallStack(): CallStackEntry[] {
        // 現在は単純にメイン手続きのみ
        const callStack: CallStackEntry[] = [
            {
                procedure: this.getCurrentProcedure(),
                line: this.getCurrentLine(),
                stmtIndex: this.getState().currentStmtIndex,
            }
        ];
        return callStack;
    }
    
    /**
     * まだ実行するステートメントがあるか
     */
    private hasMoreStatements(): boolean {
        const program = this.getProgram();
        const state = this.getState();
        return state.currentStmtIndex < program.main.body.length;
    }
    
    /**
     * プログラムを取得（保護されたアクセス用）
     */
    protected getProgram(): Program {
        return (this as any).program;
    }
    
    /**
     * 状態を取得（保護されたアクセス用）
     */
    protected getState(): EvaluatorState {
        return (this as any).state;
    }
    
    /**
     * evalStmtメソッドへの公開アクセス
     */
    private evalStmtPublic(stmt: Stmt): void {
        (this as any).evalStmt(stmt);
    }
    
    /**
     * evalExprメソッドへの公開アクセス
     */
    private evalExprPublic(expr: any): bigint {
        return (this as any).evalExpr(expr);
    }
    
    /**
     * プロシージャ呼び出しの準備（引数処理とスコープ設定）
     * evalCallの前半部分を再現
     */
    private setupProcedureCall(proc: Procedure, args: any[]): void {
        const state = this.getState();
        
        // 引数の値を取得
        const argValues = args.map((arg: any, idx: number) => {
            if (arg.kind === 'variable') {
                return (this as any).getVar(arg.name);
            } else if (arg.kind === 'array-access') {
                const arrayValue = (this as any).getVar(arg.name);
                if (!Array.isArray(arrayValue)) {
                    throw new Error(`${arg.name} は配列ではありません`);
                }
                const index = this.evalExprPublic(arg.index);
                return arrayValue[Number(index)] || 0n;
            } else {
                return this.evalExprPublic(arg);
            }
        });
        
        // 新しいスコープをプッシュ
        const newScope = new Map<string, bigint | bigint[]>();
        state.scopeStack.push(newScope);
        
        // ローカル変数を初期化
        proc.localVars.forEach(decl => {
            if (decl.kind === 'int') {
                newScope.set(decl.name, 0n);
            } else if (decl.kind === 'array') {
                const arraySize = typeof decl.size === 'bigint' 
                    ? decl.size 
                    : this.evalExprPublic(decl.size);
                
                if (decl.initial) {
                    const arr = new Array(Number(arraySize)).fill(0n);
                    for (let i = 0; i < decl.initial.length && i < Number(arraySize); i++) {
                        arr[i] = decl.initial[i];
                    }
                    newScope.set(decl.name, arr);
                } else {
                    newScope.set(decl.name, new Array(Number(arraySize)).fill(0n));
                }
            } else if (decl.kind === 'stack') {
                newScope.set(decl.name, []);
            }
        });
        
        // パラメータを設定
        proc.params.forEach((param, i) => {
            const val = argValues[i];
            if (val !== undefined) {
                newScope.set(param.name, val);
            }
        });
    }
    
    /**
     * プロシージャ呼び出しのクリーンアップ（スコープポップと引数書き戻し）
     * evalCallの後半部分を再現
     */
    private cleanupProcedureCall(context: ExecutionContext): void {
        if (!context.procedure) return;
        
        const proc = context.procedure;
        const state = this.getState();
        
        // パラメータの最終値を保存
        const paramFinalValues = new Map<string, bigint | bigint[]>();
        proc.params.forEach((param) => {
            const val = (this as any).getVar(param.name);
            if (val !== undefined) {
                paramFinalValues.set(param.name, val);
            }
        });
        
        // スコープをポップ
        state.scopeStack.pop();
        
        // 引数を書き戻す（変数・配列要素のみ）
        if (context.args) {
            proc.params.forEach((param, i) => {
                const val = paramFinalValues.get(param.name);
                const arg = context.args![i];
                
                if (arg.kind === 'variable') {
                    (this as any).setVar(arg.name, val!);
                } else if (arg.kind === 'array-access') {
                    const arrayValue = (this as any).getVar(arg.name);
                    if (Array.isArray(arrayValue)) {
                        const index = this.evalExprPublic(arg.index);
                        arrayValue[Number(index)] = val as bigint;
                    }
                }
            });
        }
    }
}
