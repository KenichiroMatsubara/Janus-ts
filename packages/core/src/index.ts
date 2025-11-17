// ============================================================
// シンプルなエントリーポイント
// プログラムを直接実行する場合に使用
// ============================================================

import { parseJanus } from './parser.js';
import { Evaluator } from './evaluator.js';
import { Debugger } from './debugger.js';
import * as fs from 'fs';

// 外部から使用するためのエクスポート
export { Parser, parseJanus } from './parser.js';
export { Evaluator } from './evaluator.js';
export { DebugEvaluator, AssertionFailureInfo } from './debug-evaluator.js';
export { StatelessDebugEvaluator } from './stateless-debug-evaluator.js';
export { Debugger } from './debugger.js';
export * from './ast.js';

/**
 * メイン関数
 */
async function main() {
    const args = process.argv.slice(2);
    
    // --debugフラグをチェック
    const debugMode = args.includes('--debug') || args.includes('-d');
    const fileArgs = args.filter(arg => !arg.startsWith('-'));
    
    if (fileArgs.length === 0) {
        console.error('使用法: node index.js [--debug] <ファイル名>');
        console.error('例: node index.js examples/swap.ja');
        console.error('    node index.js --debug examples/swap.ja');
        process.exit(1);
    }

    const filename = fileArgs[0];
    
    try {
        console.log(`ファイルを読み込み中: ${filename}`);
        const source = fs.readFileSync(filename, 'utf-8');
        
        console.log('パース中...');
        const program = parseJanus(source);
        
        if (debugMode) {
            // デバッガーモードで起動
            console.log('デバッガーモードで起動...\n');
            const janusDebugger = new Debugger(program);
            await janusDebugger.start();
        } else {
            // 通常モードで実行
            console.log('実行中...');
            const evaluator = new Evaluator(program);
            evaluator.runProgram();
            
            console.log('\n実行完了!');
            console.log(evaluator.printStore());
        }
        
    } catch (error) {
        console.error(`エラー: ${(error as Error).message}`);
        if ((error as Error).stack) {
            console.error((error as Error).stack);
        }
        process.exit(1);
    }
}

// CLIとして直接実行された場合のみmainを呼び出す
if (require.main === module) {
    main();
}
