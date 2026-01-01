const { DebugEvaluator } = require('../pkg/janus_core_wasm');
console.log("Methods:", Object.getOwnPropertyNames(DebugEvaluator.prototype));
