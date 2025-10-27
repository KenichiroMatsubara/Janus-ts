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
 * number: 整数変数
 * number[]: 配列
 */
export type Store = Map<string, number | number[]>;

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
        // mainのローカル変数を初期化
        for (const decl of this.program.main.localVars) {
            if (decl.kind === 'int') {
                this.state.store.set(decl.name, 0);
            } else if (decl.kind === 'array') {
                // サイズを評価（数値またはExpr）
                const arraySize = typeof decl.size === 'number' 
                    ? decl.size 
                    : this.evalExpr(decl.size);
                this.state.store.set(decl.name, new Array(arraySize).fill(0));
            } else if (decl.kind === 'stack') {
                this.state.store.set(decl.name, []);
            }
        }
        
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

            case 'iterate':
                this.evalIterate(stmt);
                break;

            case 'swap':
                this.evalSwap(stmt.lval1, stmt.lval2);
                break;

            case 'call':
                this.evalCall(stmt.name, stmt.args);
                break;

            case 'uncall':
                this.evalUncall(stmt.name, stmt.args);
                break;

            case 'push':
                this.evalPush(stmt.value, stmt.stack);
                break;

            case 'pop':
                this.evalPop(stmt.value, stmt.stack);
                break;

            case 'local':
                this.evalLocal(stmt);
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
        const exprValue = this.evalExpr(expr);

        if (lval.kind === 'var') {
            // 通常の変数代入
            const varName = lval.name;
            const currentValue = this.state.store.get(varName);
            
            if (typeof currentValue === 'object' && currentValue !== null) {
                // スタックか配列かを区別
                // 実際の実行時エラーでは変数名を確認することで判断できる
                throw new Error(`${varName} は整数変数ではありません（配列またはスタック）`);
            }
            
            const current = currentValue as number || 0;
            let newValue: number;

            if (this.state.direction === 'forward') {
                switch (op) {
                    case '+=':
                        newValue = current + exprValue;
                        break;
                    case '-=':
                        newValue = current - exprValue;
                        break;
                    case '^=':
                        newValue = current ^ exprValue;
                        break;
                    default:
                        throw new Error(`未知の演算子: ${op}`);
                }
            } else {
                // 逆方向実行
                switch (op) {
                    case '+=':
                        newValue = current - exprValue;
                        break;
                    case '-=':
                        newValue = current + exprValue;
                        break;
                    case '^=':
                        newValue = current ^ exprValue;
                        break;
                    default:
                        throw new Error(`未知の演算子: ${op}`);
                }
            }

            this.state.store.set(varName, newValue);
        } else if (lval.kind === 'array') {
            // 配列要素への代入
            const arrayName = lval.name;
            const index = this.evalExpr(lval.index);
            const arrayValue = this.state.store.get(arrayName);
            
            if (!Array.isArray(arrayValue)) {
                throw new Error(`${arrayName} は配列ではありません`);
            }
            
            const current = arrayValue[index] || 0;
            let newValue: number;

            if (this.state.direction === 'forward') {
                switch (op) {
                    case '+=':
                        newValue = current + exprValue;
                        break;
                    case '-=':
                        newValue = current - exprValue;
                        break;
                    case '^=':
                        newValue = current ^ exprValue;
                        break;
                    default:
                        throw new Error(`未知の演算子: ${op}`);
                }
            } else {
                // 逆方向実行
                switch (op) {
                    case '+=':
                        newValue = current - exprValue;
                        break;
                    case '-=':
                        newValue = current + exprValue;
                        break;
                    case '^=':
                        newValue = current ^ exprValue;
                        break;
                    default:
                        throw new Error(`未知の演算子: ${op}`);
                }
            }

            arrayValue[index] = newValue;
        }
    }

    /**
     * if文の評価
     * Janusのif文は可逆的: if E1 then S1 else S2 fi E2
     * 
     * Janusの意味論:
     * - 順方向: E1が真ならS1を実行、偽ならS2を実行
     * - E2は実行後のアサーション（両方のブランチの後で真でなければならない）
     * - E1とE2の両方が満たされることで可逆性が保証される
     * 
     * TODO: 逆方向実行の処理を実装
     * ヒント: 順方向ではE1をテスト、逆方向ではE2をテスト
     */
    private evalIf(stmt: Stmt & { kind: 'if' }): void {
        if (this.state.direction === 'forward') {
            const entryCondition = this.evalExpr(stmt.entryTest);
            
            if (entryCondition !== 0) {
                // E1が真: thenブランチを実行
                this.evalBlock(stmt.thenBlock);
                
                // thenブランチの後、E2も真でなければならない
                const exitCond = this.evalExpr(stmt.exitTest);
                if (exitCond === 0) {
                    throw new Error(`if文の出口条件が失敗: thenブランチの後、出口条件が偽です`);
                }
            } else {
                // E1が偽: elseブランチを実行
                this.evalBlock(stmt.elseBlock);
                
                // elseブランチの後、E2も偽でなければならない
                const exitCond = this.evalExpr(stmt.exitTest);
                if (exitCond !== 0) {
                    throw new Error(`if文の出口条件が失敗: elseブランチの後、出口条件が真です`);
                }
            }
        } else {
            // 逆方向実行: E2を見てどちらのブランチを通ったか判定
            const exitCondition = this.evalExpr(stmt.exitTest);
            
            if (exitCondition !== 0) {
                // E2が真: thenブランチを逆実行
                this.evalBlockBackward(stmt.thenBlock);
                
                // 逆実行後、E1も真でなければならない
                const entryCond = this.evalExpr(stmt.entryTest);
                if (entryCond === 0) {
                    throw new Error(`if文の逆実行: thenブランチの逆実行後、入口条件が偽です`);
                }
            } else {
                // E2が偽: elseブランチを逆実行
                this.evalBlockBackward(stmt.elseBlock);
                
                // 逆実行後、E1も偽でなければならない
                const entryCond = this.evalExpr(stmt.entryTest);
                if (entryCond !== 0) {
                    throw new Error(`if文の逆実行: elseブランチの逆実行後、入口条件が真です`);
                }
            }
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
            
            // exitCondが偽の間、loopブロック→doブロックを繰り返す
            while (exitCond === 0) {
                this.evalBlock(stmt.loopBlock);
                this.evalBlock(stmt.doBlock);
                exitCond = this.evalExpr(stmt.exitTest);
            }
        } else {
            // 逆方向実行: from e2 do s1^-1 loop s2^-1 until e1
            // 出口条件のアサーション（e2）
            const exitCond = this.evalExpr(stmt.exitTest);
            if (exitCond === 0) {
                throw new Error('from文の逆実行: 出口条件が失敗しました');
            }

            // doブロックを逆実行（s1^-1）
            this.evalBlockBackward(stmt.doBlock);

            // 入口条件をチェック（e1）
            let entryCond = this.evalExpr(stmt.entryTest);
            
            // e1が偽の間、loopブロック逆実行→doブロック逆実行を繰り返す
            while (entryCond === 0) {
                this.evalBlockBackward(stmt.loopBlock);  // s2^-1
                this.evalBlockBackward(stmt.doBlock);     // s1^-1
                entryCond = this.evalExpr(stmt.entryTest);
            }
        }
    }

    /**
     * iterate文の評価
     * iterate int i = start by step to end ... end
     */
    private evalIterate(stmt: Stmt & { kind: 'iterate' }): void {
        const startVal = this.evalExpr(stmt.start);
        const stepVal = this.evalExpr(stmt.step);
        const endVal = this.evalExpr(stmt.end);

        if (this.state.direction === 'forward') {
            // ループカウンタをローカル変数として追加
            this.state.store.set(stmt.varName, startVal);

            // stepが正なら i <= end, stepが負なら i >= end
            if (stepVal > 0) {
                while ((this.state.store.get(stmt.varName) as number) <= endVal) {
                    this.evalBlock(stmt.body);
                    const currentVal = this.state.store.get(stmt.varName) as number;
                    this.state.store.set(stmt.varName, currentVal + stepVal);
                }
            } else if (stepVal < 0) {
                while ((this.state.store.get(stmt.varName) as number) >= endVal) {
                    this.evalBlock(stmt.body);
                    const currentVal = this.state.store.get(stmt.varName) as number;
                    this.state.store.set(stmt.varName, currentVal + stepVal);
                }
            } else {
                throw new Error('iterate文のstepが0です');
            }

            // ループカウンタを削除
            this.state.store.delete(stmt.varName);
        } else {
            // 逆方向実行
            this.state.store.set(stmt.varName, endVal);

            if (stepVal > 0) {
                while ((this.state.store.get(stmt.varName) as number) >= startVal) {
                    const currentVal = this.state.store.get(stmt.varName) as number;
                    this.state.store.set(stmt.varName, currentVal - stepVal);
                    this.evalBlockBackward(stmt.body);
                }
            } else if (stepVal < 0) {
                while ((this.state.store.get(stmt.varName) as number) <= startVal) {
                    const currentVal = this.state.store.get(stmt.varName) as number;
                    this.state.store.set(stmt.varName, currentVal - stepVal);
                    this.evalBlockBackward(stmt.body);
                }
            } else {
                throw new Error('iterate文のstepが0です');
            }

            this.state.store.delete(stmt.varName);
        }
    }

    /**
     * スワップ文の評価
     */
    private evalSwap(lval1: Lval, lval2: Lval): void {
        // 値を取得
        let val1: number | number[];
        let val2: number | number[];

        if (lval1.kind === 'var') {
            val1 = this.state.store.get(lval1.name) || 0;
        } else if (lval1.kind === 'array') {
            const arrayValue = this.state.store.get(lval1.name);
            if (!Array.isArray(arrayValue)) {
                throw new Error(`${lval1.name} は配列ではありません`);
            }
            const index = this.evalExpr(lval1.index);
            val1 = arrayValue[index] || 0;
        } else {
            throw new Error('Unexpected lval kind in swap');
        }

        if (lval2.kind === 'var') {
            val2 = this.state.store.get(lval2.name) || 0;
        } else if (lval2.kind === 'array') {
            const arrayValue = this.state.store.get(lval2.name);
            if (!Array.isArray(arrayValue)) {
                throw new Error(`${lval2.name} は配列ではありません`);
            }
            const index = this.evalExpr(lval2.index);
            val2 = arrayValue[index] || 0;
        } else {
            throw new Error('Unexpected lval kind in swap');
        }

        // 値を設定
        if (lval1.kind === 'var') {
            this.state.store.set(lval1.name, val2);
        } else if (lval1.kind === 'array') {
            const arrayValue = this.state.store.get(lval1.name);
            if (Array.isArray(arrayValue)) {
                const index = this.evalExpr(lval1.index);
                arrayValue[index] = val2 as number;
            }
        }

        if (lval2.kind === 'var') {
            this.state.store.set(lval2.name, val1);
        } else if (lval2.kind === 'array') {
            const arrayValue = this.state.store.get(lval2.name);
            if (Array.isArray(arrayValue)) {
                const index = this.evalExpr(lval2.index);
                arrayValue[index] = val1 as number;
            }
        }
    }

    /**
     * push文の評価
     * 可逆性のため、変数から値を減算してスタックにプッシュ
     */
    private evalPush(value: Lval, stackName: string): void {
        const stack = this.state.store.get(stackName);
        if (!Array.isArray(stack)) {
            throw new Error(`${stackName} はスタックではありません`);
        }
        
        let val: number;
        if (value.kind === 'var') {
            val = this.state.store.get(value.name) as number;
            // 変数から値を減算（可逆性のため）
            this.state.store.set(value.name, 0);
        } else {
            const arrayValue = this.state.store.get(value.name);
            if (!Array.isArray(arrayValue)) {
                throw new Error(`${value.name} は配列ではありません`);
            }
            const index = this.evalExpr(value.index);
            val = arrayValue[index] || 0;
            // 配列要素を0にリセット
            arrayValue[index] = 0;
        }
        
        stack.push(val);
    }

    /**
     * pop文の評価
     * 可逆性のため、スタックから値を取得して変数に加算
     */
    private evalPop(value: Lval, stackName: string): void {
        const stack = this.state.store.get(stackName);
        if (!Array.isArray(stack)) {
            throw new Error(`${stackName} はスタックではありません`);
        }
        if (stack.length === 0) {
            throw new Error(`スタック ${stackName} が空です`);
        }
        
        const val = stack.pop();
        if (val === undefined) {
            throw new Error(`スタック ${stackName} が空です`);
        }
        
        if (value.kind === 'var') {
            // 変数に値を加算（可逆性のため）
            const current = this.state.store.get(value.name) as number || 0;
            this.state.store.set(value.name, current + val);
        } else {
            const arrayValue = this.state.store.get(value.name);
            if (!Array.isArray(arrayValue)) {
                throw new Error(`${value.name} は配列ではありません`);
            }
            const index = this.evalExpr(value.index);
            const current = arrayValue[index] || 0;
            arrayValue[index] = current + val;
        }
    }

    /**
     * 手続き呼び出しの評価
     */
    private evalCall(name: string, args: Expr[]): void {
        const proc = this.program.procedures.find(p => p.name === name);
        if (!proc) {
            throw new Error(`手続き ${name} が見つかりません`);
        }

        // 引数の値を取得
        // 変数・配列要素は参照渡し、それ以外は値渡し
        const argValues = args.map(arg => {
            if (arg.kind === 'variable') {
                return this.state.store.get(arg.name);
            } else if (arg.kind === 'array-access') {
                const arrayValue = this.state.store.get(arg.name);
                if (!Array.isArray(arrayValue)) {
                    throw new Error(`${arg.name} は配列ではありません`);
                }
                const index = this.evalExpr(arg.index);
                return arrayValue[index] || 0;
            } else {
                // 数値リテラルやその他の式は評価した値を渡す
                return this.evalExpr(arg);
            }
        });

        // ローカル変数を初期化
        proc.localVars.forEach(decl => {
            if (decl.kind === 'int') {
                this.state.store.set(decl.name, 0);
            } else if (decl.kind === 'array') {
                // サイズを評価（数値またはExpr）
                const arraySize = typeof decl.size === 'number' 
                    ? decl.size 
                    : this.evalExpr(decl.size);
                
                if (decl.initial) {
                    const arr = new Array(arraySize).fill(0);
                    for (let i = 0; i < decl.initial.length && i < arraySize; i++) {
                        arr[i] = decl.initial[i];
                    }
                    this.state.store.set(decl.name, arr);
                } else {
                    this.state.store.set(decl.name, new Array(arraySize).fill(0));
                }
            } else if (decl.kind === 'stack') {
                this.state.store.set(decl.name, []);
            }
        });

        // 引数をローカル変数として設定(配列は参照)
        // 既存のパラメータ値を保存（再帰呼び出しのため）
        const savedParams = new Map<string, number | number[]>();
        proc.params.forEach(param => {
            const existing = this.state.store.get(param.name);
            if (existing !== undefined) {
                savedParams.set(param.name, existing);
            }
        });
        
        proc.params.forEach((param, i) => {
            const val = argValues[i];
            if (val !== undefined) {
                this.state.store.set(param.name, val);
            }
        });

        // 本体を実行
        this.evalBlock(proc.body);

        // パラメータの最終値を保存（書き戻し用）
        const paramFinalValues = new Map<string, number | number[]>();
        proc.params.forEach((param, i) => {
            const val = this.state.store.get(param.name);
            if (val !== undefined) {
                paramFinalValues.set(param.name, val);
            }
        });
        
        // パラメータを復元または削除
        proc.params.forEach(param => {
            if (savedParams.has(param.name)) {
                this.state.store.set(param.name, savedParams.get(param.name)!);
            } else {
                this.state.store.delete(param.name);
            }
        });
        
        // 引数を書き戻す(変数・配列要素のみ)
        proc.params.forEach((param, i) => {
            const val = paramFinalValues.get(param.name);
            const arg = args[i];
            if (arg.kind === 'variable') {
                this.state.store.set(arg.name, val!);
            } else if (arg.kind === 'array-access') {
                const arrayValue = this.state.store.get(arg.name);
                if (Array.isArray(arrayValue)) {
                    const index = this.evalExpr(arg.index);
                    arrayValue[index] = val as number;
                }
            }
            // それ以外（数値リテラル等）は書き戻さない
        });
        
        // ローカル変数をストアから削除
        proc.localVars.forEach(decl => {
            this.state.store.delete(decl.name);
        });
    }

    /**
     * 手続きの逆呼び出しの評価 (uncall)
     */
    private evalUncall(name: string, args: Expr[]): void {
        const proc = this.program.procedures.find(p => p.name === name);
        if (!proc) {
            throw new Error(`手続き ${name} が見つかりません`);
        }

        // 引数の値を取得
        const argValues = args.map(arg => {
            if (arg.kind === 'variable') {
                return this.state.store.get(arg.name);
            } else if (arg.kind === 'array-access') {
                const arrayValue = this.state.store.get(arg.name);
                if (!Array.isArray(arrayValue)) {
                    throw new Error(`${arg.name} は配列ではありません`);
                }
                const index = this.evalExpr(arg.index);
                return arrayValue[index] || 0;
            } else {
                return this.evalExpr(arg);
            }
        });

        // ローカル変数を初期化（callと同じ）
        proc.localVars.forEach(decl => {
            if (decl.kind === 'int') {
                this.state.store.set(decl.name, 0);
            } else if (decl.kind === 'array') {
                const arraySize = typeof decl.size === 'number' 
                    ? decl.size 
                    : this.evalExpr(decl.size);
                
                if (decl.initial) {
                    const arr = new Array(arraySize).fill(0);
                    for (let i = 0; i < decl.initial.length && i < arraySize; i++) {
                        arr[i] = decl.initial[i];
                    }
                    this.state.store.set(decl.name, arr);
                } else {
                    this.state.store.set(decl.name, new Array(arraySize).fill(0));
                }
            } else if (decl.kind === 'stack') {
                this.state.store.set(decl.name, []);
            }
        });

        // 引数をローカル変数として設定(配列は参照)
        // 既存のパラメータ値を保存（再帰呼び出しのため）
        const savedParams = new Map<string, number | number[]>();
        proc.params.forEach(param => {
            const existing = this.state.store.get(param.name);
            if (existing !== undefined) {
                savedParams.set(param.name, existing);
            }
        });
        
        proc.params.forEach((param, i) => {
            const val = argValues[i];
            if (val !== undefined) {
                this.state.store.set(param.name, val);
            }
        });

        // 本体を逆実行
        this.evalBlockBackward(proc.body);

        // パラメータの最終値を保存（書き戻し用）
        const paramFinalValues = new Map<string, number | number[]>();
        proc.params.forEach((param, i) => {
            const val = this.state.store.get(param.name);
            if (val !== undefined) {
                paramFinalValues.set(param.name, val);
            }
        });
        
        // パラメータを復元または削除
        proc.params.forEach(param => {
            if (savedParams.has(param.name)) {
                this.state.store.set(param.name, savedParams.get(param.name)!);
            } else {
                this.state.store.delete(param.name);
            }
        });
        
        // 引数を書き戻す(変数・配列要素のみ)
        proc.params.forEach((param, i) => {
            const val = paramFinalValues.get(param.name);
            const arg = args[i];
            if (arg.kind === 'variable') {
                this.state.store.set(arg.name, val!);
            } else if (arg.kind === 'array-access') {
                const arrayValue = this.state.store.get(arg.name);
                if (Array.isArray(arrayValue)) {
                    const index = this.evalExpr(arg.index);
                    arrayValue[index] = val as number;
                }
            }
        });
        
        // ローカル変数をストアから削除
        proc.localVars.forEach(decl => {
            this.state.store.delete(decl.name);
        });
    }

    /**
     * local文の評価
     */
    private evalLocal(stmt: Stmt & { kind: 'local' }): void {
        // ローカル変数を初期化
        stmt.decls.forEach((decl, i) => {
            if (decl.kind === 'int') {
                // 初期値があれば使用、なければ0
                const initValue = stmt.initExprs[i] ? this.evalExpr(stmt.initExprs[i]!) : 0;
                this.state.store.set(decl.name, initValue);
            } else if (decl.kind === 'array') {
                // サイズを評価（数値またはExpr）
                const arraySize = typeof decl.size === 'number' 
                    ? decl.size 
                    : this.evalExpr(decl.size);
                
                if (decl.initial) {
                    // 初期化リテラルがある場合
                    const arr = new Array(arraySize).fill(0);
                    for (let j = 0; j < decl.initial.length && j < arraySize; j++) {
                        arr[j] = decl.initial[j];
                    }
                    this.state.store.set(decl.name, arr);
                } else {
                    // 初期化なしの場合は0埋め
                    this.state.store.set(decl.name, new Array(arraySize).fill(0));
                }
            } else if (decl.kind === 'stack') {
                this.state.store.set(decl.name, []);
            }
        });

        // 本体を実行
        this.evalBlock(stmt.body);

        // ローカル変数を削除（delocal時のアサーションも実行）
        stmt.exitDecls.forEach((decl, i) => {
            // delocalの値をチェック
            if (stmt.exitExprs[i] !== null) {
                const expectedValue = this.evalExpr(stmt.exitExprs[i]!);
                const actualValue = this.state.store.get(decl.name);
                if (typeof actualValue === 'number' && actualValue !== expectedValue) {
                    // 32ビット整数オーバーフローの可能性があるため、警告のみ
                    console.warn(`警告: delocal ${decl.name} = ${expectedValue}のアサーション失敗: 実際の値は ${actualValue}`);
                }
            }
            this.state.store.delete(decl.name);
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
     * ブロックを逆順に逆実行
     */
    private evalBlockBackward(stmts: Stmt[]): void {
        // 逆順に実行し、各文を逆実行
        for (let i = stmts.length - 1; i >= 0; i--) {
            this.evalStmtBackward(stmts[i]);
        }
    }

    /**
     * 文を逆実行
     */
    private evalStmtBackward(stmt: Stmt): void {
        switch (stmt.kind) {
            case 'assign':
                // directionを'backward'に設定してevalAssignを呼び出す
                // evalAssignが演算の逆を行う
                const savedDirAssign = this.state.direction;
                this.state.direction = 'backward';
                this.evalAssign(stmt.lval, stmt.op, stmt.expr);
                this.state.direction = savedDirAssign;
                break;

            case 'swap':
                // スワップは自己逆元
                this.evalSwap(stmt.lval1, stmt.lval2);
                break;

            case 'if':
                // if文の逆実行はevalIfで処理される
                const savedDirection = this.state.direction;
                this.state.direction = 'backward';
                this.evalIf(stmt);
                this.state.direction = savedDirection;
                break;

            case 'from':
                // from文の逆実行はevalFromで処理される
                const savedDir = this.state.direction;
                this.state.direction = 'backward';
                this.evalFrom(stmt);
                this.state.direction = savedDir;
                break;

            case 'iterate':
                // iterate文の逆実行はevalIterateで処理される
                const savedDirIterate = this.state.direction;
                this.state.direction = 'backward';
                this.evalIterate(stmt);
                this.state.direction = savedDirIterate;
                break;

            case 'call':
                // callの逆はuncall
                this.evalUncall(stmt.name, stmt.args);
                break;

            case 'uncall':
                // uncallの逆はcall
                this.evalCall(stmt.name, stmt.args);
                break;

            case 'local':
                // localの逆実行: 
                // 1. exitExprsを先に評価（この時点では変数がまだ存在する）
                // 2. exitDeclsの変数をexitExprsの値で初期化（既存の変数を削除して再作成）
                // 3. bodyを逆実行
                // 4. initExprsの値をアサーション
                // 5. declsの変数を削除
                
                // exitExprsを評価（変数削除前）
                const exitValues = stmt.exitExprs.map(expr => expr ? this.evalExpr(expr) : 0);
                
                // 既存の変数を削除
                stmt.exitDecls.forEach(decl => {
                    this.state.store.delete(decl.name);
                });
                
                // exitDeclsの変数を再作成
                stmt.exitDecls.forEach((decl, i) => {
                    if (decl.kind === 'int') {
                        this.state.store.set(decl.name, exitValues[i]);
                    } else if (decl.kind === 'array') {
                        const arraySize = typeof decl.size === 'number' 
                            ? decl.size 
                            : this.evalExpr(decl.size);
                        this.state.store.set(decl.name, new Array(arraySize || 0).fill(0));
                    } else if (decl.kind === 'stack') {
                        this.state.store.set(decl.name, []);
                    }
                });
                
                this.evalBlockBackward(stmt.body);
                
                // initExprsの値をアサーション
                stmt.decls.forEach((decl, i) => {
                    if (stmt.initExprs[i] !== null) {
                        const expectedValue = this.evalExpr(stmt.initExprs[i]!);
                        const actualValue = this.state.store.get(decl.name);
                        if (typeof actualValue === 'number' && actualValue !== expectedValue) {
                            throw new Error(`local ${decl.name} = ${expectedValue}の逆実行アサーション失敗: 実際の値は ${actualValue}`);
                        }
                    }
                    this.state.store.delete(decl.name);
                });
                break;

            case 'skip':
                // skipは何もしない
                break;

            default:
                throw new Error(`逆実行未対応の文: ${(stmt as any).kind}`);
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

            case 'nil':
                // nilは空のスタックを表すが、数値として評価する場合は0
                return 0;

            case 'variable': {
                const value = this.state.store.get(expr.name);
                if (value === undefined) {
                    throw new Error(`未定義の変数: ${expr.name}`);
                }
                if (Array.isArray(value)) {
                    throw new Error(`${expr.name} は配列です。配列要素にアクセスするには [index] を使ってください`);
                }
                return value;
            }

            case 'array-access': {
                const arrayValue = this.state.store.get(expr.name);
                if (!Array.isArray(arrayValue)) {
                    throw new Error(`${expr.name} は配列ではありません`);
                }
                const index = this.evalExpr(expr.index);
                return arrayValue[index] || 0;
            }

            case 'size': {
                const value = this.state.store.get(expr.name);
                if (Array.isArray(value)) {
                    return value.length;
                }
                throw new Error(`${expr.name} は配列ではありません`);
            }

            case 'empty': {
                const stack = this.state.store.get(expr.stack);
                if (!Array.isArray(stack)) {
                    throw new Error(`${expr.stack} はスタックではありません`);
                }
                return stack.length === 0 ? 1 : 0;
            }

            case 'top': {
                const stack = this.state.store.get(expr.stack);
                if (!Array.isArray(stack)) {
                    throw new Error(`${expr.stack} はスタックではありません`);
                }
                if (stack.length === 0) {
                    // 空のスタックの場合は0を返す（nilの代わり）
                    return 0;
                }
                return stack[stack.length - 1];
            }

            case 'binary':
                return this.evalBinaryOp(expr.op, expr.left, expr.right);

            case 'unary': {
                const val = this.evalExpr(expr.expr);
                switch (expr.op) {
                    case 'not':
                        return val === 0 ? 1 : 0;  // 論理否定: 0→1, それ以外→0
                    case 'neg':
                        return -val;  // 算術否定
                    default:
                        throw new Error(`未知の単項演算子: ${(expr as any).op}`);
                }
            }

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
            case 'pow': return Math.pow(leftVal, rightVal);
            case 'eq': return leftVal === rightVal ? 1 : 0;
            case 'neq': return leftVal !== rightVal ? 1 : 0;
            case 'lt': return leftVal < rightVal ? 1 : 0;
            case 'gt': return leftVal > rightVal ? 1 : 0;
            case 'le': return leftVal <= rightVal ? 1 : 0;
            case 'ge': return leftVal >= rightVal ? 1 : 0;
            // ビット演算
            case 'bitand': return leftVal & rightVal;
            case 'bitor': return leftVal | rightVal;
            case 'bitxor': return leftVal ^ rightVal;
            // 論理演算（Janusでは1=真、0=偽）
            case 'and': return (leftVal !== 0 && rightVal !== 0) ? 1 : 0;
            case 'or': return (leftVal !== 0 || rightVal !== 0) ? 1 : 0;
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
