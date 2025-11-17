// ステートレスデバッガーのlocal文テスト
import { parseJanus } from './packages/core/src/parser.js';
import { StatelessDebugEvaluator } from './packages/core/src/stateless-debug-evaluator.js';
import { readFileSync } from 'fs';

console.log('='.repeat(80));
console.log('ステートレスデバッガー local文テスト');
console.log('='.repeat(80));

const source = readFileSync('packages/core/tests/debug_local_test.ja', 'utf-8');
console.log('\nソースコード:');
console.log(source);

try {
    const program = parseJanus(source);
    const evaluator = new StatelessDebugEvaluator(program);
    
    evaluator.initialize();
    console.log('\n✅ 初期化完了');
    
    console.log('\n--- 順方向ステップ実行 (local文) ---');
    
    let step = 0;
    while (!evaluator.getExecutionState().isStopped && step < 20) {
        const state = evaluator.stepForwardDebug();
        step++;
        
        const x = state.globalStore.get('x');
        console.log(`Step ${step}: Line ${state.currentLine}, x = ${x || 0n}, scopes = ${state.scopes.length}`);
        
        // スコープ内の変数を表示
        if (state.scopes.length > 0) {
            const localScope = state.scopes[state.scopes.length - 1];
            const y = localScope.variables.get('y');
            if (y) {
                console.log(`         ↳ ローカル変数 y = ${y.value}`);
            }
        }
        
        if (state.isStopped) {
            console.log('=== プログラム終了 ===');
            break;
        }
    }
    
    console.log('\n--- 逆方向ステップ実行 (local文の逆実行) ---');
    
    for (let i = 0; i < 5; i++) {
        const state = evaluator.stepBackwardDebug();
        
        const x = state.globalStore.get('x');
        console.log(`Reverse Step ${i + 1}: Line ${state.currentLine}, x = ${x || 0n}, scopes = ${state.scopes.length}`);
        
        // スコープ内の変数を表示
        if (state.scopes.length > 0) {
            const localScope = state.scopes[state.scopes.length - 1];
            const y = localScope.variables.get('y');
            if (y) {
                console.log(`         ↳ ローカル変数 y = ${y.value}`);
            }
        }
    }
    
    console.log('\n✅ local文の順方向・逆方向実行成功！');
    console.log('='.repeat(80));
    
} catch (error) {
    console.error('❌ エラー:', error);
    console.error(error.stack);
    throw error;
}
