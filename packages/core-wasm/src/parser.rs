//! # Janus Parser
//! 再帰降下パーサーの実装

use crate::ast::*;
use num_bigint::BigInt;
use std::iter::Peekable;
use std::str::Chars;

/// トークン種別
#[derive(Debug, Clone, PartialEq)]
pub enum TokenType {
    Number,
    Identifier,
    Keyword,
    Operator,
    Eof,
}

/// トークン
#[derive(Debug, Clone)]
pub struct Token {
    pub token_type: TokenType,
    pub value: String,
    pub line: u32,
}

/// レキサー
pub struct Lexer<'a> {
    input: Peekable<Chars<'a>>,
    line: u32,
}

const KEYWORDS: &[&str] = &[
    "procedure",
    "skip",
    "show",
    "if",
    "then",
    "else",
    "fi",
    "int",
    "stack",
    "call",
    "uncall",
    "from",
    "do",
    "loop",
    "until",
    "local",
    "delocal",
    "iterate",
    "by",
    "to",
    "end",
    "nil",
];

impl<'a> Lexer<'a> {
    pub fn new(input: &'a str) -> Self {
        Lexer {
            input: input.chars().peekable(),
            line: 1,
        }
    }

    pub fn next_token(&mut self) -> Token {
        self.skip_whitespace();

        match self.input.peek() {
            None => Token {
                token_type: TokenType::Eof,
                value: String::new(),
                line: self.line,
            },
            Some(&c) if c.is_ascii_digit() => self.read_number(),
            Some(&c) if c.is_ascii_alphabetic() || c == '_' => self.read_identifier(),
            Some(_) => self.read_operator(),
        }
    }

    fn skip_whitespace(&mut self) {
        while let Some(&c) = self.input.peek() {
            if c == '\n' {
                self.line += 1;
                self.input.next();
            } else if c == '\r' {
                self.input.next();
            } else if c.is_whitespace() {
                self.input.next();
            } else if c == '/' {
                let mut chars = self.input.clone();
                chars.next();
                if let Some(&next) = chars.peek() {
                    if next == '/' {
                        // 行コメント
                        self.input.next();
                        self.input.next();
                        while let Some(&ch) = self.input.peek() {
                            if ch == '\n' {
                                break;
                            }
                            self.input.next();
                        }
                    } else if next == '*' {
                        // ブロックコメント
                        self.input.next();
                        self.input.next();
                        while let Some(ch) = self.input.next() {
                            if ch == '\n' {
                                self.line += 1;
                            } else if ch == '*' {
                                if let Some(&'/') = self.input.peek() {
                                    self.input.next();
                                    break;
                                }
                            }
                        }
                    } else {
                        break;
                    }
                } else {
                    break;
                }
            } else {
                break;
            }
        }
    }

    fn read_number(&mut self) -> Token {
        let line = self.line;
        let mut value = String::new();
        while let Some(&c) = self.input.peek() {
            if c.is_ascii_digit() {
                value.push(c);
                self.input.next();
            } else {
                break;
            }
        }
        Token {
            token_type: TokenType::Number,
            value,
            line,
        }
    }

    fn read_identifier(&mut self) -> Token {
        let line = self.line;
        let mut value = String::new();
        while let Some(&c) = self.input.peek() {
            if c.is_ascii_alphanumeric() || c == '_' {
                value.push(c);
                self.input.next();
            } else {
                break;
            }
        }
        let token_type = if KEYWORDS.contains(&value.as_str()) {
            TokenType::Keyword
        } else {
            TokenType::Identifier
        };
        Token {
            token_type,
            value,
            line,
        }
    }

    fn read_operator(&mut self) -> Token {
        let line = self.line;
        let c = self.input.next().unwrap();
        let mut value = c.to_string();

        // 2文字演算子のチェック
        if let Some(&next) = self.input.peek() {
            let two_char = format!("{}{}", c, next);
            let two_char_ops = [
                "+=", "-=", "^=", "<=", ">=", "==", "!=", "&&", "||", "<<", ">>", "<=>",
            ];
            if two_char_ops.contains(&two_char.as_str()) {
                self.input.next();
                value = two_char;

                // 3文字演算子のチェック (<=>)
                if value == "<=" {
                    if let Some(&'>') = self.input.peek() {
                        self.input.next();
                        value = "<=>".to_string();
                    }
                }
            }
        }

        Token {
            token_type: TokenType::Operator,
            value,
            line,
        }
    }
}

/// パーサー
pub struct Parser {
    tokens: Vec<Token>,
    pos: usize,
}

impl Parser {
    pub fn new(mut lexer: Lexer) -> Self {
        let mut tokens = Vec::new();
        loop {
            let token = lexer.next_token();
            let is_eof = token.token_type == TokenType::Eof;
            tokens.push(token);
            if is_eof {
                break;
            }
        }
        Parser { tokens, pos: 0 }
    }

    pub fn parse_program(&mut self) -> Result<Program, String> {
        let mut procedures = Vec::new();
        let mut main: Option<Procedure> = None;

        while !self.is_at_end() {
            let proc = self.parse_procedure()?;
            if proc.name == "main" {
                main = Some(proc);
            } else {
                procedures.push(proc);
            }
        }

        match main {
            Some(m) => Ok(Program {
                main: m,
                procedures,
            }),
            None => Err("main プロシージャが見つかりません".to_string()),
        }
    }

    fn parse_procedure(&mut self) -> Result<Procedure, String> {
        self.expect(TokenType::Keyword, Some("procedure"))?;
        let name = self.expect(TokenType::Identifier, None)?.value;
        self.expect(TokenType::Operator, Some("("))?;

        let mut params = Vec::new();
        if !self.check(TokenType::Operator, Some(")")) {
            loop {
                let param = self.parse_param()?;
                params.push(param);
                if !self.match_token(TokenType::Operator, Some(",")) {
                    break;
                }
            }
        }
        self.expect(TokenType::Operator, Some(")"))?;

        // Parse local variables (int, stack at top level of procedure)
        let mut local_vars = Vec::new();
        while self.check(TokenType::Keyword, Some("int"))
            || self.check(TokenType::Keyword, Some("stack"))
        {
            let decls = self.parse_var_decls()?;
            local_vars.extend(decls);
        }

        let body = self.parse_block(&["procedure"])?;

        Ok(Procedure {
            name,
            params,
            local_vars,
            body,
        })
    }

    fn parse_param(&mut self) -> Result<Param, String> {
        let type_token = self.advance();
        let param_type_base = match type_token.value.as_str() {
            "int" => JanusType::Int,
            "stack" => JanusType::Stack,
            _ => return Err(format!("予期しないパラメータ型: {}", type_token.value)),
        };
        let name = self.expect(TokenType::Identifier, None)?.value;

        // 配列型のチェック (int x[])
        if self.match_token(TokenType::Operator, Some("[")) {
            // サイズ指定があるかもしれないが、パラメータでは [10] も [] も許容される
            // サイズ式をパースするか、空かチェック
            let size = if self.check(TokenType::Operator, Some("]")) {
                // サイズ省略: 0とする
                Box::new(Expr::Number {
                    value: BigInt::from(0),
                    line: Some(self.current().line),
                })
            } else {
                Box::new(self.parse_expression()?)
            };
            self.expect(TokenType::Operator, Some("]"))?;

            return Ok(Param {
                param_type: JanusType::Array { size },
                name,
            });
        }

        Ok(Param {
            param_type: param_type_base,
            name,
        })
    }

    fn parse_block(&mut self, terminators: &[&str]) -> Result<Vec<Stmt>, String> {
        let mut stmts = Vec::new();
        while !self.is_at_end() {
            if let Some(val) = self.current_value() {
                if terminators.contains(&val.as_str()) {
                    break;
                }
            }
            stmts.push(self.parse_statement()?);
        }
        Ok(stmts)
    }

    fn parse_statement(&mut self) -> Result<Stmt, String> {
        let token = self.current().clone();
        let line = Some(token.line);

        match token.value.as_str() {
            "skip" => {
                self.advance();
                Ok(Stmt::Skip { line })
            }
            "show" => {
                self.advance();
                self.expect(TokenType::Operator, Some("("))?;
                let mut exprs = Vec::new();
                if !self.check(TokenType::Operator, Some(")")) {
                    loop {
                        exprs.push(self.parse_expression()?);
                        if !self.match_token(TokenType::Operator, Some(",")) {
                            break;
                        }
                    }
                }
                self.expect(TokenType::Operator, Some(")"))?;
                Ok(Stmt::Show { exprs, line })
            }
            "call" => {
                self.advance();
                let name = self.expect(TokenType::Identifier, None)?.value;
                self.expect(TokenType::Operator, Some("("))?;
                let args = self.parse_args()?;
                self.expect(TokenType::Operator, Some(")"))?;
                Ok(Stmt::Call { name, args, line })
            }
            "uncall" => {
                self.advance();
                let name = self.expect(TokenType::Identifier, None)?.value;
                self.expect(TokenType::Operator, Some("("))?;
                let args = self.parse_args()?;
                self.expect(TokenType::Operator, Some(")"))?;
                Ok(Stmt::Uncall { name, args, line })
            }
            "if" => self.parse_if(),
            "from" => self.parse_from(),
            "local" => self.parse_local(),
            "push" => self.parse_push(),
            "pop" => self.parse_pop(),
            _ => {
                // 代入文またはスワップ文
                let lval = self.parse_lval()?;
                let op_token = self.advance();
                match op_token.value.as_str() {
                    "<=>" => {
                        let lval2 = self.parse_lval()?;
                        Ok(Stmt::Swap {
                            lval1: lval,
                            lval2,
                            line,
                        })
                    }
                    "+=" => {
                        let expr = Box::new(self.parse_expression()?);
                        Ok(Stmt::Assign {
                            lval,
                            op: ModOp::AddAssign,
                            expr,
                            line,
                        })
                    }
                    "-=" => {
                        let expr = Box::new(self.parse_expression()?);
                        Ok(Stmt::Assign {
                            lval,
                            op: ModOp::SubAssign,
                            expr,
                            line,
                        })
                    }
                    "^=" => {
                        let expr = Box::new(self.parse_expression()?);
                        Ok(Stmt::Assign {
                            lval,
                            op: ModOp::XorAssign,
                            expr,
                            line,
                        })
                    }
                    _ => Err(format!("予期しない演算子: {}", op_token.value)),
                }
            }
        }
    }

    fn parse_args(&mut self) -> Result<Vec<Expr>, String> {
        let mut args = Vec::new();
        if !self.check(TokenType::Operator, Some(")")) {
            loop {
                args.push(self.parse_expression()?);
                if !self.match_token(TokenType::Operator, Some(",")) {
                    break;
                }
            }
        }
        Ok(args)
    }

    fn parse_lval(&mut self) -> Result<Lval, String> {
        let name = self.expect(TokenType::Identifier, None)?.value;
        if self.match_token(TokenType::Operator, Some("[")) {
            let index = Box::new(self.parse_expression()?);
            self.expect(TokenType::Operator, Some("]"))?;
            Ok(Lval::Array { name, index })
        } else {
            Ok(Lval::Var { name })
        }
    }

    fn parse_if(&mut self) -> Result<Stmt, String> {
        let line = Some(self.current().line);
        self.advance(); // 'if'
        let entry_test = Box::new(self.parse_expression()?);
        self.expect(TokenType::Keyword, Some("then"))?;
        let then_block = self.parse_block(&["else", "fi"])?;

        let else_block = if self.match_token(TokenType::Keyword, Some("else")) {
            self.parse_block(&["fi"])?
        } else {
            Vec::new()
        };

        self.expect(TokenType::Keyword, Some("fi"))?;
        let exit_test = Box::new(self.parse_expression()?);

        Ok(Stmt::If {
            entry_test,
            then_block,
            else_block,
            exit_test,
            line,
            fi_line: None,
        })
    }

    fn parse_from(&mut self) -> Result<Stmt, String> {
        let line = Some(self.current().line);
        self.advance(); // 'from'
        let entry_test = Box::new(self.parse_expression()?);

        let mut do_block = Vec::new();
        let mut loop_block = Vec::new();

        if self.match_token(TokenType::Keyword, Some("do")) {
            do_block = self.parse_block(&["loop", "until"])?;

            if self.match_token(TokenType::Keyword, Some("loop")) {
                loop_block = self.parse_block(&["until"])?;
            }
        } else if self.match_token(TokenType::Keyword, Some("loop")) {
            loop_block = self.parse_block(&["until"])?;
        } else {
            return Err("from文には do または loop が必要です".to_string());
        }

        self.expect(TokenType::Keyword, Some("until"))?;
        let exit_test = Box::new(self.parse_expression()?);

        Ok(Stmt::From {
            entry_test,
            do_block,
            loop_block,
            exit_test,
            line,
            until_line: None,
        })
    }

    fn parse_local(&mut self) -> Result<Stmt, String> {
        let line = Some(self.current().line);
        self.advance(); // 'local'

        let decl = self.parse_var_decl()?;
        let init_expr = if self.match_token(TokenType::Operator, Some("=")) {
            Some(Box::new(self.parse_expression()?))
        } else {
            None
        };

        let body = self.parse_block(&["delocal"])?;

        self.expect(TokenType::Keyword, Some("delocal"))?;
        let exit_decl = self.parse_var_decl()?;
        let exit_expr = if self.match_token(TokenType::Operator, Some("=")) {
            Some(Box::new(self.parse_expression()?))
        } else {
            None
        };

        Ok(Stmt::Local {
            decls: vec![decl],
            init_exprs: vec![init_expr],
            body,
            exit_decls: vec![exit_decl],
            exit_exprs: vec![exit_expr],
            line,
            delocal_line: None,
        })
    }

    fn parse_var_decl(&mut self) -> Result<VarDecl, String> {
        let type_token = self.advance();
        let name = self.expect(TokenType::Identifier, None)?.value;

        match type_token.value.as_str() {
            "int" => {
                // 配列チェック
                if self.match_token(TokenType::Operator, Some("[")) {
                    // int x[...]
                    let size = Box::new(self.parse_expression()?);
                    self.expect(TokenType::Operator, Some("]"))?;

                    // 初期化 {1, 2, ...}
                    let mut initial = None;
                    if self.match_token(TokenType::Operator, Some("=")) {
                        self.expect(TokenType::Operator, Some("{"))?;
                        let mut values = Vec::new();
                        if !self.check(TokenType::Operator, Some("}")) {
                            loop {
                                let val = if self.match_token(TokenType::Operator, Some("-")) {
                                    let n_token = self.expect(TokenType::Number, None)?;
                                    let n: BigInt =
                                        n_token.value.parse().map_err(|_| "数値パースエラー")?;
                                    -n
                                } else {
                                    let n_token = self.expect(TokenType::Number, None)?;
                                    n_token.value.parse().map_err(|_| "数値パースエラー")?
                                };
                                values.push(val);

                                if !self.match_token(TokenType::Operator, Some(",")) {
                                    break;
                                }
                            }
                        }
                        self.expect(TokenType::Operator, Some("}"))?;
                        initial = Some(values);
                    }

                    Ok(VarDecl::Array {
                        name,
                        size,
                        initial,
                    })
                } else {
                    Ok(VarDecl::Int { name })
                }
            }
            "stack" => {
                // スタック初期化 (= nil) をスキップ
                if self.match_token(TokenType::Operator, Some("=")) {
                    self.expect(TokenType::Keyword, Some("nil"))?;
                }
                Ok(VarDecl::Stack { name })
            }
            _ => Err(format!("予期しない型: {}", type_token.value)),
        }
    }

    /// Parse comma-separated variable declarations: `int x, y, z`
    fn parse_var_decls(&mut self) -> Result<Vec<VarDecl>, String> {
        let type_token = self.advance();
        let type_str = type_token.value.clone();
        let mut decls = Vec::new();

        loop {
            let name = self.expect(TokenType::Identifier, None)?.value;

            let decl = match type_str.as_str() {
                "int" => {
                    if self.match_token(TokenType::Operator, Some("[")) {
                        let size = Box::new(self.parse_expression()?);
                        self.expect(TokenType::Operator, Some("]"))?;

                        let mut initial = None;
                        if self.match_token(TokenType::Operator, Some("=")) {
                            self.expect(TokenType::Operator, Some("{"))?;
                            let mut values = Vec::new();
                            if !self.check(TokenType::Operator, Some("}")) {
                                loop {
                                    let val = if self.match_token(TokenType::Operator, Some("-")) {
                                        let n_token = self.expect(TokenType::Number, None)?;
                                        let n: BigInt = n_token
                                            .value
                                            .parse()
                                            .map_err(|_| "数値パースエラー")?;
                                        -n
                                    } else {
                                        let n_token = self.expect(TokenType::Number, None)?;
                                        n_token.value.parse().map_err(|_| "数値パースエラー")?
                                    };
                                    values.push(val);
                                    if !self.match_token(TokenType::Operator, Some(",")) {
                                        break;
                                    }
                                }
                            }
                            self.expect(TokenType::Operator, Some("}"))?;
                            initial = Some(values);
                        }
                        VarDecl::Array {
                            name,
                            size,
                            initial,
                        }
                    } else {
                        VarDecl::Int { name }
                    }
                }
                "stack" => {
                    if self.match_token(TokenType::Operator, Some("=")) {
                        self.expect(TokenType::Keyword, Some("nil"))?;
                    }
                    VarDecl::Stack { name }
                }
                _ => return Err(format!("予期しない型: {}", type_str)),
            };
            decls.push(decl);

            if !self.match_token(TokenType::Operator, Some(",")) {
                break;
            }
        }

        Ok(decls)
    }

    fn parse_push(&mut self) -> Result<Stmt, String> {
        let line = Some(self.current().line);
        self.advance(); // 'push'
        self.expect(TokenType::Operator, Some("("))?;
        let value = self.parse_lval()?;
        self.expect(TokenType::Operator, Some(","))?;
        let stack = self.expect(TokenType::Identifier, None)?.value;
        self.expect(TokenType::Operator, Some(")"))?;
        Ok(Stmt::Push { value, stack, line })
    }

    fn parse_pop(&mut self) -> Result<Stmt, String> {
        let line = Some(self.current().line);
        self.advance(); // 'pop'
        self.expect(TokenType::Operator, Some("("))?;
        let value = self.parse_lval()?;
        self.expect(TokenType::Operator, Some(","))?;
        let stack = self.expect(TokenType::Identifier, None)?.value;
        self.expect(TokenType::Operator, Some(")"))?;
        Ok(Stmt::Pop { value, stack, line })
    }

    // 式のパース (優先順位に従う)
    fn parse_expression(&mut self) -> Result<Expr, String> {
        self.parse_logical_or()
    }

    fn parse_logical_or(&mut self) -> Result<Expr, String> {
        let mut left = self.parse_logical_and()?;
        while self.match_token(TokenType::Operator, Some("||")) {
            let line = Some(self.previous().line);
            let right = self.parse_logical_and()?;
            left = Expr::Binary {
                op: BinaryOp::Or,
                left: Box::new(left),
                right: Box::new(right),
                line,
            };
        }
        Ok(left)
    }

    fn parse_logical_and(&mut self) -> Result<Expr, String> {
        let mut left = self.parse_bitwise_or()?;
        while self.match_token(TokenType::Operator, Some("&&")) {
            let line = Some(self.previous().line);
            let right = self.parse_bitwise_or()?;
            left = Expr::Binary {
                op: BinaryOp::And,
                left: Box::new(left),
                right: Box::new(right),
                line,
            };
        }
        Ok(left)
    }

    fn parse_bitwise_or(&mut self) -> Result<Expr, String> {
        let mut left = self.parse_bitwise_xor()?;
        while self.match_token(TokenType::Operator, Some("|")) {
            let line = Some(self.previous().line);
            let right = self.parse_bitwise_xor()?;
            left = Expr::Binary {
                op: BinaryOp::Bitor,
                left: Box::new(left),
                right: Box::new(right),
                line,
            };
        }
        Ok(left)
    }

    fn parse_bitwise_xor(&mut self) -> Result<Expr, String> {
        let mut left = self.parse_bitwise_and()?;
        while self.match_token(TokenType::Operator, Some("^")) {
            let line = Some(self.previous().line);
            let right = self.parse_bitwise_and()?;
            left = Expr::Binary {
                op: BinaryOp::Bitxor,
                left: Box::new(left),
                right: Box::new(right),
                line,
            };
        }
        Ok(left)
    }

    fn parse_bitwise_and(&mut self) -> Result<Expr, String> {
        let mut left = self.parse_comparison()?;
        while self.match_token(TokenType::Operator, Some("&")) {
            let line = Some(self.previous().line);
            let right = self.parse_comparison()?;
            left = Expr::Binary {
                op: BinaryOp::Bitand,
                left: Box::new(left),
                right: Box::new(right),
                line,
            };
        }
        Ok(left)
    }

    fn parse_comparison(&mut self) -> Result<Expr, String> {
        let mut left = self.parse_additive()?;
        loop {
            let op = if self.match_token(TokenType::Operator, Some("==")) {
                BinaryOp::Eq
            } else if self.match_token(TokenType::Operator, Some("=")) {
                // '=' も '==' と同じ
                BinaryOp::Eq
            } else if self.match_token(TokenType::Operator, Some("!=")) {
                BinaryOp::Neq
            } else if self.match_token(TokenType::Operator, Some("<")) {
                BinaryOp::Lt
            } else if self.match_token(TokenType::Operator, Some(">")) {
                BinaryOp::Gt
            } else if self.match_token(TokenType::Operator, Some("<=")) {
                BinaryOp::Le
            } else if self.match_token(TokenType::Operator, Some(">=")) {
                BinaryOp::Ge
            } else {
                break;
            };
            let line = Some(self.previous().line);
            let right = self.parse_additive()?;
            left = Expr::Binary {
                op,
                left: Box::new(left),
                right: Box::new(right),
                line,
            };
        }
        Ok(left)
    }

    fn parse_additive(&mut self) -> Result<Expr, String> {
        let mut left = self.parse_multiplicative()?;
        loop {
            let op = if self.match_token(TokenType::Operator, Some("+")) {
                BinaryOp::Add
            } else if self.match_token(TokenType::Operator, Some("-")) {
                BinaryOp::Sub
            } else {
                break;
            };
            let line = Some(self.previous().line);
            let right = self.parse_multiplicative()?;
            left = Expr::Binary {
                op,
                left: Box::new(left),
                right: Box::new(right),
                line,
            };
        }
        Ok(left)
    }

    fn parse_multiplicative(&mut self) -> Result<Expr, String> {
        let mut left = self.parse_unary()?;
        loop {
            let op = if self.match_token(TokenType::Operator, Some("*")) {
                BinaryOp::Mul
            } else if self.match_token(TokenType::Operator, Some("/")) {
                BinaryOp::Div
            } else if self.match_token(TokenType::Operator, Some("%")) {
                BinaryOp::Mod
            } else {
                break;
            };
            let line = Some(self.previous().line);
            let right = self.parse_unary()?;
            left = Expr::Binary {
                op,
                left: Box::new(left),
                right: Box::new(right),
                line,
            };
        }
        Ok(left)
    }

    fn parse_unary(&mut self) -> Result<Expr, String> {
        if self.match_token(TokenType::Operator, Some("~")) {
            let line = Some(self.previous().line);
            let expr = Box::new(self.parse_unary()?);
            return Ok(Expr::Unary {
                op: UnaryOp::Neg,
                expr,
                line,
            });
        }
        if self.match_token(TokenType::Operator, Some("!")) {
            let line = Some(self.previous().line);
            let expr = Box::new(self.parse_unary()?);
            return Ok(Expr::Unary {
                op: UnaryOp::Not,
                expr,
                line,
            });
        }
        self.parse_primary()
    }

    fn parse_primary(&mut self) -> Result<Expr, String> {
        let token = self.current().clone();

        if token.token_type == TokenType::Number {
            self.advance();
            let value: BigInt = token.value.parse().map_err(|_| "数値パースエラー")?;
            return Ok(Expr::Number {
                value,
                line: Some(token.line),
            });
        }

        if token.value == "nil" {
            self.advance();
            return Ok(Expr::Nil {
                line: Some(token.line),
            });
        }

        if token.value == "(" {
            self.advance();
            let expr = self.parse_expression()?;
            self.expect(TokenType::Operator, Some(")"))?;
            return Ok(expr);
        }

        if token.token_type == TokenType::Identifier
            || ["size", "empty", "top"].contains(&token.value.as_str())
        {
            let name = self.advance().value;

            // size() 関数
            if name == "size" && self.match_token(TokenType::Operator, Some("(")) {
                let target_name = self.expect(TokenType::Identifier, None)?.value;
                self.expect(TokenType::Operator, Some(")"))?;
                return Ok(Expr::Size {
                    name: target_name,
                    line: Some(token.line),
                });
            }

            // empty() 関数
            if name == "empty" && self.match_token(TokenType::Operator, Some("(")) {
                let stack_name = self.expect(TokenType::Identifier, None)?.value;
                self.expect(TokenType::Operator, Some(")"))?;
                return Ok(Expr::Empty {
                    stack: stack_name,
                    line: Some(token.line),
                });
            }

            // top() 関数
            if name == "top" && self.match_token(TokenType::Operator, Some("(")) {
                let stack_name = self.expect(TokenType::Identifier, None)?.value;
                self.expect(TokenType::Operator, Some(")"))?;
                return Ok(Expr::Top {
                    stack: stack_name,
                    line: Some(token.line),
                });
            }

            if self.match_token(TokenType::Operator, Some("[")) {
                let index = Box::new(self.parse_expression()?);
                self.expect(TokenType::Operator, Some("]"))?;
                return Ok(Expr::ArrayAccess {
                    name,
                    index,
                    line: Some(token.line),
                });
            }
            return Ok(Expr::Variable {
                name,
                line: Some(token.line),
            });
        }

        Err(format!("予期しないトークン: {:?}", token))
    }

    // ヘルパーメソッド
    fn current(&self) -> &Token {
        &self.tokens[self.pos]
    }

    fn current_value(&self) -> Option<String> {
        Some(self.tokens.get(self.pos)?.value.clone())
    }

    fn previous(&self) -> &Token {
        &self.tokens[self.pos - 1]
    }

    fn advance(&mut self) -> Token {
        let token = self.tokens[self.pos].clone();
        if !self.is_at_end() {
            self.pos += 1;
        }
        token
    }

    fn check(&self, token_type: TokenType, value: Option<&str>) -> bool {
        let current = self.current();
        current.token_type == token_type && (value.is_none() || current.value == value.unwrap())
    }

    fn match_token(&mut self, token_type: TokenType, value: Option<&str>) -> bool {
        if self.check(token_type, value) {
            self.advance();
            true
        } else {
            false
        }
    }

    fn expect(&mut self, token_type: TokenType, value: Option<&str>) -> Result<Token, String> {
        if self.check(token_type.clone(), value) {
            Ok(self.advance())
        } else {
            Err(format!(
                "期待: {:?} {:?}, 実際: {:?} '{}' at line {}",
                token_type,
                value,
                self.current().token_type,
                self.current().value,
                self.current().line
            ))
        }
    }

    fn is_at_end(&self) -> bool {
        self.current().token_type == TokenType::Eof
    }
}

/// Janusソースコードをパース
pub fn parse_janus(source: &str) -> Result<Program, String> {
    let lexer = Lexer::new(source);
    let mut parser = Parser::new(lexer);
    parser.parse_program()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_simple() {
        let source = r#"
            procedure main()
                int x
                x += 1
        "#;
        let result = parse_janus(source);
        assert!(result.is_ok(), "Parse failed: {:?}", result.err());
        let program = result.unwrap();
        assert_eq!(program.main.name, "main");
        assert_eq!(program.main.local_vars.len(), 1);
    }
}
