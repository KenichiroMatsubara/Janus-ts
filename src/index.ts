// ============================================================
// シンプルなエントリーポイント
// プログラムを直接実行する場合に使用
// ============================================================

import { parseJanus } from './parser.js';
import { Evaluator } from './evaluator.js';
import * as fs from 'fs';

/**
 * メイン関数
 */
async function main() {
    const args = process.argv.slice(2);
    
    if (args.length === 0) {
        console.error('使用法: node index.js <ファイル名>');
        console.error('例: node index.js examples/swap.ja');
        process.exit(1);
    }

    const filename = args[0];
    
    try {
        console.log(`ファイルを読み込み中: ${filename}`);
        const source = fs.readFileSync(filename, 'utf-8');
        
        console.log('パース中...');
        const program = parseJanus(source);
        
        console.log('実行中...');
        const evaluator = new Evaluator(program);
        evaluator.runProgram();
        
        console.log('\n実行完了!');
        console.log(evaluator.printStore());
        
    } catch (error) {
        console.error(`エラー: ${(error as Error).message}`);
        if ((error as Error).stack) {
            console.error((error as Error).stack);
        }
        process.exit(1);
    }
}

main();
