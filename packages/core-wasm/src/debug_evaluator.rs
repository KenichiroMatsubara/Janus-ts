//! # デバッグ機能付き評価器
//!
//! JS側のDebugEvaluator相当の機能をRustで実装。
//! ステップ実行、ブレークポイントなどをサポートする。

use crate::ast::*;
use crate::evaluator::{Direction, Evaluator, EvaluatorState, Store, Value};
use num_bigint::BigInt;
use num_traits::{ToPrimitive, Zero};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use wasm_bindgen::prelude::*;

// 既にast.rsやevaluator.rsにある定義を再利用するが、
// DebugEvaluator固有の構造体はここで定義する。

#[derive(Serialize)]
pub struct ExecutionStateView {
    pub current_line: u32,
    pub current_procedure: String,
    pub current_stmt_index: u32,
    pub direction: u8, // 0=Forward, 1=Backward
    pub is_stopped: bool,
    pub is_paused: bool,
    pub call_stack: Vec<CallStackEntryView>,
    pub global_store: Vec<VariableView>,
    pub scopes: Vec<ScopeView>,
}

#[derive(Serialize)]
pub struct CallStackEntryView {
    pub procedure: String,
    pub line: u32,
}

#[derive(Serialize)]
pub struct VariableView {
    pub name: String,
    pub value: String, // JSON representation of bigint or array
}

#[derive(Serialize)]
pub struct ScopeView {
    pub depth: u32,
    pub variables: Vec<VariableView>,
}

/// ステップ実行モード
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StepMode {
    StepIn,
    StepOver,
    StepOut,
}

/// ブレークポイント情報
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BreakpointInfo {
    pub id: String,
    pub line: u32,
    pub direction: String, // "forward", "backward", "both"
    pub enabled: bool,
    pub hit_count: u32,
}

/// 実行コンテキスト (コールスタックの1フレーム)
#[derive(Debug, Clone)]
pub struct ExecutionContext {
    pub procedure: Option<Procedure>, // None if main or block
    pub stmts: Vec<Stmt>,
    pub current_index: usize, // 次に実行する文のインデックス

    // Call/Uncall用
    pub args: Option<Vec<Expr>>, // プロシージャ呼び出し時の引数(finish_call用)

    // 制御構造用 (TS版では object で保持していたが、ここではEnumかOptionで持つ)
    // Rustでは型安全にするため、ContextType Enumにするのアプローチもあるが、
    // TSの構造に合わせてOptionフィールドで持つ形にする（またはEnumにラップする）。
    pub context_type: ContextType, // If, From, Local, Procedure, Main

    // 制御構造の状態
    pub if_state: Option<IfState>,
    pub from_state: Option<FromState>,
    pub local_state: Option<LocalState>,

    pub pseudo_line: Option<u32>, // 現在の疑似行番号 (fi, until, delocalなど)

    // インデックス進行方向 (Backward実行時コンテキストなど)
    // TS: indexDirection?: 'forward' | 'backward'
    // Rust: use Direction enum
    pub index_direction: Direction,
}

#[derive(Debug, Clone)]
pub enum ContextType {
    Main,
    Procedure,
    Block, // Generic block (used? TS uses null procedure)
}

#[derive(Debug, Clone)]
pub struct IfState {
    pub stmt: Stmt, // The If statement
    pub then_branch_taken: bool,
}

#[derive(Debug, Clone)]
pub struct FromState {
    pub stmt: Stmt, // The From statement
    pub phase: FromPhase,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FromPhase {
    Do,
    Loop,
}

#[derive(Debug, Clone)]
pub struct LocalState {
    pub stmt: Stmt, // The Local statement (with decls, etc)
}

/// ブレークポイントマネージャー
pub struct BreakpointManager {
    breakpoints: HashMap<u32, BreakpointInfo>,
    id_counter: u32,
}

impl BreakpointManager {
    pub fn new() -> Self {
        BreakpointManager {
            breakpoints: HashMap::new(),
            id_counter: 0,
        }
    }

    pub fn set_breakpoint(&mut self, line: u32, direction: &str) -> BreakpointInfo {
        let direction = direction.to_string(); // "forward", "backward", "both"
        if let Some(bp) = self.breakpoints.get_mut(&line) {
            bp.direction = direction.clone();
            bp.enabled = true;
            return bp.clone();
        }

        let id = format!("bp_{}", self.id_counter);
        self.id_counter += 1;
        let bp = BreakpointInfo {
            id,
            line,
            direction,
            enabled: true,
            hit_count: 0,
        };
        self.breakpoints.insert(line, bp.clone());
        bp
    }

    pub fn remove_breakpoint(&mut self, line: u32) -> bool {
        self.breakpoints.remove(&line).is_some()
    }

    pub fn has_breakpoint(&self, line: u32) -> bool {
        self.breakpoints.contains_key(&line) && self.breakpoints.get(&line).unwrap().enabled
    }

    pub fn should_break(&self, line: u32, direction: Direction) -> bool {
        if let Some(bp) = self.breakpoints.get(&line) {
            if !bp.enabled {
                return false;
            }
            match bp.direction.as_str() {
                "both" => true,
                "forward" => matches!(direction, Direction::Forward),
                "backward" => matches!(direction, Direction::Backward),
                _ => false,
            }
        } else {
            false
        }
    }
}

/// デバッグ評価器
#[wasm_bindgen]
pub struct DebugEvaluator {
    evaluator: Evaluator, // 内部でEvaluatorを持つ (委譲)
    breakpoint_manager: BreakpointManager,
    execution_context_stack: Vec<ExecutionContext>,
    initialized: bool,
    is_stopped: bool,
    is_paused: bool,
    output_buffer: String, // Debug用出力バッファ
}

#[wasm_bindgen]
impl DebugEvaluator {
    // コンストラクタなどは別途実装
    // ここではRust内部向けのメソッドを定義する

    pub fn get_output_buffer(&self) -> String {
        self.evaluator.get_output()
    }

    pub fn set_breakpoint(&mut self, line: u32) {
        self.breakpoint_manager.set_breakpoint(line, "both");
    }

    pub fn remove_breakpoint(&mut self, line: u32) {
        self.breakpoint_manager.remove_breakpoint(line);
    }

    pub fn get_store_dump(&self) -> String {
        let mut result = String::new();

        let format_val = |key: &str, val: &Value| -> String {
            let mut s = String::new();
            match val {
                Value::Int(v) => {
                    s.push_str(&format!("{} = {}\n", key, v));
                }
                Value::Array(a) => {
                    let vec = a.borrow();
                    s.push_str(&format!("{}[{}] = {{", key, vec.len()));
                    for (i, v) in vec.iter().enumerate() {
                        if i > 0 {
                            s.push_str(", ");
                        }
                        s.push_str(&v.to_string());
                    }
                    s.push_str("}\n");
                }
                Value::Stack(st) => {
                    let vec = st.borrow();
                    if vec.is_empty() {
                        s.push_str(&format!("{} = nil\n", key));
                    } else {
                        s.push_str(&format!("{} = <", key));
                        for (i, v) in vec.iter().rev().enumerate() {
                            if i > 0 {
                                s.push_str(", ");
                            }
                            s.push_str(&v.to_string());
                        }
                        s.push_str("]\n");
                    }
                }
            }
            s
        };

        let format_map = |map: &std::collections::HashMap<String, Value>| -> String {
            let mut s = String::new();
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            for key in keys {
                s.push_str(&format_val(key, &map[key]));
            }
            s
        };

        // Global
        result.push_str(&format_map(&self.evaluator.state.store));

        // Scopes
        for (i, scope) in self.evaluator.state.scope_stack.iter().enumerate() {
            if !scope.is_empty() {
                if !result.is_empty() && !result.ends_with("\n\n") {
                    result.push_str("\n");
                }
                result.push_str(&format!("-- Scope {} --\n", i + 1));
                result.push_str(&format_map(scope));
            }
        }

        result.trim_end().to_string()
    }

    pub fn get_execution_state(&self) -> Result<JsValue, String> {
        let (current_line, current_procedure) =
            if let Some(ctx) = self.execution_context_stack.last() {
                let line = if ctx.current_index < ctx.stmts.len() {
                    get_stmt_line(&ctx.stmts[ctx.current_index]).unwrap_or(0)
                } else {
                    ctx.pseudo_line.unwrap_or(0)
                };
                let proc = ctx
                    .procedure
                    .as_ref()
                    .map(|p| p.name.clone())
                    .unwrap_or_else(|| "main".to_string());
                (line, proc)
            } else {
                (0, "main".to_string())
            };

        let mut call_stack = Vec::new();
        for ctx in self.execution_context_stack.iter() {
            if let Some(proc) = &ctx.procedure {
                call_stack.push(CallStackEntryView {
                    procedure: proc.name.clone(),
                    line: 0,
                });
            }
        }

        // Build global store
        let global_store: Vec<VariableView> = self
            .evaluator
            .state
            .store
            .iter()
            .map(|(name, val)| VariableView {
                name: name.clone(),
                value: format!("{}", val),
            })
            .collect();

        // Build scopes
        let scopes: Vec<ScopeView> = self
            .evaluator
            .state
            .scope_stack
            .iter()
            .enumerate()
            .map(|(i, scope)| ScopeView {
                depth: (i + 1) as u32,
                variables: scope
                    .iter()
                    .map(|(name, val)| VariableView {
                        name: name.clone(),
                        value: format!("{}", val),
                    })
                    .collect(),
            })
            .collect();

        let view = ExecutionStateView {
            current_line,
            current_procedure,
            current_stmt_index: self
                .execution_context_stack
                .last()
                .map(|ctx| ctx.current_index as u32)
                .unwrap_or(0),
            direction: 0, // Forward default for this method
            is_stopped: self.is_stopped,
            is_paused: self.is_paused,
            call_stack,
            global_store,
            scopes,
        };

        serde_wasm_bindgen::to_value(&view).map_err(|e| e.to_string())
    }

    pub fn new(source: &str) -> Result<DebugEvaluator, String> {
        let program = crate::parser::parse_janus(source)?;
        let evaluator = Evaluator::new(program);
        Ok(DebugEvaluator {
            evaluator,
            breakpoint_manager: BreakpointManager::new(),
            execution_context_stack: Vec::new(),
            initialized: false,
            is_stopped: true,
            is_paused: false,
            output_buffer: String::new(),
        })
    }

    /// Step execution with numeric mode and direction.
    /// mode: 0=StepIn, 1=StepOver, 2=StepOut
    /// direction: 0=Forward, 1=Backward
    /// Returns: ExecutionStateView as JsValue
    pub fn step(&mut self, mode: u8, direction: u8) -> Result<JsValue, String> {
        let step_mode = match mode {
            0 => StepMode::StepIn,
            1 => StepMode::StepOver,
            2 => StepMode::StepOut,
            _ => return Err(format!("Invalid step mode: {}", mode)),
        };
        let dir = match direction {
            0 => Direction::Forward,
            1 => Direction::Backward,
            _ => return Err(format!("Invalid direction: {}", direction)),
        };

        if !self.initialized {
            self.initialize()?;
        }

        if !self.is_stopped {
            self.is_paused = false;

            if dir == Direction::Forward {
                let _ = self.step_forward(step_mode);
            } else {
                let _ = self.step_instruction_backward();
            }
        }

        // Build and return full execution state
        self.build_execution_state(dir)
    }

    fn build_execution_state(&self, direction: Direction) -> Result<JsValue, String> {
        // Calculate current line and procedure
        let (current_line, current_procedure) =
            if let Some(ctx) = self.execution_context_stack.last() {
                let line = if let Some(pseudo) = ctx.pseudo_line {
                    pseudo
                } else if ctx.current_index < ctx.stmts.len() {
                    get_stmt_line(&ctx.stmts[ctx.current_index]).unwrap_or(0)
                } else {
                    0
                };
                let proc = ctx
                    .procedure
                    .as_ref()
                    .map(|p| p.name.clone())
                    .unwrap_or_else(|| "main".to_string());
                (line, proc)
            } else {
                (0, "main".to_string())
            };

        let current_stmt_index = self
            .execution_context_stack
            .last()
            .map(|ctx| ctx.current_index as u32)
            .unwrap_or(0);

        // Build call stack
        let call_stack: Vec<CallStackEntryView> = self
            .execution_context_stack
            .iter()
            .filter_map(|ctx| {
                ctx.procedure.as_ref().map(|proc| CallStackEntryView {
                    procedure: proc.name.clone(),
                    line: 0, // TODO: track call site line
                })
            })
            .collect();

        // Build global store
        let global_store: Vec<VariableView> = self
            .evaluator
            .state
            .store
            .iter()
            .map(|(name, val)| VariableView {
                name: name.clone(),
                value: format!("{}", val),
            })
            .collect();

        // Build scopes
        let scopes: Vec<ScopeView> = self
            .evaluator
            .state
            .scope_stack
            .iter()
            .enumerate()
            .map(|(i, scope)| ScopeView {
                depth: (i + 1) as u32,
                variables: scope
                    .iter()
                    .map(|(name, val)| VariableView {
                        name: name.clone(),
                        value: format!("{}", val),
                    })
                    .collect(),
            })
            .collect();

        let state = ExecutionStateView {
            current_line,
            current_procedure,
            current_stmt_index,
            direction: if direction == Direction::Forward {
                0
            } else {
                1
            },
            is_stopped: self.is_stopped,
            is_paused: self.is_paused,
            call_stack,
            global_store,
            scopes,
        };

        serde_wasm_bindgen::to_value(&state)
            .map_err(|e| format!("Failed to serialize state: {}", e))
    }
}

// Rust内部実装 (wasm_bindgen非対応メソッドなど)
impl DebugEvaluator {
    fn initialize(&mut self) -> Result<(), String> {
        if self.initialized {
            return Ok(());
        }

        // Init internals
        // Evaluatorのrun_programは一気に実行してしまうので使えない。
        // 手動で初期化する。

        let main = self.evaluator.program.main.clone();
        self.evaluator.init_variables(&main.local_vars)?;

        let main_context = ExecutionContext {
            procedure: None, // Main
            stmts: main.body,
            current_index: 0,
            args: None,
            context_type: ContextType::Main,
            if_state: None,
            from_state: None,
            local_state: None,
            pseudo_line: None,
            index_direction: Direction::Forward,
        };
        self.execution_context_stack.push(main_context);

        self.initialized = true;
        self.is_stopped = false;
        self.is_paused = true; // Start paused at entry? match TS? TS sets isPaused=false but pushes context.

        Ok(())
    }

    fn step_forward(&mut self, mode: StepMode) -> Result<String, String> {
        if self.execution_context_stack.is_empty() {
            self.is_stopped = true;
            return Ok("STOPPED".to_string());
        }

        match mode {
            StepMode::StepIn => {
                // Execute until line changes or stops
                let start_ctx_len = self.execution_context_stack.len();
                let start_line = self.get_current_line_val(); // Helper needed

                loop {
                    let status = self.step_instruction_forward(mode)?;
                    if status != "RUNNING" || self.is_paused {
                        return Ok(status);
                    }

                    // Stop if line changed in the same context
                    if self.execution_context_stack.len() == start_ctx_len {
                        let current_line = self.get_current_line_val();
                        if current_line != start_line && current_line != 0 {
                            // 0 means no line info
                            return Ok("RUNNING".to_string());
                        }
                    }
                    // If stack grew (Call), we are inside, so we stop (StepIn)
                    if self.execution_context_stack.len() > start_ctx_len {
                        return Ok("RUNNING".to_string());
                    }
                }
            }
            StepMode::StepOver => {
                let initial_depth = self.execution_context_stack.len();
                loop {
                    let status = self.step_instruction_forward(mode)?;
                    if status != "RUNNING" || self.is_paused {
                        return Ok(status);
                    }

                    // If we returned to initial depth (or less), we stepped over.
                    // But we also need to ensure we moved to a new line or completed the stmt.
                    // For Call, step_instruction pushes context (depth++).
                    // We continue loop.
                    // When proc returns, depth becomes initial_depth.

                    if self.execution_context_stack.len() < initial_depth {
                        // Returned from current context
                        return Ok("RUNNING".to_string());
                    }

                    if self.execution_context_stack.len() == initial_depth {
                        // Check if we advanced past the instruction
                        // step_instruction_forward increments index.
                        // So if we are back at same depth, we likely moved to next stmt.
                        return Ok("RUNNING".to_string());
                    }
                }
            }
            StepMode::StepOut => {
                let initial_depth = self.execution_context_stack.len();
                if initial_depth <= 1 {
                    // Can't step out of main
                    return self.step_forward(StepMode::StepOver);
                }

                loop {
                    let status = self.step_instruction_forward(mode)?;
                    if status != "RUNNING" || self.is_paused {
                        return Ok(status);
                    }
                    if self.execution_context_stack.len() < initial_depth {
                        return Ok("RUNNING".to_string());
                    }
                }
            }
        }
    }

    fn step_instruction_forward(&mut self, mode: StepMode) -> Result<String, String> {
        if self.execution_context_stack.is_empty() {
            self.is_stopped = true;
            return Ok("STOPPED".to_string());
        }

        // Loop execution for ONE instruction limit?
        // Actually step_instruction should just be the body of old step_forward, returning after one context op.

        // Simplified Logic: Execute one unit of work.
        // We removed the 'loop' from old step_forward and just execute once.

        let stack_len = self.execution_context_stack.len();
        // Since we need to access self mutably, we clone context fields needed or just index.
        let mut context = self.execution_context_stack[stack_len - 1].clone();

        // 1. Context Completed? (Forward)
        if context.index_direction == Direction::Forward
            && context.current_index >= context.stmts.len()
        {
            // Handle Loop/If/Local end
            if let Some(if_state) = &context.if_state {
                // If block end. Check assertions?
                self.execution_context_stack.pop();
                return Ok("RUNNING".to_string());
            } else if let Some(from_state) = &context.from_state {
                // Handle from loop logic (Do -> Loop, Loop -> check -> Do)
                let from_stmt = from_state.stmt.clone(); // Clone for logic
                self.execution_context_stack.pop();

                if from_state.phase == FromPhase::Do {
                    // End of Do block. Evaluate Until condition.
                    if let Stmt::From {
                        exit_test,
                        loop_block,
                        ..
                    } = &from_stmt
                    {
                        let cond = self.evaluator.eval_expr(exit_test)?;
                        if cond != num_bigint::BigInt::from(0) {
                            // Exit loop. (Done, popped)
                            return Ok("RUNNING".to_string());
                        } else {
                            // Enter loop block
                            let new_ctx = ExecutionContext {
                                procedure: None,
                                stmts: loop_block.clone(),
                                current_index: 0,
                                args: None,
                                context_type: ContextType::Block,
                                if_state: None,
                                from_state: Some(FromState {
                                    stmt: from_stmt.clone(),
                                    phase: FromPhase::Loop,
                                }),
                                local_state: None,
                                pseudo_line: None, // Could set line
                                index_direction: Direction::Forward,
                            };
                            self.execution_context_stack.push(new_ctx);
                            // Breakpoint check?
                            if self.check_breakpoint(Direction::Forward) {
                                self.is_paused = true;
                                return Ok("PAUSED".to_string());
                            }
                            return Ok("RUNNING".to_string());
                        }
                    }
                } else {
                    // End of Loop block. Check Entry condition (Assert). Loop back to Do.
                    // ... logic ...
                    // Just loop back to Do for now.
                    let new_ctx = ExecutionContext {
                        procedure: None,
                        stmts: if let Stmt::From { do_block, .. } = &from_stmt {
                            do_block.clone()
                        } else {
                            vec![]
                        },
                        current_index: 0,
                        args: None,
                        context_type: ContextType::Block,
                        if_state: None,
                        from_state: Some(FromState {
                            stmt: from_stmt.clone(),
                            phase: FromPhase::Do,
                        }),
                        local_state: None,
                        pseudo_line: None,
                        index_direction: Direction::Forward,
                    };
                    self.execution_context_stack.push(new_ctx);
                    if self.check_breakpoint(Direction::Forward) {
                        self.is_paused = true;
                        return Ok("PAUSED".to_string());
                    }
                    return Ok("RUNNING".to_string());
                }
            } else if let Some(local_state) = &context.local_state {
                // Local block end. Verify delocal. Pop scope.
                if let Stmt::Local {
                    ref decls,
                    ref exit_exprs,
                    ..
                } = local_state.stmt
                {
                    for (i, decl) in decls.iter().enumerate() {
                        if let Some(Some(expr)) = exit_exprs.get(i) {
                            let name = match decl {
                                VarDecl::Int { name }
                                | VarDecl::Stack { name }
                                | VarDecl::Array { name, .. } => name,
                            };
                            let val = self
                                .evaluator
                                .get_var(name)
                                .ok_or(format!("Local var {} missing at delocal", name))?
                                .as_int()?;
                            let expected = self.evaluator.eval_expr(expr.as_ref())?.as_int()?;
                            if val != expected {
                                return Err(format!(
                                    "Delocal verify failed for {}. Expected {}, Actual {}",
                                    name, expected, val
                                ));
                            }
                        }
                    }
                }

                self.evaluator.state.scope_stack.pop();
                self.execution_context_stack.pop();
                return Ok("RUNNING".to_string());
            } else if let Some(proc) = &context.procedure {
                // Procedure end. Finish call.
                if let Some(args) = &context.args {
                    self.evaluator.finish_call(proc, args)?;
                }
                self.execution_context_stack.pop();
                return Ok("RUNNING".to_string());
            } else {
                // Main or simple block end?
                self.execution_context_stack.pop();
                if self.execution_context_stack.is_empty() {
                    self.is_stopped = true;
                    return Ok("STOPPED".to_string());
                }
                return Ok("RUNNING".to_string());
            }
        }

        // 2. Execute Next Statement
        if context.current_index < context.stmts.len() {
            let stmt = context.stmts[context.current_index].clone();
            match stmt {
                Stmt::Call { name, args, .. } => {
                    // Check if we should StepIn (StepIn mode OR breakpoint inside)
                    let should_step_in = if mode == StepMode::StepIn {
                        true
                    } else {
                        if let Some(proc) = self
                            .evaluator
                            .program
                            .procedures
                            .iter()
                            .find(|p| p.name == *name)
                        {
                            self.has_breakpoint_in_procedure(proc)
                        } else {
                            true
                        }
                    };

                    if should_step_in {
                        // Handle Call (StepIn behavior)
                        let proc = self.evaluator.prepare_call(&name, &args)?; // Evaluates args, pushes scope
                                                                               // Push New Context
                        let new_ctx = ExecutionContext {
                            procedure: Some(proc.clone()),
                            stmts: proc.body.clone(),
                            current_index: 0,
                            args: Some(args.clone()),
                            context_type: ContextType::Procedure,
                            if_state: None,
                            from_state: None,
                            local_state: None,
                            pseudo_line: None,
                            index_direction: Direction::Forward,
                        };

                        // Incr current index of Parent
                        {
                            let stack_len = self.execution_context_stack.len();
                            self.execution_context_stack[stack_len - 1].current_index += 1;
                        }

                        self.execution_context_stack.push(new_ctx);

                        // Check breakpoint at start of proc
                        if self.check_breakpoint(Direction::Forward) {
                            self.is_paused = true;
                            return Ok("PAUSED".to_string());
                        }
                        return Ok("RUNNING".to_string());
                    } else {
                        // StepOver behavior (Atomic Execution)
                        let call_stmt = Stmt::Call {
                            name: name.clone(),
                            args: args.clone(),
                            line: None,
                        };
                        self.evaluator.eval_stmt(&call_stmt, Direction::Forward)?;

                        // Update index
                        {
                            let stack_len = self.execution_context_stack.len();
                            self.execution_context_stack[stack_len - 1].current_index += 1;
                        }

                        if self.check_breakpoint(Direction::Forward) {
                            self.is_paused = true;
                            return Ok("PAUSED".to_string());
                        }
                        return Ok("RUNNING".to_string());
                    }
                }
                Stmt::If {
                    ref entry_test,
                    ref then_block,
                    ref else_block,
                    ..
                } => {
                    let cond = self.evaluator.eval_expr(&entry_test)?;
                    let block = if cond != num_bigint::BigInt::from(0) {
                        then_block
                    } else {
                        else_block
                    };
                    let taken = cond != num_bigint::BigInt::from(0);

                    let new_ctx = ExecutionContext {
                        procedure: None,
                        stmts: block.clone(),
                        current_index: 0,
                        args: None,
                        context_type: ContextType::Block,
                        if_state: Some(IfState {
                            stmt: stmt.clone(),
                            then_branch_taken: taken,
                        }),
                        from_state: None,
                        local_state: None,
                        pseudo_line: None,
                        index_direction: Direction::Forward,
                    };
                    {
                        let stack_len = self.execution_context_stack.len();
                        self.execution_context_stack[stack_len - 1].current_index += 1;
                    }
                    self.execution_context_stack.push(new_ctx);
                    if self.check_breakpoint(Direction::Forward) {
                        self.is_paused = true;
                        return Ok("PAUSED".to_string());
                    }
                    return Ok("RUNNING".to_string());
                }
                Stmt::Local {
                    ref decls,
                    ref init_exprs,
                    ref body,
                    ..
                } => {
                    // 2. Push Scope
                    self.evaluator.state.scope_stack.push(HashMap::new());

                    // 3. Define vars
                    for (i, decl) in decls.iter().enumerate() {
                        // Calculate Initial Int Value (matches evaluator.rs)
                        let init_val_int = if let Some(Some(expr)) = init_exprs.get(i) {
                            self.evaluator.eval_expr(expr)?.as_int()?
                        } else {
                            num_bigint::BigInt::zero()
                        };

                        let (name, val) = match decl {
                            VarDecl::Int { name } => (name.clone(), Value::Int(init_val_int)),
                            VarDecl::Stack { name } => (
                                name.clone(),
                                Value::Stack(std::rc::Rc::new(std::cell::RefCell::new(Vec::new()))),
                            ),
                            VarDecl::Array {
                                name,
                                size,
                                initial,
                            } => {
                                let size_val = self.evaluator.eval_expr(size.as_ref())?.as_int()?;
                                let size_usize =
                                    size_val.to_usize().ok_or("配列サイズが大きすぎます")?;
                                let arr = initial.clone().unwrap_or_else(|| {
                                    vec![num_bigint::BigInt::from(0); size_usize]
                                });
                                (
                                    name.clone(),
                                    Value::Array(std::rc::Rc::new(std::cell::RefCell::new(arr))),
                                )
                            }
                        };
                        self.evaluator.define_var(name, val);
                    }

                    // Push Context
                    let new_ctx = ExecutionContext {
                        procedure: None,
                        stmts: body.clone(),
                        current_index: 0,
                        args: None,
                        context_type: ContextType::Block,
                        if_state: None,
                        from_state: None,
                        local_state: Some(LocalState { stmt: stmt.clone() }),
                        pseudo_line: None,
                        index_direction: Direction::Forward,
                    };

                    {
                        let stack_len = self.execution_context_stack.len();
                        self.execution_context_stack[stack_len - 1].current_index += 1;
                    }

                    self.execution_context_stack.push(new_ctx);
                    if self.check_breakpoint(Direction::Forward) {
                        self.is_paused = true;
                        return Ok("PAUSED".to_string());
                    }
                    return Ok("RUNNING".to_string());
                }
                _ => {
                    // Atomic statement
                    self.evaluator.eval_stmt(&stmt, Direction::Forward)?;

                    // Update index
                    {
                        let stack_len = self.execution_context_stack.len();
                        self.execution_context_stack[stack_len - 1].current_index += 1;
                    }

                    if self.check_breakpoint(Direction::Forward) {
                        self.is_paused = true;
                        return Ok("PAUSED".to_string());
                    }
                    return Ok("RUNNING".to_string());
                }
            }
        }

        Ok("RUNNING".to_string())
    }

    fn step_instruction_backward(&mut self) -> Result<String, String> {
        if self.execution_context_stack.is_empty() {
            return Ok("STOPPED".to_string());
        }

        let stack_len = self.execution_context_stack.len();
        let context = &mut self.execution_context_stack[stack_len - 1];

        // 1. Check Start of Context
        if context.current_index == 0 {
            // We are at start of block. Exit backward (Reverse Enter).
            let needs_scope_pop = context.procedure.is_some() || context.local_state.is_some();

            // Drop borrow
            // Pop stack
            self.execution_context_stack.pop();

            if needs_scope_pop {
                self.evaluator.state.scope_stack.pop();
            }

            // Decrement Parent Index
            if let Some(parent) = self.execution_context_stack.last_mut() {
                if parent.current_index > 0 {
                    parent.current_index -= 1;
                }
            }
            return Ok("RUNNING".to_string());
        }

        // 2. Execute Stmt Backward
        context.current_index -= 1;
        let stmt = context.stmts[context.current_index].clone();

        // For now, treat all statements as atomic in backward direction (StepOver behavior).
        self.evaluator.eval_stmt(&stmt, Direction::Backward)?;

        if self.check_breakpoint(Direction::Backward) {
            self.is_paused = true;
            return Ok("PAUSED".to_string());
        }

        Ok("RUNNING".to_string())
    }

    fn get_current_line_val(&self) -> u32 {
        if let Some(ctx) = self.execution_context_stack.last() {
            if let Some(pseudo) = ctx.pseudo_line {
                return pseudo;
            }
            if ctx.current_index < ctx.stmts.len() {
                return get_stmt_line(&ctx.stmts[ctx.current_index]).unwrap_or(0);
            }
        }
        0
    }

    fn check_breakpoint(&self, direction: Direction) -> bool {
        // Check current line of top context
        if let Some(ctx) = self.execution_context_stack.last() {
            // Determine current line.
            // If currentIndex is valid, use stmts[currentIndex].line
            // If not (block end), use appropriate closing line?
            // TS uses pseudoLine.

            if let Some(line) = ctx.pseudo_line {
                return self.breakpoint_manager.should_break(line, direction);
            }

            if ctx.current_index < ctx.stmts.len() {
                let stmt = &ctx.stmts[ctx.current_index];
                if let Some(line) = get_stmt_line(stmt) {
                    return self.breakpoint_manager.should_break(line, direction);
                }
            }
        }
        false
    }

    fn has_breakpoint_in_procedure(&self, proc: &Procedure) -> bool {
        let mut visited = Vec::new();
        self.has_breakpoint_in_procedure_recursive(proc, &mut visited)
    }

    fn has_breakpoint_in_procedure_recursive(
        &self,
        proc: &Procedure,
        visited: &mut Vec<String>,
    ) -> bool {
        if visited.contains(&proc.name) {
            return false;
        }
        visited.push(proc.name.clone());

        self.has_breakpoint_in_stmts(&proc.body, visited)
    }

    fn has_breakpoint_in_stmts(&self, stmts: &[Stmt], visited: &mut Vec<String>) -> bool {
        for stmt in stmts {
            if self.has_breakpoint_in_stmt(stmt, visited) {
                return true;
            }
        }
        false
    }

    fn has_breakpoint_in_stmt(&self, stmt: &Stmt, visited: &mut Vec<String>) -> bool {
        if let Some(line) = get_stmt_line(stmt) {
            if self.breakpoint_manager.has_breakpoint(line) {
                return true;
            }
        }

        match stmt {
            Stmt::Call { name, .. } => {
                if let Some(proc) = self
                    .evaluator
                    .program
                    .procedures
                    .iter()
                    .find(|p| p.name == *name)
                {
                    self.has_breakpoint_in_procedure_recursive(proc, visited)
                } else {
                    false
                }
            }
            Stmt::If {
                then_block,
                else_block,
                ..
            } => {
                self.has_breakpoint_in_stmts(then_block, visited)
                    || self.has_breakpoint_in_stmts(else_block, visited)
            }
            Stmt::From {
                do_block,
                loop_block,
                ..
            } => {
                self.has_breakpoint_in_stmts(do_block, visited)
                    || self.has_breakpoint_in_stmts(loop_block, visited)
            }
            Stmt::Local { body, .. } => self.has_breakpoint_in_stmts(body, visited),
            _ => false,
        }
    }
}

// Helper to extract line from Stmt
fn get_stmt_line(stmt: &Stmt) -> Option<u32> {
    match stmt {
        Stmt::Assign { line, .. } => *line,
        Stmt::Swap { line, .. } => *line,
        Stmt::If { line, .. } => *line,
        Stmt::From { line, .. } => *line,
        Stmt::Iterate { line, .. } => *line,
        Stmt::Call { line, .. } => *line,
        Stmt::Uncall { line, .. } => *line,
        Stmt::Push { line, .. } => *line,
        Stmt::Pop { line, .. } => *line,
        Stmt::Local { line, .. } => *line,
        Stmt::Show { line, .. } => *line,
        Stmt::Skip { line, .. } => *line,
    }
}
