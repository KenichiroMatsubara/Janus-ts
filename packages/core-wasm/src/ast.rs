//! # AST (抽象構文木) の型定義
//! Janusプログラムの構造を表現するための型

use num_bigint::BigInt;
use serde::{Deserialize, Serialize};

/// Janus型システム
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind")]
pub enum JanusType {
    #[serde(rename = "int")]
    Int,
    #[serde(rename = "bool")]
    Bool,
    #[serde(rename = "stack")]
    Stack,
    #[serde(rename = "array")]
    Array { size: Box<Expr> },
}

/// 二項演算子
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum BinaryOp {
    // 算術演算
    Add,
    Sub,
    Mul,
    Div,
    Mod,
    Pow,
    // 比較演算
    Eq,
    Neq,
    Lt,
    Gt,
    Le,
    Ge,
    // 論理演算
    And,
    Or,
    // ビット演算
    Bitand,
    Bitor,
    Bitxor,
    Shl,
    Shr,
}

/// 単項演算子
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum UnaryOp {
    Neg,
    Not,
}

/// 更新演算子 (可逆性の鍵)
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum ModOp {
    #[serde(rename = "+=")]
    AddAssign,
    #[serde(rename = "-=")]
    SubAssign,
    #[serde(rename = "^=")]
    XorAssign,
}

/// 左辺値 (代入可能な式)
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind")]
pub enum Lval {
    #[serde(rename = "var")]
    Var { name: String },
    #[serde(rename = "array")]
    Array { name: String, index: Box<Expr> },
}

/// 式 (Expression)
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind")]
pub enum Expr {
    #[serde(rename = "number")]
    Number {
        value: BigInt,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
    },
    #[serde(rename = "boolean")]
    Boolean {
        value: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
    },
    #[serde(rename = "variable")]
    Variable {
        name: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
    },
    #[serde(rename = "binary")]
    Binary {
        op: BinaryOp,
        left: Box<Expr>,
        right: Box<Expr>,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
    },
    #[serde(rename = "unary")]
    Unary {
        op: UnaryOp,
        expr: Box<Expr>,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
    },
    #[serde(rename = "array-access")]
    ArrayAccess {
        name: String,
        index: Box<Expr>,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
    },
    #[serde(rename = "empty")]
    Empty {
        stack: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
    },
    #[serde(rename = "top")]
    Top {
        stack: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
    },
    #[serde(rename = "size")]
    Size {
        name: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
    },
    #[serde(rename = "nil")]
    Nil {
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
    },
}

/// 変数宣言
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind")]
pub enum VarDecl {
    #[serde(rename = "int")]
    Int { name: String },
    #[serde(rename = "stack")]
    Stack { name: String },
    #[serde(rename = "array")]
    Array {
        name: String,
        size: Box<Expr>,
        #[serde(skip_serializing_if = "Option::is_none")]
        initial: Option<Vec<BigInt>>,
    },
}

/// 文 (Statement)
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind")]
pub enum Stmt {
    #[serde(rename = "skip")]
    Skip {
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
    },
    #[serde(rename = "assign")]
    Assign {
        lval: Lval,
        op: ModOp,
        expr: Box<Expr>,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
    },
    #[serde(rename = "swap")]
    Swap {
        lval1: Lval,
        lval2: Lval,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
    },
    #[serde(rename = "if")]
    If {
        #[serde(rename = "entryTest")]
        entry_test: Box<Expr>,
        #[serde(rename = "thenBlock")]
        then_block: Vec<Stmt>,
        #[serde(rename = "elseBlock")]
        else_block: Vec<Stmt>,
        #[serde(rename = "exitTest")]
        exit_test: Box<Expr>,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
        #[serde(rename = "fiLine", skip_serializing_if = "Option::is_none")]
        fi_line: Option<u32>,
    },
    #[serde(rename = "from")]
    From {
        #[serde(rename = "entryTest")]
        entry_test: Box<Expr>,
        #[serde(rename = "doBlock")]
        do_block: Vec<Stmt>,
        #[serde(rename = "loopBlock")]
        loop_block: Vec<Stmt>,
        #[serde(rename = "exitTest")]
        exit_test: Box<Expr>,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
        #[serde(rename = "untilLine", skip_serializing_if = "Option::is_none")]
        until_line: Option<u32>,
    },
    #[serde(rename = "iterate")]
    Iterate {
        #[serde(rename = "varName")]
        var_name: String,
        start: Box<Expr>,
        step: Box<Expr>,
        end: Box<Expr>,
        body: Vec<Stmt>,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
    },
    #[serde(rename = "call")]
    Call {
        name: String,
        args: Vec<Expr>,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
    },
    #[serde(rename = "uncall")]
    Uncall {
        name: String,
        args: Vec<Expr>,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
    },
    #[serde(rename = "push")]
    Push {
        value: Lval,
        stack: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
    },
    #[serde(rename = "pop")]
    Pop {
        value: Lval,
        stack: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
    },
    #[serde(rename = "local")]
    Local {
        decls: Vec<VarDecl>,
        #[serde(rename = "initExprs")]
        init_exprs: Vec<Option<Box<Expr>>>,
        body: Vec<Stmt>,
        #[serde(rename = "exitDecls")]
        exit_decls: Vec<VarDecl>,
        #[serde(rename = "exitExprs")]
        exit_exprs: Vec<Option<Box<Expr>>>,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
        #[serde(rename = "delocalLine", skip_serializing_if = "Option::is_none")]
        delocal_line: Option<u32>,
    },
    #[serde(rename = "show")]
    Show {
        exprs: Vec<Expr>,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
    },
}

impl Stmt {
    pub fn entry_test(&self) -> Option<&Expr> {
        match self {
            Stmt::If { entry_test, .. } => Some(entry_test),
            Stmt::From { entry_test, .. } => Some(entry_test),
            _ => None,
        }
    }

    pub fn exit_test(&self) -> Option<&Expr> {
        match self {
            Stmt::If { exit_test, .. } => Some(exit_test),
            Stmt::From { exit_test, .. } => Some(exit_test),
            _ => None,
        }
    }

    pub fn fi_line(&self) -> Option<u32> {
        match self {
            Stmt::If { fi_line, .. } => *fi_line,
            _ => None,
        }
    }

    pub fn until_line(&self) -> Option<u32> {
        match self {
            Stmt::From { until_line, .. } => *until_line,
            _ => None,
        }
    }

    pub fn delocal_line(&self) -> Option<u32> {
        match self {
            Stmt::Local { delocal_line, .. } => *delocal_line,
            _ => None,
        }
    }
}

/// プロシージャのパラメータ定義
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Param {
    #[serde(rename = "type")]
    pub param_type: JanusType,
    pub name: String,
}

/// プロシージャ定義
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Procedure {
    pub name: String,
    pub params: Vec<Param>,
    #[serde(rename = "localVars")]
    pub local_vars: Vec<VarDecl>,
    pub body: Vec<Stmt>,
}

/// プログラム全体
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Program {
    pub main: Procedure,
    pub procedures: Vec<Procedure>,
}
