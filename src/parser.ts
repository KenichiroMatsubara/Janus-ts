// Janus Parser - Phase 1: Minimal implementation for swap.ja
import { Expr, Stmt, Program, Procedure, Lval, BinaryOp, ModOp, VarDecl, JanusType } from './ast.js';

type TokenType = 'NUMBER' | 'IDENTIFIER' | 'KEYWORD' | 'OPERATOR' | 'PUNCTUATION' | 'EOF';

interface Token {
    type: TokenType;
    value: string;
    line: number;
}

const KEYWORDS = new Set(['procedure', 'skip', 'show', 'if', 'then', 'else', 'fi', 'int', 'stack', 'call']);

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
        if ('(),.'.includes(ch)) {
            this.pos++;
            return { type: 'PUNCTUATION', value: ch, line: this.line };
        }
        if ('+-*/=<>^'.includes(ch)) return this.readOperator();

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
                while (this.pos < this.input.length && this.input[this.pos] !== '\n') {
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
        if (['+=', '-=', '^=', '==', '!=', '<=', '>='].includes(twoChar)) {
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
                const type: JanusType = decl.kind === 'int' ? { kind: 'int' } : { kind: 'stack' };
                params.push({ type, name: decl.name });
            } while (this.match('PUNCTUATION', ','));
        }

        this.expect('PUNCTUATION', ')');

        // ローカル変数宣言のパース
        const localVars = [];
        while (this.check('KEYWORD', 'int') || this.check('KEYWORD', 'stack')) {
            localVars.push(this.parseVarDecl());
        }

        const body: Stmt[] = [];
        while (!this.isAtEnd() && !this.check('KEYWORD', 'procedure')) {
            body.push(this.parseStatement());
        }

        return { name, params, localVars, body };
    }

    private parseVarDecl(): { kind: 'int' | 'stack', name: string } {
        if (this.match('KEYWORD', 'int')) {
            const name = this.expect('IDENTIFIER').value;
            return { kind: 'int', name };
        } else if (this.match('KEYWORD', 'stack')) {
            const name = this.expect('IDENTIFIER').value;
            return { kind: 'stack', name };
        }
        throw new Error('Expected variable declaration');
    }

    private parseStatement(): Stmt {
        if (this.match('KEYWORD', 'skip')) {
            return { kind: 'skip' };
        }

        if (this.match('KEYWORD', 'show')) {
            this.expect('PUNCTUATION', '(');
            let depth = 1;
            while (depth > 0 && !this.isAtEnd()) {
                if (this.current().value === '(') depth++;
                if (this.current().value === ')') depth--;
                this.advance();
            }
            return { kind: 'skip' };
        }

        // if文
        if (this.match('KEYWORD', 'if')) {
            const entryTest = this.parseExpression();
            this.expect('KEYWORD', 'then');
            const thenBlock = this.parseBlock(['else', 'fi']);
            let elseBlock: Stmt[] = [];
            if (this.match('KEYWORD', 'else')) {
                elseBlock = this.parseBlock(['fi']);
            }
            this.expect('KEYWORD', 'fi');
            const exitTest = this.parseExpression();
            return { kind: 'if', entryTest, thenBlock, elseBlock, exitTest };
        }

        // call文
        if (this.match('KEYWORD', 'call')) {
            const name = this.expect('IDENTIFIER').value;
            this.expect('PUNCTUATION', '(');
            const args = [];
            if (!this.check('PUNCTUATION', ')')) {
                do {
                    args.push(this.parseLval());
                } while (this.match('PUNCTUATION', ','));
            }
            this.expect('PUNCTUATION', ')');
            return { kind: 'call', name, args };
        }

        if (this.check('IDENTIFIER')) {
            const lval1 = this.parseLval();
            
            // swap文
            if (this.match('OPERATOR', '<=>')) {
                const lval2 = this.parseLval();
                return { kind: 'swap', lval1, lval2 };
            }
            
            // 代入文
            if (this.check('OPERATOR') && ['+=', '-=', '^='].includes(this.current().value)) {
                const op = this.advance().value as ModOp;
                const expr = this.parseExpression();
                return { kind: 'assign', lval: lval1, op, expr };
            }
        }

        throw new Error(`Unknown statement at line ${this.current().line}`);
    }

    private parseLval(): Lval {
        const name = this.expect('IDENTIFIER').value;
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
        return this.parseComparison();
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
        let left = this.parsePrimary();

        while (this.check('OPERATOR') && ['*', '/', '%'].includes(this.current().value)) {
            const opToken = this.advance().value;
            const right = this.parsePrimary();
            let op: BinaryOp = 'mul';
            if (opToken === '/') op = 'div';
            if (opToken === '%') op = 'mod';
            left = { kind: 'binary', op, left, right };
        }

        return left;
    }

    private parsePrimary(): Expr {
        if (this.check('NUMBER')) {
            const value = parseInt(this.advance().value);
            return { kind: 'number', value };
        }

        if (this.check('IDENTIFIER')) {
            const name = this.advance().value;
            return { kind: 'variable', name };
        }

        throw new Error(`Unexpected expression at line ${this.current().line}`);
    }

    private current(): Token {
        return this.tokens[this.pos] || this.tokens[this.tokens.length - 1];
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
