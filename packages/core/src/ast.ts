// ============================================================
// AST (抽象構文木) の型定義
// Janusプログラムの構造を表現するための型
// ============================================================

/**
 * 型システム
 * Janusは静的型付け言語
 */
export type JanusType = 
    | { kind: 'int' }
    | { kind: 'bool' }
    | { kind: 'stack' }
    | { kind: 'array', size: bigint | Expr };

/**
 * 二項演算子
 * 算術演算、論理演算、ビット演算、比較演算をサポート
 */
export type BinaryOp = 
    // 算術演算
    | 'add' | 'sub' | 'mul' | 'div' | 'mod' | 'pow'
    // 比較演算
    | 'eq' | 'neq' | 'lt' | 'gt' | 'le' | 'ge'
    // 論理演算
    | 'and' | 'or'
    // ビット演算
    | 'bitand' | 'bitor' | 'bitxor' | 'shl' | 'shr';

/**
 * 単項演算子
 */
export type UnaryOp = 
    | 'neg'    // 算術否定 (~)
    | 'not';   // 論理否定 (!)

/**
 * 更新演算子
 * Janusの可逆性の鍵となる演算子
 */
export type ModOp = 
    | '+='    // 加算代入
    | '-='    // 減算代入
    | '^=';   // XOR代入 (可逆性の重要な要素)

/**
 * 左辺値 (代入可能な式)
 */
export type Lval = 
    | { kind: 'var', name: string }
    | { kind: 'array', name: string, index: Expr };

/**
 * 式 (Expression)
 */
export type Expr = 
    | { kind: 'number', value: bigint, line?: number, column?: number }
    | { kind: 'boolean', value: boolean, line?: number, column?: number }
    | { kind: 'variable', name: string, line?: number, column?: number }
    | { kind: 'binary', op: BinaryOp, left: Expr, right: Expr, line?: number, column?: number }
    | { kind: 'unary', op: UnaryOp, expr: Expr, line?: number, column?: number }
    | { kind: 'array-access', name: string, index: Expr, line?: number, column?: number }
    | { kind: 'empty', stack: string, line?: number, column?: number }   // スタックが空か
    | { kind: 'top', stack: string, line?: number, column?: number }     // スタックのトップ
    | { kind: 'size', name: string, line?: number, column?: number }     // 配列またはスタックのサイズ
    | { kind: 'nil', line?: number, column?: number };                   // 空スタック定数

/**
 * 変数宣言
 */
export type VarDecl = 
    | { kind: 'int', name: string }
    | { kind: 'stack', name: string }
    | { kind: 'array', name: string, size: bigint | Expr, initial?: bigint[] };

/**
 * 文 (Statement)
 * Janusプログラムの基本的な実行単位
 */
export type Stmt = 
    | { kind: 'skip', line?: number, column?: number }
    | { kind: 'assign', lval: Lval, op: ModOp, expr: Expr, line?: number, column?: number }
    | { kind: 'swap', lval1: Lval, lval2: Lval, line?: number, column?: number }
    | { kind: 'if', entryTest: Expr, thenBlock: Stmt[], elseBlock: Stmt[], exitTest: Expr, line?: number, column?: number, thenLine?: number, elseLine?: number, fiLine?: number }
    | { kind: 'from', entryTest: Expr, doBlock: Stmt[], loopBlock: Stmt[], exitTest: Expr, line?: number, column?: number, doLine?: number, loopLine?: number, untilLine?: number }
    | { kind: 'iterate', varName: string, start: Expr, step: Expr, end: Expr, body: Stmt[], line?: number, column?: number, endLine?: number }
    | { kind: 'call', name: string, args: Expr[], line?: number, column?: number }
    | { kind: 'uncall', name: string, args: Expr[], line?: number, column?: number }
    | { kind: 'push', value: Lval, stack: string, line?: number, column?: number }
    | { kind: 'pop', value: Lval, stack: string, line?: number, column?: number }
    | { kind: 'local', decls: VarDecl[], initExprs: (Expr | null)[], body: Stmt[], exitDecls: VarDecl[], exitExprs: (Expr | null)[], line?: number, column?: number, delocalLine?: number }
    | { kind: 'show', exprs: Expr[], line?: number, column?: number };

/**
 * プロシージャのパラメータ定義
 */
export interface Param {
    type: JanusType;
    name: string;
}

/**
 * プロシージャ定義
 */
export interface Procedure {
    name: string;
    params: Param[];
    localVars: VarDecl[];
    body: Stmt[];
}

/**
 * プログラム全体
 * メインプロシージャと他のプロシージャから構成
 */
export interface Program {
    main: Procedure;
    procedures: Procedure[];
}

/**
 * デバッグ情報
 * 各ステートメントの位置情報を保持
 */
export interface SourceLocation {
    line: number;
    column: number;
    file?: string;
}
