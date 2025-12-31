//! # Janus Core Wasm
//! Janus可逆プログラミング言語のRust/Wasmインタープリタ

pub mod ast;
pub mod debug_evaluator;
pub mod evaluator;
pub mod parser;

use crate::evaluator::Evaluator;
use crate::parser::parse_janus;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn greet() -> String {
    "Hello from Janus Core Wasm!".to_string()
}

/// Parse Janus source code and return AST as JSON
#[wasm_bindgen]
pub fn parse(source: &str) -> Result<String, String> {
    let program = parse_janus(source)?;
    serde_json::to_string(&program).map_err(|e| e.to_string())
}

/// Run Janus program and return final store as JSON
#[wasm_bindgen]
pub fn run(source: &str) -> Result<String, String> {
    let program = parse_janus(source)?;
    let mut evaluator = Evaluator::new(program);
    evaluator.run_program()?;

    let output = evaluator.get_output();
    let store = evaluator.print_store();

    if output.is_empty() {
        Ok(store)
    } else {
        Ok(format!("{}\n{}", output.trim_end(), store))
    }
}
