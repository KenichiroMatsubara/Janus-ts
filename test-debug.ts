// デバッグ付きlocal文テスト
import { parseJanus } from './packages/core/src/parser.js';
import { StatelessDebugEvaluator } from './packages/core/src/stateless-debug-evaluator.js';
import { readFileSync } from 'fs';

const source = readFileSync('packages/core/tests/debug_local_test.ja', 'utf-8');

try {
    const program = parseJanus(source);
    const evaluator = new StatelessDebugEvaluator(program);
    
    evaluator.initialize();
    console.log('✅ 初期化完了\n');
    
    console.log('--- 順方向ステップ実行 (詳細ログ付き) ---');
    
    for (let step = 1; step <= 10; step++) {
        const stateBefore = evaluator.getExecutionState();
        console.log(`\n[Before Step ${step}]`);
        console.log(`  Line: ${stateBefore.currentLine}`);
        console.log(`  Stopped: ${stateBefore.isStopped}`);
        console.log(`  Context Stack Depth: ${stateBefore.callStack.length}`);
        console.log(`  Current Stmt:`, evaluator.getCurrentStatement());
        
        const state = evaluator.stepForwardDebug();
        
        console.log(`[After Step ${step}]`);
        console.log(`  Line: ${state.currentLine}`);
        console.log(`  Stopped: ${state.isStopped}`);
        console.log(`  x = ${state.globalStore.get('x') || 0n}`);
        
        if (state.isStopped) {
            console.log('\n=== プログラム終了 ===');
            break;
        }
    }
    
} catch (error) {
    console.error('❌ エラー:', error);
    throw error;
}
