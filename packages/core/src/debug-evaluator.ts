// ============================================================
// デバッグ評価器
// Janusプログラムのステップ実行、ブレークポイント管理、状態インスペクションを提供
// ============================================================

import { Evaluator, EvaluatorState, Store, VarTypeInfo, Direction, Scope } from './evaluator.js';
import { Program, Stmt, Procedure } from './ast.js';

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
 * 実行コンテキスト（プロシージャ実行中の状態）
 */
interface ExecutionContext {
    procedure: Procedure | null; // nullの場合はmain、またはif文などのブロック
    stmts: Stmt[];
    currentIndex: number;
    args?: any[]; // 呼び出し時の引数（書き戻し用）
    savedParams?: Map<string, bigint | bigint[]>;
    ifStatement?: any; // if文の場合、exit testを評価するために保存
    thenBranchTaken?: boolean; // if文でthenブランチを通ったかどうか
    localStatement?: any; // local文の場合、exit時の検証に使用
    fromStatement?: any; // from文の場合、ループ制御に使用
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
        console.log('[BREAKPOINT] Breakpoint set at line:', line, 'direction:', direction);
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
        console.log('[BREAKPOINT] Clearing all breakpoints, count:', this.breakpoints.size);
        this.breakpoints.clear();
    }
    
    /**
     * 指定行にブレークポイントがあるかチェック
     */
    isBreakpointAt(line: number, direction: 'forward' | 'backward'): boolean {
        const bp = this.breakpoints.get(line);
        
        console.log('[BREAKPOINT] Checking line:', line, 'has breakpoint:', !!bp, 'enabled:', bp?.enabled);
        console.log('[BREAKPOINT] All breakpoints:', Array.from(this.breakpoints.keys()));
        
        if (!bp || !bp.enabled) return false;
        
        // ヒットカウントを増やす
        if (bp.hitCount !== undefined) {
            bp.hitCount++;
        }
        
        return bp.direction === 'both' || bp.direction === direction;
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
export class DebugEvaluator extends Evaluator {
    private breakpointManager: BreakpointManager;
    private executionHistory: ExecutionHistory;
    private isPaused: boolean = false;
    private isStopped: boolean = false;
    private currentProcedureName: string = 'main';
    private initialized: boolean = false;
    private executionContextStack: ExecutionContext[] = [];
    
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
        console.log('[DEBUG] Breakpoints cleared on initialization');
        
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
    
    // ===== ステップ実行 API =====
    
    /**
     * 1ステップ順方向に実行（デバッガー用）
     */
    stepForwardDebug(): DebugExecutionState {
        console.log('========== STEP FORWARD ==========');
        
        if (!this.initialized) {
            this.initialize();
        }
        
        if (this.isStopped) {
            return this.getExecutionState();
        }
        
        // 一時停止状態を解除
        this.isPaused = false;
        
        // 実行コンテキストスタックが空なら終了
        if (this.executionContextStack.length === 0) {
            this.isStopped = true;
            return this.getExecutionState();
        }
        
        // 1ステップ実行（try-catchで全体を囲む）
        try {
            // 現在のコンテキストを取得
            let context = this.executionContextStack[this.executionContextStack.length - 1];
            const ctxName = context.procedure 
                ? context.procedure.name 
                : context.ifStatement 
                    ? 'if-block' 
                    : context.localStatement 
                        ? 'local-block'
                        : context.fromStatement
                            ? `from-${context.fromPhase}`
                            : 'main';
            console.log(`[STEP] Context: ${ctxName}[${context.currentIndex}/${context.stmts.length}]`);
            
            // 現在のコンテキストで実行可能なステートメントがあるかチェック
            while (context.currentIndex >= context.stmts.length) {
            const finishedName = context.procedure 
                ? context.procedure.name 
                : context.ifStatement 
                    ? 'if-block' 
                    : context.localStatement 
                        ? 'local-block'
                        : context.fromStatement
                            ? `from-${context.fromPhase}`
                            : 'main';
            console.log(`[STEP] <<< Context finished: ${finishedName} (index=${context.currentIndex}, len=${context.stmts.length})`);
            
            // if文のブロックが終了した場合、exit testを評価
            if (context.ifStatement) {
                const ifStmt = context.ifStatement;
                const exitTestResult = this.evalExprPublic(ifStmt.exitTest);
                
                // Janusのif文の可逆性条件：
                // - thenブランチを通った場合: exit test が真
                // - elseブランチを通った場合: exit test が偽
                // どちらのブランチを通ったかは、if文に入る時に記録されている
                const thenBranchTaken = context.thenBranchTaken ?? true;
                const exitTestPassed = thenBranchTaken ? (exitTestResult !== 0n) : (exitTestResult === 0n);
                
                if (!exitTestPassed) {
                    const branchName = thenBranchTaken ? 'then' : 'else';
                    const expected = thenBranchTaken ? '真' : '偽';
                    throw new Error(`if文のexit testが失敗しました (line ${ifStmt.line}): ${branchName}ブランチを通ったが、exit testが${expected}ではありません`);
                }
                console.log('[STEP] if exit test passed');
            }
            
            // local文のブロックが終了した場合、exit時の検証とスコープのポップ
            if (context.localStatement) {
                const localStmt = context.localStatement;
                const state = this.getState();
                
                // exit式を評価（存在する場合）
                localStmt.exitExprs.forEach((exitExpr: any, i: number) => {
                    if (exitExpr) {
                        const exitValue = this.evalExprPublic(exitExpr);
                        const exitDecl = localStmt.exitDecls[i];
                        const currentValue = state.scopeStack[state.scopeStack.length - 1].get(exitDecl.name);
                        
                        if (currentValue !== exitValue) {
                            throw new Error(`local文のexit検証が失敗しました (line ${localStmt.line}): ${exitDecl.name}の値が期待値と異なります`);
                        }
                    }
                });
                
                // スコープをポップ
                state.scopeStack.pop();
                console.log('[STEP] local block exit test passed, scope popped');
            }
            
            // from文のブロックが終了した場合、ループ継続判定
            if (context.fromStatement) {
                const fromStmt = context.fromStatement;
                
                if (context.fromPhase === 'do') {
                    // doブロック終了後、loopブロックへ
                    console.log(`[STEP] from-do completed, entering loop block`);
                    
                    // コンテキストを置き換え（doからloopへ）
                    this.executionContextStack.pop();
                    const newContext: ExecutionContext = {
                        procedure: null,
                        stmts: fromStmt.loopBlock,
                        currentIndex: 0,
                        fromStatement: fromStmt,
                        fromPhase: 'loop'
                    };
                    this.executionContextStack.push(newContext);
                    
                    // 履歴記録とブレークポイント判定
                    this.recordHistory('forward');
                    if (fromStmt.loopBlock.length > 0) {
                        const currentLine = this.getCurrentLine();
                        if (!this.isStopped && this.checkBreakpoint('forward')) {
                            console.log('[STEP] >>> Breakpoint HIT at line:', currentLine);
                            this.isPaused = true;
                        }
                    }
                    return this.getExecutionState();
                } else if (context.fromPhase === 'loop') {
                    // loopブロック終了後、exit testを評価
                    const exitTestResult = this.evalExprPublic(fromStmt.exitTest);
                    
                    if (exitTestResult === 0n) {
                        // exit testが偽なら、loopブロックを再実行
                        console.log(`[STEP] from loop continues (exit test false)`);
                        context.currentIndex = 0; // loopブロックの先頭に戻る
                        
                        this.recordHistory('forward');
                        if (fromStmt.loopBlock.length > 0) {
                            const currentLine = this.getCurrentLine();
                            if (!this.isStopped && this.checkBreakpoint('forward')) {
                                console.log('[STEP] >>> Breakpoint HIT at line:', currentLine);
                                this.isPaused = true;
                            }
                        }
                        return this.getExecutionState();
                    } else {
                        // exit testが真なら、from文を終了
                        console.log(`[STEP] from loop exit (exit test true)`);
                        this.executionContextStack.pop();
                        
                        // 親コンテキストのインデックスを進める
                        if (this.executionContextStack.length > 0) {
                            const parentContext = this.executionContextStack[this.executionContextStack.length - 1];
                            parentContext.currentIndex++;
                        }
                        
                        // whileループを続行
                        if (this.executionContextStack.length === 0) {
                            console.log('[STEP] Program terminated');
                            this.isStopped = true;
                            this.recordHistory('forward');
                            return this.getExecutionState();
                        }
                        
                        context = this.executionContextStack[this.executionContextStack.length - 1];
                        continue; // whileループを続ける
                    }
                }
            }
            
            // コンテキスト終了 - スタックをポップ
            this.executionContextStack.pop();
            
            // プロシージャが終了した場合、スコープと引数の書き戻し処理
            if (context.procedure) {
                this.cleanupProcedureCall(context);
            }
            
            // mainが終了したら停止
            if (this.executionContextStack.length === 0) {
                console.log('[STEP] Program terminated');
                this.isStopped = true;
                this.recordHistory('forward');
                return this.getExecutionState();
            }
            
            // 親コンテキストに戻る
            context = this.executionContextStack[this.executionContextStack.length - 1];
            const returnedTo = context.procedure ? context.procedure.name : (context.ifStatement ? 'if-block' : 'main');
            console.log(`[STEP] Returned to: ${returnedTo}[${context.currentIndex}]`);
            
            // while文を続行して、親contextもチェック
            // (親contextも既に終了している可能性があるため)
        }
        
        // while文を抜けた時点で、contextは実行可能な状態
        // 次のstatementを実行
        const stmt = context.stmts[context.currentIndex];
        const stmtInfo = stmt.kind === 'call' || stmt.kind === 'uncall' 
            ? `${stmt.kind} ${(stmt as any).name}` 
            : stmt.kind;
        console.log(`[STEP] Executing: line ${stmt.line} - ${stmtInfo}`);
        
        // call文の場合は特別処理
        if (stmt.kind === 'call') {
                const program = this.getProgram();
                const callStmt = stmt as any;
                const proc = program.procedures.find(p => p.name === callStmt.name);
                
                if (proc && proc.body.length > 0) {
                    console.log(`[STEP] >>> Entering procedure: ${proc.name}`);
                    
                    // 引数の準備とスコープ設定
                    this.setupProcedureCall(proc, callStmt.args);
                    
                    // 呼び出し元のインデックスを進める（戻ってきたときに次に進むため）
                    context.currentIndex++;
                    
                    // プロシージャコンテキストをプッシュ
                    const newContext = {
                        procedure: proc,
                        stmts: proc.body,
                        currentIndex: 0,
                        args: callStmt.args
                    };
                    this.executionContextStack.push(newContext);
                    
                    // 履歴に記録（call文実行後の状態）
                    this.recordHistory('forward');
                    
                    // ブレークポイント判定（プロシージャの最初の行で）
                    const currentLine = this.getCurrentLine();
                    if (!this.isStopped && this.checkBreakpoint('forward')) {
                        console.log('[STEP] >>> Breakpoint HIT at line:', currentLine);
                        this.isPaused = true;
                    }
                    
                    return this.getExecutionState();
                } else {
                    // プロシージャが空、または見つからない場合は通常実行
                    this.evalStmtPublic(stmt);
                    context.currentIndex++;
                }
            } else if (stmt.kind === 'uncall') {
                // uncallも同様に処理
                const program = this.getProgram();
                const uncallStmt = stmt as any;
                const proc = program.procedures.find(p => p.name === uncallStmt.name);
                
                if (proc && proc.body.length > 0) {
                    console.log(`[STEP] >>> Entering uncall: ${proc.name}`);
                    
                    // 引数の準備とスコープ設定
                    this.setupProcedureCall(proc, uncallStmt.args);
                    
                    // 呼び出し元のインデックスを進める
                    context.currentIndex++;
                    
                    // プロシージャコンテキストをプッシュ（uncallは逆順実行）
                    this.executionContextStack.push({
                        procedure: proc,
                        stmts: proc.body,
                        currentIndex: proc.body.length - 1, // 逆順なので最後から
                        args: uncallStmt.args
                    });
                    
                    // 履歴に記録
                    this.recordHistory('forward');
                    
                    // ブレークポイント判定
                    if (!this.isStopped && this.checkBreakpoint('forward')) {
                        this.isPaused = true;
                    }
                    
                    return this.getExecutionState();
                } else {
                    this.evalStmtPublic(stmt);
                    context.currentIndex++;
                }
            } else if (stmt.kind === 'if') {
                // if文の場合は、thenBlock/elseBlockをステップ実行可能にする
                const ifStmt = stmt as any;
                
                // entry testを評価してどちらのブロックに入るか決定
                const testResult = this.evalExprPublic(ifStmt.entryTest);
                const thenBranchTaken = testResult !== 0n;
                const blockToExecute = thenBranchTaken ? ifStmt.thenBlock : ifStmt.elseBlock;
                
                console.log(`[STEP] >>> Entering if-${thenBranchTaken ? 'then' : 'else'} block (${blockToExecute.length} stmts)`);
                
                // 呼び出し元のインデックスを進める
                context.currentIndex++;
                
                // if文のブロックを新しいコンテキストとしてプッシュ
                // procedure: null は「if文内」を示す特別なマーカー
                const newContext: ExecutionContext = {
                    procedure: null,
                    stmts: blockToExecute,
                    currentIndex: 0,
                    ifStatement: ifStmt,  // 後でexit testを評価するために保存
                    thenBranchTaken: thenBranchTaken  // どちらのブランチを通ったかを記録
                };
                this.executionContextStack.push(newContext);
                
                // 履歴に記録
                this.recordHistory('forward');
                
                // ブレークポイント判定（ブロックの最初の行で）
                if (blockToExecute.length > 0) {
                    const currentLine = this.getCurrentLine();
                    if (!this.isStopped && this.checkBreakpoint('forward')) {
                        console.log('[STEP] >>> Breakpoint HIT at line:', currentLine);
                        this.isPaused = true;
                    }
                }
                
                return this.getExecutionState();
            } else if (stmt.kind === 'local') {
                // local文の場合は、一時的なスコープを作成してbodyを実行
                const localStmt = stmt as any;
                
                console.log(`[STEP] >>> Entering local block (${localStmt.body.length} stmts)`);
                
                // 呼び出し元のインデックスを進める
                context.currentIndex++;
                
                // local文のブロックを新しいコンテキストとしてプッシュ
                const newContext: ExecutionContext = {
                    procedure: null,
                    stmts: localStmt.body,
                    currentIndex: 0,
                    localStatement: localStmt  // 後でexit時の検証に使用
                };
                this.executionContextStack.push(newContext);
                
                // 初期化式を実行（local文の開始時）
                const state = this.getState();
                const newScope = new Map<string, bigint | bigint[]>();
                state.scopeStack.push(newScope);
                
                // 変数宣言と初期化
                localStmt.decls.forEach((decl: any, i: number) => {
                    if (decl.kind === 'int') {
                        const initValue = localStmt.initExprs[i] 
                            ? this.evalExprPublic(localStmt.initExprs[i]) 
                            : 0n;
                        newScope.set(decl.name, initValue);
                    } else if (decl.kind === 'array') {
                        const arraySize = typeof decl.size === 'bigint' 
                            ? decl.size 
                            : this.evalExprPublic(decl.size);
                        newScope.set(decl.name, new Array(Number(arraySize)).fill(0n));
                    } else if (decl.kind === 'stack') {
                        newScope.set(decl.name, []);
                    }
                });
                
                // 履歴に記録
                this.recordHistory('forward');
                
                // ブレークポイント判定
                if (localStmt.body.length > 0) {
                    const currentLine = this.getCurrentLine();
                    if (!this.isStopped && this.checkBreakpoint('forward')) {
                        console.log('[STEP] >>> Breakpoint HIT at line:', currentLine);
                        this.isPaused = true;
                    }
                }
                
                return this.getExecutionState();
            } else if (stmt.kind === 'from') {
                // from文の場合は、ループ構造を処理
                const fromStmt = stmt as any;
                
                // entry testを評価
                const entryTestResult = this.evalExprPublic(fromStmt.entryTest);
                
                if (entryTestResult !== 0n) {
                    // entry testが真なら、doBlockを実行
                    console.log(`[STEP] >>> Entering from-do block (${fromStmt.doBlock.length} stmts)`);
                    
                    // 呼び出し元のインデックスは進めない（ループ継続のため）
                    // 代わりに、fromのフェーズを記録
                    const newContext: ExecutionContext = {
                        procedure: null,
                        stmts: fromStmt.doBlock,
                        currentIndex: 0,
                        fromStatement: fromStmt,
                        fromPhase: 'do'  // 'do' or 'loop'
                    };
                    this.executionContextStack.push(newContext);
                } else {
                    // entry testが偽なら、from文全体をスキップ
                    console.log(`[STEP] Skipping from statement (entry test false)`);
                    context.currentIndex++;
                }
                
                // 履歴に記録
                this.recordHistory('forward');
                
                // ブレークポイント判定
                if (entryTestResult !== 0n && fromStmt.doBlock.length > 0) {
                    const currentLine = this.getCurrentLine();
                    if (!this.isStopped && this.checkBreakpoint('forward')) {
                        console.log('[STEP] >>> Breakpoint HIT at line:', currentLine);
                        this.isPaused = true;
                    }
                }
                
                return this.getExecutionState();
            } else {
                // 通常のステートメント実行
                this.evalStmtPublic(stmt);
                context.currentIndex++;
            }
            
            // 履歴に記録
            this.recordHistory('forward');
            
            // ブレークポイント判定（次のステートメントが有効な場合のみ）
            if (context.currentIndex < context.stmts.length) {
                const currentLine = this.getCurrentLine();
                console.log('[STEP] Current line:', currentLine, '- Checking breakpoint');
                if (!this.isStopped && this.checkBreakpoint('forward')) {
                    console.log('[STEP] >>> Breakpoint HIT at line:', currentLine);
                    this.isPaused = true;
                }
            }
        } catch (error) {
            console.log('[STEP] ERROR during execution:', error);
            this.isStopped = true;
            throw error;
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
        console.log('[CONTINUE] continueExecution called');
        console.log('[CONTINUE] initialized:', this.initialized, 'isStopped:', this.isStopped);
        
        if (!this.initialized) {
            this.initialize();
        }
        
        if (this.isStopped) {
            console.log('[CONTINUE] Already stopped, returning');
            return this.getExecutionState();
        }
        
        this.isPaused = false;
        
        let stepCount = 0;
        console.log('[CONTINUE] Starting loop, will execute until breakpoint or termination');
        while (!this.isStopped && !this.isPaused) {
            stepCount++;
            console.log('[CONTINUE] Step', stepCount);
            this.stepForwardDebug();
        }
        
        console.log('[CONTINUE] Loop ended after', stepCount, 'steps');
        console.log('[CONTINUE] isStopped:', this.isStopped, 'isPaused:', this.isPaused);
        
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
        
        // 履歴がある限り逆方向に実行
        while (this.executionHistory.getCurrentIndex() > 0 && !this.isPaused) {
            this.stepBackwardDebug();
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
        const hasBreakpoint = this.breakpointManager.isBreakpointAt(currentLine, direction);
        
        if (hasBreakpoint) {
            console.log('[BREAKPOINT] Hit breakpoint at line:', currentLine, 'direction:', direction);
        }
        
        return hasBreakpoint;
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
        
        console.log('[DEBUG] State restored, context stack depth:', this.executionContextStack.length);
    }
    
    /**
     * 現在の行番号を取得
     */
    private getCurrentLine(): number {
        const stmt = this.getCurrentStatement();
        // lineが未定義の場合は1を返す（0は無効な行番号）
        if (!stmt || stmt.line === undefined || stmt.line === null) {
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
    private getProgram(): Program {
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
        console.log(`[SETUP_PROC] ${proc.name}(${args.length} args, ${proc.params.length} params, ${proc.localVars.length} locals)`);
        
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
        
        console.log(`[SETUP_PROC] Ready: [${Array.from(newScope.keys()).join(', ')}]`);
    }
    
    /**
     * プロシージャ呼び出しのクリーンアップ（スコープポップと引数書き戻し）
     * evalCallの後半部分を再現
     */
    private cleanupProcedureCall(context: ExecutionContext): void {
        if (!context.procedure) return;
        
        const proc = context.procedure;
        console.log(`[CLEANUP_PROC] ${proc.name}`);
        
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
