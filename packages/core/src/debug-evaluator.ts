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
    
    // 実行コンテキスト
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
        if (!this.initialized) {
            this.initialize();
        }
        
        if (this.isStopped) {
            return this.getExecutionState();
        }
        
        const state = this.getState();
        const program = this.getProgram();
        
        // 実行可能なステートメントがあるかチェック
        if (state.currentStmtIndex >= program.main.body.length) {
            this.isStopped = true;
            return this.getExecutionState();
        }
        
        // 1ステップ実行
        try {
            const stmt = program.main.body[state.currentStmtIndex];
            this.evalStmtPublic(stmt);
            state.currentStmtIndex++;
            
            // 履歴に記録
            this.recordHistory('forward');
            
            // 終了判定
            if (state.currentStmtIndex >= program.main.body.length) {
                this.isStopped = true;
            }
            
            // ブレークポイント判定
            if (!this.isStopped && this.checkBreakpoint('forward')) {
                this.isPaused = true;
            }
        } catch (error) {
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
        if (!this.initialized) {
            this.initialize();
        }
        
        if (this.isStopped) {
            return this.getExecutionState();
        }
        
        this.isPaused = false;
        
        while (!this.isStopped && !this.isPaused) {
            this.stepForwardDebug();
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
        const entry: ExecutionHistoryEntry = {
            store: new Map(state.store),
            varTypes: new Map(state.varTypes),
            scopeStack: state.scopeStack.map(scope => new Map(scope)),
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
    }
    
    /**
     * 現在の行番号を取得
     */
    private getCurrentLine(): number {
        const stmt = this.getCurrentStatement();
        return stmt?.line || 0;
    }
    
    /**
     * 現在の手続き名を取得
     */
    private getCurrentProcedure(): string {
        return this.currentProcedureName;
    }
    
    /**
     * 現在のステートメントを取得
     */
    private getCurrentStatement(): Stmt | null {
        const program = this.getProgram();
        const state = this.getState();
        
        // main手続きのステートメントを取得
        if (state.currentStmtIndex < program.main.body.length) {
            return program.main.body[state.currentStmtIndex];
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
}
