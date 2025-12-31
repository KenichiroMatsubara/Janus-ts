

import { Expr, Stmt, Program, Lval, BinaryOp, ModOp } from './ast';

/**
 * 実行方向
 */
export enum DirectionEnum {
    Forward = 1,
    Backward = 2,
}

/**
 * 方向を反転させるヘルパー関数
 */
export function reverseDirection(direction: DirectionEnum): DirectionEnum {
    return direction === DirectionEnum.Forward ? DirectionEnum.Backward : DirectionEnum.Forward;
}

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
    store: Store;
    varTypes: Map<string, VarTypeInfo>;
    direction: DirectionEnum;
    history: HistoryEntry[];
    currentStmtIndex: number;
    scopeStack: Scope[];

    constructor() {
        this.store = new Map();
        this.varTypes = new Map();
        this.direction = DirectionEnum.Forward;
        this.history = [];
        this.currentStmtIndex = 0;
        this.scopeStack = [];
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

    protected evalStmt(stmt: Stmt, direction?: DirectionEnum): void {
        const currentDirection = direction ?? this.state.direction;

        switch (stmt.kind) {
            case 'skip':
                break;

            case 'assign':
                this.evalAssign(stmt.lval, stmt.op, stmt.expr, currentDirection);
                break;

            case 'if':
                this.evalIf(stmt, currentDirection);
                break;

            case 'from':
                this.evalFrom(stmt, currentDirection);
                break;

            case 'iterate':
                this.evalIterate(stmt, currentDirection);
                break;

            case 'swap':
                this.evalSwap(stmt.lval1, stmt.lval2, currentDirection);
                break;

            case 'call':
                this.evalCall(stmt.name, stmt.args, currentDirection);
                break;

            case 'uncall':
                this.evalUncall(stmt.name, stmt.args, currentDirection);
                break;

            case 'push':
                this.evalPush(stmt.value, stmt.stack, currentDirection);
                break;

            case 'pop':
                this.evalPop(stmt.value, stmt.stack, currentDirection);
                break;

            case 'local':
                this.evalLocal(stmt, currentDirection);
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
    /**
     * 代入文の評価
     * Janusの可逆性の核心部分
     */
    private evalAssign(lval: Lval, op: ModOp, expr: Expr, direction: DirectionEnum): void {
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

            if (direction === DirectionEnum.Forward) {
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

            if (direction === DirectionEnum.Forward) {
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
     * ヒント: 順方向ではE1をテスト、逆方向ではE2をテスト
     */
    /**
     * ヒント: 順方向ではE1をテスト、逆方向ではE2をテスト
     */
    private evalIf(stmt: Stmt & { kind: 'if' }, direction: DirectionEnum): void {
        if (direction === DirectionEnum.Forward) {
            const entryCondition = this.evalExpr(stmt.entryTest);

            if (entryCondition !== 0n) {
                // E1が真: thenブランチを実行
                this.evalBlock(stmt.thenBlock, DirectionEnum.Forward);

                // thenブランチの後、E2も真でなければならない
                const exitCond = this.evalExpr(stmt.exitTest);
                if (exitCond === 0n) {
                    throw new Error(`fiアサーション失敗 (line ${stmt.line}): thenブランチの後、exit testが偽です`);
                }
            } else {
                // E1が偽: elseブランチを実行
                this.evalBlock(stmt.elseBlock, DirectionEnum.Forward);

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
                this.evalBlock(stmt.thenBlock, DirectionEnum.Backward);

                // 逆実行後、E1も真でなければならない
                const entryCond = this.evalExpr(stmt.entryTest);
                if (entryCond === 0n) {
                    throw new Error(`ifアサーション失敗 (line ${stmt.line}): thenブランチの逆実行後、entry testが偽です`);
                }
            } else {
                // E2が偽: elseブランチを逆実行
                this.evalBlock(stmt.elseBlock, DirectionEnum.Backward);

                // 逆実行後、E1も偽でなければならない
                const entryCond = this.evalExpr(stmt.entryTest);
                if (entryCond !== 0n) {
                    throw new Error(`ifアサーション失敗 (line ${stmt.line}): elseブランチの逆実行後、entry testが真です`);
                }
            }
        }
    }

    /**
     * これはJanusの最も複雑な構文の一つです
     */
    /**
     * これはJanusの最も複雑な構文の一つです
     */
    protected evalFrom(stmt: Stmt & { kind: 'from' }, direction: DirectionEnum): void {
        if (direction === DirectionEnum.Forward) {
            // エントリ条件のアサーション
            const entryCond = this.evalExpr(stmt.entryTest);
            if (entryCond === 0n) {
                throw new Error(`fromアサーション失敗 (line ${stmt.line}): entry testが偽です`);
            }

            // doブロックを一度実行
            this.evalBlock(stmt.doBlock, DirectionEnum.Forward);

            // 終了条件をチェック
            let exitCond = this.evalExpr(stmt.exitTest);

            // exitCondが偽の間、loopブロック→doブロックを繰り返す
            while (exitCond === 0n) {
                this.evalBlock(stmt.loopBlock, DirectionEnum.Forward);
                this.evalBlock(stmt.doBlock, DirectionEnum.Forward);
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
            this.evalBlock(stmt.doBlock, DirectionEnum.Backward);

            // 入口条件をチェック（e1）
            let entryCond = this.evalExpr(stmt.entryTest);

            // e1が偽の間、loopブロック逆実行→doブロック逆実行を繰り返す
            while (entryCond === 0n) {
                this.evalBlock(stmt.loopBlock, DirectionEnum.Backward);  // s2^-1
                this.evalBlock(stmt.doBlock, DirectionEnum.Backward);     // s1^-1
                entryCond = this.evalExpr(stmt.entryTest);
            }
        }
    }

    /**
     * iterate文の評価
     * iterate int i = start by step to end ... end
     */
    private evalIterate(stmt: Stmt & { kind: 'iterate' }, direction: DirectionEnum): void {
        const startVal = this.evalExpr(stmt.start);
        const stepVal = this.evalExpr(stmt.step);
        const endVal = this.evalExpr(stmt.end);

        if (direction === DirectionEnum.Forward) {
            // ループカウンタをローカル変数として追加
            this.setVar(stmt.varName, startVal);

            // stepが正なら i <= end, stepが負なら i >= end
            if (stepVal > 0n) {
                while ((this.getVar(stmt.varName) as bigint) <= endVal) {
                    this.evalBlock(stmt.body, DirectionEnum.Forward);
                    const currentVal = this.getVar(stmt.varName) as bigint;
                    this.setVar(stmt.varName, currentVal + stepVal);
                }
            } else if (stepVal < 0n) {
                while ((this.getVar(stmt.varName) as bigint) >= endVal) {
                    this.evalBlock(stmt.body, DirectionEnum.Forward);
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
                    this.evalBlock(stmt.body, DirectionEnum.Backward);
                }
            } else if (stepVal < 0n) {
                while ((this.getVar(stmt.varName) as bigint) <= startVal) {
                    const currentVal = this.getVar(stmt.varName) as bigint;
                    this.setVar(stmt.varName, currentVal - stepVal);
                    this.evalBlock(stmt.body, DirectionEnum.Backward);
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
    private evalSwap(lval1: Lval, lval2: Lval, direction: DirectionEnum): void {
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

    private evalPush(value: Lval, stackName: string, direction: DirectionEnum): void {
        const stack = this.getVar(stackName);
        if (!Array.isArray(stack)) {
            throw new Error(`${stackName} はスタックではありません`);
        }

        if (direction === DirectionEnum.Forward) {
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
        } else {
            // Backward: pop from stack and add to variable (inverse of push)
            if (stack.length === 0) {
                throw new Error(`スタック ${stackName} が空です (during reverse push)`);
            }
            const val = stack.pop();

            if (value.kind === 'var') {
                const current = this.getVar(value.name) as bigint || 0n;
                this.setVar(value.name, current + val!);
            } else {
                const arrayValue = this.getVar(value.name);
                if (!Array.isArray(arrayValue)) {
                    throw new Error(`${value.name} は配列ではありません`);
                }
                const index = this.evalExpr(value.index);
                const current = arrayValue[Number(index)] || 0n;
                arrayValue[Number(index)] = current + val!;
            }
        }
    }

    /**
     * pop文の評価
     * 可逆性のため、スタックから値を取得して変数に加算
     */
    private evalPop(value: Lval, stackName: string, direction: DirectionEnum): void {
        const stack = this.getVar(stackName);
        if (!Array.isArray(stack)) {
            throw new Error(`${stackName} はスタックではありません`);
        }

        if (direction === DirectionEnum.Forward) {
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
        } else {
            // Backward: push value to stack and subtract from variable (inverse of pop)
            let val: bigint;
            if (value.kind === 'var') {
                val = this.getVar(value.name) as bigint;
                this.setVar(value.name, 0n);
            } else {
                const arrayValue = this.getVar(value.name);
                if (!Array.isArray(arrayValue)) {
                    throw new Error(`${value.name} は配列ではありません`);
                }
                const index = this.evalExpr(value.index);
                val = arrayValue[Number(index)] || 0n;
                arrayValue[Number(index)] = 0n;
            }
            stack.push(val);
        }
    }

    /**
     * 手続き呼び出しの評価
     */
    /**
     * 手続き呼び出しの評価
     * Forward: bodyを順方向に実行
     * Backward: bodyを逆方向に実行
     */
    private evalCall(name: string, args: Expr[], direction: DirectionEnum): void {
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

        // ローカル変数を初期化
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

        // 既存のパラメータ値を保存（再帰呼び出しのため）
        const savedParams = new Map<string, bigint | bigint[]>();
        proc.params.forEach(param => {
            const existing = this.getVar(param.name);
            if (existing !== undefined) {
                savedParams.set(param.name, existing);
            }
        });

        // パラメータを設定
        proc.params.forEach((param, i) => {
            const val = argValues[i];
            if (val !== undefined) {
                newScope.set(param.name, val);
            }
        });

        // 本体を実行（渡された方向で）
        this.evalBlock(proc.body, direction);

        // パラメータの最終値を保存（書き戻し用）
        const paramFinalValues = new Map<string, bigint | bigint[]>();
        proc.params.forEach((param, i) => {
            const val = this.getVar(param.name);
            if (val !== undefined) {
                paramFinalValues.set(param.name, val);
            }
        });

        // スコープをポップ
        this.state.scopeStack.pop();

        // パラメータを復元
        proc.params.forEach(param => {
            if (savedParams.has(param.name)) {
                this.setVar(param.name, savedParams.get(param.name)!);
            }
        });

        // 引数を書き戻す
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
    }

    /**
     * 手続きの逆呼び出しの評価 (uncall)
     * uncallは単にcallを反転した方向で呼び出す
     */
    private evalUncall(name: string, args: Expr[], direction: DirectionEnum): void {
        this.evalCall(name, args, reverseDirection(direction));
    }

    /**
     * local文の評価
     */
    /**
     * local文の評価
     */
    private evalLocal(stmt: Stmt & { kind: 'local' }, direction: DirectionEnum): void {
        const isForward = direction === DirectionEnum.Forward;

        // 新しいスコープをプッシュ
        const newScope = new Map<string, bigint | bigint[]>();
        this.state.scopeStack.push(newScope);

        // ローカル変数を初期化
        stmt.decls.forEach((decl, i) => {
            if (decl.kind === 'int') {
                // 初期値があれば使用、なければ0
                let initValue = 0n;
                if (isForward) {
                    initValue = stmt.initExprs[i] ? this.evalExpr(stmt.initExprs[i]!) : 0n;
                } else {
                    // Backward: Try to use exit expr as init value
                    // Assuming decls[i] corresponds to exitDecls[i]
                    if (stmt.exitExprs[i]) {
                        initValue = this.evalExpr(stmt.exitExprs[i]!);
                    }
                }
                newScope.set(decl.name, initValue);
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
                    newScope.set(decl.name, arr);
                } else {
                    // 初期化なしの場合は0埋め
                    newScope.set(decl.name, new Array(Number(arraySize)).fill(0n));
                }
            } else if (decl.kind === 'stack') {
                newScope.set(decl.name, []);
            }
        });

        // 本体を実行
        this.evalBlock(stmt.body, direction);

        // ローカル変数を削除（delocal時のアサーションも実行）
        const checkDecls = isForward ? stmt.exitDecls : stmt.decls;
        const checkExprs = isForward ? stmt.exitExprs : stmt.initExprs;

        checkDecls.forEach((decl, i) => {
            // delocalの値をチェック
            // backward時はinitExprsをチェックに使用
            if (checkExprs[i] !== null && checkExprs[i] !== undefined) {
                const expectedValue = this.evalExpr(checkExprs[i]!);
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
    /**
     * ブロック(文の並び)を評価
     */
    protected evalBlock(stmts: Stmt[], direction: DirectionEnum): void {
        if (direction === DirectionEnum.Forward) {
            for (const stmt of stmts) {
                this.evalStmt(stmt, direction);
            }
        } else {
            // 逆順に実行
            for (let i = stmts.length - 1; i >= 0; i--) {
                this.evalStmt(stmts[i], direction);
            }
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
