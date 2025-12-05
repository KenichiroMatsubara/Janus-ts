// Janus Parser - Phase 1: Minimal implementation for swap.ja
import { Expr, Stmt, Program, Procedure, Lval, BinaryOp, ModOp, VarDecl, JanusType } from './ast.js';

type TokenType = 'NUMBER' | 'IDENTIFIER' | 'KEYWORD' | 'OPERATOR' | 'PUNCTUATION' | 'EOF';

interface Token {
    type: TokenType;
    value: string;
    line: number;
}

const KEYWORDS = new Set(['procedure', 'skip', 'show', 'if', 'then', 'else', 'fi', 'int', 'stack', 'call', 'uncall', 'from', 'do', 'loop', 'until', 'local', 'delocal', 'iterate', 'by', 'to', 'end', 'nil']);

export class Lexer {
    private pos = 0;
    private line = 1;
    private input: string;

    constructor(input: string) {
        this.input = input;
    }

    nextToken(): Token {
        this.skipWhitespace();
        
        if (this.pos >= this.input.length) {
            return { type: 'EOF', value: '', line: this.line };
        }

        const ch = this.input[this.pos];

        if (ch >= '0' && ch <= '9') return this.readNumber();
        if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') return this.readIdentifier();
        if ('()[],{}'.includes(ch)) {
            this.pos++;
            return { type: 'PUNCTUATION', value: ch, line: this.line };
        }
        if ('+-*/%=<>^!&|'.includes(ch)) return this.readOperator();

        throw new Error(`Unexpected: '${ch}' at line ${this.line}`);
    }

    private skipWhitespace(): void {
        while (this.pos < this.input.length) {
            const ch = this.input[this.pos];
            if (ch === ' ' || ch === '\t' || ch === '\r') {
                this.pos++;
            } else if (ch === '\n') {
                this.pos++;
                this.line++;
            } else if (ch === '/' && this.input[this.pos + 1] === '/') {
                // 単一行コメント
                while (this.pos < this.input.length && this.input[this.pos] !== '\n') {
                    this.pos++;
                }
            } else if (ch === '/' && this.input[this.pos + 1] === '*') {
                // ブロックコメント
                this.pos += 2; // /* をスキップ
                while (this.pos < this.input.length - 1) {
                    if (this.input[this.pos] === '\n') {
                        this.line++;
                    }
                    if (this.input[this.pos] === '*' && this.input[this.pos + 1] === '/') {
                        this.pos += 2; // */ をスキップ
                        break;
                    }
                    this.pos++;
                }
            } else {
                break;
            }
        }
    }

    private readNumber(): Token {
        const start = this.pos;
        while (this.pos < this.input.length && this.input[this.pos] >= '0' && this.input[this.pos] <= '9') {
            this.pos++;
        }
        return { type: 'NUMBER', value: this.input.substring(start, this.pos), line: this.line };
    }

    private readIdentifier(): Token {
        const start = this.pos;
        while (this.pos < this.input.length && 
               ((this.input[this.pos] >= 'a' && this.input[this.pos] <= 'z') ||
                (this.input[this.pos] >= 'A' && this.input[this.pos] <= 'Z') ||
                (this.input[this.pos] >= '0' && this.input[this.pos] <= '9') ||
                this.input[this.pos] === '_')) {
            this.pos++;
        }
        const value = this.input.substring(start, this.pos);
        const type = KEYWORDS.has(value) ? 'KEYWORD' : 'IDENTIFIER';
        return { type, value, line: this.line };
    }

    private readOperator(): Token {
        const ch = this.input[this.pos];
        const next = this.input[this.pos + 1] || '';
        const third = this.input[this.pos + 2] || '';
        
        // 3文字演算子
        if (ch === '<' && next === '=' && third === '>') {
            this.pos += 3;
            return { type: 'OPERATOR', value: '<=>', line: this.line };
        }
        
        // 2文字演算子
        const twoChar = ch + next;
        if (['+=', '-=', '^=', '==', '!=', '<=', '>=', '&&', '||', '**'].includes(twoChar)) {
            this.pos += 2;
            return { type: 'OPERATOR', value: twoChar, line: this.line };
        }
        
        this.pos++;
        return { type: 'OPERATOR', value: ch, line: this.line };
    }
}

export class Parser {
    private tokens: Token[] = [];
    private pos = 0;

    constructor(lexer: Lexer) {
        while (true) {
            const token = lexer.nextToken();
            this.tokens.push(token);
            if (token.type === 'EOF') break;
        }
    }

    parseProgram(): Program {
        let mainProc = null;
        const procedures = [];

        while (!this.isAtEnd()) {
            if (this.match('KEYWORD', 'procedure')) {
                const proc = this.parseProcedure();
                if (proc.name === 'main') {
                    mainProc = proc;
                } else {
                    procedures.push(proc);
                }
            } else {
                throw new Error(`Expected procedure at line ${this.current().line}`);
            }
        }

        if (!mainProc) {
            throw new Error('No main procedure found');
        }

        return { main: mainProc, procedures };
    }

    private parseProcedure(): Procedure {
        const name = this.expect('IDENTIFIER').value;
        this.expect('PUNCTUATION', '(');

        // パラメータリストのパース
        const params = [];
        if (!this.check('PUNCTUATION', ')')) {
            do {
                const decl = this.parseVarDecl();
                let type: JanusType;
                if (decl.kind === 'int') {
                    type = { kind: 'int' };
                } else if (decl.kind === 'stack') {
                    type = { kind: 'stack' };
                } else if (decl.kind === 'array') {
                    type = { kind: 'array', size: decl.size };
                } else {
                    throw new Error('Unknown parameter type');
                }
                params.push({ type, name: decl.name });
            } while (this.match('PUNCTUATION', ','));
        }

        this.expect('PUNCTUATION', ')');

        // ローカル変数宣言のパース
        const localVars: VarDecl[] = [];
        while (this.check('KEYWORD', 'int') || this.check('KEYWORD', 'stack')) {
            // 変数宣言のキーワードを読み取る
            const varKeyword = this.advance().value; // 'int' or 'stack'
            
            // カンマで区切られた変数名をパース
            do {
                const varName = this.expect('IDENTIFIER').value;
                
                if (varKeyword === 'int') {
                    // 配列チェック
                    if (this.match('PUNCTUATION', '[')) {
                        if (this.check('PUNCTUATION', ']')) {
                            // サイズ未指定の配列
                            this.advance();
                            localVars.push({ kind: 'array' as const, name: varName, size: 0n });
                        } else {
                            // サイズ式をパース
                            const sizeExpr = this.parseExpression();
                            this.expect('PUNCTUATION', ']');
                            
                            // 配列初期化リテラル
                            let initial: bigint[] | undefined = undefined;
                            if (this.match('OPERATOR', '=')) {
                                initial = this.parseArrayInitializer();
                            }
                            
                            localVars.push({ kind: 'array' as const, name: varName, size: sizeExpr, initial });
                        }
                    } else {
                        // 通常の整数変数
                        localVars.push({ kind: 'int' as const, name: varName });
                    }
                } else if (varKeyword === 'stack') {
                    // スタックは `= nil` を持つ場合がある
                    if (this.match('OPERATOR', '=')) {
                        this.expect('KEYWORD', 'nil');
                    }
                    localVars.push({ kind: 'stack' as const, name: varName });
                }
            } while (this.match('PUNCTUATION', ','));
        }

        const body: Stmt[] = [];
        while (!this.isAtEnd() && !this.check('KEYWORD', 'procedure')) {
            body.push(this.parseStatement());
        }

        return { name, params, localVars, body };
    }

    private parseVarDecl(): VarDecl {
        if (this.match('KEYWORD', 'int')) {
            const name = this.expect('IDENTIFIER').value;
            // 配列チェック
            if (this.match('PUNCTUATION', '[')) {
                if (this.check('PUNCTUATION', ']')) {
                    // サイズ未指定の配列(パラメータ用)
                    this.advance();
                    return { kind: 'array', name, size: 0n };
                }
                
                // サイズ式をパース（数値リテラルまたは任意の式）
                const sizeExpr = this.parseExpression();
                this.expect('PUNCTUATION', ']');
                
                // 配列初期化リテラル = {1, 2, 3, ...}
                let initial: bigint[] | undefined = undefined;
                if (this.match('OPERATOR', '=')) {
                    initial = this.parseArrayInitializer();
                }
                
                return { kind: 'array', name, size: sizeExpr, initial };
            }
            return { kind: 'int', name };
        } else if (this.match('KEYWORD', 'stack')) {
            const name = this.expect('IDENTIFIER').value;
            // スタックは `= nil` を持つ場合がある（無視する）
            if (this.match('OPERATOR', '=')) {
                this.expect('KEYWORD', 'nil');
            }
            return { kind: 'stack', name };
        }
        throw new Error('Expected variable declaration');
    }

    private parseArrayInitializer(): bigint[] {
        this.expect('PUNCTUATION', '{');
        const values: bigint[] = [];
        
        if (!this.check('PUNCTUATION', '}')) {
            do {
                // 各要素は数値リテラルまたは負数
                let value = 0n;
                if (this.match('OPERATOR', '-')) {
                    const num = BigInt(this.expect('NUMBER').value);
                    value = -num;
                } else {
                    value = BigInt(this.expect('NUMBER').value);
                }
                values.push(value);
            } while (this.match('PUNCTUATION', ','));
        }
        
        this.expect('PUNCTUATION', '}');
        return values;
    }

    private parseStatement(): Stmt {
        const startLine = this.current().line;
        
        if (this.match('KEYWORD', 'skip')) {
            return { kind: 'skip', line: startLine };
        }

        // show文 - デバッグ用出力
        if (this.match('KEYWORD', 'show')) {
            this.expect('PUNCTUATION', '(');
            const exprs: Expr[] = [];
            if (!this.check('PUNCTUATION', ')')) {
                do {
                    exprs.push(this.parseExpression());
                } while (this.match('PUNCTUATION', ','));
            }
            this.expect('PUNCTUATION', ')');
            return { kind: 'show', exprs, line: startLine };
        }

        // if文
        if (this.match('KEYWORD', 'if')) {
            const entryTest = this.parseExpression();
            const thenLine = this.current().line;
            this.expect('KEYWORD', 'then');
            const thenBlock = this.parseBlock(['else', 'fi']);
            let elseBlock: Stmt[] = [];
            let elseLine: number | undefined;
            if (this.match('KEYWORD', 'else')) {
                elseLine = this.previous().line;
                elseBlock = this.parseBlock(['fi']);
            }
            const fiLine = this.current().line;
            this.expect('KEYWORD', 'fi');
            const exitTest = this.parseExpression();
            return { kind: 'if', entryTest, thenBlock, elseBlock, exitTest, line: startLine, thenLine, elseLine, fiLine };
        }

        // call文
        if (this.match('KEYWORD', 'call')) {
            const name = this.expect('IDENTIFIER').value;
            this.expect('PUNCTUATION', '(');
            const args = [];
            if (!this.check('PUNCTUATION', ')')) {
                do {
                    args.push(this.parseExpression());
                } while (this.match('PUNCTUATION', ','));
            }
            this.expect('PUNCTUATION', ')');
            return { kind: 'call', name, args, line: startLine };
        }

        // uncall文
        if (this.match('KEYWORD', 'uncall')) {
            const name = this.expect('IDENTIFIER').value;
            this.expect('PUNCTUATION', '(');
            const args = [];
            if (!this.check('PUNCTUATION', ')')) {
                do {
                    args.push(this.parseExpression());
                } while (this.match('PUNCTUATION', ','));
            }
            this.expect('PUNCTUATION', ')');
            return { kind: 'uncall', name, args, line: startLine };
        }

        // from ループ
        if (this.match('KEYWORD', 'from')) {
            const entryTest = this.parseExpression();
            
            let doBlock: Stmt[] = [];
            let loopBlock: Stmt[] = [];
            let doLine: number | undefined;
            let loopLine: number | undefined;
            
            // do ... loop ... until, do ... until, loop ... until のいずれか
            if (this.match('KEYWORD', 'do')) {
                doLine = this.previous().line;
                // doブロックをパースする際、'loop'または'until'をターミネーターとする
                doBlock = this.parseBlock(['loop', 'until']);
                
                if (this.match('KEYWORD', 'loop')) {
                    loopLine = this.previous().line;
                    // do ... loop ... until
                    loopBlock = this.parseBlock(['until']);
                }
                // else: do ... until (loopブロック省略)
            } else if (this.match('KEYWORD', 'loop')) {
                loopLine = this.previous().line;
                // loop ... until (doブロック省略)
                loopBlock = this.parseBlock(['until']);
            } else {
                throw new Error('from文には do または loop が必要です');
            }
            
            const untilLine = this.current().line;
            this.expect('KEYWORD', 'until');
            const exitTest = this.parseExpression();
            return { kind: 'from', entryTest, doBlock, loopBlock, exitTest, line: startLine, doLine, loopLine, untilLine };
        }

        // iterate ループ: iterate int i = start by step to end ... end
        if (this.match('KEYWORD', 'iterate')) {
            this.expect('KEYWORD', 'int');
            const varName = this.expect('IDENTIFIER').value;
            this.expect('OPERATOR', '=');
            const start = this.parseExpression();
            this.expect('KEYWORD', 'by');
            const step = this.parseExpression();
            this.expect('KEYWORD', 'to');
            const end = this.parseExpression();
            const body = this.parseBlock(['end']);
            const endLine = this.current().line;
            this.expect('KEYWORD', 'end');
            return { kind: 'iterate', varName, start, step, end, body, line: startLine, endLine };
        }

        // local 変数宣言
        if (this.match('KEYWORD', 'local')) {
            const decl = this.parseVarDecl();
            
            // 初期化式
            let initExpr: Expr | null = null;
            if (this.match('OPERATOR', '=')) {
                initExpr = this.parseExpression();
            }
            
            // 本体の文をパース
            const body: Stmt[] = [];
            while (!this.check('KEYWORD', 'delocal') && !this.isAtEnd()) {
                body.push(this.parseStatement());
            }
            
            const delocalLine = this.current().line;
            this.expect('KEYWORD', 'delocal');
            const exitDecl = this.parseVarDecl();
            
            // 終了時の値
            let exitExpr: Expr | null = null;
            if (this.match('OPERATOR', '=')) {
                exitExpr = this.parseExpression();
            }
            
            return { 
                kind: 'local', 
                decls: [decl], 
                initExprs: [initExpr],
                body, 
                exitDecls: [exitDecl],
                exitExprs: [exitExpr],
                line: startLine,
                delocalLine
            };
        }

        // delocal 単独 (localの終了)
        if (this.check('KEYWORD', 'delocal')) {
            // これは local 文の中で処理されるべき
            throw new Error('Unexpected delocal without local');
        }

        // iterate文
        if (this.match('KEYWORD', 'iterate')) {
            this.expect('KEYWORD', 'int');
            const varName = this.expect('IDENTIFIER').value;
            this.expect('OPERATOR', '=');
            const start = this.parseExpression();
            this.expect('KEYWORD', 'by');
            const step = this.parseExpression();
            this.expect('KEYWORD', 'to');
            const end = this.parseExpression();
            
            const body = this.parseBlock(['end']);
            this.expect('KEYWORD', 'end');
            
            return { kind: 'iterate', varName, start, step, end, body, line: startLine };
        }

        // push/pop文
        if (this.check('IDENTIFIER') && (this.current().value === 'push' || this.current().value === 'pop')) {
            const op = this.advance().value; // 'push' or 'pop'
            this.expect('PUNCTUATION', '(');
            const value = this.parseLval();
            this.expect('PUNCTUATION', ',');
            const stack = this.expect('IDENTIFIER').value;
            this.expect('PUNCTUATION', ')');
            return op === 'push' 
                ? { kind: 'push', value, stack, line: startLine }
                : { kind: 'pop', value, stack, line: startLine };
        }

        if (this.check('IDENTIFIER')) {
            const lval1 = this.parseLval();
            
            // swap文
            if (this.match('OPERATOR', '<=>')) {
                const lval2 = this.parseLval();
                return { kind: 'swap', lval1, lval2, line: startLine };
            }
            
            // 代入文
            if (this.check('OPERATOR') && ['+=', '-=', '^='].includes(this.current().value)) {
                const op = this.advance().value as ModOp;
                const expr = this.parseExpression();
                return { kind: 'assign', lval: lval1, op, expr, line: startLine };
            }
        }

        throw new Error(`Unknown statement at line ${this.current().line}`);
    }

    private parseLval(): Lval {
        const name = this.expect('IDENTIFIER').value;
        // 配列アクセスのチェック
        if (this.match('PUNCTUATION', '[')) {
            const index = this.parseExpression();
            this.expect('PUNCTUATION', ']');
            return { kind: 'array', name, index };
        }
        return { kind: 'var', name };
    }

    private parseBlock(terminators: string[]): Stmt[] {
        const stmts: Stmt[] = [];
        while (!this.isAtEnd() && !terminators.some(t => this.check('KEYWORD', t))) {
            stmts.push(this.parseStatement());
        }
        return stmts;
    }

    private parseExpression(): Expr {
        return this.parseLogicalOr();
    }

    private parseLogicalOr(): Expr {
        let left = this.parseLogicalAnd();

        while (this.check('OPERATOR') && this.current().value === '||') {
            this.advance();
            const right = this.parseLogicalAnd();
            left = { kind: 'binary', op: 'or', left, right };
        }

        return left;
    }

    private parseLogicalAnd(): Expr {
        let left = this.parseBitwiseOr();

        while (this.check('OPERATOR') && this.current().value === '&&') {
            this.advance();
            const right = this.parseBitwiseOr();
            left = { kind: 'binary', op: 'and', left, right };
        }

        return left;
    }

    private parseBitwiseOr(): Expr {
        let left = this.parseBitwiseXor();

        while (this.check('OPERATOR') && this.current().value === '|') {
            this.advance();
            const right = this.parseBitwiseXor();
            left = { kind: 'binary', op: 'bitor', left, right };
        }

        return left;
    }

    private parseBitwiseXor(): Expr {
        let left = this.parseBitwiseAnd();

        while (this.check('OPERATOR') && this.current().value === '^') {
            this.advance();
            const right = this.parseBitwiseAnd();
            left = { kind: 'binary', op: 'bitxor', left, right };
        }

        return left;
    }

    private parseBitwiseAnd(): Expr {
        let left = this.parseComparison();

        while (this.check('OPERATOR') && this.current().value === '&') {
            this.advance();
            const right = this.parseComparison();
            left = { kind: 'binary', op: 'bitand', left, right };
        }

        return left;
    }

    private parseComparison(): Expr {
        let left = this.parseAdditive();

        if (this.check('OPERATOR') && ['=', '==', '!=', '<', '>', '<=', '>='].includes(this.current().value)) {
            const opToken = this.advance().value;
            const right = this.parseAdditive();
            const opMap: Record<string, BinaryOp> = {
                '=': 'eq', '==': 'eq', '!=': 'neq', '<': 'lt',
                '>': 'gt', '<=': 'le', '>=': 'ge'
            };
            left = { kind: 'binary', op: opMap[opToken], left, right };
        }

        return left;
    }

    private parseAdditive(): Expr {
        let left = this.parseMultiplicative();

        while (this.check('OPERATOR') && ['+', '-'].includes(this.current().value)) {
            const opToken = this.advance().value;
            const right = this.parseMultiplicative();
            const op = opToken === '+' ? 'add' : 'sub';
            left = { kind: 'binary', op, left, right };
        }

        return left;
    }

    private parseMultiplicative(): Expr {
        let left = this.parseExponentiation();

        while (this.check('OPERATOR') && ['*', '/', '%'].includes(this.current().value)) {
            const opToken = this.advance().value;
            const right = this.parseExponentiation();
            let op: BinaryOp = 'mul';
            if (opToken === '/') op = 'div';
            if (opToken === '%') op = 'mod';
            left = { kind: 'binary', op, left, right };
        }

        return left;
    }

    private parseExponentiation(): Expr {
        let left = this.parseUnary();

        // べき乗は右結合なので再帰的にパース
        if (this.check('OPERATOR') && this.current().value === '**') {
            this.advance();
            const right = this.parseExponentiation(); // 右結合
            return { kind: 'binary', op: 'pow', left, right };
        }

        return left;
    }

    private parseUnary(): Expr {
        // 単項演算子: ! (論理否定)
        if (this.check('OPERATOR') && this.current().value === '!') {
            this.advance();
            const expr = this.parseUnary();  // 右結合
            return { kind: 'unary', op: 'not', expr };
        }

        return this.parsePrimary();
    }

    private parsePrimary(): Expr {
        if (this.check('NUMBER')) {
            const value = BigInt(this.advance().value);
            return { kind: 'number', value };
        }

        // nil（空のスタック）
        if (this.match('KEYWORD', 'nil')) {
            return { kind: 'nil' };
        }

        // 括弧で囲まれた式
        if (this.match('PUNCTUATION', '(')) {
            const expr = this.parseExpression();
            this.expect('PUNCTUATION', ')');
            return expr;
        }

        if (this.check('IDENTIFIER')) {
            const name = this.advance().value;
            
            // size() 関数
            if (name === 'size' && this.match('PUNCTUATION', '(')) {
                const arrayName = this.expect('IDENTIFIER').value;
                this.expect('PUNCTUATION', ')');
                return { kind: 'size', name: arrayName };
            }
            
            // empty() 関数（スタックが空か）
            if (name === 'empty' && this.match('PUNCTUATION', '(')) {
                const stackName = this.expect('IDENTIFIER').value;
                this.expect('PUNCTUATION', ')');
                return { kind: 'empty', stack: stackName };
            }
            
            // top() 関数（スタックのトップ要素）
            if (name === 'top' && this.match('PUNCTUATION', '(')) {
                const stackName = this.expect('IDENTIFIER').value;
                this.expect('PUNCTUATION', ')');
                return { kind: 'top', stack: stackName };
            }
            
            // 配列アクセス
            if (this.match('PUNCTUATION', '[')) {
                const index = this.parseExpression();
                this.expect('PUNCTUATION', ']');
                return { kind: 'array-access', name, index };
            }
            
            return { kind: 'variable', name };
        }

        throw new Error(`Unexpected expression at line ${this.current().line}`);
    }

    private current(): Token {
        return this.tokens[this.pos] || this.tokens[this.tokens.length - 1];
    }

    private previous(): Token {
        return this.tokens[this.pos - 1] || this.tokens[0];
    }

    private advance(): Token {
        const token = this.current();
        if (!this.isAtEnd()) this.pos++;
        return token;
    }

    private check(type: TokenType, value?: string): boolean {
        if (this.isAtEnd()) return false;
        if (this.current().type !== type) return false;
        if (value !== undefined && this.current().value !== value) return false;
        return true;
    }

    private match(type: TokenType, value?: string): boolean {
        if (this.check(type, value)) {
            this.advance();
            return true;
        }
        return false;
    }

    private expect(type: TokenType, value?: string): Token {
        if (!this.check(type, value)) {
            throw new Error(`Expected ${type} ${value || ''} at line ${this.current().line}`);
        }
        return this.advance();
    }

    private isAtEnd(): boolean {
        return this.pos >= this.tokens.length || this.current().type === 'EOF';
    }
}

export function parseJanus(source: string): Program {
    const lexer = new Lexer(source);
    const parser = new Parser(lexer);
    return parser.parseProgram();
}
