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
                let line = if ctx.current_index < ctx.stmts.len() {
                    get_stmt_line(&ctx.stmts[ctx.current_index]).unwrap_or(0)
                } else if let Some(pseudo) = ctx.pseudo_line {
                    pseudo
                } else {
                    0
                };
                call_stack.push(CallStackEntryView {
                    procedure: proc.name.clone(),
                    line,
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

        if self.is_stopped {
            return self.get_execution_state();
        }

        self.is_paused = false;

        if matches!(dir, Direction::Forward) {
            self._step_forward(step_mode)
        } else {
            self._step_backward(step_mode)
        }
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

    fn _step_forward(&mut self, step_mode: StepMode) -> Result<JsValue, String> {
        let start_stack_len = self.execution_context_stack.len();
        loop {
            if self.execution_context_stack.is_empty() {
                self.is_stopped = true;
                return self.get_execution_state();
            }

            let stack_len = self.execution_context_stack.len();
            let mut context_needs_pop = false;

            {
                let context = &mut self.execution_context_stack[stack_len - 1];

                // 1. Context Completion? (Forward)
                if matches!(context.index_direction, Direction::Forward)
                    && context.current_index >= context.stmts.len()
                {
                    // Block end handling
                    if let Some(if_state) = &context.if_state {
                        // If block end: evaluate exit test
                        if context.pseudo_line.is_none() {
                            // Set fi line
                            context.pseudo_line = if_state.stmt.fi_line();
                            if check_should_break(
                                &self.breakpoint_manager,
                                context,
                                Direction::Forward,
                                step_mode,
                                start_stack_len,
                                stack_len,
                            ) {
                                self.is_paused = true;
                                return self.get_execution_state();
                            }
                        }

                        let exit_test = if_state.stmt.exit_test().unwrap();
                        let exit_result = self.evaluator.eval_expr(exit_test)?.as_int()?;
                        let then_taken = if_state.then_branch_taken;

                        let passed = if then_taken {
                            exit_result != num_bigint::BigInt::from(0)
                        } else {
                            exit_result == num_bigint::BigInt::from(0)
                        };
                        if !passed {
                            return Err("Assertion failed in If exit test".to_string());
                        }

                        context_needs_pop = true;
                    } else if let Some(local_state) = &context.local_state {
                        // Local block end
                        if context.pseudo_line.is_none() {
                            context.pseudo_line = local_state.stmt.delocal_line();
                            if check_should_break(
                                &self.breakpoint_manager,
                                context,
                                Direction::Forward,
                                step_mode,
                                start_stack_len,
                                stack_len,
                            ) {
                                self.is_paused = true;
                                return self.get_execution_state();
                            }
                        }
                        // Verify delocal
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
                                        .ok_or("Var missing")?
                                        .as_int()?;
                                    let expected = self.evaluator.eval_expr(expr)?.as_int()?;
                                    if val != expected {
                                        return Err(format!(
                                            "Delocal verify failed for {}. Expected {}, Actual {}",
                                            name, expected, val
                                        ));
                                    }
                                }
                            }
                        }
                        context_needs_pop = true;
                    } else if let Some(from_state) = &context.from_state {
                        let from_stmt = from_state.stmt.clone();
                        match from_state.phase {
                            FromPhase::Do => {
                                // Check Until
                                if let Stmt::From { ref until_line, .. } = from_state.stmt {
                                    if context.pseudo_line.is_none() {
                                        context.pseudo_line = *until_line;
                                        if check_should_break(
                                            &self.breakpoint_manager,
                                            context,
                                            Direction::Forward,
                                            step_mode,
                                            start_stack_len,
                                            stack_len,
                                        ) {
                                            self.is_paused = true;
                                            return self.get_execution_state();
                                        }
                                    }
                                }
                                let exit_test = from_stmt.exit_test().unwrap();
                                let cond = self.evaluator.eval_expr(exit_test)?.as_int()?;
                                if cond != num_bigint::BigInt::from(0) {
                                    // Exit loop
                                    context_needs_pop = true;
                                } else {
                                    // Enter Loop phase
                                    context_needs_pop = true;
                                }
                            }
                            FromPhase::Loop => {
                                // Loop -> Do
                                context_needs_pop = true;
                            }
                        }
                    } else {
                        // Procedure or Main end
                        if let Some(proc) = &context.procedure {
                            if let Some(args) = &context.args {
                                self.evaluator.finish_call(proc, args)?;
                            }
                        }
                        context_needs_pop = true;
                    }
                }
            }

            if context_needs_pop {
                let old_ctx = self.execution_context_stack.pop().unwrap();

                // Handle Phase Transitions (From)
                if let Some(from_state) = &old_ctx.from_state {
                    if let Stmt::From {
                        do_block,
                        loop_block,
                        ..
                    } = &from_state.stmt
                    {
                        match from_state.phase {
                            FromPhase::Do => {
                                let exit_test = from_state.stmt.exit_test().unwrap();
                                let cond = self.evaluator.eval_expr(exit_test)?.as_int()?;
                                if cond == num_bigint::BigInt::from(0) {
                                    // Loop continue
                                    let new_ctx = ExecutionContext {
                                        procedure: None,
                                        stmts: loop_block.clone(),
                                        current_index: 0,
                                        args: None,
                                        context_type: ContextType::Block,
                                        if_state: None,
                                        from_state: Some(FromState {
                                            stmt: from_state.stmt.clone(),
                                            phase: FromPhase::Loop,
                                        }),
                                        local_state: None,
                                        pseudo_line: None,
                                        index_direction: Direction::Forward,
                                    };
                                    self.execution_context_stack.push(new_ctx);
                                    if check_should_break(
                                        &self.breakpoint_manager,
                                        self.execution_context_stack.last().unwrap(),
                                        Direction::Forward,
                                        step_mode,
                                        start_stack_len,
                                        self.execution_context_stack.len(),
                                    ) {
                                        self.is_paused = true;
                                        return self.get_execution_state();
                                    }
                                    return self.get_execution_state();
                                }
                            }
                            FromPhase::Loop => {
                                // Loop -> Do
                                let new_ctx = ExecutionContext {
                                    procedure: None,
                                    stmts: do_block.clone(),
                                    current_index: 0,
                                    args: None,
                                    context_type: ContextType::Block,
                                    if_state: None,
                                    from_state: Some(FromState {
                                        stmt: from_state.stmt.clone(),
                                        phase: FromPhase::Do,
                                    }),
                                    local_state: None,
                                    pseudo_line: None,
                                    index_direction: Direction::Forward,
                                };
                                self.execution_context_stack.push(new_ctx);
                                if check_should_break(
                                    &self.breakpoint_manager,
                                    self.execution_context_stack.last().unwrap(),
                                    Direction::Forward,
                                    step_mode,
                                    start_stack_len,
                                    self.execution_context_stack.len(),
                                ) {
                                    self.is_paused = true;
                                    return self.get_execution_state();
                                }
                                return self.get_execution_state();
                            }
                        }
                    }
                }

                if self.execution_context_stack.is_empty() {
                    self.is_stopped = true;
                    return self.get_execution_state();
                }

                if check_should_break(
                    &self.breakpoint_manager,
                    self.execution_context_stack.last().unwrap(),
                    Direction::Forward,
                    step_mode,
                    start_stack_len,
                    self.execution_context_stack.len(),
                ) {
                    self.is_paused = true;
                    return self.get_execution_state();
                }
                continue; // Continue loop (next step in parent)
            }

            // Execute Next Statement
            let stack_len = self.execution_context_stack.len();
            let context = &mut self.execution_context_stack[stack_len - 1];

            if matches!(context.index_direction, Direction::Backward) {
                // Forward exec of Backward context (Uncall reversal)
                // Start at len, go down to 0.
                if context.current_index == 0 {
                    // Should be finished?
                    return Err("End of backward block reached".to_string());
                }
                context.current_index -= 1;
                let stmt = context.stmts[context.current_index].clone();
                self.evaluator.eval_stmt(&stmt, Direction::Forward)?;

                if check_should_break(
                    &self.breakpoint_manager,
                    context,
                    Direction::Forward,
                    step_mode,
                    start_stack_len,
                    stack_len,
                ) {
                    self.is_paused = true;
                    return self.get_execution_state();
                }
                // Loop continues
            }

            // Normal Forward
            if context.current_index < context.stmts.len() {
                let stmt = context.stmts[context.current_index].clone();
                match stmt {
                    Stmt::Call {
                        ref name, ref args, ..
                    } => {
                        let should_step_in = if step_mode == StepMode::StepIn {
                            true
                        } else {
                            if let Some(proc) = self
                                .evaluator
                                .program
                                .procedures
                                .iter()
                                .find(|p| p.name == *name)
                            {
                                has_bp_in_proc(
                                    &self.breakpoint_manager,
                                    &self.evaluator.program,
                                    proc,
                                )
                            } else {
                                true
                            }
                        };

                        if should_step_in {
                            let proc = self.evaluator.prepare_call(&name, &args)?;
                            // Incr Parent Index BEFORE Push (Match TS)
                            context.current_index += 1;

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
                            self.execution_context_stack.push(new_ctx);

                            if check_should_break(
                                &self.breakpoint_manager,
                                self.execution_context_stack.last().unwrap(),
                                Direction::Forward,
                                step_mode,
                                start_stack_len,
                                self.execution_context_stack.len(),
                            ) {
                                self.is_paused = true;
                                return self.get_execution_state(); // Paused at start of func
                            }
                        } else {
                            self.evaluator.eval_stmt(&stmt, Direction::Forward)?;
                            context.current_index += 1;
                            if check_should_break(
                                &self.breakpoint_manager,
                                context,
                                Direction::Forward,
                                step_mode,
                                start_stack_len,
                                stack_len,
                            ) {
                                self.is_paused = true;
                                return self.get_execution_state();
                            }
                        }
                    }
                    Stmt::If {
                        ref entry_test,
                        ref then_block,
                        ref else_block,
                        ..
                    } => {
                        let cond = self.evaluator.eval_expr(entry_test)?;
                        let taken = cond != num_bigint::BigInt::from(0);
                        let block = if taken { then_block } else { else_block };

                        context.current_index += 1;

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
                        self.execution_context_stack.push(new_ctx);
                        if check_should_break(
                            &self.breakpoint_manager,
                            self.execution_context_stack.last().unwrap(),
                            Direction::Forward,
                            step_mode,
                            start_stack_len,
                            self.execution_context_stack.len(),
                        ) {
                            self.is_paused = true;
                            return self.get_execution_state();
                        }
                    }
                    Stmt::From {
                        ref entry_test,
                        ref do_block,
                        ..
                    } => {
                        let cond = self.evaluator.eval_expr(entry_test)?;
                        if cond != num_bigint::BigInt::from(0) {
                            // Enter From
                            context.current_index += 1;
                            let new_ctx = ExecutionContext {
                                procedure: None,
                                stmts: do_block.clone(),
                                current_index: 0,
                                args: None,
                                context_type: ContextType::Block,
                                if_state: None,
                                from_state: Some(FromState {
                                    stmt: stmt.clone(),
                                    phase: FromPhase::Do,
                                }),
                                local_state: None,
                                pseudo_line: None,
                                index_direction: Direction::Forward,
                            };
                            self.execution_context_stack.push(new_ctx);
                            if check_should_break(
                                &self.breakpoint_manager,
                                self.execution_context_stack.last().unwrap(),
                                Direction::Forward,
                                step_mode,
                                start_stack_len,
                                self.execution_context_stack.len(),
                            ) {
                                self.is_paused = true;
                                return self.get_execution_state();
                            }
                        } else {
                            // Skip From
                            self.evaluator.eval_stmt(&stmt, Direction::Forward)?;
                            context.current_index += 1;
                            if check_should_break(
                                &self.breakpoint_manager,
                                context,
                                Direction::Forward,
                                step_mode,
                                start_stack_len,
                                stack_len,
                            ) {
                                self.is_paused = true;
                                return self.get_execution_state();
                            }
                        }
                    }
                    Stmt::Local {
                        ref decls,
                        ref init_exprs,
                        ref body,
                        ..
                    } => {
                        self.evaluator.state.scope_stack.push(HashMap::new());
                        for (i, decl) in decls.iter().enumerate() {
                            let init_val_int = if let Some(Some(expr)) = init_exprs.get(i) {
                                self.evaluator.eval_expr(expr)?.as_int()?
                            } else {
                                num_bigint::BigInt::zero()
                            };

                            let (name, val) = match decl {
                                VarDecl::Int { name } => (name.clone(), Value::Int(init_val_int)),
                                VarDecl::Stack { name } => (
                                    name.clone(),
                                    Value::Stack(std::rc::Rc::new(std::cell::RefCell::new(
                                        Vec::new(),
                                    ))),
                                ),
                                VarDecl::Array {
                                    name,
                                    size,
                                    initial,
                                } => {
                                    let size_val = self.evaluator.eval_expr(size)?.as_int()?;
                                    let size_usize = size_val.to_usize().ok_or("Too big")?;
                                    let arr = initial.clone().unwrap_or_else(|| {
                                        vec![num_bigint::BigInt::from(0); size_usize]
                                    });
                                    (
                                        name.clone(),
                                        Value::Array(std::rc::Rc::new(std::cell::RefCell::new(
                                            arr,
                                        ))),
                                    )
                                }
                            };
                            self.evaluator.define_var(name, val);
                        }

                        context.current_index += 1;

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
                        self.execution_context_stack.push(new_ctx);
                        if check_should_break(
                            &self.breakpoint_manager,
                            self.execution_context_stack.last().unwrap(),
                            Direction::Forward,
                            step_mode,
                            start_stack_len,
                            self.execution_context_stack.len(),
                        ) {
                            self.is_paused = true;
                            return self.get_execution_state();
                        }
                    }
                    _ => {
                        self.evaluator.eval_stmt(&stmt, Direction::Forward)?;
                        context.current_index += 1;
                        if check_should_break(
                            &self.breakpoint_manager,
                            context,
                            Direction::Forward,
                            step_mode,
                            start_stack_len,
                            stack_len,
                        ) {
                            self.is_paused = true;
                            return self.get_execution_state();
                        }
                    }
                }
            } else {
                return self.get_execution_state();
            }
        }
    }

    fn _step_backward(&mut self, step_mode: StepMode) -> Result<JsValue, String> {
        let start_stack_len = self.execution_context_stack.len();
        loop {
            if self.execution_context_stack.is_empty() {
                self.is_stopped = true;
                return self.get_execution_state();
            }

            let stack_len = self.execution_context_stack.len();
            let mut context_needs_pop = false;
            let mut finished = false;

            {
                let context = &mut self.execution_context_stack[stack_len - 1];

                if matches!(context.index_direction, Direction::Forward) {
                    if context.current_index == 0 {
                        finished = true;
                    }
                } else {
                    if context.current_index >= context.stmts.len() {
                        finished = true;
                    }
                }

                if finished {
                    if let Some(if_state) = &context.if_state {
                        let entry_test = if_state.stmt.entry_test().unwrap();
                        let cond = self.evaluator.eval_expr(entry_test)?.as_int()?;
                        let then_taken = if_state.then_branch_taken;
                        let passed = if then_taken {
                            cond != num_bigint::BigInt::from(0)
                        } else {
                            cond == num_bigint::BigInt::from(0)
                        };
                        if !passed {
                            return Err("Assertion failed in If entry test (backward)".to_string());
                        }
                        context_needs_pop = true;
                    } else if let Some(local_state) = &context.local_state {
                        if let Stmt::Local {
                            ref decls,
                            ref init_exprs,
                            ..
                        } = local_state.stmt
                        {
                            for (i, decl) in decls.iter().enumerate() {
                                if let Some(Some(expr)) = init_exprs.get(i) {
                                    let name = match decl {
                                        VarDecl::Int { name }
                                        | VarDecl::Stack { name }
                                        | VarDecl::Array { name, .. } => name,
                                    };
                                    let val = self
                                        .evaluator
                                        .get_var(name)
                                        .ok_or("Var missing")?
                                        .as_int()?;
                                    let expected = self.evaluator.eval_expr(expr)?.as_int()?;
                                    if val != expected {
                                        return Err(format!(
                                            "Local init verify failed: {} != {}",
                                            val, expected
                                        ));
                                    }
                                }
                            }
                        }
                        self.evaluator.state.scope_stack.pop();
                        context_needs_pop = true;
                    } else if let Some(from_state) = &context.from_state {
                        match from_state.phase {
                            FromPhase::Loop => {
                                context_needs_pop = true;
                            }
                            FromPhase::Do => {
                                let entry_test = from_state.stmt.entry_test().unwrap();
                                let cond = self.evaluator.eval_expr(entry_test)?.as_int()?;
                                if cond != num_bigint::BigInt::from(0) {
                                    context_needs_pop = true;
                                } else {
                                    context_needs_pop = true;
                                }
                            }
                        }
                    } else {
                        // Main or Procedure end (backward)
                        if stack_len == 1 && context.procedure.is_none() {
                            // Top level main finished backward -> STOPPED
                            self.is_stopped = true;
                            return self.get_execution_state();
                        }
                        context_needs_pop = true;
                    }
                }
            }

            if context_needs_pop {
                let old_ctx = self.execution_context_stack.pop().unwrap();
                if let Some(mut from_state) = old_ctx.from_state {
                    match from_state.phase {
                        FromPhase::Loop => {
                            if let Stmt::From {
                                ref do_block, line, ..
                            } = from_state.stmt
                            {
                                from_state.phase = FromPhase::Do;
                                let new_ctx = ExecutionContext {
                                    procedure: None,
                                    stmts: do_block.clone(),
                                    current_index: do_block.len(),
                                    args: None,
                                    context_type: ContextType::Block,
                                    if_state: None,
                                    from_state: Some(from_state),
                                    local_state: None,
                                    pseudo_line: line,
                                    index_direction: old_ctx.index_direction,
                                };
                                self.execution_context_stack.push(new_ctx);
                                if check_should_break(
                                    &self.breakpoint_manager,
                                    self.execution_context_stack.last().unwrap(),
                                    Direction::Backward,
                                    step_mode,
                                    start_stack_len,
                                    self.execution_context_stack.len(),
                                ) {
                                    self.is_paused = true;
                                    return self.get_execution_state();
                                }
                                // Loop continues
                            }
                        }
                        FromPhase::Do => {
                            let entry_result = self
                                .evaluator
                                .eval_expr(from_state.stmt.entry_test().unwrap())?;
                            if entry_result == num_bigint::BigInt::from(0) {
                                if let Stmt::From {
                                    ref loop_block,
                                    line,
                                    ..
                                } = from_state.stmt
                                {
                                    from_state.phase = FromPhase::Loop;
                                    let new_ctx = ExecutionContext {
                                        procedure: None,
                                        stmts: loop_block.clone(),
                                        current_index: loop_block.len(),
                                        args: None,
                                        context_type: ContextType::Block,
                                        if_state: None,
                                        from_state: Some(from_state),
                                        local_state: None,
                                        pseudo_line: line,
                                        index_direction: old_ctx.index_direction,
                                    };
                                    self.execution_context_stack.push(new_ctx);
                                    if check_should_break(
                                        &self.breakpoint_manager,
                                        self.execution_context_stack.last().unwrap(),
                                        Direction::Backward,
                                        step_mode,
                                        start_stack_len,
                                        self.execution_context_stack.len(),
                                    ) {
                                        self.is_paused = true;
                                        return self.get_execution_state();
                                    }
                                    // Loop continues
                                }
                            }
                        }
                    }
                }

                if self.execution_context_stack.is_empty() {
                    self.is_stopped = true;
                    return self.get_execution_state();
                }

                {
                    let len = self.execution_context_stack.len();
                    let parent = &mut self.execution_context_stack[len - 1];
                    if matches!(parent.index_direction, Direction::Backward) {
                        if parent.current_index > 0 {
                            parent.current_index -= 1;
                        }
                    } else {
                        parent.current_index += 1; // Wait, popping a child in forward context?
                                                   // Actually popping means we finished a child block (backward).
                                                   // So we should be moving backward in parent.
                                                   // Parent was waiting at `current_index` for child to finish?
                                                   // In Forward: Stmt -> Push Child. When child done, Parent `current_index += 1`.
                                                   // In Backward: Child finished (at start). We popped.
                                                   // Parent should be at `current_index` (the statement that made the child).
                                                   // We just finished stepping backward THROUGH that statement.
                                                   // So we should decrement parent logic? Or stay?
                                                   // TS: _stepBackward handles pop.

                        // If we finished a child block (backward), we are done with the statement that generated it.
                        // So we should step back from it?
                        // No, stack management:
                        // When we push child, we KEEP parent index pointing to the statement.
                        // When child pops (backward finished), we are "before" the statement.
                        // So parent index should not change? Or should be decremented?

                        // TS: _stepBackward -> if (stack.length < oldStackLength) { return; }
                        // It seems TS just pops and returns?
                        // Let's assume we are balanced.
                    }
                }

                return self.get_execution_state();
            }

            let stack_len = self.execution_context_stack.len();
            let context = &mut self.execution_context_stack[stack_len - 1];

            // Determine stmt to execute and update index
            let stmt = if matches!(context.index_direction, Direction::Backward) {
                // Backward context: Next to undo is at current_index
                let s = context.stmts[context.current_index].clone();
                context.current_index += 1;
                s
            } else {
                // Forward context: Next to undo is at current_index - 1
                if context.current_index == 0 {
                    // Should be handled by finished check, but for safety
                    return Err("Start of block reached".to_string());
                }
                context.current_index -= 1;
                context.stmts[context.current_index].clone()
            };

            match stmt {
                Stmt::Call {
                    ref name, ref args, ..
                } => {
                    let should_step_in = if step_mode == StepMode::StepIn {
                        true
                    } else {
                        if let Some(proc) = self
                            .evaluator
                            .program
                            .procedures
                            .iter()
                            .find(|p| p.name == *name)
                        {
                            has_bp_in_proc(&self.breakpoint_manager, &self.evaluator.program, proc)
                        } else {
                            true
                        }
                    };

                    if should_step_in {
                        let proc = self.evaluator.prepare_call(&name, &args)?;
                        let new_ctx = ExecutionContext {
                            procedure: Some(proc.clone()),
                            stmts: proc.body.clone(),
                            current_index: proc.body.len(),
                            args: Some(args.clone()),
                            context_type: ContextType::Procedure,
                            if_state: None,
                            from_state: None,
                            local_state: None,
                            pseudo_line: None,
                            index_direction: Direction::Backward,
                        };
                        self.execution_context_stack.push(new_ctx);

                        if check_should_break(
                            &self.breakpoint_manager,
                            self.execution_context_stack.last().unwrap(),
                            Direction::Backward,
                            step_mode,
                            start_stack_len,
                            self.execution_context_stack.len(),
                        ) {
                            self.is_paused = true;
                            return self.get_execution_state();
                        }
                        // Don't return if not paused
                        if check_should_break(
                            &self.breakpoint_manager,
                            self.execution_context_stack.last().unwrap(),
                            Direction::Backward,
                            step_mode,
                            start_stack_len,
                            self.execution_context_stack.len(),
                        ) {
                            self.is_paused = true;
                            return self.get_execution_state();
                        }
                    } else {
                        self.evaluator.eval_stmt(&stmt, Direction::Backward)?;
                    }
                }
                _ => {
                    self.evaluator.eval_stmt(&stmt, Direction::Backward)?;
                }
            }

            if check_should_break(
                &self.breakpoint_manager,
                self.execution_context_stack.last().unwrap(),
                Direction::Backward,
                step_mode,
                start_stack_len,
                self.execution_context_stack.len(),
            ) {
                self.is_paused = true;
                self.is_paused = true;
                return self.get_execution_state();
            }
            // Loop continues
        }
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
}

fn check_should_break(
    bp_manager: &BreakpointManager,
    context: &ExecutionContext,
    direction: Direction,
    step_mode: StepMode,
    start_stack_len: usize,
    current_stack_len: usize,
) -> bool {
    // 1. Check Breakpoints
    let hit_bp = if let Some(line) = context.pseudo_line {
        bp_manager.should_break(line, direction)
    } else if context.current_index < context.stmts.len() {
        let stmt = &context.stmts[context.current_index];
        if let Some(line) = get_stmt_line(stmt) {
            bp_manager.should_break(line, direction)
        } else {
            false
        }
    } else {
        false
    };

    if hit_bp {
        return true;
    }

    // 2. Check Step Mode
    match step_mode {
        StepMode::StepIn => true,
        StepMode::StepOver => current_stack_len <= start_stack_len,
        StepMode::StepOut => current_stack_len < start_stack_len,
    }
}

fn has_bp_in_proc(bp_manager: &BreakpointManager, program: &Program, proc: &Procedure) -> bool {
    let mut visited = Vec::new();
    has_bp_recursive(bp_manager, program, proc, &mut visited)
}

fn has_bp_recursive(
    bp_manager: &BreakpointManager,
    program: &Program,
    proc: &Procedure,
    visited: &mut Vec<String>,
) -> bool {
    if visited.contains(&proc.name) {
        return false;
    }
    visited.push(proc.name.clone());
    has_bp_in_stmts(bp_manager, program, &proc.body, visited)
}

fn has_bp_in_stmts(
    bp_manager: &BreakpointManager,
    program: &Program,
    stmts: &[Stmt],
    visited: &mut Vec<String>,
) -> bool {
    for stmt in stmts {
        if has_bp_in_stmt(bp_manager, program, stmt, visited) {
            return true;
        }
    }
    false
}

fn has_bp_in_stmt(
    bp_manager: &BreakpointManager,
    program: &Program,
    stmt: &Stmt,
    visited: &mut Vec<String>,
) -> bool {
    if let Some(line) = get_stmt_line(stmt) {
        if bp_manager.has_breakpoint(line) {
            return true;
        }
    }

    match stmt {
        Stmt::Call { name, .. } => {
            if let Some(proc) = program.procedures.iter().find(|p| p.name == *name) {
                has_bp_recursive(bp_manager, program, proc, visited)
            } else {
                false
            }
        }
        Stmt::If {
            then_block,
            else_block,
            ..
        } => {
            has_bp_in_stmts(bp_manager, program, then_block, visited)
                || has_bp_in_stmts(bp_manager, program, else_block, visited)
        }
        Stmt::From {
            do_block,
            loop_block,
            ..
        } => {
            has_bp_in_stmts(bp_manager, program, do_block, visited)
                || has_bp_in_stmts(bp_manager, program, loop_block, visited)
        }
        Stmt::Local { body, .. } => has_bp_in_stmts(bp_manager, program, body, visited),
        _ => false,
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
