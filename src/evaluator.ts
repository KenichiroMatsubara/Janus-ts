// ============================================================
// 評価器 / インタプリタ (学習用の雛形)
// Janusプログラムを実行し、順方向・逆方向実行をサポート
// ============================================================

import { Expr, Stmt, Program, Lval, BinaryOp, ModOp } from './ast.js';

/**
 * 実行方向
 */
export type Direction = 'forward' | 'backward';

/**
 * 変数ストア
 * プログラムの状態を保持
 */
export type Store = Map<string, number>;

/**
 * 実行履歴エントリ
 * デバッガーで前の状態に戻るために使用
 */
interface HistoryEntry {
    store: Store;
    stmtIndex: number;
}

/**
 * 評価器の状態
 */
export class EvaluatorState {
    store: Store;
    direction: Direction;
    history: HistoryEntry[];
    currentStmtIndex: number;

    constructor() {
        this.store = new Map();
        this.direction = 'forward';
        this.history = [];
        this.currentStmtIndex = 0;
    }

    /**
     * 現在の状態のスナップショットを保存
     */
    saveSnapshot(): void {
        const storeCopy = new Map(this.store);
        this.history.push({
            store: storeCopy,
            stmtIndex: this.currentStmtIndex
        });
    }

    /**
     * 前の状態に復元
     */
    restoreSnapshot(): boolean {
        const snapshot = this.history.pop();
        if (!snapshot) return false;
        
        this.store = snapshot.store;
        this.currentStmtIndex = snapshot.stmtIndex;
        return true;
    }

    /**
     * ストアの内容を表示
     */
    printStore(): string {
        const entries = Array.from(this.store.entries())
            .map(([key, value]) => `    ${key} = ${value}`)
            .join('\n');
        return entries || '    (空)';
    }
}

/**
 * Janusインタプリタ
 */
export class Evaluator {
    private state: EvaluatorState;
    private program: Program;
    private breakpoints: Set<number>;

    constructor(program: Program) {
        this.program = program;
        this.state = new EvaluatorState();
        this.breakpoints = new Set();
    }

    /**
     * プログラムを実行
     */
    runProgram(): void {
        this.evalProcedure(this.program.main);
    }

    /**
     * プロシージャを実行
     */
    private evalProcedure(proc: { body: Stmt[] }): void {
        for (let i = 0; i < proc.body.length; i++) {
            this.state.currentStmtIndex = i;
            this.evalStmt(proc.body[i]);
        }
    }

    /**
     * 文を評価
     * 
     * 特に重要: if文とfrom文の可逆性の処理
     */
    private evalStmt(stmt: Stmt): void {
        switch (stmt.kind) {
            case 'skip':
                break;

            case 'assign':
                this.evalAssign(stmt.lval, stmt.op, stmt.expr);
                break;

            case 'if':
                this.evalIf(stmt);
                break;

            case 'from':
                this.evalFrom(stmt);
                break;

            case 'swap':
                this.evalSwap(stmt.lval1, stmt.lval2);
                break;

            case 'call':
                this.evalCall(stmt.name, stmt.args);
                break;

            default:
                throw new Error(`未実装の文: ${(stmt as any).kind}`);
        }
    }

    /**
     * 代入文の評価
     * Janusの可逆性の核心部分
     */
    private evalAssign(lval: Lval, op: ModOp, expr: Expr): void {
        // 現在はvarのみサポート
        if (lval.kind !== 'var') {
            throw new Error('配列アクセスは未実装です');
        }

        const varName = lval.name;
        const currentValue = this.state.store.get(varName) || 0;
        const exprValue = this.evalExpr(expr);

        let newValue: number;

        if (this.state.direction === 'forward') {
            switch (op) {
                case '+=':
                    newValue = currentValue + exprValue;
                    break;
                case '-=':
                    newValue = currentValue - exprValue;
                    break;
                case '^=':
                    // XOR代入 (可逆性の重要な演算)
                    newValue = currentValue ^ exprValue;
                    break;
                default:
                    throw new Error(`未知の演算子: ${op}`);
            }
        } else {
            // 逆方向実行
            switch (op) {
                case '+=':
                    newValue = currentValue - exprValue;  // 逆!
                    break;
                case '-=':
                    newValue = currentValue + exprValue;  // 逆!
                    break;
                case '^=':
                    newValue = currentValue ^ exprValue;  // 自己逆元
                    break;
                default:
                    throw new Error(`未知の演算子: ${op}`);
            }
        }

        this.state.store.set(varName, newValue);
    }

    /**
     * if文の評価
     * Janusのif文は可逆的: if E1 then S1 else S2 fi E2
     * 
     * Janusの意味論:
     * - 順方向: E1が真ならS1を実行、偽ならS2を実行
     * - E2は実行後のアサーション（どちらのブランチを取ったかを検証）
     * - thenブランチを取った場合、実行後E2は真であるべき
     * - elseブランチを取った場合、実行後E2は偽であるべき
     * 
     * TODO: 逆方向実行の処理を実装
     * ヒント: 順方向ではE1をテスト、逆方向ではE2をテスト
     */
    private evalIf(stmt: Stmt & { kind: 'if' }): void {
        if (this.state.direction === 'forward') {
            const condition = this.evalExpr(stmt.entryTest);
            
            if (condition !== 0) {    // Janusでは0=false, それ以外=true
                this.evalBlock(stmt.thenBlock);
                // 出口条件のアサーション - thenブランチを取った場合、E2は真であるべき
                const exitCond = this.evalExpr(stmt.exitTest);
                if (exitCond === 0) {
                    throw new Error(`if文の出口条件が失敗しました: thenブランチ実行後、出口条件が偽です`);
                }
            } else {
                this.evalBlock(stmt.elseBlock);
                // 出口条件のアサーション - elseブランチを取った場合、E2は偽であるべき
                const exitCond = this.evalExpr(stmt.exitTest);
                if (exitCond !== 0) {
                    throw new Error(`if文の出口条件が失敗しました: elseブランチ実行後、出口条件が真です`);
                }
            }
        } else {
            // 逆方向実行
            // TODO: ここを実装してください
            // ヒント: 出口条件E2を使用してどちらのブロックが実行されたか判定
            throw new Error('if文の逆方向実行の実装が必要です (学習課題)');
        }
    }

    /**
     * from文の評価 (ループ)
     * from E1 do S1 loop S2 until E2
     * 
     * TODO: from文の逆方向実行を実装
     * これはJanusの最も複雑な構文の一つです
     */
    private evalFrom(stmt: Stmt & { kind: 'from' }): void {
        if (this.state.direction === 'forward') {
            // エントリ条件のアサーション
            const entryCond = this.evalExpr(stmt.entryTest);
            if (entryCond === 0) {
                throw new Error('from文のエントリ条件が失敗しました');
            }

            // doブロックを一度実行
            this.evalBlock(stmt.doBlock);

            // 終了条件をチェック
            let exitCond = this.evalExpr(stmt.exitTest);
            
            // ループブロックを繰り返す
            while (exitCond === 0) {
                this.evalBlock(stmt.loopBlock);
                this.evalBlock(stmt.doBlock);
                exitCond = this.evalExpr(stmt.exitTest);
            }
        } else {
            // 逆方向実行
            // TODO: ここを実装してください
            // ヒント: Jana.Evalの From処理を参考に
            throw new Error('from文の逆方向実行の実装が必要です (学習課題)');
        }
    }

    /**
     * スワップ文の評価
     */
    private evalSwap(lval1: Lval, lval2: Lval): void {
        if (lval1.kind !== 'var' || lval2.kind !== 'var') {
            throw new Error('配列アクセスのswapは未実装です');
        }

        const val1 = this.state.store.get(lval1.name) || 0;
        const val2 = this.state.store.get(lval2.name) || 0;

        this.state.store.set(lval1.name, val2);
        this.state.store.set(lval2.name, val1);
    }

    /**
     * 手続き呼び出しの評価
     */
    private evalCall(name: string, args: Lval[]): void {
        const proc = this.program.procedures.find(p => p.name === name);
        if (!proc) {
            throw new Error(`手続き ${name} が見つかりません`);
        }

        // 引数の値を取得
        const argValues = args.map(arg => {
            if (arg.kind !== 'var') {
                throw new Error('配列引数は未実装です');
            }
            return this.state.store.get(arg.name) || 0;
        });

        // ローカル変数を初期化
        proc.localVars.forEach(decl => {
            if (decl.kind === 'int') {
                this.state.store.set(decl.name, 0);
            }
        });

        // 引数をローカル変数として設定
        proc.params.forEach((param, i) => {
            this.state.store.set(param.name, argValues[i]);
        });

        // 本体を実行
        this.evalBlock(proc.body);

        // 引数を書き戻す
        proc.params.forEach((param, i) => {
            const val = this.state.store.get(param.name) || 0;
            if (args[i].kind === 'var') {
                this.state.store.set(args[i].name, val);
            }
        });
    }

    /**
     * ブロック(文の並び)を評価
     */
    private evalBlock(stmts: Stmt[]): void {
        for (const stmt of stmts) {
            this.evalStmt(stmt);
        }
    }

    /**
     * 式を評価
     */
    private evalExpr(expr: Expr): number {
        switch (expr.kind) {
            case 'number':
                return expr.value;

            case 'boolean':
                return expr.value ? 1 : 0;

            case 'variable': {
                const value = this.state.store.get(expr.name);
                if (value === undefined) {
                    throw new Error(`未定義の変数: ${expr.name}`);
                }
                return value;
            }

            case 'binary':
                return this.evalBinaryOp(expr.op, expr.left, expr.right);

            default:
                throw new Error(`未知の式: ${(expr as any).kind}`);
        }
    }

    /**
     * 二項演算を評価
     */
    private evalBinaryOp(op: BinaryOp, left: Expr, right: Expr): number {
        const leftVal = this.evalExpr(left);
        const rightVal = this.evalExpr(right);

        switch (op) {
            case 'add': return leftVal + rightVal;
            case 'sub': return leftVal - rightVal;
            case 'mul': return leftVal * rightVal;
            case 'div': return Math.floor(leftVal / rightVal);
            case 'mod': return leftVal % rightVal;
            case 'eq': return leftVal === rightVal ? 1 : 0;
            case 'neq': return leftVal !== rightVal ? 1 : 0;
            case 'lt': return leftVal < rightVal ? 1 : 0;
            case 'gt': return leftVal > rightVal ? 1 : 0;
            case 'le': return leftVal <= rightVal ? 1 : 0;
            case 'ge': return leftVal >= rightVal ? 1 : 0;
            case 'and': return leftVal & rightVal;
            case 'or': return leftVal | rightVal;
            case 'xor': return leftVal ^ rightVal;
            default:
                throw new Error(`未知の演算子: ${op}`);
        }
    }

    // ========================================
    // デバッガー用のインターフェース
    // ========================================

    /**
     * 次のステップを実行
     */
    stepForward(): boolean {
        this.state.saveSnapshot();
        
        if (this.state.currentStmtIndex >= this.program.main.body.length) {
            return false;
        }

        const stmt = this.program.main.body[this.state.currentStmtIndex];
        this.evalStmt(stmt);
        this.state.currentStmtIndex++;
        return true;
    }

    /**
     * 前のステップに戻る
     */
    stepBackward(): boolean {
        return this.state.restoreSnapshot();
    }

    /**
     * 現在のストアを取得
     */
    getStore(): Store {
        return new Map(this.state.store);
    }

    /**
     * ストアの内容を表示
     */
    printStore(): string {
        return this.state.printStore();
    }

    /**
     * ブレークポイントを設定
     */
    setBreakpoint(line: number): void {
        this.breakpoints.add(line);
    }

    /**
     * ブレークポイントを削除
     */
    removeBreakpoint(line: number): void {
        this.breakpoints.delete(line);
    }

    /**
     * 現在の文のインデックスを取得
     */
    getCurrentStmtIndex(): number {
        return this.state.currentStmtIndex;
    }
}
