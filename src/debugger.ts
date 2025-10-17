// ============================================================
// インタラクティブデバッガー
// Janusプログラムをステップ実行できるデバッガー
// ============================================================

import * as readline from 'readline';
import { parseJanus } from './parser.js';
import { Evaluator } from './evaluator.js';
import { Program } from './ast.js';

/**
 * デバッガーのメインクラス
 */
export class Debugger {
    private evaluator: Evaluator;
    private program: Program;
    private rl: readline.Interface;
    private running: boolean = true;

    constructor(program: Program) {
        this.program = program;
        this.evaluator = new Evaluator(program);
        
        this.rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout
        });
    }

    /**
     * デバッガーを起動
     */
    async start(): Promise<void> {
        console.log('='.repeat(60));
        console.log('Janus デバッガーへようこそ!');
        console.log('='.repeat(60));
        console.log();
        this.printHelp();
        console.log();

        await this.commandLoop();
    }

    /**
     * コマンドループ
     */
    private async commandLoop(): Promise<void> {
        while (this.running) {
            const command = await this.prompt('debugger> ');
            await this.executeCommand(command.trim());
        }

        this.rl.close();
    }

    /**
     * プロンプトを表示して入力を待つ
     */
    private prompt(question: string): Promise<string> {
        return new Promise((resolve) => {
            this.rl.question(question, resolve);
        });
    }

    /**
     * コマンドを実行
     */
    private async executeCommand(command: string): Promise<void> {
        const parts = command.split(/\s+/);
        const cmd = parts[0].toLowerCase();

        try {
            switch (cmd) {
                case 'n':
                case 'next':
                    this.stepForward();
                    break;

                case 'r':
                case 'reverse':
                    this.stepBackward();
                    break;

                case 's':
                case 'store':
                    this.printStore();
                    break;

                case 'p':
                case 'print':
                    if (parts.length < 2) {
                        console.log('使用法: print <変数名>');
                    } else {
                        this.printVariable(parts[1]);
                    }
                    break;

                case 'l':
                case 'line':
                    this.printCurrentLine();
                    break;

                case 'h':
                case 'help':
                    this.printHelp();
                    break;

                case 'q':
                case 'quit':
                    console.log('デバッガーを終了します。');
                    this.running = false;
                    break;

                case 'run':
                    this.runToEnd();
                    break;

                case '':
                    // 空コマンドは無視
                    break;

                default:
                    console.log(`未知のコマンド: ${cmd}`);
                    console.log('ヘルプを表示するには "help" と入力してください。');
            }
        } catch (error) {
            console.error(`エラー: ${(error as Error).message}`);
        }
    }

    /**
     * 順方向に1ステップ実行
     */
    private stepForward(): void {
        const success = this.evaluator.stepForward();
        
        if (success) {
            console.log(`ステップ ${this.evaluator.getCurrentStmtIndex()} を実行しました。`);
            this.printCurrentLine();
            this.printStore();
        } else {
            console.log('プログラムの終端に到達しました。');
        }
    }

    /**
     * 逆方向に1ステップ実行
     */
    private stepBackward(): void {
        const success = this.evaluator.stepBackward();
        
        if (success) {
            console.log(`ステップ ${this.evaluator.getCurrentStmtIndex()} に戻りました。`);
            this.printCurrentLine();
            this.printStore();
        } else {
            console.log('これ以上戻れません。');
        }
    }

    /**
     * 最後まで実行
     */
    private runToEnd(): void {
        console.log('プログラムを最後まで実行します...');
        let steps = 0;
        
        while (this.evaluator.stepForward()) {
            steps++;
        }
        
        console.log(`${steps} ステップ実行しました。`);
        this.printStore();
    }

    /**
     * 現在のストアを表示
     */
    private printStore(): void {
        console.log('現在のストア:');
        console.log(this.evaluator.printStore());
    }

    /**
     * 特定の変数の値を表示
     */
    private printVariable(name: string): void {
        const store = this.evaluator.getStore();
        const value = store.get(name);
        
        if (value !== undefined) {
            console.log(`${name} = ${value}`);
        } else {
            console.log(`変数 ${name} は定義されていません。`);
        }
    }

    /**
     * 現在の行を表示
     */
    private printCurrentLine(): void {
        const index = this.evaluator.getCurrentStmtIndex();
        if (index < this.program.main.body.length) {
            const stmt = this.program.main.body[index];
            console.log(`現在の文 [${index}]: ${this.stmtToString(stmt)}`);
        } else {
            console.log('プログラムの終端');
        }
    }

    /**
     * 文を文字列に変換(デバッグ用)
     */
    private stmtToString(stmt: any): string {
        switch (stmt.kind) {
            case 'skip':
                return 'skip';
            case 'assign':
                return `${stmt.lval} ${stmt.op} ${this.exprToString(stmt.expr)}`;
            case 'if':
                return `if ${this.exprToString(stmt.entryTest)} then ... fi ${this.exprToString(stmt.exitTest)}`;
            case 'from':
                return `from ${this.exprToString(stmt.entryTest)} ... until ${this.exprToString(stmt.exitTest)}`;
            default:
                return JSON.stringify(stmt);
        }
    }

    /**
     * 式を文字列に変換
     */
    private exprToString(expr: any): string {
        switch (expr.kind) {
            case 'number':
                return expr.value.toString();
            case 'variable':
                return expr.name;
            case 'binary':
                return `(${this.exprToString(expr.left)} ${expr.op} ${this.exprToString(expr.right)})`;
            default:
                return '?';
        }
    }

    /**
     * ヘルプを表示
     */
    private printHelp(): void {
        console.log('利用可能なコマンド:');
        console.log('    n, next            - 次のステップを実行');
        console.log('    r, reverse     - 前のステップに戻る');
        console.log('    s, store         - 現在のストアを表示');
        console.log('    p, print V     - 変数Vの値を表示');
        console.log('    l, line            - 現在の行を表示');
        console.log('    run                    - プログラムを最後まで実行');
        console.log('    h, help            - このヘルプを表示');
        console.log('    q, quit            - デバッガーを終了');
    }
}

/**
 * メイン関数
 */
async function main() {
    // コマンドライン引数からファイルを読み込む
    const args = process.argv.slice(2);
    
    if (args.length === 0) {
        console.error('使用法: node debugger.js <ファイル名>');
        process.exit(1);
    }

    const filename = args[0];
    
    try {
        const fs = await import('fs');
        const source = fs.readFileSync(filename, 'utf-8');
        
        console.log('Janusプログラムをパース中...');
        const program = parseJanus(source);
        
        console.log('パース成功!');
        console.log();
        
        const janusDebugger = new Debugger(program);
        await janusDebugger.start();
        
    } catch (error) {
        console.error(`エラー: ${(error as Error).message}`);
        process.exit(1);
    }
}

// スクリプトとして直接実行された場合
if (import.meta.url === `file://${process.argv[1]}`) {
    main();
}
