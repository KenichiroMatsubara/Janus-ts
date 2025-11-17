// ============================================================
// デバッグ評価器のテストスクリプト
// ============================================================

import { readFileSync } from 'fs';
import { Lexer, Parser } from './parser.js';
import { DebugEvaluator } from './debug-evaluator.js';

function testDebugger() {
    console.log('='.repeat(60));
    console.log('デバッグ評価器のテスト');
    console.log('='.repeat(60));
    console.log();
    
    // テストプログラムを読み込む
    const source = readFileSync('tests/debug_test.ja', 'utf-8');
    console.log('テストプログラム:');
    console.log(source);
    console.log();
    
    // パース
    const lexer = new Lexer(source);
    const parser = new Parser(lexer);
    const program = parser.parseProgram();
    
    // デバッグ評価器を作成
    const debugEvaluator = new DebugEvaluator(program);
    
    console.log('=== 初期化 ===');
    debugEvaluator.initialize();
    let state = debugEvaluator.getExecutionState();
    console.log(`現在行: ${state.currentLine}, ステップ: ${state.currentStmtIndex}`);
    console.log(`isPaused: ${state.isPaused}, isStopped: ${state.isStopped}`);
    printVariables(state);
    console.log();
    
    console.log('=== ブレークポイントを行6に設置 ===');
    debugEvaluator.setBreakpoint(6);
    console.log('ブレークポイント一覧:', debugEvaluator.listBreakpoints());
    console.log();
    
    console.log('=== ステップ実行1: x += 5 ===');
    state = debugEvaluator.stepForwardDebug();
    console.log(`現在行: ${state.currentLine}, ステップ: ${state.currentStmtIndex}`);
    printVariables(state);
    console.log();
    
    console.log('=== ステップ実行2: y += 3 ===');
    state = debugEvaluator.stepForwardDebug();
    console.log(`現在行: ${state.currentLine}, ステップ: ${state.currentStmtIndex}`);
    printVariables(state);
    console.log();
    
    console.log('=== ステップ実行3: x += y ===');
    state = debugEvaluator.stepForwardDebug();
    console.log(`現在行: ${state.currentLine}, ステップ: ${state.currentStmtIndex}`);
    printVariables(state);
    console.log();
    
    console.log('=== 逆ステップ実行1 ===');
    state = debugEvaluator.stepBackwardDebug();
    console.log(`現在行: ${state.currentLine}, ステップ: ${state.currentStmtIndex}`);
    printVariables(state);
    console.log();
    
    console.log('=== 逆ステップ実行2 ===');
    state = debugEvaluator.stepBackwardDebug();
    console.log(`現在行: ${state.currentLine}, ステップ: ${state.currentStmtIndex}`);
    printVariables(state);
    console.log();
    
    console.log('=== continue (ブレークポイントまで実行) ===');
    state = debugEvaluator.continueExecution();
    console.log(`現在行: ${state.currentLine}, ステップ: ${state.currentStmtIndex}`);
    console.log(`isPaused: ${state.isPaused} (ブレークポイントでの停止)`);
    printVariables(state);
    console.log();
    
    console.log('=== 変数の取得テスト ===');
    const xValue = debugEvaluator.getVariable('x');
    const yValue = debugEvaluator.getVariable('y');
    const zValue = debugEvaluator.getVariable('z');
    console.log(`x = ${xValue?.value} (type: ${xValue?.type})`);
    console.log(`y = ${yValue?.value} (type: ${yValue?.type})`);
    console.log(`z = ${zValue?.value} (type: ${zValue?.type})`);
    console.log();
    
    console.log('=== スコープ情報の取得 ===');
    const scopes = debugEvaluator.getScopes();
    scopes.forEach(scope => {
        console.log(`スコープ: ${scope.name} (depth: ${scope.depth}, type: ${scope.type})`);
        scope.variables.forEach((value, name) => {
            console.log(`  ${name} = ${value.value} (${value.type})`);
        });
    });
    console.log();
    
    console.log('=== 実行履歴の取得 ===');
    const history = debugEvaluator.getHistory();
    console.log(`履歴数: ${history.length}`);
    history.slice(-5).forEach((entry, index) => {
        console.log(`  [${history.length - 5 + index}] Line ${entry.line}, Step ${entry.stmtIndex}, ${entry.direction}`);
    });
    console.log();
    
    console.log('='.repeat(60));
    console.log('テスト完了!');
    console.log('='.repeat(60));
}

function printVariables(state: any) {
    const vars: string[] = [];
    state.globalStore.forEach((value: any, name: string) => {
        if (Array.isArray(value)) {
            vars.push(`${name} = [${value.join(', ')}]`);
        } else {
            vars.push(`${name} = ${value}`);
        }
    });
    console.log(`変数: { ${vars.join(', ')} }`);
}

// テストを実行
testDebugger();
