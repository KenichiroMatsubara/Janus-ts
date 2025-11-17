// 修正版テスト
import { parseJanus } from './packages/core/src/parser.js';
import { StatelessDebugEvaluator } from './packages/core/src/stateless-debug-evaluator.js';
import { readFileSync } from 'fs';

const source = readFileSync('test-local-fixed.ja', 'utf-8');

console.log('修正版テスト開始\n');

try {
    const program = parseJanus(source);
    const evaluator = new StatelessDebugEvaluator(program);
    
    evaluator.initialize();
    
    console.log('--- 順方向ステップ実行 ---');
    for (let step = 1; step <= 10; step++) {
        const state = evaluator.stepForwardDebug();
        const assertionInfo = evaluator.getAssertionFailureInfo();
        
        const x = state.globalStore.get('x') || 0n;
        console.log(`Step ${step}: Line ${state.currentLine}, x = ${x}, Scopes: ${state.scopes.length}`);
        
        if (state.scopes.length > 0) {
            const y = state.scopes[state.scopes.length - 1].variables.get('y');
            if (y) console.log(`         ↳ y = ${y.value}`);
        }
        
        if (assertionInfo) {
            console.log(`  ❌ アサーション失敗: ${assertionInfo.message}`);
        }
        
        if (state.isStopped) {
            console.log('\n=== プログラム終了 ===');
            break;
        }
    }
    
    console.log('\n--- 逆方向ステップ実行 ---');
    for (let step = 1; step <= 5; step++) {
        const state = evaluator.stepBackwardDebug();
        
        const x = state.globalStore.get('x') || 0n;
        console.log(`Reverse Step ${step}: Line ${state.currentLine}, x = ${x}, Scopes: ${state.scopes.length}`);
        
        if (state.scopes.length > 0) {
            const y = state.scopes[state.scopes.length - 1].variables.get('y');
            if (y) console.log(`         ↳ y = ${y.value}`);
        }
    }
    
    console.log('\n✅ 成功！');
    
} catch (error) {
    console.error('❌ エラー:', error);
}
