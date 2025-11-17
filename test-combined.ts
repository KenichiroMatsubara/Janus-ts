// 順方向→逆方向の組み合わせテスト
import { parseJanus } from './packages/core/src/parser.js';
import { StatelessDebugEvaluator } from './packages/core/src/stateless-debug-evaluator.js';
import { readFileSync } from 'fs';

const source = readFileSync('test-local-fixed.ja', 'utf-8');

console.log('='.repeat(80));
console.log('ステートレスデバッガー: 順方向→逆方向テスト');
console.log('='.repeat(80));

try {
    const program = parseJanus(source);
    const evaluator = new StatelessDebugEvaluator(program);
    
    evaluator.initialize();
    
    console.log('\n--- 順方向ステップ実行 (終了まで) ---');
    for (let step = 1; step <= 5; step++) {
        const state = evaluator.stepForwardDebug();
        
        const x = state.globalStore.get('x') || 0n;
        console.log(`Step ${step}: Line ${state.currentLine}, x = ${x}`);
        
        if (state.isStopped) {
            console.log('=== 実行終了。ここから逆実行開始 ===');
            break;
        }
    }
    
    console.log('\n--- 逆方向ステップ実行 ---');
    for (let step = 1; step <= 10; step++) {
        const state = evaluator.stepBackwardDebug();
        
        const x = state.globalStore.get('x') || 0n;
        console.log(`Reverse Step ${step}: Line ${state.currentLine}, x = ${x}, Scopes: ${state.scopes.length}`);
        
        if (state.scopes.length > 0) {
            const y = state.scopes[state.scopes.length - 1].variables.get('y');
            if (y) console.log(`         ↳ y = ${y.value}`);
        }
        
        // プログラムの最初に戻ったら終了
        if (state.currentLine === 0 && state.globalStore.get('x') === 0n) {
            console.log('\n=== プログラムの最初に戻りました ===');
            break;
        }
    }
    
    console.log('\n✅ 逆ステップ成功！');
    console.log('='.repeat(80));
    
} catch (error) {
    console.error('❌ エラー:', error);
}
