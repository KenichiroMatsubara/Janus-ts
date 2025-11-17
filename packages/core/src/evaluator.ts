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
 * bigint: 整数変数
 * bigint[]: 配列またはスタック
 */
export type Store = Map<string, bigint | bigint[]>;

/**
 * スコープ: このスコープで定義された変数の値を保持
 */
export type Scope = Map<string, bigint | bigint[]>;

/**
 * 変数の型情報
 * 配列とスタックを区別するために使用
 */
export type VarTypeInfo = 'int' | 'array' | 'stack';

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
    store: Store;  // グローバル変数用（メイン手続きの変数など）
    varTypes: Map<string, VarTypeInfo>;  // 変数の型情報（配列とスタックを区別）
    direction: Direction;
    history: HistoryEntry[];
    currentStmtIndex: number;
    scopeStack: Scope[];  // スコープスタック: 各要素はそのスコープで定義された変数の値を保持

    constructor() {
        this.store = new Map();  // グローバルストア
        this.varTypes = new Map();  // 型情報
        this.direction = 'forward';
        this.history = [];
        this.currentStmtIndex = 0;
        this.scopeStack = [];  // グローバルスコープは this.store を使用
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
            .map(([key, value]) => {
                if (Array.isArray(value)) {
                    const varType = this.varTypes.get(key);
                    
                    if (varType === 'stack') {
                        // スタックの場合は<...] 形式で表示 (bottom-to-topなので逆順)
                        if (value.length === 0) {
                            return `    ${key} = nil`;
                        }
                        // スタックはbottom-to-topで表示するため逆順にする
                        const displayValues = [...value].reverse().map(v => String(v));
                        return `    ${key} = <${displayValues.join(', ')}]`;
                    } else {
                        // 配列の場合は{...} 形式で表示
                        const displayValues = value.map(v => String(v));
                        return `    ${key}[${value.length}] = {${displayValues.join(', ')}}`;
                    }
                }
                // BigIntはtoString()で末尾のnが付くので除去
                return `    ${key} = ${String(value)}`;
            })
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
     * 現在の状態を取得（サブクラスからアクセス可能）
     */
    protected getState(): EvaluatorState {
        return this.state;
    }

    /**
     * プログラムを取得（サブクラスからアクセス可能）
     */
    protected getProgram(): Program {
        return this.program;
    }

    /**
     * 変数を検索（スコープスタックを内側から外側へ検索、最後にグローバルストア）
     */
    protected getVar(name: string): bigint | bigint[] | undefined {
        // スコープスタックを内側から外側へ検索
        for (let i = this.state.scopeStack.length - 1; i >= 0; i--) {
            const scope = this.state.scopeStack[i];
            if (scope.has(name)) {
                return scope.get(name);
            }
        }
        // グローバルストアを検索
        return this.state.store.get(name);
    }

    /**
     * 変数を設定（最も内側のスコープまたはグローバルストア）
     */
    protected setVar(name: string, value: bigint | bigint[]): void {
        // スコープスタックを内側から外側へ検索して、既存の変数を更新
        for (let i = this.state.scopeStack.length - 1; i >= 0; i--) {
            const scope = this.state.scopeStack[i];
            if (scope.has(name)) {
                scope.set(name, value);
                return;
            }
        }
        // グローバルストアに設定
        this.state.store.set(name, value);
    }

    /**
     * 変数の型を取得（宣言情報から判別）
     */
    private getVarType(name: string): VarTypeInfo | undefined {
        // グローバル変数の型情報を返す
        return this.state.varTypes.get(name);
    }

    /**
     * 変数を削除
     */
    private deleteVar(name: string): void {
        // スコープスタックを内側から外側へ検索
        for (let i = this.state.scopeStack.length - 1; i >= 0; i--) {
            const scope = this.state.scopeStack[i];
            if (scope.has(name)) {
                scope.delete(name);
                return;
            }
        }
        // グローバルストアから削除
        this.state.store.delete(name);
    }

    /**
     * プログラムを実行
     */
    runProgram(): void {
        // mainのローカル変数を初期化
        for (const decl of this.program.main.localVars) {
            if (decl.kind === 'int') {
                this.state.store.set(decl.name, 0n);
                this.state.varTypes.set(decl.name, 'int');
            } else if (decl.kind === 'array') {
                // サイズを評価（数値またはExpr）
                const arraySize = typeof decl.size === 'bigint' 
                    ? decl.size 
                    : this.evalExpr(decl.size);
                this.state.store.set(decl.name, new Array(Number(arraySize)).fill(0n));
                this.state.varTypes.set(decl.name, 'array');
            } else if (decl.kind === 'stack') {
                this.state.store.set(decl.name, []);
                this.state.varTypes.set(decl.name, 'stack');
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
    /**
     * 文を実行（サブクラスからアクセス可能）
     */
    protected evalStmt(stmt: Stmt): void {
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

            case 'show':
                this.evalShow(stmt);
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
            const currentValue = this.getVar(varName);
            
            if (typeof currentValue === 'object' && currentValue !== null) {
                // スタックか配列かを区別
                // 実際の実行時エラーでは変数名を確認することで判断できる
                throw new Error(`${varName} は整数変数ではありません（配列またはスタック）`);
            }
            
            const current = currentValue as bigint || 0n;
            let newValue: bigint;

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

            this.setVar(varName, newValue);
        } else if (lval.kind === 'array') {
            // 配列要素への代入
            const arrayName = lval.name;
            const index = this.evalExpr(lval.index);
            const arrayValue = this.getVar(arrayName);
            
            if (!Array.isArray(arrayValue)) {
                throw new Error(`${arrayName} は配列ではありません`);
            }
            
            const current = arrayValue[Number(index)] || 0n;
            let newValue: bigint;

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

            arrayValue[Number(index)] = newValue;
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
            
            if (entryCondition !== 0n) {
                // E1が真: thenブランチを実行
                this.evalBlock(stmt.thenBlock);
                
                // thenブランチの後、E2も真でなければならない
                const exitCond = this.evalExpr(stmt.exitTest);
                if (exitCond === 0n) {
                    throw new Error(`fiアサーション失敗 (line ${stmt.line}): thenブランチの後、exit testが偽です`);
                }
            } else {
                // E1が偽: elseブランチを実行
                this.evalBlock(stmt.elseBlock);
                
                // elseブランチの後、E2も偽でなければならない
                const exitCond = this.evalExpr(stmt.exitTest);
                if (exitCond !== 0n) {
                    throw new Error(`fiアサーション失敗 (line ${stmt.line}): elseブランチの後、exit testが真です`);
                }
            }
        } else {
            // 逆方向実行: E2を見てどちらのブランチを通ったか判定
            const exitCondition = this.evalExpr(stmt.exitTest);
            
            if (exitCondition !== 0n) {
                // E2が真: thenブランチを逆実行
                this.evalBlockBackward(stmt.thenBlock);
                
                // 逆実行後、E1も真でなければならない
                const entryCond = this.evalExpr(stmt.entryTest);
                if (entryCond === 0n) {
                    throw new Error(`ifアサーション失敗 (line ${stmt.line}): thenブランチの逆実行後、entry testが偽です`);
                }
            } else {
                // E2が偽: elseブランチを逆実行
                this.evalBlockBackward(stmt.elseBlock);
                
                // 逆実行後、E1も偽でなければならない
                const entryCond = this.evalExpr(stmt.entryTest);
                if (entryCond !== 0n) {
                    throw new Error(`ifアサーション失敗 (line ${stmt.line}): elseブランチの逆実行後、entry testが真です`);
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
            if (entryCond === 0n) {
                throw new Error(`fromアサーション失敗 (line ${stmt.line}): entry testが偽です`);
            }

            // doブロックを一度実行
            this.evalBlock(stmt.doBlock);

            // 終了条件をチェック
            let exitCond = this.evalExpr(stmt.exitTest);
            
            // exitCondが偽の間、loopブロック→doブロックを繰り返す
            while (exitCond === 0n) {
                this.evalBlock(stmt.loopBlock);
                this.evalBlock(stmt.doBlock);
                exitCond = this.evalExpr(stmt.exitTest);
            }
        } else {
            // 逆方向実行: from e2 do s1^-1 loop s2^-1 until e1
            // 出口条件のアサーション（e2）
            const exitCond = this.evalExpr(stmt.exitTest);
            if (exitCond === 0n) {
                throw new Error(`untilアサーション失敗 (line ${stmt.line}): exit testが偽です`);
            }

            // doブロックを逆実行（s1^-1）
            this.evalBlockBackward(stmt.doBlock);

            // 入口条件をチェック（e1）
            let entryCond = this.evalExpr(stmt.entryTest);
            
            // e1が偽の間、loopブロック逆実行→doブロック逆実行を繰り返す
            while (entryCond === 0n) {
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
            this.setVar(stmt.varName, startVal);

            // stepが正なら i <= end, stepが負なら i >= end
            if (stepVal > 0n) {
                while ((this.getVar(stmt.varName) as bigint) <= endVal) {
                    this.evalBlock(stmt.body);
                    const currentVal = this.getVar(stmt.varName) as bigint;
                    this.setVar(stmt.varName, currentVal + stepVal);
                }
            } else if (stepVal < 0n) {
                while ((this.getVar(stmt.varName) as bigint) >= endVal) {
                    this.evalBlock(stmt.body);
                    const currentVal = this.getVar(stmt.varName) as bigint;
                    this.setVar(stmt.varName, currentVal + stepVal);
                }
            } else {
                throw new Error('iterate文のstepが0です');
            }

            // ループカウンタを削除
            this.deleteVar(stmt.varName);
        } else {
            // 逆方向実行
            this.setVar(stmt.varName, endVal);

            if (stepVal > 0n) {
                while ((this.getVar(stmt.varName) as bigint) >= startVal) {
                    const currentVal = this.getVar(stmt.varName) as bigint;
                    this.setVar(stmt.varName, currentVal - stepVal);
                    this.evalBlockBackward(stmt.body);
                }
            } else if (stepVal < 0n) {
                while ((this.getVar(stmt.varName) as bigint) <= startVal) {
                    const currentVal = this.getVar(stmt.varName) as bigint;
                    this.setVar(stmt.varName, currentVal - stepVal);
                    this.evalBlockBackward(stmt.body);
                }
            } else {
                throw new Error('iterate文のstepが0です');
            }

            this.deleteVar(stmt.varName);
        }
    }

    /**
     * スワップ文の評価
     */
    private evalSwap(lval1: Lval, lval2: Lval): void {
        // 値を取得
        let val1: bigint | bigint[];
        let val2: bigint | bigint[];

        if (lval1.kind === 'var') {
            val1 = this.getVar(lval1.name) || 0n;
        } else if (lval1.kind === 'array') {
            const arrayValue = this.getVar(lval1.name);
            if (!Array.isArray(arrayValue)) {
                throw new Error(`${lval1.name} は配列ではありません`);
            }
            const index = this.evalExpr(lval1.index);
            val1 = arrayValue[Number(index)] || 0n;
        } else {
            throw new Error('Unexpected lval kind in swap');
        }

        if (lval2.kind === 'var') {
            val2 = this.getVar(lval2.name) || 0n;
        } else if (lval2.kind === 'array') {
            const arrayValue = this.getVar(lval2.name);
            if (!Array.isArray(arrayValue)) {
                throw new Error(`${lval2.name} は配列ではありません`);
            }
            const index = this.evalExpr(lval2.index);
            val2 = arrayValue[Number(index)] || 0n;
        } else {
            throw new Error('Unexpected lval kind in swap');
        }

        // 値を設定
        if (lval1.kind === 'var') {
            this.setVar(lval1.name, val2);
        } else if (lval1.kind === 'array') {
            const arrayValue = this.getVar(lval1.name);
            if (Array.isArray(arrayValue)) {
                const index = this.evalExpr(lval1.index);
                arrayValue[Number(index)] = val2 as bigint;
            }
        }

        if (lval2.kind === 'var') {
            this.setVar(lval2.name, val1);
        } else if (lval2.kind === 'array') {
            const arrayValue = this.getVar(lval2.name);
            if (Array.isArray(arrayValue)) {
                const index = this.evalExpr(lval2.index);
                arrayValue[Number(index)] = val1 as bigint;
            }
        }
    }

    /**
     * push文の評価
     * 可逆性のため、変数から値を減算してスタックにプッシュ
     */
    private evalPush(value: Lval, stackName: string): void {
        const stack = this.getVar(stackName);
        if (!Array.isArray(stack)) {
            throw new Error(`${stackName} はスタックではありません`);
        }
        
        let val: bigint;
        if (value.kind === 'var') {
            val = this.getVar(value.name) as bigint;
            // 変数から値を減算（可逆性のため）
            this.setVar(value.name, 0n);
        } else {
            const arrayValue = this.getVar(value.name);
            if (!Array.isArray(arrayValue)) {
                throw new Error(`${value.name} は配列ではありません`);
            }
            const index = this.evalExpr(value.index);
            val = arrayValue[Number(index)] || 0n;
            // 配列要素を0にリセット
            arrayValue[Number(index)] = 0n;
        }
        
        stack.push(val);
    }

    /**
     * pop文の評価
     * 可逆性のため、スタックから値を取得して変数に加算
     */
    private evalPop(value: Lval, stackName: string): void {
        const stack = this.getVar(stackName);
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
            const current = this.getVar(value.name) as bigint || 0n;
            this.setVar(value.name, current + val);
        } else {
            const arrayValue = this.getVar(value.name);
            if (!Array.isArray(arrayValue)) {
                throw new Error(`${value.name} は配列ではありません`);
            }
            const index = this.evalExpr(value.index);
            const current = arrayValue[Number(index)] || 0n;
            arrayValue[Number(index)] = current + val;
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
                return this.getVar(arg.name);
            } else if (arg.kind === 'array-access') {
                const arrayValue = this.getVar(arg.name);
                if (!Array.isArray(arrayValue)) {
                    throw new Error(`${arg.name} は配列ではありません`);
                }
                const index = this.evalExpr(arg.index);
                return arrayValue[Number(index)] || 0n;
            } else {
                // 数値リテラルやその他の式は評価した値を渡す
                return this.evalExpr(arg);
            }
        });

        // 引数をローカル変数として設定(配列は参照)
        // 新しいスコープをプッシュ
        const newScope = new Map<string, bigint | bigint[]>();
        this.state.scopeStack.push(newScope);

        // ローカル変数を初期化（スコープに設定）
        proc.localVars.forEach(decl => {
            if (decl.kind === 'int') {
                newScope.set(decl.name, 0n);
            } else if (decl.kind === 'array') {
                // サイズを評価（数値またはExpr）
                const arraySize = typeof decl.size === 'bigint' 
                    ? decl.size 
                    : this.evalExpr(decl.size);
                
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
        
        // 既存のパラメータ値を保存（再帰呼び出しのため）
        const savedParams = new Map<string, bigint | bigint[]>();
        proc.params.forEach(param => {
            const existing = this.getVar(param.name);
            if (existing !== undefined) {
                savedParams.set(param.name, existing);
            }
        });
        
        proc.params.forEach((param, i) => {
            const val = argValues[i];
            if (val !== undefined) {
                newScope.set(param.name, val);  // スコープに設定
            }
        });

        // 本体を実行
        this.evalBlock(proc.body);

        // パラメータの最終値を保存（書き戻し用）
        const paramFinalValues = new Map<string, bigint | bigint[]>();
        proc.params.forEach((param, i) => {
            const val = this.getVar(param.name);
            if (val !== undefined) {
                paramFinalValues.set(param.name, val);
            }
        });
        
        // スコープをポップ（このスコープで定義された変数を削除）
        this.state.scopeStack.pop();
        
        // パラメータを復元
        proc.params.forEach(param => {
            if (savedParams.has(param.name)) {
                this.setVar(param.name, savedParams.get(param.name)!);
            }
        });
        
        // 引数を書き戻す(変数・配列要素のみ)
        proc.params.forEach((param, i) => {
            const val = paramFinalValues.get(param.name);
            const arg = args[i];
            if (arg.kind === 'variable') {
                this.setVar(arg.name, val!);
            } else if (arg.kind === 'array-access') {
                const arrayValue = this.getVar(arg.name);
                if (Array.isArray(arrayValue)) {
                    const index = this.evalExpr(arg.index);
                    arrayValue[Number(index)] = val as bigint;
                }
            }
            // それ以外（数値リテラル等）は書き戻さない
        });
        
        // ローカル変数は既にスコープポップで削除済み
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
                return this.getVar(arg.name);
            } else if (arg.kind === 'array-access') {
                const arrayValue = this.getVar(arg.name);
                if (!Array.isArray(arrayValue)) {
                    throw new Error(`${arg.name} は配列ではありません`);
                }
                const index = this.evalExpr(arg.index);
                return arrayValue[Number(index)] || 0n;
            } else {
                return this.evalExpr(arg);
            }
        });

        // 新しいスコープをプッシュ
        const newScope = new Map<string, bigint | bigint[]>();
        this.state.scopeStack.push(newScope);

        // ローカル変数を初期化（callと同じ）
        proc.localVars.forEach(decl => {
            if (decl.kind === 'int') {
                newScope.set(decl.name, 0n);
            } else if (decl.kind === 'array') {
                const arraySize = typeof decl.size === 'bigint' 
                    ? decl.size 
                    : this.evalExpr(decl.size);
                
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

        // 引数をローカル変数として設定(配列は参照)
        // 既存のパラメータ値を保存（再帰呼び出しのため）
        const savedParams = new Map<string, bigint | bigint[]>();
        proc.params.forEach(param => {
            const existing = this.getVar(param.name);
            if (existing !== undefined) {
                savedParams.set(param.name, existing);
            }
        });
        
        proc.params.forEach((param, i) => {
            const val = argValues[i];
            if (val !== undefined) {
                newScope.set(param.name, val);  // スコープに設定
            }
        });

        // 本体を逆実行
        this.evalBlockBackward(proc.body);

        // パラメータの最終値を保存（書き戻し用）
        const paramFinalValues = new Map<string, bigint | bigint[]>();
        proc.params.forEach((param, i) => {
            const val = this.getVar(param.name);
            if (val !== undefined) {
                paramFinalValues.set(param.name, val);
            }
        });
        
        // スコープをポップ（このスコープで定義された変数を削除）
        this.state.scopeStack.pop();
        
        // パラメータを復元
        proc.params.forEach(param => {
            if (savedParams.has(param.name)) {
                this.setVar(param.name, savedParams.get(param.name)!);
            }
        });
        
        // 引数を書き戻す(変数・配列要素のみ)
        proc.params.forEach((param, i) => {
            const val = paramFinalValues.get(param.name);
            const arg = args[i];
            if (arg.kind === 'variable') {
                this.setVar(arg.name, val!);
            } else if (arg.kind === 'array-access') {
                const arrayValue = this.getVar(arg.name);
                if (Array.isArray(arrayValue)) {
                    const index = this.evalExpr(arg.index);
                    arrayValue[Number(index)] = val as bigint;
                }
            }
        });
        
        // ローカル変数は既にスコープポップで削除済み
    }

    /**
     * local文の評価
     */
    private evalLocal(stmt: Stmt & { kind: 'local' }): void {
        // 新しいスコープをプッシュ
        const newScope = new Map<string, bigint | bigint[]>();
        this.state.scopeStack.push(newScope);
        
        // ローカル変数を初期化
        stmt.decls.forEach((decl, i) => {
            if (decl.kind === 'int') {
                // 初期値があれば使用、なければ0
                const initValue = stmt.initExprs[i] ? this.evalExpr(stmt.initExprs[i]!) : 0n;
                newScope.set(decl.name, initValue);  // スコープに設定
            } else if (decl.kind === 'array') {
                // サイズを評価（数値またはExpr）
                const arraySize = typeof decl.size === 'bigint' 
                    ? decl.size 
                    : this.evalExpr(decl.size);
                
                if (decl.initial) {
                    // 初期化リテラルがある場合
                    const arr = new Array(Number(arraySize)).fill(0n);
                    for (let j = 0; j < decl.initial.length && j < Number(arraySize); j++) {
                        arr[j] = decl.initial[j];
                    }
                    newScope.set(decl.name, arr);  // スコープに設定
                } else {
                    // 初期化なしの場合は0埋め
                    newScope.set(decl.name, new Array(Number(arraySize)).fill(0n));
                }
            } else if (decl.kind === 'stack') {
                newScope.set(decl.name, []);  // スコープに設定
            }
        });

        // 本体を実行
        this.evalBlock(stmt.body);

        // ローカル変数を削除（delocal時のアサーションも実行）
        stmt.exitDecls.forEach((decl, i) => {
            // delocalの値をチェック
            if (stmt.exitExprs[i] !== null) {
                const expectedValue = this.evalExpr(stmt.exitExprs[i]!);
                const actualValue = this.getVar(decl.name);
                if (typeof actualValue === 'bigint' && actualValue !== expectedValue) {
                    throw new Error(`delocalアサーション失敗 (line ${stmt.line}): ${decl.name} = ${expectedValue} を期待したが実際の値は ${actualValue}`);
                }
            }
        });
        
        // スコープをポップ（このスコープで定義された変数を削除）
        this.state.scopeStack.pop();
    }

    /**
     * show文の評価（デバッグ用出力）
     */
    private evalShow(stmt: Stmt & { kind: 'show' }): void {
        const values: string[] = [];
        
        for (const expr of stmt.exprs) {
            // 式を評価して値を取得
            if (expr.kind === 'variable') {
                const value = this.getVar(expr.name);
                const varType = this.getVarType(expr.name);
                
                if (value === undefined) {
                    values.push(`${expr.name} = undefined`);
                } else if (Array.isArray(value)) {
                    if (varType === 'stack') {
                        // スタックの場合は<...] 形式で表示 (bottom-to-topなので逆順)
                        if (value.length === 0) {
                            values.push(`${expr.name} = nil`);
                        } else {
                            const displayValues = [...value].reverse().map(v => String(v));
                            values.push(`${expr.name} = <${displayValues.join(', ')}]`);
                        }
                    } else {
                        // 配列の場合は{...} 形式で表示
                        const displayValues = value.map(v => String(v));
                        values.push(`${expr.name} = {${displayValues.join(', ')}}`);
                    }
                } else {
                    // BigIntはString()で末尾のnが付かない文字列に変換
                    values.push(`${expr.name} = ${String(value)}`);
                }
            } else {
                // 式の場合は評価した値を表示
                const value = this.evalExpr(expr);
                // BigIntはString()で末尾のnが付かない文字列に変換
                values.push(`${String(value)}`);
            }
        }
        
        console.log(values.join('\n'));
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
                const exitValues = stmt.exitExprs.map(expr => expr ? this.evalExpr(expr) : 0n);
                
                // 既存の変数を削除
                stmt.exitDecls.forEach(decl => {
                    this.deleteVar(decl.name);
                });
                
                // exitDeclsの変数を再作成
                stmt.exitDecls.forEach((decl, i) => {
                    if (decl.kind === 'int') {
                        this.setVar(decl.name, exitValues[i]);
                    } else if (decl.kind === 'array') {
                        const arraySize = typeof decl.size === 'bigint' 
                            ? decl.size 
                            : this.evalExpr(decl.size);
                        this.setVar(decl.name, new Array(Number(arraySize || 0n)).fill(0n));
                    } else if (decl.kind === 'stack') {
                        this.setVar(decl.name, []);
                    }
                });
                
                this.evalBlockBackward(stmt.body);
                
                // initExprsの値をアサーション
                stmt.decls.forEach((decl, i) => {
                    if (stmt.initExprs[i] !== null) {
                        const expectedValue = this.evalExpr(stmt.initExprs[i]!);
                        const actualValue = this.getVar(decl.name);
                        if (typeof actualValue === 'bigint' && actualValue !== expectedValue) {
                            throw new Error(`local ${decl.name} = ${expectedValue}の逆実行アサーション失敗: 実際の値は ${actualValue}`);
                        }
                    }
                    this.deleteVar(decl.name);
                });
                break;

            case 'skip':
                // skipは何もしない
                break;

            case 'show':
                // show文は逆実行時は無視（デバッグ用なので可逆性に影響しない）
                break;

            default:
                throw new Error(`逆実行未対応の文: ${(stmt as any).kind}`);
        }
    }

    /**
     * 式を評価
     */
    /**
     * 式を評価（サブクラスからアクセス可能）
     */
    protected evalExpr(expr: Expr): bigint {
        switch (expr.kind) {
            case 'number':
                return expr.value;

            case 'boolean':
                return expr.value ? 1n : 0n;

            case 'nil':
                // nilは空のスタックを表すが、数値として評価する場合は0
                return 0n;

            case 'variable': {
                const value = this.getVar(expr.name);
                if (value === undefined) {
                    throw new Error(`未定義の変数: ${expr.name}`);
                }
                if (Array.isArray(value)) {
                    throw new Error(`${expr.name} は配列です。配列要素にアクセスするには [index] を使ってください`);
                }
                return value;
            }

            case 'array-access': {
                const arrayValue = this.getVar(expr.name);
                if (!Array.isArray(arrayValue)) {
                    throw new Error(`${expr.name} は配列ではありません`);
                }
                const index = Number(this.evalExpr(expr.index));
                return arrayValue[index] || 0n;
            }

            case 'size': {
                const value = this.getVar(expr.name);
                if (Array.isArray(value)) {
                    return BigInt(value.length);
                }
                throw new Error(`${expr.name} は配列ではありません`);
            }

            case 'empty': {
                const stack = this.getVar(expr.stack);
                if (!Array.isArray(stack)) {
                    throw new Error(`${expr.stack} はスタックではありません`);
                }
                return stack.length === 0 ? 1n : 0n;
            }

            case 'top': {
                const stack = this.getVar(expr.stack);
                if (!Array.isArray(stack)) {
                    throw new Error(`${expr.stack} はスタックではありません`);
                }
                if (stack.length === 0) {
                    // 空のスタックの場合は0を返す（nilの代わり）
                    return 0n;
                }
                return stack[stack.length - 1];
            }

            case 'binary':
                return this.evalBinaryOp(expr.op, expr.left, expr.right);

            case 'unary': {
                const val = this.evalExpr(expr.expr);
                switch (expr.op) {
                    case 'not':
                        return val === 0n ? 1n : 0n;  // 論理否定: 0→1, それ以外→0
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
    private evalBinaryOp(op: BinaryOp, left: Expr, right: Expr): bigint {
        const leftVal = this.evalExpr(left);
        const rightVal = this.evalExpr(right);

        switch (op) {
            case 'add': return leftVal + rightVal;
            case 'sub': return leftVal - rightVal;
            case 'mul': return leftVal * rightVal;
            case 'div': return leftVal / rightVal;  // BigIntの除算は整数除算
            case 'mod': return leftVal % rightVal;
            case 'pow': return leftVal ** rightVal;  // BigIntのべき乗
            case 'eq': return leftVal === rightVal ? 1n : 0n;
            case 'neq': return leftVal !== rightVal ? 1n : 0n;
            case 'lt': return leftVal < rightVal ? 1n : 0n;
            case 'gt': return leftVal > rightVal ? 1n : 0n;
            case 'le': return leftVal <= rightVal ? 1n : 0n;
            case 'ge': return leftVal >= rightVal ? 1n : 0n;
            // ビット演算
            case 'bitand': return leftVal & rightVal;
            case 'bitor': return leftVal | rightVal;
            case 'bitxor': return leftVal ^ rightVal;
            // 論理演算（Janusでは1=真、0=偽）
            case 'and': return (leftVal !== 0n && rightVal !== 0n) ? 1n : 0n;
            case 'or': return (leftVal !== 0n || rightVal !== 0n) ? 1n : 0n;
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
