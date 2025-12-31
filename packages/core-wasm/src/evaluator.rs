//! # Janus Evaluator
//! 可逆プログラミング言語の実行エンジン

use crate::ast::*;
use num_bigint::BigInt;
use num_traits::{One, ToPrimitive, Zero};
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

/// 実行方向
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Direction {
    Forward,
    Backward,
}

impl Direction {
    pub fn reverse(self) -> Self {
        match self {
            Direction::Forward => Direction::Backward,
            Direction::Backward => Direction::Forward,
        }
    }
}

/// 変数の値
#[derive(Debug, Clone)]
pub enum Value {
    Int(BigInt),
    Array(Rc<RefCell<Vec<BigInt>>>),
    Stack(Rc<RefCell<Vec<BigInt>>>),
}

impl Value {
    pub fn as_int(&self) -> Result<BigInt, String> {
        match self {
            Value::Int(v) => Ok(v.clone()),
            _ => Err("整数が必要ですが、配列またはスタックが指定されました".to_string()),
        }
    }

    pub fn is_zero_value(&self) -> bool {
        match self {
            Value::Int(v) => v.is_zero(),
            Value::Array(a) => a.borrow().iter().all(|v| v.is_zero()),
            Value::Stack(s) => s.borrow().is_empty(),
        }
    }
}

impl std::fmt::Display for Value {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Value::Int(v) => write!(f, "{}", v),
            Value::Array(a) => {
                let vec = a.borrow();
                write!(f, "{{")?;
                for (i, v) in vec.iter().enumerate() {
                    if i > 0 {
                        write!(f, ", ")?;
                    }
                    write!(f, "{}", v)?;
                }
                write!(f, "}}")
            }
            Value::Stack(s) => {
                let vec = s.borrow();
                write!(f, "<")?;
                for (i, v) in vec.iter().enumerate() {
                    if i > 0 {
                        write!(f, ", ")?;
                    }
                    write!(f, "{}", v)?;
                }
                write!(f, ">")
            }
        }
    }
}

impl PartialEq<BigInt> for Value {
    fn eq(&self, other: &BigInt) -> bool {
        match self {
            Value::Int(v) => v == other,
            _ => false,
        }
    }
}

/// 変数ストア
pub type Store = HashMap<String, Value>;

/// スコープ
pub type Scope = HashMap<String, Value>;

pub struct EvaluatorState {
    pub store: Store,
    pub direction: Direction,
    pub scope_stack: Vec<Scope>,
    pub output_buffer: String,
}

impl EvaluatorState {
    pub fn new() -> Self {
        EvaluatorState {
            store: HashMap::new(),
            direction: Direction::Forward,
            scope_stack: Vec::new(),
            output_buffer: String::new(),
        }
    }
}

impl Default for EvaluatorState {
    fn default() -> Self {
        Self::new()
    }
}

/// Janusインタープリタ
pub struct Evaluator {
    pub state: EvaluatorState,
    pub program: Program,
}

impl Evaluator {
    pub fn new(program: Program) -> Self {
        Evaluator {
            state: EvaluatorState::new(),
            program,
        }
    }

    pub fn get_state(&self) -> &EvaluatorState {
        &self.state
    }

    pub fn get_program(&self) -> &Program {
        &self.program
    }

    /// 変数を検索
    pub fn get_var(&self, name: &str) -> Option<Value> {
        // スコープスタックを内側から検索
        // (Copy-in/Copy-outなので、スコープスタックのトップにある変数が最優先であり、
        //  ローカル変数がパラメータを隠蔽する挙動も自然にサポート)
        for scope in self.state.scope_stack.iter().rev() {
            if let Some(val) = scope.get(name) {
                return Some(val.clone());
            }
        }
        // グローバルストア
        self.state.store.get(name).cloned()
    }

    /// 現在のスコープ（なければストア）に変数を定義
    pub fn define_var(&mut self, name: String, value: Value) {
        if let Some(scope) = self.state.scope_stack.last_mut() {
            scope.insert(name, value);
        } else {
            self.state.store.insert(name, value);
        }
    }

    /// 変数を設定 (既存の変数を更新)
    pub fn set_var(&mut self, name: &str, value: Value) -> Result<(), String> {
        for scope in self.state.scope_stack.iter_mut().rev() {
            if scope.contains_key(name) {
                scope.insert(name.to_string(), value);
                return Ok(());
            }
        }
        if self.state.store.contains_key(name) {
            self.state.store.insert(name.to_string(), value);
            Ok(())
        } else {
            Err(format!("変数 {} が見つかりません（代入前）", name))
        }
    }

    /// プログラムを実行
    pub fn run_program(&mut self) -> Result<(), String> {
        // mainのローカル変数初期化
        self.init_variables(&self.program.main.local_vars.clone())?;
        self.eval_procedure_body(&self.program.main.body.clone(), self.state.direction)
    }

    /// 変数を初期化
    pub fn init_variables(&mut self, decls: &[VarDecl]) -> Result<(), String> {
        for decl in decls {
            match decl {
                VarDecl::Int { name } => {
                    self.define_var(name.clone(), Value::Int(BigInt::zero()));
                }
                VarDecl::Stack { name } => {
                    self.define_var(
                        name.clone(),
                        Value::Stack(Rc::new(RefCell::new(Vec::new()))),
                    );
                }
                VarDecl::Array {
                    name,
                    size,
                    initial,
                } => {
                    let size_val = self.eval_expr(size)?.as_int()?;
                    let size_usize = size_val.to_usize().ok_or("配列サイズが大きすぎます")?;
                    let arr = initial
                        .clone()
                        .unwrap_or_else(|| vec![BigInt::zero(); size_usize]);
                    let rc_arr = Rc::new(RefCell::new(arr));
                    self.define_var(name.clone(), Value::Array(rc_arr));
                }
            }
        }
        Ok(())
    }

    /// プロシージャ本体を実行
    fn eval_procedure_body(&mut self, body: &[Stmt], direction: Direction) -> Result<(), String> {
        match direction {
            Direction::Forward => {
                for stmt in body {
                    self.eval_stmt(stmt, direction)?;
                }
            }
            Direction::Backward => {
                for stmt in body.iter().rev() {
                    self.eval_stmt(stmt, direction)?;
                }
            }
        }
        Ok(())
    }

    /// 文を評価
    pub fn eval_stmt(&mut self, stmt: &Stmt, direction: Direction) -> Result<(), String> {
        match stmt {
            Stmt::Skip { .. } => Ok(()),

            Stmt::Assign { lval, op, expr, .. } => self.eval_assign(lval, op, expr, direction),

            Stmt::Swap { lval1, lval2, .. } => self.eval_swap(lval1, lval2),

            Stmt::If {
                entry_test,
                then_block,
                else_block,
                exit_test,
                ..
            } => self.eval_if(entry_test, then_block, else_block, exit_test, direction),

            Stmt::From {
                entry_test,
                do_block,
                loop_block,
                exit_test,
                ..
            } => self.eval_from(entry_test, do_block, loop_block, exit_test, direction),

            Stmt::Iterate {
                var_name,
                start,
                step,
                end,
                body,
                ..
            } => self.eval_iterate(var_name, start, step, end, body, direction),

            Stmt::Call { name, args, .. } => self.eval_call(name, args, direction),

            Stmt::Uncall { name, args, .. } => self.eval_call(name, args, direction.reverse()),

            Stmt::Push { value, stack, .. } => self.eval_push(value, stack, direction),

            Stmt::Pop { value, stack, .. } => self.eval_pop(value, stack, direction),

            Stmt::Local {
                decls,
                init_exprs,
                body,
                exit_decls,
                exit_exprs,
                ..
            } => self.eval_local(decls, init_exprs, body, exit_decls, exit_exprs, direction),

            Stmt::Show { exprs, .. } => {
                for (i, expr) in exprs.iter().enumerate() {
                    if i > 0 {
                        // Note: Janus 'show(a, b)' effectively prints them on separate lines in current results?
                        // No, typically line by line. But let's check.
                        // TS evalShow loops and prints. TEAX.txt has 'data[2] = ...' on lines 1-7.
                        // TEAX.ja calls show(data) multiple times.
                    }

                    match expr {
                        Expr::Variable { name, .. } => {
                            let val_opt = self.get_var(name);
                            if let Some(val) = val_opt {
                                match val {
                                    Value::Int(v) => {
                                        self.state
                                            .output_buffer
                                            .push_str(&format!("{} = {}\n", name, v));
                                    }
                                    Value::Array(a) => {
                                        let vec = a.borrow();
                                        self.state.output_buffer.push_str(&format!(
                                            "{}[{}] = {{",
                                            name,
                                            vec.len()
                                        ));
                                        for (j, v) in vec.iter().enumerate() {
                                            if j > 0 {
                                                self.state.output_buffer.push_str(", ");
                                            }
                                            self.state.output_buffer.push_str(&v.to_string());
                                        }
                                        self.state.output_buffer.push_str("}\n");
                                    }
                                    Value::Stack(s) => {
                                        let vec = s.borrow();
                                        if vec.is_empty() {
                                            self.state
                                                .output_buffer
                                                .push_str(&format!("{} = nil\n", name));
                                        } else {
                                            self.state
                                                .output_buffer
                                                .push_str(&format!("{} = <", name));
                                            for (j, v) in vec.iter().rev().enumerate() {
                                                if j > 0 {
                                                    self.state.output_buffer.push_str(", ");
                                                }
                                                self.state.output_buffer.push_str(&v.to_string());
                                            }
                                            self.state.output_buffer.push_str("]\n");
                                        }
                                    }
                                }
                            } else {
                                self.state
                                    .output_buffer
                                    .push_str(&format!("{} = undefined\n", name));
                            }
                        }
                        _ => {
                            // Expression
                            let val = self.eval_expr(expr)?;
                            self.state.output_buffer.push_str(&format!("{}\n", val));
                        }
                    }
                }
                Ok(())
            }
        }
    }

    /// 代入文の評価
    fn eval_assign(
        &mut self,
        lval: &Lval,
        op: &ModOp,
        expr: &Expr,
        direction: Direction,
    ) -> Result<(), String> {
        let expr_val = self.eval_expr(expr)?.as_int()?;
        let effective_op = match direction {
            Direction::Forward => op.clone(),
            Direction::Backward => match op {
                ModOp::AddAssign => ModOp::SubAssign,
                ModOp::SubAssign => ModOp::AddAssign,
                ModOp::XorAssign => ModOp::XorAssign,
            },
        };

        match lval {
            Lval::Var { name } => {
                let current = self
                    .get_var(name)
                    .ok_or(format!("変数 {} が見つかりません", name))?
                    .as_int()?;
                let new_val = match effective_op {
                    ModOp::AddAssign => current + &expr_val,
                    ModOp::SubAssign => current - &expr_val,
                    ModOp::XorAssign => current ^ &expr_val,
                };
                self.set_var(name, Value::Int(new_val))?;
            }
            Lval::Array { name, index } => {
                let idx = self
                    .eval_expr(index)?
                    .as_int()?
                    .to_usize()
                    .ok_or("配列インデックス不正")?;
                let val_arr = self
                    .get_var(name)
                    .ok_or(format!("配列 {} が見つかりません", name))?;
                if let Value::Array(rc_arr) = val_arr {
                    let mut arr = rc_arr.borrow_mut();
                    let current = arr.get(idx).cloned().ok_or("インデックス範囲外")?;
                    let new_val = match effective_op {
                        ModOp::AddAssign => current + &expr_val,
                        ModOp::SubAssign => current - &expr_val,
                        ModOp::XorAssign => current ^ &expr_val,
                    };
                    arr[idx] = new_val;
                } else {
                    return Err(format!("{} は配列ではありません", name));
                }
            }
        }
        Ok(())
    }

    /// スワップ文の評価
    fn eval_swap(&mut self, lval1: &Lval, lval2: &Lval) -> Result<(), String> {
        let val1 = self.get_lval_value(lval1)?;
        let val2 = self.get_lval_value(lval2)?;
        self.set_lval_value(lval1, val2)?;
        self.set_lval_value(lval2, val1)?;
        Ok(())
    }

    fn get_lval_value(&self, lval: &Lval) -> Result<Value, String> {
        match lval {
            Lval::Var { name } => self
                .get_var(name)
                .ok_or(format!("変数 {} が見つかりません", name)),
            Lval::Array { name, index } => {
                let idx = self
                    .eval_expr(index)?
                    .as_int()?
                    .to_usize()
                    .ok_or("インデックス不正")?;
                let val = self
                    .get_var(name)
                    .ok_or(format!("配列 {} が見つかりません", name))?;
                if let Value::Array(rc_arr) = val {
                    let arr = rc_arr.borrow();
                    let v = arr.get(idx).cloned().ok_or("インデックス範囲外")?;
                    Ok(Value::Int(v))
                } else {
                    Err(format!("{} は配列ではありません", name))
                }
            }
        }
    }

    fn set_lval_value(&mut self, lval: &Lval, value: Value) -> Result<(), String> {
        match lval {
            Lval::Var { name } => self.set_var(name, value),
            Lval::Array { name, index } => {
                let int_val = value.as_int()?;
                let idx = self
                    .eval_expr(index)?
                    .as_int()?
                    .to_usize()
                    .ok_or("インデックス不正")?;
                let val_arr = self
                    .get_var(name)
                    .ok_or(format!("配列 {} が見つかりません", name))?;
                if let Value::Array(rc_arr) = val_arr {
                    let mut arr = rc_arr.borrow_mut();
                    if idx < arr.len() {
                        arr[idx] = int_val;
                        Ok(())
                    } else {
                        Err("インデックス範囲外".to_string())
                    }
                } else {
                    Err(format!("{} は配列ではありません", name))
                }
            }
        }
    }

    /// if文の評価
    fn eval_if(
        &mut self,
        entry_test: &Expr,
        then_block: &[Stmt],
        else_block: &[Stmt],
        exit_test: &Expr,
        direction: Direction,
    ) -> Result<(), String> {
        let (test, blocks) = match direction {
            Direction::Forward => (entry_test, (then_block, else_block)),
            Direction::Backward => (exit_test, (then_block, else_block)),
        };

        let test_result = self.eval_expr(test)?.as_int()?;
        let take_then = !test_result.is_zero();
        let block = if take_then { blocks.0 } else { blocks.1 };

        self.eval_procedure_body(block, direction)?;

        let assert_test = match direction {
            Direction::Forward => exit_test,
            Direction::Backward => entry_test,
        };

        let assert_result = self.eval_expr(assert_test)?.as_int()?;
        let expected = if take_then {
            !assert_result.is_zero()
        } else {
            assert_result.is_zero()
        };
        if !expected {
            return Err("if文のアサーションが失敗しました".to_string());
        }

        Ok(())
    }

    /// from文の評価
    fn eval_from(
        &mut self,
        entry_test: &Expr,
        do_block: &[Stmt],
        loop_block: &[Stmt],
        exit_test: &Expr,
        direction: Direction,
    ) -> Result<(), String> {
        match direction {
            Direction::Forward => {
                if self.eval_expr(entry_test)?.as_int()?.is_zero() {
                    return Ok(());
                }
                loop {
                    self.eval_procedure_body(do_block, direction)?;
                    if !self.eval_expr(exit_test)?.as_int()?.is_zero() {
                        break;
                    }
                    self.eval_procedure_body(loop_block, direction)?;
                    if !self.eval_expr(entry_test)?.as_int()?.is_zero() {
                        return Err("from loop assertion failed (entry condition)".to_string());
                    }
                }
            }
            Direction::Backward => {
                if self.eval_expr(exit_test)?.as_int()?.is_zero() {
                    return Ok(());
                }
                loop {
                    self.eval_procedure_body(do_block, direction)?;
                    if !self.eval_expr(entry_test)?.as_int()?.is_zero() {
                        break;
                    }
                    self.eval_procedure_body(loop_block, direction)?;
                    if !self.eval_expr(exit_test)?.as_int()?.is_zero() {
                        return Err("from loop assertion failed (exit condition)".to_string());
                    }
                }
            }
        }
        Ok(())
    }

    /// iterate文の評価
    fn eval_iterate(
        &mut self,
        var_name: &str,
        start: &Expr,
        step: &Expr,
        end: &Expr,
        body: &[Stmt],
        direction: Direction,
    ) -> Result<(), String> {
        let start_val = self.eval_expr(start)?.as_int()?;
        let step_val = self.eval_expr(step)?.as_int()?;
        let end_val = self.eval_expr(end)?.as_int()?;

        let mut scope = Scope::new();
        let init_i = match direction {
            Direction::Forward => start_val.clone(),
            Direction::Backward => end_val.clone(),
        };
        scope.insert(var_name.to_string(), Value::Int(init_i.clone()));
        self.state.scope_stack.push(scope);

        let mut i = init_i;

        loop {
            match direction {
                Direction::Forward => {
                    if i > end_val {
                        break;
                    }
                }
                Direction::Backward => {
                    if i < start_val {
                        break;
                    }
                }
            }

            if let Some(scope) = self.state.scope_stack.last_mut() {
                scope.insert(var_name.to_string(), Value::Int(i.clone()));
            }

            self.eval_procedure_body(body, direction)?;

            match direction {
                Direction::Forward => i = i + &step_val,
                Direction::Backward => i = i - &step_val,
            }
        }

        self.state.scope_stack.pop();
        Ok(())
    }

    pub fn prepare_call(&mut self, name: &str, args: &[Expr]) -> Result<Procedure, String> {
        let proc = self
            .program
            .procedures
            .iter()
            .find(|p| p.name == name)
            .cloned()
            .ok_or(format!("プロシージャ {} が見つかりません", name))?;

        if args.len() != proc.params.len() {
            return Err(format!(
                "引数の数が合いません: {} 期待, {} 実際",
                proc.params.len(),
                args.len()
            ));
        }

        // 1. Copy-in: 引数評価
        let mut arg_vals = Vec::new();
        for arg in args {
            arg_vals.push(self.eval_expr(arg)?);
        }

        // 2. Scope Setup
        let mut scope = Scope::new();
        // Bind args -> params
        for (param, val) in proc.params.iter().zip(arg_vals.into_iter()) {
            scope.insert(param.name.clone(), val);
        }

        self.state.scope_stack.push(scope);

        // Init locals
        self.init_variables(&proc.local_vars)?;

        Ok(proc)
    }

    pub fn finish_call(&mut self, proc: &Procedure, args: &[Expr]) -> Result<(), String> {
        // 4. Retrieve Final Param Values
        let mut final_param_vals = Vec::new();
        for param in &proc.params {
            let val = self
                .get_var(&param.name)
                .ok_or(format!("Param {} lost", param.name))?;
            final_param_vals.push(val);
        }

        // Verify locals zero
        for decl in &proc.local_vars {
            let name = match decl {
                VarDecl::Int { name } | VarDecl::Stack { name } | VarDecl::Array { name, .. } => {
                    name
                }
            };
            if let Some(val) = self.state.scope_stack.last().and_then(|s| s.get(name)) {
                if !val.is_zero_value() {
                    return Err(format!("Local {} not zero at proc exit", name));
                }
            }
        }

        self.state.scope_stack.pop();

        // 5. Copy-out: Write back to arguments
        for (arg, val) in args.iter().zip(final_param_vals.into_iter()) {
            match arg {
                Expr::Variable { name, .. } => {
                    self.set_var(name, val)?;
                }
                Expr::ArrayAccess { name, index, .. } => {
                    let idx = self
                        .eval_expr(index)?
                        .as_int()?
                        .to_usize()
                        .ok_or("Index error")?;
                    let var_val = self.get_var(name).ok_or("Array missing")?;
                    if let Value::Array(rc_arr) = var_val {
                        let val_int = val.as_int()?;
                        let mut arr = rc_arr.borrow_mut();
                        if idx < arr.len() {
                            arr[idx] = val_int;
                        } else {
                            return Err("Index out of bounds".to_string());
                        }
                    }
                }
                _ => { /* Expression args are not written back */ }
            }
        }

        Ok(())
    }

    /// call文の評価
    fn eval_call(&mut self, name: &str, args: &[Expr], direction: Direction) -> Result<(), String> {
        let proc = self.prepare_call(name, args)?;
        self.eval_procedure_body(&proc.body, direction)?;
        self.finish_call(&proc, args)
    }

    /// push文の評価
    fn eval_push(
        &mut self,
        value: &Lval,
        stack_name: &str,
        direction: Direction,
    ) -> Result<(), String> {
        match direction {
            Direction::Forward => {
                let val = self.get_lval_value(value)?.as_int()?;
                self.set_lval_value(value, Value::Int(BigInt::zero()))?;
                let stack_val = self
                    .get_var(stack_name)
                    .ok_or(format!("スタック {} なし", stack_name))?;
                if let Value::Stack(s) = stack_val {
                    s.borrow_mut().push(val);
                } else {
                    return Err(format!("{} はスタックではありません", stack_name));
                }
            }
            Direction::Backward => {
                let stack_val = self
                    .get_var(stack_name)
                    .ok_or(format!("スタック {} なし", stack_name))?;
                let val = if let Value::Stack(s) = stack_val {
                    s.borrow_mut().pop().ok_or("Stack empty")?
                } else {
                    return Err(format!("{} はスタックではありません", stack_name));
                };

                let current = self.get_lval_value(value)?.as_int()?;
                if !current.is_zero() {
                    return Err("pop target not zero".to_string());
                }
                self.set_lval_value(value, Value::Int(val))?;
            }
        }
        Ok(())
    }

    /// pop文の評価
    fn eval_pop(
        &mut self,
        value: &Lval,
        stack_name: &str,
        direction: Direction,
    ) -> Result<(), String> {
        self.eval_push(value, stack_name, direction.reverse())
    }

    /// local文の評価
    fn eval_local(
        &mut self,
        decls: &[VarDecl],
        init_exprs: &[Option<Box<Expr>>],
        body: &[Stmt],
        _exit_decls: &[VarDecl],
        exit_exprs: &[Option<Box<Expr>>],
        direction: Direction,
    ) -> Result<(), String> {
        let scope = Scope::new();
        self.state.scope_stack.push(scope);

        let (init_e, exit_e) = match direction {
            Direction::Forward => (init_exprs, exit_exprs),
            Direction::Backward => (exit_exprs, init_exprs),
        };

        for (i, decl) in decls.iter().enumerate() {
            let val_int = if let Some(Some(expr)) = init_e.get(i) {
                self.eval_expr(expr)?.as_int()?
            } else {
                BigInt::zero()
            };

            match decl {
                VarDecl::Int { name } => self.define_var(name.clone(), Value::Int(val_int)),
                VarDecl::Stack { name } => {
                    self.define_var(name.clone(), Value::Stack(Rc::new(RefCell::new(vec![]))))
                }
                VarDecl::Array { name, size, .. } => {
                    let sz = self
                        .eval_expr(size)?
                        .as_int()?
                        .to_usize()
                        .ok_or("Size error")?;
                    self.define_var(
                        name.clone(),
                        Value::Array(Rc::new(RefCell::new(vec![BigInt::zero(); sz]))),
                    );
                }
            }
        }

        self.eval_procedure_body(body, direction)?;

        for (i, decl) in decls.iter().enumerate() {
            if let Some(Some(expr)) = exit_e.get(i) {
                let expected = self.eval_expr(expr)?.as_int()?;
                let name = match decl {
                    VarDecl::Int { name }
                    | VarDecl::Stack { name }
                    | VarDecl::Array { name, .. } => name,
                };
                let current = self.get_var(name).unwrap().as_int()?;
                if current != expected {
                    return Err(format!(
                        "Local assertion failed for {}: expected {}, got {}",
                        name, expected, current
                    ));
                }
            }
        }

        self.state.scope_stack.pop();
        Ok(())
    }

    /// 式を評価
    pub fn eval_expr(&self, expr: &Expr) -> Result<Value, String> {
        match expr {
            Expr::Number { value, .. } => Ok(Value::Int(value.clone())),
            Expr::Boolean { value, .. } => Ok(Value::Int(if *value {
                BigInt::one()
            } else {
                BigInt::zero()
            })),
            Expr::Variable { name, .. } => match self.get_var(name) {
                Some(v) => Ok(v),
                None => Err(format!("変数 {} が見つかりません", name)),
            },
            Expr::Binary {
                op, left, right, ..
            } => {
                let l = self.eval_expr(left)?;
                let r = self.eval_expr(right)?;
                self.eval_binary_op(op, l, r)
            }
            Expr::Unary { op, expr, .. } => {
                let v = self.eval_expr(expr)?.as_int()?;
                match op {
                    UnaryOp::Neg => Ok(Value::Int(-v)),
                    UnaryOp::Not => Ok(Value::Int(if v.is_zero() {
                        BigInt::one()
                    } else {
                        BigInt::zero()
                    })),
                }
            }
            Expr::ArrayAccess { name, index, .. } => {
                let idx = self
                    .eval_expr(index)?
                    .as_int()?
                    .to_usize()
                    .ok_or("インデックス不正")?;
                let val = self
                    .get_var(name)
                    .ok_or(format!("配列 {} が見つかりません", name))?;
                match val {
                    Value::Array(rc_arr) => {
                        let arr = rc_arr.borrow();
                        let v = arr.get(idx).cloned().ok_or("インデックス範囲外")?;
                        Ok(Value::Int(v))
                    }
                    _ => Err(format!("{} は配列ではありません", name)),
                }
            }
            Expr::Size { name, .. } => match self.get_var(name).ok_or("Not found".to_string())? {
                Value::Array(a) => Ok(Value::Int(BigInt::from(a.borrow().len()))),
                Value::Stack(s) => Ok(Value::Int(BigInt::from(s.borrow().len()))),
                _ => Err("Size not supported or variable not found".to_string()),
            },
            Expr::Empty { stack, .. } => {
                match self.get_var(stack).ok_or("Stack not found".to_string())? {
                    Value::Stack(s) => Ok(Value::Int(if s.borrow().is_empty() {
                        BigInt::one()
                    } else {
                        BigInt::zero()
                    })),
                    _ => Err("Not a stack".to_string()),
                }
            }
            Expr::Top { stack, .. } => {
                match self.get_var(stack).ok_or("Stack not found".to_string())? {
                    Value::Stack(s) => {
                        let vec = s.borrow();
                        if let Some(v) = vec.last() {
                            Ok(Value::Int(v.clone()))
                        } else {
                            Ok(Value::Int(BigInt::zero()))
                        }
                    }
                    _ => Err("Not a stack".to_string()),
                }
            }
            Expr::Nil { .. } => Ok(Value::Int(BigInt::zero())),
        }
    }

    fn eval_binary_op(&self, op: &BinaryOp, l_val: Value, r_val: Value) -> Result<Value, String> {
        let l = l_val.as_int()?;
        let r = r_val.as_int()?;
        let res = match op {
            BinaryOp::Add => l + r,
            BinaryOp::Sub => l - r,
            BinaryOp::Mul => l * r,
            BinaryOp::Div => {
                if r.is_zero() {
                    return Err("Div by zero".to_string());
                } else {
                    l / r
                }
            }
            BinaryOp::Mod => {
                if r.is_zero() {
                    return Err("Mod by zero".to_string());
                } else {
                    l % r
                }
            }
            BinaryOp::Pow => {
                let exp = r.to_u32().ok_or("Exponent too large")?;
                num_traits::pow(l, exp as usize)
            }
            BinaryOp::Eq => BigInt::from((l == r) as i32),
            BinaryOp::Neq => BigInt::from((l != r) as i32),
            BinaryOp::Lt => BigInt::from((l < r) as i32),
            BinaryOp::Gt => BigInt::from((l > r) as i32),
            BinaryOp::Le => BigInt::from((l <= r) as i32),
            BinaryOp::Ge => BigInt::from((l >= r) as i32),
            BinaryOp::And => BigInt::from((!l.is_zero() && !r.is_zero()) as i32),
            BinaryOp::Or => BigInt::from((!l.is_zero() || !r.is_zero()) as i32),
            BinaryOp::Bitand => l & r,
            BinaryOp::Bitor => l | r,
            BinaryOp::Bitxor => l ^ r,
            BinaryOp::Shl => l << r.to_u32().ok_or("Shift too large")?,
            BinaryOp::Shr => l >> r.to_u32().ok_or("Shift too large")?,
        };
        Ok(Value::Int(res))
    }

    /// ストアを文字列で表示
    pub fn print_store(&self) -> String {
        let mut result = String::new();
        // store (Main variables)
        let mut keys: Vec<&String> = self.state.store.keys().collect();
        keys.sort();

        for key in keys {
            let val = &self.state.store[key];
            // Match format: "key = val" or "key[size] = {val}" or "key = <val]"
            match val {
                Value::Int(v) => {
                    result.push_str(&format!("{} = {}\n", key, v));
                }
                Value::Array(a) => {
                    let vec = a.borrow();
                    result.push_str(&format!("{}[{}] = {{", key, vec.len()));
                    for (i, v) in vec.iter().enumerate() {
                        if i > 0 {
                            result.push_str(", ");
                        }
                        result.push_str(&v.to_string());
                    }
                    result.push_str("}\n");
                }
                Value::Stack(s) => {
                    let vec = s.borrow();
                    if vec.is_empty() {
                        result.push_str(&format!("{} = nil\n", key));
                    } else {
                        result.push_str(&format!("{} = <", key));
                        // Stack displays reversed (top to bottom? or just logical reverse?)
                        // TS does [...value].reverse().
                        // Rust vector is [bottom, ..., top].
                        // So reverse gives [top, ..., bottom].
                        for (i, v) in vec.iter().rev().enumerate() {
                            if i > 0 {
                                result.push_str(", ");
                            }
                            result.push_str(&v.to_string());
                        }
                        result.push_str("]\n");
                    }
                }
            }
        }
        result.trim_end().to_string()
    }

    pub fn get_output(&self) -> String {
        self.state.output_buffer.clone()
    }
}
