// エラーハンドリング付きテスト
import { parseJanus } from './packages/core/src/parser.js';
import { StatelessDebugEvaluator } from './packages/core/src/stateless-debug-evaluator.js';
import { readFileSync } from 'fs';

const source = readFileSync('packages/core/tests/debug_local_test.ja', 'utf-8');

try {
    const program = parseJanus(source);
    const evaluator = new StatelessDebugEvaluator(program);
    
    evaluator.initialize();
    
    for (let step = 1; step <= 10; step++) {
        try {
            const state = evaluator.stepForwardDebug();
            console.log(`Step ${step}: Line ${state.currentLine}, Stopped: ${state.isStopped}, Scopes: ${state.scopes.length}`);
            
            if (state.isStopped) {
                console.log('=== プログラム終了 ===');
                break;
            }
        } catch (error) {
            console.error(`❌ Step ${step}でエラー:`, error);
            break;
        }
    }
    
} catch (error) {
    console.error('❌ 初期化エラー:', error);
}
