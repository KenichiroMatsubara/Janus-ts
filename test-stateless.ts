// ステートレスデバッガーの動作確認
import { parseJanus } from './packages/core/src/parser.js';
import { StatelessDebugEvaluator } from './packages/core/src/stateless-debug-evaluator.js';

const source = `
// 簡単なテスト
procedure main()
    int x
    x += 5
    x += 3
    show(x)
`;

console.log('='.repeat(80));
console.log('ステートレスデバッガー 動作確認');
console.log('='.repeat(80));

try {
    const program = parseJanus(source);
    const evaluator = new StatelessDebugEvaluator(program);
    
    console.log('\n✅ パース成功、デバッガー初期化');
    
    evaluator.initialize();
    console.log('✅ 初期化完了');
    
    // ブレークポイントを設定
    evaluator.setBreakpoint(5, 'both');  // x += 5
    evaluator.setBreakpoint(6, 'both');  // x += 3
    console.log('✅ ブレークポイント設定完了（行5, 行6）');
    
    console.log('\n--- 順方向ステップ実行 ---');
    let state;
    
    // ステップ1
    state = evaluator.stepForwardDebug();
    console.log(`Step 1: Line ${state.currentLine}, x = ${state.globalStore.get('x') || 0n}`);
    
    // ステップ2
    state = evaluator.stepForwardDebug();
    console.log(`Step 2: Line ${state.currentLine}, x = ${state.globalStore.get('x') || 0n}`);
    
    // ステップ3
    state = evaluator.stepForwardDebug();
    console.log(`Step 3: Line ${state.currentLine}, x = ${state.globalStore.get('x') || 0n}`);
    
    console.log('\n--- 逆方向ステップ実行 ---');
    
    // 逆ステップ1
    state = evaluator.stepBackwardDebug();
    console.log(`Reverse Step 1: Line ${state.currentLine}, x = ${state.globalStore.get('x') || 0n}`);
    
    // 逆ステップ2
    state = evaluator.stepBackwardDebug();
    console.log(`Reverse Step 2: Line ${state.currentLine}, x = ${state.globalStore.get('x') || 0n}`);
    
    console.log('\n✅ 逆ステップ成功！');
    console.log('='.repeat(80));
    
} catch (error) {
    console.error('❌ エラー:', error);
    throw error;
}
