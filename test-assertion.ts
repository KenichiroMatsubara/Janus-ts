// アサーション失敗チェック付きテスト
import { parseJanus } from './packages/core/src/parser.js';
import { StatelessDebugEvaluator } from './packages/core/src/stateless-debug-evaluator.js';
import { readFileSync } from 'fs';

const source = readFileSync('packages/core/tests/debug_local_test.ja', 'utf-8');

try {
    const program = parseJanus(source);
    const evaluator = new StatelessDebugEvaluator(program);
    
    evaluator.initialize();
    
    for (let step = 1; step <= 10; step++) {
        const state = evaluator.stepForwardDebug();
        const assertionInfo = evaluator.getAssertionFailureInfo();
        
        console.log(`Step ${step}: Line ${state.currentLine}, Scopes: ${state.scopes.length}`);
        
        if (assertionInfo) {
            console.log(`  ❌ アサーション失敗: ${assertionInfo.message}`);
        }
        
        if (state.isStopped) {
            console.log('=== プログラム終了 ===');
            break;
        }
    }
    
} catch (error) {
    console.error('❌ エラー:', error);
}
